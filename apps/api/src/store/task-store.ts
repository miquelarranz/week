import type { Quadrant, Task, TaskStatus, UpdateTaskInput } from "@week/shared";

/**
 * What the store needs to create a task. Defaults are applied by the service. `spaceId` is already
 * checked by the service; without it the store uses the user's default space.
 */
export type NewTask = Pick<
  Task,
  "id" | "title" | "notes" | "quadrant" | "plannedDate" | "status"
> & { spaceId?: string };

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

export type ArchiveResult =
  | { kind: "updated"; task: Task }
  | { kind: "not_found" }
  /** Archive: the task is not done. Restore: the task is not archived. `task` is the current state. */
  | { kind: "conflict"; task: Task };

/** Identifies a create request that may be retried (the `Idempotency-Key` header). */
export interface IdempotencyKey {
  key: string;
  /** Hash of the request body: a retry carries the same one, a reused key a different one. */
  hash: string;
  /** The current time, stamped on a new key. */
  now: Date;
  /** Keys stored before this instant have expired and are cleared first. */
  expireBefore: Date;
}

export type IdempotentCreateResult =
  | { kind: "created"; task: Task }
  /** The key was used before with the same body: the task it created. */
  | { kind: "replayed"; task: Task }
  /** The key was used before with a different body. */
  | { kind: "mismatch" };

/** What the metrics are worked out from. */
export interface MetricsData {
  /** All the user's tasks, archived included. */
  tasks: (Task & { completedAt: string | null })[];
  /** The rollovers at or after the given time, as ISO timestamps. */
  rolledOver: { taskId: string; at: string }[];
}

export type TaskEvent =
  | "planned"
  | "unplanned"
  | "rolled_over"
  | "completed"
  | "reopened"
  | "deleted";

/**
 * Every method only sees and changes the tasks of the given user (except ping).
 *
 * A method that plans, unplans, rolls over, completes, reopens or deletes a task also writes one
 * history entry per task, atomically with the change: if the entry cannot be written, nothing
 * changes. A request that changes neither the day nor done-ness writes none.
 */
export interface TaskStore {
  /** Inserts the task at the end of the list and returns it with position and timestamps. */
  create(userId: string, task: NewTask): Promise<Task>;
  /**
   * Creates the task once per (user, key): clears the user's expired keys (the tasks stay), then
   * inserts, or returns the task that key created. Safe for simultaneous requests with the same key.
   */
  createIdempotent(
    userId: string,
    task: NewTask,
    idempotency: IdempotencyKey,
  ): Promise<IdempotentCreateResult>;
  /**
   * Sets the status and bumps `updatedAt` (and stamps when the task became done). When `expectedStatus` is given the change only
   * applies if the task still has that status (compare-and-set), otherwise it is a conflict.
   */
  updateStatus(
    userId: string,
    id: string,
    status: TaskStatus,
    expectedStatus?: TaskStatus,
  ): Promise<StatusUpdateResult>;
  /** Applies the given fields and bumps `updatedAt`. Returns null when the task does not exist. */
  update(userId: string, id: string, patch: UpdateTaskInput): Promise<Task | null>;
  /** Removes the task. Returns false when it does not exist. */
  delete(userId: string, id: string): Promise<boolean>;
  /** The user's live (not archived) tasks ordered by position, then creation time. */
  list(userId: string): Promise<Task[]>;
  /** The user's archived tasks, most recently archived first. */
  listArchived(userId: string): Promise<Task[]>;
  /**
   * Archives every done task of the user that became done before `cutoff` and is not archived
   * yet, in one statement (all or nothing). Idempotent: a second run, or a concurrent one, finds
   * nothing left. Returns how many were archived.
   */
  archiveDoneBefore(userId: string, cutoff: Date): Promise<number>;
  /** Archives one done task by hand. Already archived is a no-op that returns it. */
  archive(userId: string, id: string): Promise<ArchiveResult>;
  /** Brings an archived task back as done (it keeps its completion date; the archive timer restarts). A task that is not archived is a conflict. */
  restore(userId: string, id: string): Promise<ArchiveResult>;
  /** The user's tasks and recent rollovers, for the metrics. */
  metricsData(userId: string, rolledOverSince: Date): Promise<MetricsData>;
  /** Sets or clears (null) the planned date. Returns the updated task, or null if the id is unknown. */
  setPlannedDate(userId: string, id: string, plannedDate: string | null): Promise<Task | null>;
  /** Sets the quadrant. Returns the updated task, or null if the id is unknown. */
  setQuadrant(userId: string, id: string, quadrant: Quadrant): Promise<Task | null>;
  /** Moves a live task to a space (already checked by the service). Null if the id is unknown. */
  setSpace(userId: string, id: string, spaceId: string): Promise<Task | null>;
  /** Sets the position. Returns the updated task, or null if the id is unknown. */
  setPosition(userId: string, id: string, position: number): Promise<Task | null>;
  /** Sets many positions atomically (all or none), used to rebalance. Unknown ids are ignored. */
  setPositions(userId: string, positions: Record<string, number>): Promise<void>;
  /**
   * Weekly rollover for one user, atomic. If the rollover for the week starting `weekStart` has not run yet,
   * records it, clears the planned date of every task of the user planned before `weekStart` that is not
   * done, and adds their count to the unseen notice. Returns how many tasks moved, or null when
   * that week (or a later one) already ran for that user. All or nothing: a failure leaves no trace.
   */
  rollover(userId: string, weekStart: string): Promise<number | null>;
  /** Tasks moved by rollovers that the user has not dismissed yet. */
  rolloverNotice(userId: string): Promise<number>;
  /** Clears the unseen notice. */
  dismissRolloverNotice(userId: string): Promise<void>;
  /** True when the database answers. Never throws. */
  ping(): Promise<boolean>;
}
