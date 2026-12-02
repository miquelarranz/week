import type { Task } from "@week/shared";
import { asc, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { tasks } from "../db/schema";
import { type NewTask, StoreUnavailableError, type TaskStore } from "./task-store";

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

async function guard<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (cause) {
    throw new StoreUnavailableError("database error", { cause });
  }
}

export class PgTaskStore implements TaskStore {
  constructor(private readonly db: Db) {}

  create(task: NewTask): Promise<Task> {
    return guard(async () => {
      const [row] = await this.db
        .insert(tasks)
        .values({
          ...task,
          position: sql`(select coalesce(max(${tasks.position}), 0) + 1 from ${tasks})`,
        })
        .returning();
      if (!row) throw new Error("insert returned no row");
      return toTask(row);
    });
  }

  list(): Promise<Task[]> {
    return guard(async () => {
      const rows = await this.db
        .select()
        .from(tasks)
        .orderBy(asc(tasks.position), asc(tasks.createdAt));
      return rows.map(toTask);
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
