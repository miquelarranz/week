import {
  type CreateSpaceInput,
  createSpaceInputSchema,
  MAX_LIVE_SPACES,
  type Space,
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

export interface SpaceService {
  list(userId: string): Promise<Space[]>;
  /** Throws `SpaceLimitError` at the cap and `SpaceNameTakenError` for a name already used. */
  create(userId: string, input: CreateSpaceInput): Promise<Space>;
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
  };
}
