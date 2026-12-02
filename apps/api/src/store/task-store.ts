import type { Task } from "@week/shared";

/** What the store needs to create a task. Defaults are applied by the service. */
export type NewTask = Pick<Task, "id" | "title" | "notes" | "quadrant" | "plannedDate" | "status">;

/** Thrown by any store when the underlying database cannot be reached or fails. */
export class StoreUnavailableError extends Error {
  constructor(message = "store unavailable", options?: { cause?: unknown }) {
    super(message, options);
    this.name = "StoreUnavailableError";
  }
}

export interface TaskStore {
  /** Inserts the task at the end of the list and returns it with position and timestamps. */
  create(task: NewTask): Promise<Task>;
  /** All tasks ordered by position, then creation time. */
  list(): Promise<Task[]>;
  /** True when the database answers. Never throws. */
  ping(): Promise<boolean>;
}
