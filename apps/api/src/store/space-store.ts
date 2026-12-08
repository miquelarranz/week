import type { CreateSpaceInput, Space } from "@week/shared";

export type CreateSpaceResult =
  | { kind: "created"; space: Space }
  /** The user already has a space with this name (live or archived). */
  | { kind: "name_taken" };

/** Every method only sees and changes the spaces of the given user. */
export interface SpaceStore {
  /** The user's live (not archived) spaces by position. */
  list(userId: string): Promise<Space[]>;
  /** A space of the user (live or archived), or null; other users' spaces are never found. */
  findById(userId: string, id: string): Promise<Space | null>;
  /** Adds a space after the user's last one. Does not check the cap (the service does). */
  create(userId: string, id: string, input: CreateSpaceInput): Promise<CreateSpaceResult>;
  /** Gives the user Personal and Work when they have no space yet. Idempotent. */
  seedDefaults(userId: string): Promise<void>;
}
