import type { Task } from "@week/shared";
import { type NewTask, StoreUnavailableError, type TaskStore } from "./task-store";

/** In-memory store for tests. `setAvailable(false)` simulates the database being down. */
export class MemoryTaskStore implements TaskStore {
  private tasks: Task[] = [];
  private available = true;

  setAvailable(available: boolean): void {
    this.available = available;
  }

  private assertAvailable(): void {
    if (!this.available) throw new StoreUnavailableError("memory store marked unavailable");
  }

  async create(task: NewTask): Promise<Task> {
    this.assertAvailable();
    const now = new Date().toISOString();
    const position = this.tasks.reduce((max, t) => Math.max(max, t.position), 0) + 1;
    const created: Task = { ...task, position, createdAt: now, updatedAt: now };
    this.tasks.push(created);
    return { ...created };
  }

  async list(): Promise<Task[]> {
    this.assertAvailable();
    return [...this.tasks]
      .sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt))
      .map((t) => ({ ...t }));
  }

  async ping(): Promise<boolean> {
    return this.available;
  }
}
