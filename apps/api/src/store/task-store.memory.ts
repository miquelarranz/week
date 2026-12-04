import type { Quadrant, Task, TaskStatus, UpdateTaskInput } from "@week/shared";
import {
  type NewTask,
  type StatusUpdateResult,
  StoreUnavailableError,
  type TaskStore,
} from "./task-store";

const strip = ({ userId: _, ...task }: Task & { userId: string }): Task => task;

/** In-memory store for tests. `setAvailable(false)` simulates the database being down. */
export class MemoryTaskStore implements TaskStore {
  private tasks: Array<Task & { userId: string }> = [];
  private available = true;
  private rolledWeek: string | null = null;
  private pendingMoved = 0;

  setAvailable(available: boolean): void {
    this.available = available;
  }

  private assertAvailable(): void {
    if (!this.available) throw new StoreUnavailableError("memory store marked unavailable");
  }

  async create(userId: string, task: NewTask): Promise<Task> {
    this.assertAvailable();
    const now = new Date().toISOString();
    const position =
      this.tasks
        .filter((t) => t.userId === userId)
        .reduce((max, t) => Math.max(max, t.position), 0) + 1;
    const created = { ...task, userId, position, createdAt: now, updatedAt: now };
    this.tasks.push(created);
    return strip(created);
  }

  async updateStatus(
    userId: string,
    id: string,
    status: TaskStatus,
    expectedStatus?: TaskStatus,
  ): Promise<StatusUpdateResult> {
    this.assertAvailable();
    const task = this.tasks.find((t) => t.id === id && t.userId === userId);
    if (!task) return { kind: "not_found" };
    if (expectedStatus !== undefined && task.status !== expectedStatus) {
      return { kind: "conflict", task: strip(task) };
    }
    task.status = status;
    task.updatedAt = new Date().toISOString();
    return { kind: "updated", task: strip(task) };
  }

  async update(userId: string, id: string, patch: UpdateTaskInput): Promise<Task | null> {
    this.assertAvailable();
    const index = this.tasks.findIndex((t) => t.id === id && t.userId === userId);
    const current = this.tasks[index];
    if (!current) return null;
    const updated = { ...current, ...patch, updatedAt: new Date().toISOString() };
    this.tasks[index] = updated;
    return strip(updated);
  }

  async delete(userId: string, id: string): Promise<boolean> {
    this.assertAvailable();
    const index = this.tasks.findIndex((t) => t.id === id && t.userId === userId);
    if (index < 0) return false;
    this.tasks.splice(index, 1);
    return true;
  }

  async list(userId: string): Promise<Task[]> {
    this.assertAvailable();
    return this.tasks
      .filter((t) => t.userId === userId)
      .sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt))
      .map(strip);
  }

  async setPlannedDate(
    userId: string,
    id: string,
    plannedDate: string | null,
  ): Promise<Task | null> {
    this.assertAvailable();
    const task = this.tasks.find((t) => t.id === id && t.userId === userId);
    if (!task) return null;
    task.plannedDate = plannedDate;
    task.updatedAt = new Date().toISOString();
    return strip(task);
  }

  async setQuadrant(userId: string, id: string, quadrant: Quadrant): Promise<Task | null> {
    this.assertAvailable();
    const task = this.tasks.find((t) => t.id === id && t.userId === userId);
    if (!task) return null;
    task.quadrant = quadrant;
    task.updatedAt = new Date().toISOString();
    return strip(task);
  }

  async setPosition(userId: string, id: string, position: number): Promise<Task | null> {
    this.assertAvailable();
    const task = this.tasks.find((t) => t.id === id && t.userId === userId);
    if (!task) return null;
    task.position = position;
    task.updatedAt = new Date().toISOString();
    return strip(task);
  }

  async setPositions(userId: string, positions: Record<string, number>): Promise<void> {
    this.assertAvailable();
    for (const task of this.tasks.filter((t) => t.userId === userId)) {
      const position = positions[task.id];
      if (position !== undefined) task.position = position;
    }
  }

  async rollover(weekStart: string): Promise<number | null> {
    this.assertAvailable();
    if (this.rolledWeek !== null && this.rolledWeek >= weekStart) return null;
    this.rolledWeek = weekStart;
    let moved = 0;
    for (const task of this.tasks) {
      if (task.plannedDate !== null && task.plannedDate < weekStart && task.status !== "done") {
        task.plannedDate = null;
        task.updatedAt = new Date().toISOString();
        moved++;
      }
    }
    this.pendingMoved += moved;
    return moved;
  }

  async rolloverNotice(): Promise<number> {
    this.assertAvailable();
    return this.pendingMoved;
  }

  async dismissRolloverNotice(): Promise<void> {
    this.assertAvailable();
    this.pendingMoved = 0;
  }

  async ping(): Promise<boolean> {
    return this.available;
  }
}
