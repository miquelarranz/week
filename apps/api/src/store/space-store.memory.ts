import {
  type CreateSpaceInput,
  DEFAULT_SPACE_ACCENTS,
  DEFAULT_SPACE_NAMES,
  type Space,
  type UpdateSpaceInput,
} from "@week/shared";
import { v7 as uuidv7 } from "uuid";
import type {
  ArchiveSpaceResult,
  CreateSpaceResult,
  SpaceStore,
  UpdateSpaceResult,
} from "./space-store";
import { StoreUnavailableError } from "./task-store";
import type { MemoryTaskStore } from "./task-store.memory";

type Row = Space & { userId: string };

const strip = ({ userId: _, ...space }: Row): Space => space;

/** In-memory space store for tests. `setAvailable(false)` simulates the database being down. */
export class MemorySpaceStore implements SpaceStore {
  private rows: Row[] = [];
  private available = true;
  private defaults = new Map<string, string>();

  /** `tasks` is the memory task store whose tasks live in these spaces (for counts and moves). */
  constructor(private readonly tasks?: MemoryTaskStore) {}

  setAvailable(available: boolean): void {
    this.available = available;
  }

  private assertAvailable(): void {
    if (!this.available) throw new StoreUnavailableError("memory store marked unavailable");
  }

  private add(userId: string, id: string, input: CreateSpaceInput): Space {
    const position =
      this.rows
        .filter((r) => r.userId === userId)
        .reduce((max, r) => Math.max(max, r.position), 0) + 1;
    const row: Row = {
      id,
      userId,
      name: input.name,
      emoji: input.emoji ?? null,
      accent: input.accent ?? null,
      position,
      archivedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.rows.push(row);
    return strip(row);
  }

  async list(userId: string): Promise<Space[]> {
    this.assertAvailable();
    return this.rows
      .filter((r) => r.userId === userId && r.archivedAt === null)
      .sort((a, b) => a.position - b.position)
      .map(strip);
  }

  async findById(userId: string, id: string): Promise<Space | null> {
    this.assertAvailable();
    const row = this.rows.find((r) => r.userId === userId && r.id === id);
    return row ? strip(row) : null;
  }

  async create(userId: string, id: string, input: CreateSpaceInput): Promise<CreateSpaceResult> {
    this.assertAvailable();
    if (this.rows.some((r) => r.userId === userId && r.name === input.name)) {
      return { kind: "name_taken" };
    }
    return { kind: "created", space: this.add(userId, id, input) };
  }

  private liveRow(userId: string, id: string): Row | undefined {
    return this.rows.find((r) => r.userId === userId && r.id === id && r.archivedAt === null);
  }

  async update(userId: string, id: string, patch: UpdateSpaceInput): Promise<UpdateSpaceResult> {
    this.assertAvailable();
    const row = this.liveRow(userId, id);
    if (!row) return { kind: "not_found" };
    if (
      patch.name !== undefined &&
      this.rows.some((r) => r.userId === userId && r.id !== id && r.name === patch.name)
    ) {
      return { kind: "name_taken" };
    }
    if (patch.name !== undefined) row.name = patch.name;
    if (patch.emoji !== undefined) row.emoji = patch.emoji;
    if (patch.accent !== undefined) row.accent = patch.accent;
    if (patch.position !== undefined) row.position = patch.position;
    return { kind: "updated", space: strip(row) };
  }

  async archive(userId: string, id: string, moveTo: string | null): Promise<ArchiveSpaceResult> {
    this.assertAvailable();
    const row = this.liveRow(userId, id);
    if (!row) return { kind: "not_found" };
    const live = this.rows.filter((r) => r.userId === userId && r.archivedAt === null);
    if (live.length === 1) return { kind: "last_space" };
    if (moveTo === null) {
      const count = this.tasks?.countLiveInSpace(userId, id) ?? 0;
      if (count > 0) return { kind: "has_tasks", count };
    } else {
      if (moveTo === id || !this.liveRow(userId, moveTo)) return { kind: "target_not_found" };
      this.tasks?.moveLiveTasks(userId, id, moveTo);
    }
    row.archivedAt = new Date().toISOString();
    if (this.defaults.get(userId) === id) this.defaults.delete(userId);
    return { kind: "archived", space: strip(row) };
  }

  async defaultSpaceId(userId: string): Promise<string | null> {
    this.assertAvailable();
    const chosen = this.defaults.get(userId);
    if (chosen && this.liveRow(userId, chosen)) return chosen;
    return (await this.list(userId))[0]?.id ?? null;
  }

  async setDefault(userId: string, id: string): Promise<boolean> {
    this.assertAvailable();
    if (!this.liveRow(userId, id)) return false;
    this.defaults.set(userId, id);
    return true;
  }

  async seedDefaults(userId: string): Promise<void> {
    this.assertAvailable();
    if (this.rows.some((r) => r.userId === userId)) return;
    for (const name of DEFAULT_SPACE_NAMES) {
      this.add(userId, uuidv7(), { name, emoji: null, accent: DEFAULT_SPACE_ACCENTS[name] });
    }
  }
}
