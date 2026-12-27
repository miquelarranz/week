import type { Quadrant, Task, TaskStatus, UpdateTaskInput } from "@week/shared";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { spaces, taskHistory, tasks, userRolloverState, users } from "../db/schema";
import {
  type ArchiveResult,
  type IdempotencyKey,
  type IdempotentCreateResult,
  type MetricsData,
  type NewTask,
  type StatusUpdateResult,
  StoreUnavailableError,
  type TaskStore,
} from "./task-store";

type Row = typeof tasks.$inferSelect;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type HistoryEntry = typeof taskHistory.$inferInsert;

function toTask(row: Row): Task {
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    quadrant: row.quadrant,
    plannedDate: row.plannedDate,
    status: row.status,
    spaceId: row.spaceId,
    position: row.position,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    archivedAt: row.archivedAt?.toISOString() ?? null,
  };
}

/** The space a new task goes to: the user's default, else their first live space by position. */
const defaultSpaceId = (userId: string) =>
  sql`coalesce(
    (select ${users.defaultSpaceId} from ${users} where ${users.id} = ${userId}),
    (select ${spaces.id} from ${spaces}
      where ${spaces.userId} = ${userId} and ${spaces.archivedAt} is null
      order by ${spaces.position} limit 1)
  )`;

/** Any task by id (archived or not), only when it belongs to the user. */
const owned = (userId: string, id: string) => and(eq(tasks.id, id), eq(tasks.userId, userId));
/** A live task by id: archived tasks are out of reach of every edit until restored. */
const mine = (userId: string, id: string) => and(owned(userId, id), isNull(tasks.archivedAt));

async function record(tx: Tx, ...entries: HistoryEntry[]): Promise<void> {
  if (entries.length > 0) await tx.insert(taskHistory).values(entries);
}

/** The entries a newly inserted task starts with. */
function creationEntries({ userId, id, plannedDate, status }: Row): HistoryEntry[] {
  if (!userId) return [];
  const entry = { userId, taskId: id, plannedDate };
  return [
    ...(plannedDate ? [{ ...entry, event: "planned" as const }] : []),
    ...(status === "done" ? [{ ...entry, event: "completed" as const }] : []),
  ];
}

/** Locks the row until the transaction ends, so what changed is judged against its latest state. */
async function lock(tx: Tx, userId: string, id: string): Promise<Row | undefined> {
  const [row] = await tx.select().from(tasks).where(mine(userId, id)).for("update");
  return row;
}

async function guard<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (cause) {
    throw new StoreUnavailableError("database error", { cause });
  }
}

export class PgTaskStore implements TaskStore {
  constructor(private readonly db: Db) {}

  create(userId: string, task: NewTask): Promise<Task> {
    return guard(() =>
      this.db.transaction(async (tx) => {
        const [row] = await tx
          .insert(tasks)
          .values({
            ...task,
            userId,
            spaceId: task.spaceId ?? defaultSpaceId(userId),
            completedAt: task.status === "done" ? sql`now()` : null,
            position: sql`(select coalesce(max(${tasks.position}), 0) + 1 from ${tasks} where ${tasks.userId} = ${userId})`,
          })
          .returning();
        if (!row) throw new Error("insert returned no row");
        await record(tx, ...creationEntries(row));
        return toTask(row);
      }),
    );
  }

