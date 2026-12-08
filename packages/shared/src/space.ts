import { z } from "zod";

/** Live (not archived) spaces a user can have at once. Enforced by the API's space service. */
export const MAX_LIVE_SPACES = 8;
export const SPACE_NAME_MAX_LENGTH = 40;

/** Created for every user, in this order, on first sign-in (and by the migration for existing users). */
export const DEFAULT_SPACE_NAMES = ["Personal", "Work"] as const;

export const spaceSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  emoji: z.string().nullable(),
  accent: z.string().nullable(),
  position: z.number(),
  archivedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});
export type Space = z.infer<typeof spaceSchema>;

export const createSpaceInputSchema = z.object({
  name: z.string().trim().min(1, "name must not be empty").max(SPACE_NAME_MAX_LENGTH),
  emoji: z.string().max(16).nullable().default(null),
  accent: z.string().max(32).nullable().default(null),
});
export type CreateSpaceInput = z.input<typeof createSpaceInputSchema>;
