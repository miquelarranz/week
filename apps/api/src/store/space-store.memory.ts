import { type CreateSpaceInput, DEFAULT_SPACE_NAMES, type Space } from "@week/shared";
import { v7 as uuidv7 } from "uuid";
import type { CreateSpaceResult, SpaceStore } from "./space-store";
import { StoreUnavailableError } from "./task-store";

type Row = Space & { userId: string };

const strip = ({ userId: _, ...space }: Row): Space => space;

/** In-memory space store for tests. `setAvailable(false)` simulates the database being down. */
export class MemorySpaceStore implements SpaceStore {
  private rows: Row[] = [];
  private available = true;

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

  async seedDefaults(userId: string): Promise<void> {
    this.assertAvailable();
    if (this.rows.some((r) => r.userId === userId)) return;
    for (const name of DEFAULT_SPACE_NAMES) {
      this.add(userId, uuidv7(), { name, emoji: null, accent: null });
    }
  }
}
