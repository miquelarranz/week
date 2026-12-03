import type { Quadrant, Task, TaskStatus, UpdateTaskInput } from "@week/shared";

/** What the store needs to create a task. Defaults are applied by the service. */
export type NewTask = Pick<Task, "id" | "title" | "notes" | "quadrant" | "plannedDate" | "status">;

/** Thrown by any store when the underlying database cannot be reached or fails. */
export class StoreUnavailableError extends Error {
  constructor(message = "store unavailable", options?: { cause?: unknown }) {
    super(message, options);
    this.name = "StoreUnavailableError";
  }
}

export type StatusUpdateResult =
  | { kind: "updated"; task: Task }
  | { kind: "not_found" }
  /** `expectedStatus` did not match; `task` is the current state. */
  | { kind: "conflict"; task: Task };

export interface TaskStore {
  /** Inserts the task at the end of the list and returns it with position and timestamps. */
  create(task: NewTask): Promise<Task>;
  /**
   * Sets the status and bumps `updatedAt`. When `expectedStatus` is given the change only
   * applies if the task still has that status (compare-and-set), otherwise it is a conflict.
   */
  updateStatus(
    id: string,
    status: TaskStatus,
    expectedStatus?: TaskStatus,
  ): Promise<StatusUpdateResult>;
  /** Applies the given fields and bumps `updatedAt`. Returns null when the task does not exist. */
  update(id: string, patch: UpdateTaskInput): Promise<Task | null>;
  /** Removes the task. Returns false when it does not exist. */
  delete(id: string): Promise<boolean>;
  /** All tasks ordered by position, then creation time. */
  list(): Promise<Task[]>;
  /** Sets or clears (null) the planned date. Returns the updated task, or null if the id is unknown. */
  setPlannedDate(id: string, plannedDate: string | null): Promise<Task | null>;
  /** Sets the quadrant. Returns the updated task, or null if the id is unknown. */
  setQuadrant(id: string, quadrant: Quadrant): Promise<Task | null>;
  /** Sets the position. Returns the updated task, or null if the id is unknown. */
  setPosition(id: string, position: number): Promise<Task | null>;
  /** Sets many positions atomically (all or none), used to rebalance. Unknown ids are ignored. */
  setPositions(positions: Record<string, number>): Promise<void>;
  /**
   * Weekly rollover, atomic. If the rollover for the week starting `weekStart` has not run yet,
   * records it, clears the planned date of every task planned before `weekStart` that is not
   * done, and adds their count to the unseen notice. Returns how many tasks moved, or null when
   * that week (or a later one) already ran. All or nothing: a failure leaves no trace.
   */
  rollover(weekStart: string): Promise<number | null>;
  /** Tasks moved by rollovers that the user has not dismissed yet. */
  rolloverNotice(): Promise<number>;
  /** Clears the unseen notice. */
  dismissRolloverNotice(): Promise<void>;
  /** True when the database answers. Never throws. */
  ping(): Promise<boolean>;
}
