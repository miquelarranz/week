import { type CreateTaskInput, createTaskInputSchema, type Task } from "@week/shared";
import { v7 as uuidv7 } from "uuid";
import type { TaskStore } from "../store/task-store";

export interface TaskService {
  create(input: CreateTaskInput): Promise<Task>;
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
    list: () => store.list(),
    isHealthy: () => store.ping(),
  };
}
