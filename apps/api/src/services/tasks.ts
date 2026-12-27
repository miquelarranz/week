import { createHash } from "node:crypto";
import {
  DEFAULT_TIMEZONE,
  isPastDate,
  positionBetween,
  rebalancedPositions,
  todayIn,
  weeklyMetrics,
  weekStartOf,
} from "@week/core";
import {
  type CreateTaskInput,
  createTaskInputSchema,
  type Metrics,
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
import { SpaceNotFoundError, type SpaceService } from "./spaces";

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

/** The task is not in the state the action needs (archive needs done, restore needs archived). */
export class TaskStateError extends Error {
  constructor(
    readonly code: "task_not_done" | "task_not_archived",
    readonly current: Task,
  ) {
    super(code === "task_not_done" ? "only a done task can be archived" : "task is not archived");
    this.name = "TaskStateError";
  }
}

/** The `Idempotency-Key` was already used for a request with a different body. */
export class IdempotencyKeyReusedError extends Error {
  constructor() {
    super("this Idempotency-Key was already used with a different request body");
    this.name = "IdempotencyKeyReusedError";
  }
}

/** How long an `Idempotency-Key` is remembered. */
export const IDEMPOTENCY_RETENTION_DAYS = 7;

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
  setStatus(userId: string, id: string, input: UpdateTaskStatusInput): Promise<Task>;
  /** Throws SpaceNotFoundError when `input.spaceId` is not a live space of the user. */
  create(userId: string, input: CreateTaskInput): Promise<Task>;
  /**
   * Creates the task once per (user, key). A repeat with the same key and body returns the same
   * task with `replayed: true`; a different body throws IdempotencyKeyReusedError. Keys older than
   * IDEMPOTENCY_RETENTION_DAYS are forgotten (lazily, on the next call).
   */
  createIdempotent(
    userId: string,
    input: CreateTaskInput,
    key: string,
  ): Promise<{ task: Task; replayed: boolean }>;
  /** Edits the title and/or notes. Throws TaskNotFoundError for an unknown id. */
  update(userId: string, id: string, input: UpdateTaskInput): Promise<Task>;
  /** Deletes the task. Throws TaskNotFoundError for an unknown id (including a second delete). */
  delete(userId: string, id: string): Promise<void>;
  /** The user's live tasks, only those of one space when `spaceId` is given. */
  list(userId: string, spaceId?: string): Promise<Task[]>;
  /** Moves a task to a live space. Throws TaskNotFoundError or SpaceNotFoundError. */
  setSpace(userId: string, id: string, spaceId: string): Promise<Task>;
  /** Plans a task to a day (today or later), or clears the day with null. */
  setPlannedDate(
    userId: string,
    id: string,
    plannedDate: string | null,
    timeZone?: string,
  ): Promise<Task>;
  /** Moves a task to another quadrant. */
  setQuadrant(userId: string, id: string, quadrant: Quadrant): Promise<Task>;
  /**
   * Lazy weekly rollover: on the first call in a new week (in the user's `timeZone`, default
   * Europe/Madrid), tasks planned in earlier weeks that are not done lose their planned date.
   * Idempotent and safe to call on every request; costs nothing once the week has run in this
   * process.
   */
  rolloverIfNeeded(userId: string, timeZone?: string): Promise<void>;
  /**
   * Lazy archive: archives the user's tasks that have been done for more than the configured
   * number of days. Idempotent; runs at most once per day (user's timezone) per process.
   */
  archiveIfNeeded(userId: string, timeZone?: string): Promise<void>;
  /** The user's archived tasks, most recently archived first. */
  listArchived(userId: string): Promise<Task[]>;
  /** Archives a done task by hand. TaskNotFoundError, or TaskStateError `task_not_done`. */
  archive(userId: string, id: string): Promise<Task>;
  /** Restores an archived task as done. TaskNotFoundError, or TaskStateError `task_not_archived`. */
  restore(userId: string, id: string): Promise<Task>;
  /** How many tasks the rollover moved that the user has not dismissed yet. */
  rolloverNotice(userId: string): Promise<number>;
  dismissRolloverNotice(userId: string): Promise<void>;
  /** Places a task between two neighbours of its column, rebalancing when positions run out. */
  reorder(userId: string, id: string, input: ReorderTaskInput): Promise<Task>;
  /**
   * The Metrics page numbers, with days and weeks in `timeZone`; only the tasks of one space when
   * `spaceId` is given (a space that is not the user's has none).
   */
  metrics(userId: string, timeZone?: string, spaceId?: string): Promise<Metrics>;
  isHealthy(): Promise<boolean>;
}

/** A fixed user id for tests (see `createTestApp`). The server never uses it. */
export const DEFAULT_USER_ID = "00000000-0000-7000-8000-000000000001";

/**
 * Business rules for tasks. Every method takes the signed-in user's id first and only ever sees
 * that user's tasks. Knows nothing about HTTP or SQL. `clock` is injectable for tests.
 */
export const DEFAULT_ARCHIVE_AFTER_DAYS = 14;

export interface TaskServiceOptions {
  /**
   * Checks a chosen space and finds the default one. Without it every task goes to the store's
   * default space and `spaceId` is not checked (only for tests that do not care about spaces).
   */
  spaces?: SpaceService;
  /** A task done for more than this many days is archived (default 14). */
  archiveAfterDays?: number;
}

