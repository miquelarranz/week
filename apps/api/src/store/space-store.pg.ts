import type { CreateSpaceInput, Space } from "@week/shared";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { spaces } from "../db/schema";
import { seedDefaultSpaces } from "./space-seed";
import type { CreateSpaceResult, SpaceStore } from "./space-store";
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

  seedDefaults(userId: string): Promise<void> {
    return guard(() => seedDefaultSpaces(this.db, userId));
  }
}
