import type { Quadrant, Task, TaskStatus, UpdateTaskInput } from "@week/shared";
import { v7 as uuidv7 } from "uuid";
import {
  type ArchiveResult,
  type IdempotencyKey,
  type IdempotentCreateResult,
  type MetricsData,
  type NewTask,
  type StatusUpdateResult,
  StoreUnavailableError,
  type TaskEvent,
  type TaskStore,
} from "./task-store";

type Row = Task & {
  userId: string;
  completedAt: string | null;
  restoredAt?: string;
  idem?: { key: string; hash: string; at: Date };
};

const strip = ({ userId: _, completedAt: __, restoredAt: ___, idem: ____, ...task }: Row): Task =>
  task;

interface HistoryEntry {
  userId: string;
  taskId: string;
  event: TaskEvent;
  plannedDate: string | null;
  occurredAt: string;
}

/** In-memory store for tests. `setAvailable(false)` simulates the database being down. */
export class MemoryTaskStore implements TaskStore {
  private tasks: Row[] = [];
  private history: HistoryEntry[] = [];
  private available = true;
  private spaceIds = new Map<string, string>();
  private rollovers = new Map<string, { week: string; pendingMoved: number }>();

  /** Test hook: pretend the task became done at `at` (the archive threshold counts from it). */
  setCompletedAt(id: string, at: Date): void {
    const task = this.tasks.find((t) => t.id === id);
    if (task) task.completedAt = at.toISOString();
  }

  /** Test hook: the user's history, oldest first. */
  historyOf(userId: string): Omit<HistoryEntry, "userId" | "occurredAt">[] {
    return this.history
      .filter((e) => e.userId === userId)
      .map(({ userId: _, occurredAt: __, ...entry }) => entry);
  }

  /** Test hook: when the task became done. */
  completedAtOf(id: string): string | null {
    return this.tasks.find((t) => t.id === id)?.completedAt ?? null;
  }

  private record(task: Row, event: TaskEvent, plannedDate = task.plannedDate): void {
    const occurredAt = new Date().toISOString();
    this.history.push({ userId: task.userId, taskId: task.id, event, plannedDate, occurredAt });
  }

  setAvailable(available: boolean): void {
    this.available = available;
  }

  /** A task of the user that is not archived. */
  private live(userId: string, id: string): Row | undefined {
    return this.tasks.find((t) => t.id === id && t.userId === userId && t.archivedAt === null);
  }

  private assertAvailable(): void {
    if (!this.available) throw new StoreUnavailableError("memory store marked unavailable");
  }

  /** One stand-in space per user: the memory store has no space table. */
  private spaceIdFor(userId: string): string {
    let id = this.spaceIds.get(userId);
    if (!id) {
      id = uuidv7();
      this.spaceIds.set(userId, id);
    }
    return id;
  }

  async create(userId: string, task: NewTask): Promise<Task> {
    this.assertAvailable();
    const now = new Date().toISOString();
    const position =
      this.tasks
        .filter((t) => t.userId === userId)
        .reduce((max, t) => Math.max(max, t.position), 0) + 1;
    const created = {
      ...task,
      userId,
      spaceId: task.spaceId ?? this.spaceIdFor(userId),
      position,
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
      completedAt: task.status === "done" ? now : null,
    };
    this.tasks.push(created);
    if (created.plannedDate) this.record(created, "planned");
    if (created.status === "done") this.record(created, "completed");
    return strip(created);
  }

  /** Test hook: pretend the task's idempotency key was stored at `at`. */
  setIdempotencyAt(id: string, at: Date): void {
    const task = this.tasks.find((t) => t.id === id);
    if (task?.idem) task.idem.at = at;
  }

  async createIdempotent(
    userId: string,
    task: NewTask,
    { key, hash, now, expireBefore }: IdempotencyKey,
  ): Promise<IdempotentCreateResult> {
    this.assertAvailable();
    for (const t of this.tasks) {
      if (t.userId === userId && t.idem && t.idem.at < expireBefore) t.idem = undefined;
    }
    const existing = this.tasks.find((t) => t.userId === userId && t.idem?.key === key);
    if (existing) {
      return existing.idem?.hash === hash
        ? { kind: "replayed", task: strip(existing) }
        : { kind: "mismatch" };
    }
    // `create` pushes the row synchronously; tag it before yielding so a simultaneous call sees it.
    const pending = this.create(userId, task);
    const row = this.tasks.find((t) => t.id === task.id);
    if (row) row.idem = { key, hash, at: now };
    return { kind: "created", task: await pending };
  }

  async updateStatus(
    userId: string,
    id: string,
    status: TaskStatus,
    expectedStatus?: TaskStatus,
  ): Promise<StatusUpdateResult> {
    this.assertAvailable();
    const task = this.live(userId, id);
    if (!task) return { kind: "not_found" };
    if (expectedStatus !== undefined && task.status !== expectedStatus) {
      return { kind: "conflict", task: strip(task) };
    }
    const wasDone = task.status === "done";
    task.status = status;
    if (status === "done") task.completedAt ??= new Date().toISOString();
    else {
      task.completedAt = null;
      task.restoredAt = undefined;
    }
    if (wasDone !== (status === "done")) this.record(task, wasDone ? "reopened" : "completed");
    task.updatedAt = new Date().toISOString();
    return { kind: "updated", task: strip(task) };
  }

  async update(userId: string, id: string, patch: UpdateTaskInput): Promise<Task | null> {
    this.assertAvailable();
    const index = this.tasks.findIndex(
      (t) => t.id === id && t.userId === userId && t.archivedAt === null,
    );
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
    const [removed] = this.tasks.splice(index, 1);
    if (removed) this.record(removed, "deleted");
    return true;
  }

