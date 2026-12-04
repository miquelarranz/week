import { isPastDate, positionBetween, rebalancedPositions, todayIn, weekStartOf } from "@week/core";
import {
  type CreateTaskInput,
  createTaskInputSchema,
  type Quadrant,
  type ReorderTaskInput,
  type Task,
  type UpdateTaskInput,
  type UpdateTaskStatusInput,
  updateTaskInputSchema,
  updateTaskStatusInputSchema,
} from "@week/shared";
import { v7 as uuidv7 } from "uuid";
import type { TaskStore } from "../store/task-store";

export class TaskNotFoundError extends Error {
  constructor() {
    super("task not found");
    this.name = "TaskNotFoundError";
  }
}

export class TaskConflictError extends Error {
  constructor(readonly current: Task) {
    super(`task is already ${current.status}`);
    this.name = "TaskConflictError";
  }
}

export class InvalidReorderError extends Error {
  constructor() {
    super("a task cannot be placed next to itself");
    this.name = "InvalidReorderError";
  }
}

/** The neighbours are gone or no longer in that order: someone else reordered or deleted. */
export class ReorderConflictError extends Error {
  constructor() {
    super("the column changed, reload and try again");
    this.name = "ReorderConflictError";
  }
}

export class PlannedInPastError extends Error {
  constructor() {
    super("a task cannot be planned to a day that has passed");
    this.name = "PlannedInPastError";
  }
}

export interface TaskService {
  /** Throws TaskNotFoundError for an unknown id, TaskConflictError when `expectedStatus` is stale. */
  setStatus(id: string, input: UpdateTaskStatusInput): Promise<Task>;
  create(input: CreateTaskInput): Promise<Task>;
  /** Edits the title and/or notes. Throws TaskNotFoundError for an unknown id. */
  update(id: string, input: UpdateTaskInput): Promise<Task>;
  /** Deletes the task. Throws TaskNotFoundError for an unknown id (including a second delete). */
  delete(id: string): Promise<void>;
  list(): Promise<Task[]>;
  /** Plans a task to a day (today or later), or clears the day with null. */
  setPlannedDate(id: string, plannedDate: string | null): Promise<Task>;
  /** Moves a task to another quadrant. */
  setQuadrant(id: string, quadrant: Quadrant): Promise<Task>;
  /**
   * Lazy weekly rollover: on the first call in a new Europe/Madrid week, tasks planned in
   * earlier weeks that are not done lose their planned date. Idempotent and safe to call on
   * every request; costs nothing once the week has run in this process.
   */
  rolloverIfNeeded(): Promise<void>;
  /** How many tasks the rollover moved that the user has not dismissed yet. */
  rolloverNotice(): Promise<number>;
  dismissRolloverNotice(): Promise<void>;
  /** Places a task between two neighbours of its column, rebalancing when positions run out. */
  reorder(id: string, input: ReorderTaskInput): Promise<Task>;
  isHealthy(): Promise<boolean>;
}

/**
 * The user every task belongs to when no user is given. Tests rely on it; the server always passes
 * the owner. Per-request users arrive with the authentication ticket (MIQ-63).
 */
export const DEFAULT_USER_ID = "00000000-0000-7000-8000-000000000001";

/** Business rules for tasks, for one user. Knows nothing about HTTP or SQL. `clock` is injectable for tests. */
export function createTaskService(
  store: TaskStore,
  clock: () => Date = () => new Date(),
  userId: string = DEFAULT_USER_ID,
): TaskService {
  // Newest week known to be rolled over. Only set after the store confirmed it, so a failed
  // attempt is retried on the next request.
  let rolledWeek = "";
  return {
    async rolloverIfNeeded() {
      const week = weekStartOf(todayIn(clock()));
      if (week <= rolledWeek) return;
      await store.rollover(week);
      if (week > rolledWeek) rolledWeek = week;
    },
    rolloverNotice: () => store.rolloverNotice(),
    dismissRolloverNotice: () => store.dismissRolloverNotice(),
    create(input) {
      const { title, notes } = createTaskInputSchema.parse(input);
      // New tasks default to quadrant Do, no planned date (backlog), status To do.
      return store.create(userId, {
        id: uuidv7(),
        title,
        notes,
        quadrant: "do",
        plannedDate: null,
        status: "todo",
      });
    },
    async setStatus(id, input) {
      const { status, expectedStatus } = updateTaskStatusInputSchema.parse(input);
      const result = await store.updateStatus(userId, id, status, expectedStatus);
      if (result.kind === "not_found") throw new TaskNotFoundError();
      if (result.kind === "conflict") throw new TaskConflictError(result.task);
      return result.task;
    },
    async update(id, input) {
      const task = await store.update(userId, id, updateTaskInputSchema.parse(input));
      if (!task) throw new TaskNotFoundError();
      return task;
    },
    async delete(id) {
      if (!(await store.delete(userId, id))) throw new TaskNotFoundError();
    },
    list: () => store.list(userId),
    async setPlannedDate(id, plannedDate) {
      if (plannedDate !== null && isPastDate(plannedDate, todayIn(clock()))) {
        throw new PlannedInPastError();
      }
      const task = await store.setPlannedDate(userId, id, plannedDate);
      if (!task) throw new TaskNotFoundError();
      return task;
    },
    async setQuadrant(id, quadrant) {
      const task = await store.setQuadrant(userId, id, quadrant);
      if (!task) throw new TaskNotFoundError();
      return task;
    },
    async reorder(id, { previousId, nextId }) {
      if (id === previousId || id === nextId) throw new InvalidReorderError();
      const resolve = (all: Task[]) => {
        const previous = previousId === null ? null : all.find((t) => t.id === previousId);
        const next = nextId === null ? null : all.find((t) => t.id === nextId);
        if (previous === undefined || next === undefined) throw new ReorderConflictError();
        if (previous && next && previous.position >= next.position) {
          throw new ReorderConflictError();
        }
        return { previous, next };
      };
      let all = await store.list(userId);
      if (!all.some((t) => t.id === id)) throw new TaskNotFoundError();
      let { previous, next } = resolve(all);
      let position = positionBetween(previous?.position ?? null, next?.position ?? null);
      if (position === null) {
        // No room between the neighbours: renumber everything 1..n, then try again.
        await store.setPositions(userId, rebalancedPositions(all.map((t) => t.id)));
        all = await store.list(userId);
        ({ previous, next } = resolve(all));
        position = positionBetween(previous?.position ?? null, next?.position ?? null);
        if (position === null) throw new ReorderConflictError();
      }
      const task = await store.setPosition(userId, id, position);
      if (!task) throw new TaskNotFoundError();
      return task;
    },
    isHealthy: () => store.ping(),
  };
}
