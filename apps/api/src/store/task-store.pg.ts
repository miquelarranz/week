import type { Quadrant, Task, TaskStatus, UpdateTaskInput } from "@week/shared";
import { and, asc, eq, isNotNull, lt, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { rolloverState, tasks } from "../db/schema";
import {
  type NewTask,
  type StatusUpdateResult,
  StoreUnavailableError,
  type TaskStore,
} from "./task-store";

type Row = typeof tasks.$inferSelect;

function toTask(row: Row): Task {
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    quadrant: row.quadrant,
    plannedDate: row.plannedDate,
    status: row.status,
    position: row.position,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** A task by id, only when it belongs to the user. */
const mine = (userId: string, id: string) => and(eq(tasks.id, id), eq(tasks.userId, userId));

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
    return guard(async () => {
      const [row] = await this.db
        .insert(tasks)
        .values({
          ...task,
          userId,
          position: sql`(select coalesce(max(${tasks.position}), 0) + 1 from ${tasks} where ${tasks.userId} = ${userId})`,
        })
        .returning();
      if (!row) throw new Error("insert returned no row");
      return toTask(row);
    });
  }

  updateStatus(
    userId: string,
    id: string,
    status: TaskStatus,
    expectedStatus?: TaskStatus,
  ): Promise<StatusUpdateResult> {
    return guard(async () => {
      // One atomic statement: the status check and the write cannot be interleaved.
      const where =
        expectedStatus === undefined
          ? mine(userId, id)
          : and(mine(userId, id), eq(tasks.status, expectedStatus));
      const [row] = await this.db
        .update(tasks)
        .set({ status, updatedAt: sql`now()` })
        .where(where)
        .returning();
      if (row) return { kind: "updated", task: toTask(row) };
      const [current] = await this.db.select().from(tasks).where(mine(userId, id));
      return current ? { kind: "conflict", task: toTask(current) } : { kind: "not_found" };
    });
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
    return guard(async () => {
      const rows = await this.db.delete(tasks).where(mine(userId, id)).returning({ id: tasks.id });
      return rows.length > 0;
    });
  }

  list(userId: string): Promise<Task[]> {
    return guard(async () => {
      const rows = await this.db
        .select()
        .from(tasks)
        .where(eq(tasks.userId, userId))
        .orderBy(asc(tasks.position), asc(tasks.createdAt));
      return rows.map(toTask);
    });
  }

  setPlannedDate(userId: string, id: string, plannedDate: string | null): Promise<Task | null> {
    return guard(async () => {
      const [row] = await this.db
        .update(tasks)
        .set({ plannedDate, updatedAt: new Date() })
        .where(mine(userId, id))
        .returning();
      return row ? toTask(row) : null;
    });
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

  rollover(weekStart: string): Promise<number | null> {
    return guard(() =>
      this.db.transaction(async (tx) => {
        // Claim the week. A concurrent first request blocks on the row lock until we commit,
        // then finds the week already claimed and gets no row back.
        const claimed = await tx
          .insert(rolloverState)
          .values({ id: 1, weekStart })
          .onConflictDoUpdate({
            target: rolloverState.id,
            set: { weekStart },
            setWhere: lt(rolloverState.weekStart, weekStart),
          })
          .returning({ id: rolloverState.id });
        if (claimed.length === 0) return null;
        const moved = await tx
          .update(tasks)
          .set({ plannedDate: null, updatedAt: new Date() })
          .where(
            and(
              isNotNull(tasks.plannedDate),
              lt(tasks.plannedDate, weekStart),
              ne(tasks.status, "done"),
            ),
          )
          .returning({ id: tasks.id });
        if (moved.length > 0) {
          await tx
            .update(rolloverState)
            .set({ pendingMoved: sql`${rolloverState.pendingMoved} + ${moved.length}` })
            .where(eq(rolloverState.id, 1));
        }
        return moved.length;
      }),
    );
  }

  rolloverNotice(): Promise<number> {
    return guard(async () => {
      const [row] = await this.db.select().from(rolloverState).where(eq(rolloverState.id, 1));
      return row?.pendingMoved ?? 0;
    });
  }

  dismissRolloverNotice(): Promise<void> {
    return guard(async () => {
      await this.db.update(rolloverState).set({ pendingMoved: 0 }).where(eq(rolloverState.id, 1));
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