export function createTaskService(
  store: TaskStore,
  clock: () => Date = () => new Date(),
  { archiveAfterDays = DEFAULT_ARCHIVE_AFTER_DAYS, spaces }: TaskServiceOptions = {},
): TaskService {
  // Day (user's zone) the archive last ran, per user; set only after the store confirmed it.
  const archivedDays = new Map<string, string>();
  // Newest week known to be rolled over, per user. Only set after the store confirmed it, so a
  // failed attempt is retried on the next request.
  const rolledWeeks = new Map<string, string>();
  /** The space a new task goes to: the chosen one (checked), else the default. */
  const resolveSpace = async (userId: string, chosen: string | undefined) => {
    if (!spaces) return undefined;
    if (chosen === undefined) return (await spaces.defaultSpaceId(userId)) ?? undefined;
    if (!(await spaces.isLive(userId, chosen))) throw new SpaceNotFoundError();
    return chosen;
  };
  return {
    async rolloverIfNeeded(userId, timeZone) {
      const week = weekStartOf(todayIn(clock(), timeZone));
      if (week <= (rolledWeeks.get(userId) ?? "")) return;
      await store.rollover(userId, week);
      if (week > (rolledWeeks.get(userId) ?? "")) rolledWeeks.set(userId, week);
    },
    async archiveIfNeeded(userId, timeZone) {
      const day = todayIn(clock(), timeZone);
      if (archivedDays.get(userId) === day) return;
      await store.archiveDoneBefore(
        userId,
        new Date(clock().getTime() - archiveAfterDays * 24 * 60 * 60 * 1000),
      );
      archivedDays.set(userId, day);
    },
    listArchived: (userId) => store.listArchived(userId),
    async archive(userId, id) {
      const result = await store.archive(userId, id);
      if (result.kind === "not_found") throw new TaskNotFoundError();
      if (result.kind === "conflict") throw new TaskStateError("task_not_done", result.task);
      return result.task;
    },
    async restore(userId, id) {
      const result = await store.restore(userId, id);
      if (result.kind === "not_found") throw new TaskNotFoundError();
      if (result.kind === "conflict") throw new TaskStateError("task_not_archived", result.task);
      return result.task;
    },
    rolloverNotice: (userId) => store.rolloverNotice(userId),
    dismissRolloverNotice: (userId) => store.dismissRolloverNotice(userId),
    async createIdempotent(userId, input, key) {
      const { title, notes, spaceId, plannedDate } = createTaskInputSchema.parse(input);
      const space = await resolveSpace(userId, spaceId);
      const result = await store.createIdempotent(
        userId,
        {
          id: uuidv7(),
          title,
          notes,
          quadrant: "do",
          plannedDate: plannedDate ?? null,
          status: "todo",
          spaceId: space,
        },
        {
          key,
          hash: createHash("sha256")
            .update(
              JSON.stringify({
                title,
                notes,
                spaceId: spaceId ?? null,
                plannedDate: plannedDate ?? null,
              }),
            )
            .digest("hex"),
          now: clock(),
          expireBefore: new Date(clock().getTime() - IDEMPOTENCY_RETENTION_DAYS * 86_400_000),
        },
      );
      if (result.kind === "mismatch") throw new IdempotencyKeyReusedError();
      return { task: result.task, replayed: result.kind === "replayed" };
    },
    async create(userId, input) {
      const { title, notes, spaceId, plannedDate } = createTaskInputSchema.parse(input);
      // New tasks default to quadrant Do, no planned date (backlog), status To do.
      return store.create(userId, {
        id: uuidv7(),
        title,
        notes,
        quadrant: "do",
        plannedDate: plannedDate ?? null,
        status: "todo",
        spaceId: await resolveSpace(userId, spaceId),
      });
    },
    async setSpace(userId, id, spaceId) {
      if (spaces && !(await spaces.isLive(userId, spaceId))) throw new SpaceNotFoundError();
      const task = await store.setSpace(userId, id, spaceId);
      if (!task) throw new TaskNotFoundError();
      return task;
    },
    async setStatus(userId, id, input) {
      const { status, expectedStatus } = updateTaskStatusInputSchema.parse(input);
      const result = await store.updateStatus(userId, id, status, expectedStatus);
      if (result.kind === "not_found") throw new TaskNotFoundError();
      if (result.kind === "conflict") throw new TaskConflictError(result.task);
      return result.task;
    },
    async update(userId, id, input) {
      const task = await store.update(userId, id, updateTaskInputSchema.parse(input));
      if (!task) throw new TaskNotFoundError();
      return task;
    },
    async delete(userId, id) {
      if (!(await store.delete(userId, id))) throw new TaskNotFoundError();
    },
    async list(userId, spaceId) {
      const all = await store.list(userId);
      return spaceId === undefined ? all : all.filter((t) => t.spaceId === spaceId);
    },
    async setPlannedDate(userId, id, plannedDate, timeZone) {
      if (plannedDate !== null && isPastDate(plannedDate, todayIn(clock(), timeZone))) {
        throw new PlannedInPastError();
      }
      const task = await store.setPlannedDate(userId, id, plannedDate);
      if (!task) throw new TaskNotFoundError();
      return task;
    },
    async setQuadrant(userId, id, quadrant) {
      const task = await store.setQuadrant(userId, id, quadrant);
      if (!task) throw new TaskNotFoundError();
      return task;
    },
    async reorder(userId, id, { previousId, nextId }) {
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
    async metrics(userId, timeZone = DEFAULT_TIMEZONE, spaceId) {
      const now = clock();
      // The current week began less than 8 days ago in any timezone.
      const since = new Date(now.getTime() - 8 * 86_400_000);
      const { tasks, rolledOver } = await store.metricsData(userId, since);
      return weeklyMetrics({
        tasks: spaceId === undefined ? tasks : tasks.filter((t) => t.spaceId === spaceId),
        rolledOver,
        now,
        timeZone,
      });
    },
    isHealthy: () => store.ping(),
  };
}
