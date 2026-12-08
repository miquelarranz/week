import {
  type CreateSpaceInput,
  createSpaceInputSchema,
  MAX_LIVE_SPACES,
  type Space,
  type UpdateSpaceInput,
  updateSpaceInputSchema,
} from "@week/shared";
import { v7 as uuidv7 } from "uuid";
import type { SpaceStore } from "../store/space-store";

/** The user already has a space with this name. */
export class SpaceNameTakenError extends Error {
  constructor(name: string) {
    super(`a space named "${name}" already exists`);
    this.name = "SpaceNameTakenError";
  }
}

/** The user already has `MAX_LIVE_SPACES` live spaces. */
export class SpaceLimitError extends Error {
  constructor() {
    super(`at most ${MAX_LIVE_SPACES} spaces`);
    this.name = "SpaceLimitError";
  }
}

/** No live space with this id for this user (unknown, archived or someone else's). */
export class SpaceNotFoundError extends Error {
  constructor() {
    super("space not found");
    this.name = "SpaceNotFoundError";
  }
}

/** The `moveTo` space of an archive is not another live space of the user. */
export class MoveTargetNotFoundError extends Error {
  constructor() {
    super("the space to move tasks to was not found");
    this.name = "MoveTargetNotFoundError";
  }
}

/** The space still has live tasks and no `moveTo` was given. */
export class SpaceNotEmptyError extends Error {
  constructor(readonly count: number) {
    super(`the space has ${count} live task(s); pass moveTo to move them`);
    this.name = "SpaceNotEmptyError";
  }
}

/** A user always keeps at least one live space. */
export class LastSpaceError extends Error {
  constructor() {
    super("the last space cannot be archived");
    this.name = "LastSpaceError";
  }
}

export interface SpaceService {
  list(userId: string): Promise<Space[]>;
  /** Throws `SpaceLimitError` at the cap and `SpaceNameTakenError` for a name already used. */
  create(userId: string, input: CreateSpaceInput): Promise<Space>;
  /** Throws `SpaceNotFoundError` and `SpaceNameTakenError`. */
  update(userId: string, id: string, input: UpdateSpaceInput): Promise<Space>;
  /**
   * Archives the space, moving its live tasks to `moveTo` when given. Throws `SpaceNotFoundError`,
   * `MoveTargetNotFoundError`, `SpaceNotEmptyError` (live tasks, no `moveTo`) or `LastSpaceError`.
   */
  archive(userId: string, id: string, moveTo?: string): Promise<Space>;
  /** The id new tasks go to (chosen default, else first live space); null with no live space. */
  defaultSpaceId(userId: string): Promise<string | null>;
  /** Chooses the default space. Throws `SpaceNotFoundError` unless it is a live space of the user. */
  setDefault(userId: string, id: string): Promise<void>;
  /** True when the id is a live space of the user. */
  isLive(userId: string, id: string): Promise<boolean>;
}

export function createSpaceService(store: SpaceStore): SpaceService {
  return {
    list: (userId) => store.list(userId),

    async create(userId, input) {
      const parsed = createSpaceInputSchema.parse(input);
      if ((await store.list(userId)).length >= MAX_LIVE_SPACES) throw new SpaceLimitError();
      const result = await store.create(userId, uuidv7(), parsed);
      if (result.kind === "name_taken") throw new SpaceNameTakenError(parsed.name);
      return result.space;
    },

    async update(userId, id, input) {
      const parsed = updateSpaceInputSchema.parse(input);
      const result = await store.update(userId, id, parsed);
      if (result.kind === "not_found") throw new SpaceNotFoundError();
      if (result.kind === "name_taken") throw new SpaceNameTakenError(parsed.name ?? "");
      return result.space;
    },

    async archive(userId, id, moveTo) {
      const result = await store.archive(userId, id, moveTo ?? null);
      if (result.kind === "not_found") throw new SpaceNotFoundError();
      if (result.kind === "target_not_found") throw new MoveTargetNotFoundError();
      if (result.kind === "has_tasks") throw new SpaceNotEmptyError(result.count);
      if (result.kind === "last_space") throw new LastSpaceError();
      return result.space;
    },

    defaultSpaceId: (userId) => store.defaultSpaceId(userId),

    async setDefault(userId, id) {
      if (!(await store.setDefault(userId, id))) throw new SpaceNotFoundError();
    },

    async isLive(userId, id) {
      const space = await store.findById(userId, id);
      return space !== null && space.archivedAt === null;
    },
  };
}
