import {
  type CreateTaskInput,
  createTaskInputSchema,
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

export interface TaskService {
  /** Throws TaskNotFoundError for an unknown id, TaskConflictError when `expectedStatus` is stale. */
  setStatus(id: string, input: UpdateTaskStatusInput): Promise<Task>;
  create(input: CreateTaskInput): Promise<Task>;
  /** Edits the title and/or notes. Throws TaskNotFoundError for an unknown id. */
  update(id: string, input: UpdateTaskInput): Promise<Task>;
  list(): Promise<Task[]>;
  isHealthy(): Promise<boolean>;
}

/** Business rules for tasks. Knows nothing about HTTP or SQL. */
export function createTaskService(store: TaskStore): TaskService {
  return {
    create(input) {
      const { title, notes } = createTaskInputSchema.parse(input);
      // New tasks default to quadrant Do, no planned date (backlog), status To do.
      return store.create({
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
      const result = await store.updateStatus(id, status, expectedStatus);
      if (result.kind === "not_found") throw new TaskNotFoundError();
      if (result.kind === "conflict") throw new TaskConflictError(result.task);
      return result.task;
    },
    async update(id, input) {
      const task = await store.update(id, updateTaskInputSchema.parse(input));
      if (!task) throw new TaskNotFoundError();
      return task;
    },
    list: () => store.list(),
    isHealthy: () => store.ping(),
  };
}
