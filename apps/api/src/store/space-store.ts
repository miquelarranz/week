import type { CreateSpaceInput, Space, UpdateSpaceInput } from "@week/shared";

export type UpdateSpaceResult =
  | { kind: "updated"; space: Space }
  /** No such live space for this user. */
  | { kind: "not_found" }
  | { kind: "name_taken" };

export type ArchiveSpaceResult =
  | { kind: "archived"; space: Space }
  /** No such live space for this user. */
  | { kind: "not_found" }
  /** `moveTo` is not another live space of this user. */
  | { kind: "target_not_found" }
  /** The space has live tasks and no `moveTo` was given. */
  | { kind: "has_tasks"; count: number }
  /** It is the user's only live space. */
  | { kind: "last_space" };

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
  /** Edits a live space. Archived and other users' spaces are not found. */
  update(userId: string, id: string, patch: UpdateSpaceInput): Promise<UpdateSpaceResult>;
  /**
   * Archives a live space, atomically. With `moveTo` its live tasks move there first; without it
   * the space must have none. Clears the user's default when it was this space.
   */
  archive(userId: string, id: string, moveTo: string | null): Promise<ArchiveSpaceResult>;
  /** Where new tasks go: the chosen default if it is live, else the first live space, else null. */
  defaultSpaceId(userId: string): Promise<string | null>;
  /** Chooses the default space. False when `id` is not a live space of the user. */
  setDefault(userId: string, id: string): Promise<boolean>;
  /** Gives the user Personal and Work when they have no space yet. Idempotent. */
  seedDefaults(userId: string): Promise<void>;
}
