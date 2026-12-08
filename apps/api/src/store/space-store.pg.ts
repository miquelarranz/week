import type { CreateSpaceInput, Space, UpdateSpaceInput } from "@week/shared";
import { and, asc, eq, isNull, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { spaces, tasks, users } from "../db/schema";
import { seedDefaultSpaces } from "./space-seed";
import type {
  ArchiveSpaceResult,
  CreateSpaceResult,
  SpaceStore,
  UpdateSpaceResult,
} from "./space-store";
import { StoreUnavailableError } from "./task-store";

const toSpace = (row: typeof spaces.$inferSelect): Space => ({
  id: row.id,
  name: row.name,
  emoji: row.emoji,
  accent: row.accent,
  position: row.position,
  archivedAt: row.archivedAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
});

/** Postgres error 23505, possibly wrapped by the driver layer. */
function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: unknown } | null;
  return e?.code === "23505" || (e?.cause !== undefined && isUniqueViolation(e.cause));
}

async function guard<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (cause) {
    throw new StoreUnavailableError("database error", { cause });
  }
}

export class PgSpaceStore implements SpaceStore {
  constructor(private readonly db: Db) {}

  list(userId: string): Promise<Space[]> {
    return guard(async () => {
      const rows = await this.db
        .select()
        .from(spaces)
        .where(and(eq(spaces.userId, userId), isNull(spaces.archivedAt)))
        .orderBy(asc(spaces.position), asc(spaces.createdAt));
      return rows.map(toSpace);
    });
  }

  findById(userId: string, id: string): Promise<Space | null> {
    return guard(async () => {
      const [row] = await this.db
        .select()
        .from(spaces)
        .where(and(eq(spaces.userId, userId), eq(spaces.id, id)));
      return row ? toSpace(row) : null;
    });
  }

  create(userId: string, id: string, input: CreateSpaceInput): Promise<CreateSpaceResult> {
    return guard(async () => {
      // The unique (user_id, name) index decides a race: one insert wins, the other gets no row.
      const [row] = await this.db
        .insert(spaces)
        .values({
          id,
          userId,
          name: input.name,
          emoji: input.emoji ?? null,
          accent: input.accent ?? null,
          position: sql`(select coalesce(max(${spaces.position}), 0) + 1 from ${spaces} where ${spaces.userId} = ${userId})`,
        })
        .onConflictDoNothing({ target: [spaces.userId, spaces.name] })
        .returning();
      return row ? { kind: "created", space: toSpace(row) } : { kind: "name_taken" };
    });
  }

  update(userId: string, id: string, patch: UpdateSpaceInput): Promise<UpdateSpaceResult> {
    return guard(async () => {
      const set: Partial<typeof spaces.$inferInsert> = {};
      if (patch.name !== undefined) set.name = patch.name;
      if (patch.emoji !== undefined) set.emoji = patch.emoji;
      if (patch.accent !== undefined) set.accent = patch.accent;
      if (patch.position !== undefined) set.position = patch.position;
      try {
        const [row] = await this.db
          .update(spaces)
          .set(set)
          .where(and(eq(spaces.id, id), eq(spaces.userId, userId), isNull(spaces.archivedAt)))
          .returning();
        return row ? { kind: "updated", space: toSpace(row) } : { kind: "not_found" };
      } catch (cause) {
        // The unique (user_id, name) index refused the new name.
        if (isUniqueViolation(cause)) return { kind: "name_taken" };
        throw cause;
      }
    });
  }

  archive(userId: string, id: string, moveTo: string | null): Promise<ArchiveSpaceResult> {
    return guard(() =>
      this.db.transaction(async (tx): Promise<ArchiveSpaceResult> => {
        // Locking the row also blocks a task insert into it (foreign key share lock) until we end.
        const [space] = await tx
          .select()
          .from(spaces)
          .where(and(eq(spaces.id, id), eq(spaces.userId, userId), isNull(spaces.archivedAt)))
          .for("update");
        if (!space) return { kind: "not_found" };
        const [{ count: others } = { count: 0 }] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(spaces)
          .where(and(eq(spaces.userId, userId), isNull(spaces.archivedAt), ne(spaces.id, id)));
        if (others === 0) return { kind: "last_space" };
        const live = and(eq(tasks.userId, userId), eq(tasks.spaceId, id), isNull(tasks.archivedAt));
        if (moveTo === null) {
          const [{ count } = { count: 0 }] = await tx
            .select({ count: sql<number>`count(*)::int` })
            .from(tasks)
            .where(live);
          if (count > 0) return { kind: "has_tasks", count };
        } else {
          const [target] = await tx
            .select({ id: spaces.id })
            .from(spaces)
            .where(
              and(
                eq(spaces.id, moveTo),
                eq(spaces.userId, userId),
                isNull(spaces.archivedAt),
                ne(spaces.id, id),
              ),
            )
            .for("share");
          if (!target) return { kind: "target_not_found" };
          await tx.update(tasks).set({ spaceId: moveTo }).where(live);
        }
        const [archived] = await tx
          .update(spaces)
          .set({ archivedAt: new Date() })
          .where(eq(spaces.id, id))
          .returning();
        await tx
          .update(users)
          .set({ defaultSpaceId: null })
          .where(and(eq(users.id, userId), eq(users.defaultSpaceId, id)));
        return { kind: "archived", space: toSpace(archived ?? space) };
      }),
    );
  }

  defaultSpaceId(userId: string): Promise<string | null> {
    return guard(async () => {
      const result = await this.db.execute<{ id: string | null }>(sql`
        select coalesce(
          (select s.id from ${users} u join ${spaces} s on s.id = u.default_space_id
            where u.id = ${userId} and s.user_id = ${userId} and s.archived_at is null),
          (select id from ${spaces}
            where user_id = ${userId} and archived_at is null
            order by position, created_at limit 1)
        ) as id`);
      return result[0]?.id ?? null;
    });
  }

  setDefault(userId: string, id: string): Promise<boolean> {
    return guard(async () => {
      const result = await this.db.execute(sql`
        update ${users} set default_space_id = ${id}
        where id = ${userId} and exists (
          select 1 from ${spaces}
          where id = ${id} and user_id = ${userId} and archived_at is null)`);
      return result.count > 0;
    });
  }

  seedDefaults(userId: string): Promise<void> {
    return guard(() => seedDefaultSpaces(this.db, userId));
  }
}