  async list(userId: string): Promise<Task[]> {
    this.assertAvailable();
    return this.tasks
      .filter((t) => t.userId === userId && t.archivedAt === null)
      .sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt))
      .map(strip);
  }

  async listArchived(userId: string): Promise<Task[]> {
    this.assertAvailable();
    return this.tasks
      .filter((t) => t.userId === userId && t.archivedAt !== null)
      .sort(
        (a, b) =>
          (b.archivedAt ?? "").localeCompare(a.archivedAt ?? "") || a.id.localeCompare(b.id),
      )
      .map(strip);
  }

  async metricsData(userId: string, rolledOverSince: Date): Promise<MetricsData> {
    this.assertAvailable();
    const since = rolledOverSince.toISOString();
    return {
      tasks: this.tasks
        .filter((t) => t.userId === userId)
        .map((t) => ({ ...strip(t), completedAt: t.completedAt })),
      rolledOver: this.history
        .filter((e) => e.userId === userId && e.event === "rolled_over" && e.occurredAt >= since)
        .map((e) => ({ taskId: e.taskId, at: e.occurredAt })),
    };
  }

  async archiveDoneBefore(userId: string, cutoff: Date): Promise<number> {
    this.assertAvailable();
    const now = new Date().toISOString();
    let archived = 0;
    for (const task of this.tasks) {
      const since = task.restoredAt ?? task.completedAt;
      if (
        task.userId === userId &&
        task.status === "done" &&
        task.archivedAt === null &&
        since !== null &&
        since < cutoff.toISOString()
      ) {
        task.archivedAt = now;
        archived++;
      }
    }
    return archived;
  }

  async archive(userId: string, id: string): Promise<ArchiveResult> {
    this.assertAvailable();
    const task = this.tasks.find((t) => t.id === id && t.userId === userId);
    if (!task) return { kind: "not_found" };
    if (task.archivedAt !== null) return { kind: "updated", task: strip(task) };
    if (task.status !== "done") return { kind: "conflict", task: strip(task) };
    task.archivedAt = new Date().toISOString();
    return { kind: "updated", task: strip(task) };
  }

  async restore(userId: string, id: string): Promise<ArchiveResult> {
    this.assertAvailable();
    const task = this.tasks.find((t) => t.id === id && t.userId === userId);
    if (!task) return { kind: "not_found" };
    if (task.archivedAt === null) return { kind: "conflict", task: strip(task) };
    const now = new Date().toISOString();
    task.archivedAt = null;
    task.status = "done";
    task.completedAt ??= now;
    task.restoredAt = now;
    task.updatedAt = now;
    return { kind: "updated", task: strip(task) };
  }

  async setPlannedDate(
    userId: string,
    id: string,
    plannedDate: string | null,
  ): Promise<Task | null> {
    this.assertAvailable();
    const task = this.live(userId, id);
    if (!task) return null;
    const previous = task.plannedDate;
    task.plannedDate = plannedDate;
    if (previous !== plannedDate) {
      if (plannedDate === null) this.record(task, "unplanned", previous);
      else this.record(task, "planned");
    }
    task.updatedAt = new Date().toISOString();
    return strip(task);
  }

  async setQuadrant(userId: string, id: string, quadrant: Quadrant): Promise<Task | null> {
    this.assertAvailable();
    const task = this.live(userId, id);
    if (!task) return null;
    task.quadrant = quadrant;
    task.updatedAt = new Date().toISOString();
    return strip(task);
  }

  async setSpace(userId: string, id: string, spaceId: string): Promise<Task | null> {
    this.assertAvailable();
    const task = this.live(userId, id);
    if (!task) return null;
    task.spaceId = spaceId;
    task.updatedAt = new Date().toISOString();
    return strip(task);
  }

  /** How many live (not archived) tasks the user has in the space. */
  countLiveInSpace(userId: string, spaceId: string): number {
    return this.tasks.filter(
      (t) => t.userId === userId && t.spaceId === spaceId && t.archivedAt === null,
    ).length;
  }

  /** Moves the user's live tasks from one space to another. */
  moveLiveTasks(userId: string, from: string, to: string): void {
    for (const t of this.tasks) {
      if (t.userId === userId && t.spaceId === from && t.archivedAt === null) t.spaceId = to;
    }
  }

  async setPosition(userId: string, id: string, position: number): Promise<Task | null> {
    this.assertAvailable();
    const task = this.live(userId, id);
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

  async rollover(userId: string, weekStart: string): Promise<number | null> {
    this.assertAvailable();
    const state = this.rollovers.get(userId);
    if (state && state.week >= weekStart) return null;
    let moved = 0;
    for (const task of this.tasks) {
      if (
        task.userId === userId &&
        task.archivedAt === null &&
        task.plannedDate !== null &&
        task.plannedDate < weekStart &&
        task.status !== "done"
      ) {
        this.record(task, "rolled_over");
        task.plannedDate = null;
        task.updatedAt = new Date().toISOString();
        moved++;
      }
    }
    this.rollovers.set(userId, {
      week: weekStart,
      pendingMoved: (state?.pendingMoved ?? 0) + moved,
    });
    return moved;
  }

  async rolloverNotice(userId: string): Promise<number> {
    this.assertAvailable();
    return this.rollovers.get(userId)?.pendingMoved ?? 0;
  }

  async dismissRolloverNotice(userId: string): Promise<void> {
    this.assertAvailable();
    const state = this.rollovers.get(userId);
    if (state) state.pendingMoved = 0;
  }

  async ping(): Promise<boolean> {
    return this.available;
  }
}