  createIdempotent(
    userId: string,
    task: NewTask,
    { key, hash, now, expireBefore }: IdempotencyKey,
  ): Promise<IdempotentCreateResult> {
    return guard(async () => {
      // Lazy, idempotent cleanup: forget expired keys; the tasks stay.
      await this.db
        .update(tasks)
        .set({ idempotencyKey: null, idempotencyHash: null, idempotencyAt: null })
        .where(
          and(
            eq(tasks.userId, userId),
            isNotNull(tasks.idempotencyKey),
            lt(tasks.idempotencyAt, expireBefore),
          ),
        );
      // The unique index decides a race: exactly one insert wins, the others get no row back.
      const row = await this.db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(tasks)
          .values({
            ...task,
            userId,
            spaceId: task.spaceId ?? defaultSpaceId(userId),
            idempotencyKey: key,
            idempotencyHash: hash,
            idempotencyAt: now,
            completedAt: task.status === "done" ? sql`now()` : null,
            position: sql`(select coalesce(max(${tasks.position}), 0) + 1 from ${tasks} where ${tasks.userId} = ${userId})`,
          })
          .onConflictDoNothing({ target: [tasks.userId, tasks.idempotencyKey] })
          .returning();
        if (inserted) await record(tx, ...creationEntries(inserted));
        return inserted;
      });
      if (row) return { kind: "created", task: toTask(row) };
      const [existing] = await this.db
        .select()
        .from(tasks)
        .where(and(eq(tasks.userId, userId), eq(tasks.idempotencyKey, key)));
      // Only possible if the winner was deleted or expired between the two statements.
      if (!existing) throw new Error("idempotency key vanished");
      if (existing.idempotencyHash !== hash) return { kind: "mismatch" };
      return { kind: "replayed", task: toTask(existing) };
    });
  }

  updateStatus(
    userId: string,
    id: string,
    status: TaskStatus,
    expectedStatus?: TaskStatus,
  ): Promise<StatusUpdateResult> {
    return guard(() =>
      this.db.transaction(async (tx): Promise<StatusUpdateResult> => {
        const before = await lock(tx, userId, id);
        if (!before) return { kind: "not_found" };
        if (expectedStatus !== undefined && before.status !== expectedStatus) {
          return { kind: "conflict", task: toTask(before) };
        }
        const [row] = await tx
          .update(tasks)
          .set({
            status,
            updatedAt: sql`now()`,
            // Moving to done stamps the completion; reopening clears it and the restore timer.
            ...(status === "done"
              ? { completedAt: sql`coalesce(${tasks.completedAt}, now())` }
              : { completedAt: null, restoredAt: null }),
          })
          .where(mine(userId, id))
          .returning();
        if (!row) throw new Error("update returned no row");
        if ((before.status === "done") !== (status === "done")) {
          const event = status === "done" ? "completed" : "reopened";
          await record(tx, { userId, taskId: id, event, plannedDate: row.plannedDate });
        }
        return { kind: "updated", task: toTask(row) };
      }),
    );
  }

  update(userId: string, id: string, patch: UpdateTaskInput): Promise<Task | null> {
    return guard(async () => {
      const [row] = await this.db
        .update(tasks)
        .set({ ...patch, updatedAt: new Date() })
        .where(mine(userId, id))
        .returning();
      return row ? toTask(row) : null;
    });
  }

  delete(userId: string, id: string): Promise<boolean> {
    return guard(() =>
      this.db.transaction(async (tx) => {
        const [row] = await tx
          .delete(tasks)
          .where(owned(userId, id))
          .returning({ plannedDate: tasks.plannedDate });
        if (!row) return false;
        await record(tx, { userId, taskId: id, event: "deleted", plannedDate: row.plannedDate });
        return true;
      }),
    );
  }

  list(userId: string): Promise<Task[]> {
    return guard(async () => {
      const rows = await this.db
        .select()
        .from(tasks)
        .where(and(eq(tasks.userId, userId), isNull(tasks.archivedAt)))
        .orderBy(asc(tasks.position), asc(tasks.createdAt));
      return rows.map(toTask);
    });
  }

  listArchived(userId: string): Promise<Task[]> {
    return guard(async () => {
      const rows = await this.db
        .select()
        .from(tasks)
        .where(and(eq(tasks.userId, userId), isNotNull(tasks.archivedAt)))
        .orderBy(desc(tasks.archivedAt), asc(tasks.id));
      return rows.map(toTask);
    });
  }

  metricsData(userId: string, rolledOverSince: Date): Promise<MetricsData> {
    return guard(async () => {
      const rows = await this.db.select().from(tasks).where(eq(tasks.userId, userId));
      const rolled = await this.db
        .select({ taskId: taskHistory.taskId, at: taskHistory.occurredAt })
        .from(taskHistory)
        .where(
          and(
            eq(taskHistory.userId, userId),
            gte(taskHistory.occurredAt, rolledOverSince),
            eq(taskHistory.event, "rolled_over"),
          ),
        );
      return {
        tasks: rows.map((row) => ({
          ...toTask(row),
          completedAt: row.completedAt?.toISOString() ?? null,
        })),
        rolledOver: rolled.map((r) => ({ taskId: r.taskId, at: r.at.toISOString() })),
      };
    });
  }

  archiveDoneBefore(userId: string, cutoff: Date): Promise<number> {
    return guard(async () => {
      // One statement is one transaction: all matching tasks or none. A concurrent run waits on
      // the row locks, then re-checks `archived_at is null` and finds nothing left.
      const rows = await this.db
        .update(tasks)
        .set({ archivedAt: sql`now()` })
        .where(
          and(
            eq(tasks.userId, userId),
            eq(tasks.status, "done"),
            isNull(tasks.archivedAt),
            // A restored task counts from the restore; `completedAt` stays the original.
            lt(
              sql`coalesce(${tasks.restoredAt}, ${tasks.completedAt})`,
              sql.param(cutoff, tasks.completedAt),
            ),
          ),
        )
        .returning({ id: tasks.id });
      return rows.length;
    });
  }

  archive(userId: string, id: string): Promise<ArchiveResult> {
    return guard(async () => {
      const [row] = await this.db
        .update(tasks)
        .set({ archivedAt: sql`now()` })
        .where(and(mine(userId, id), eq(tasks.status, "done")))
        .returning();
      if (row) return { kind: "updated", task: toTask(row) };
      const [current] = await this.db.select().from(tasks).where(owned(userId, id));
      if (!current) return { kind: "not_found" };
      // Archiving twice is fine; archiving a task that is not done is refused.
      return current.archivedAt
        ? { kind: "updated", task: toTask(current) }
        : { kind: "conflict", task: toTask(current) };
    });
  }

  restore(userId: string, id: string): Promise<ArchiveResult> {
    return guard(async () => {
      const [row] = await this.db
        .update(tasks)
        .set({
          archivedAt: null,
          status: "done",
          completedAt: sql`coalesce(${tasks.completedAt}, now())`,
          restoredAt: sql`now()`,
          updatedAt: sql`now()`,
        })
        .where(and(owned(userId, id), isNotNull(tasks.archivedAt)))
        .returning();
      if (row) return { kind: "updated", task: toTask(row) };
      const [current] = await this.db.select().from(tasks).where(owned(userId, id));
      return current ? { kind: "conflict", task: toTask(current) } : { kind: "not_found" };
    });
  }

  setPlannedDate(userId: string, id: string, plannedDate: string | null): Promise<Task | null> {
    return guard(() =>
      this.db.transaction(async (tx) => {
        const before = await lock(tx, userId, id);
        if (!before) return null;
        const [row] = await tx
          .update(tasks)
          .set({ plannedDate, updatedAt: new Date() })
          .where(mine(userId, id))
          .returning();
        if (!row) throw new Error("update returned no row");
        if (before.plannedDate !== plannedDate) {
          await record(tx, {
            userId,
            taskId: id,
            event: plannedDate === null ? "unplanned" : "planned",
            plannedDate: plannedDate ?? before.plannedDate,
          });
        }
        return toTask(row);
      }),
    );
  }

  setQuadrant(userId: string, id: string, quadrant: Quadrant): Promise<Task | null> {
    return guard(async () => {
      const [row] = await this.db
        .update(tasks)
        .set({ quadrant, updatedAt: new Date() })
        .where(mine(userId, id))
        .returning();
      return row ? toTask(row) : null;
    });
  }

  setSpace(userId: string, id: string, spaceId: string): Promise<Task | null> {
    return guard(async () => {
      const [row] = await this.db
        .update(tasks)
        .set({ spaceId, updatedAt: new Date() })
        .where(mine(userId, id))
        .returning();
      return row ? toTask(row) : null;
    });
  }

  setPosition(userId: string, id: string, position: number): Promise<Task | null> {
    return guard(async () => {
      const [row] = await this.db
        .update(tasks)
        .set({ position, updatedAt: new Date() })
        .where(mine(userId, id))
        .returning();
      return row ? toTask(row) : null;
    });
  }

  setPositions(userId: string, positions: Record<string, number>): Promise<void> {
    return guard(() =>
      this.db.transaction(async (tx) => {
        for (const [id, position] of Object.entries(positions)) {
          await tx.update(tasks).set({ position }).where(mine(userId, id));
        }
      }),
    );
  }

  rollover(userId: string, weekStart: string): Promise<number | null> {
    return guard(() =>
      this.db.transaction(async (tx) => {
        // Claim the week for this user. A concurrent first request blocks on the row lock until
        // we commit, then finds the week already claimed and gets no row back.
        const claimed = await tx
          .insert(userRolloverState)
          .values({ userId, weekStart })
          .onConflictDoUpdate({
            target: userRolloverState.userId,
            set: { weekStart },
            setWhere: lt(userRolloverState.weekStart, weekStart),
          })
          .returning({ userId: userRolloverState.userId });
        if (claimed.length === 0) return null;
        // Read and lock first: the update clears the day the history has to keep.
        const moved = await tx
          .select({ id: tasks.id, plannedDate: tasks.plannedDate })
          .from(tasks)
          .where(
            and(
              eq(tasks.userId, userId),
              isNotNull(tasks.plannedDate),
              lt(tasks.plannedDate, weekStart),
              ne(tasks.status, "done"),
            ),
          )
          .for("update");
        await tx
          .update(tasks)
          .set({ plannedDate: null, updatedAt: new Date() })
          .where(
            inArray(
              tasks.id,
              moved.map((t) => t.id),
            ),
          );
        await record(
          tx,
          ...moved.map((t) => ({
            userId,
            taskId: t.id,
            event: "rolled_over" as const,
            plannedDate: t.plannedDate,
          })),
        );
        if (moved.length > 0) {
          await tx
            .update(userRolloverState)
            .set({ pendingMoved: sql`${userRolloverState.pendingMoved} + ${moved.length}` })
            .where(eq(userRolloverState.userId, userId));
        }
        return moved.length;
      }),
    );
  }

  rolloverNotice(userId: string): Promise<number> {
    return guard(async () => {
      const [row] = await this.db
        .select()
        .from(userRolloverState)
        .where(eq(userRolloverState.userId, userId));
      return row?.pendingMoved ?? 0;
    });
  }

  dismissRolloverNotice(userId: string): Promise<void> {
    return guard(async () => {
      await this.db
        .update(userRolloverState)
        .set({ pendingMoved: 0 })
        .where(eq(userRolloverState.userId, userId));
    });
  }

  async ping(): Promise<boolean> {
    try {
      await this.db.execute(sql`select 1`);
      return true;
    } catch {
      return false;
    }
  }
}
