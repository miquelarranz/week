import { z } from "zod";
import { accentProblem } from "./accent";

/** Live (not archived) spaces a user can have at once. Enforced by the API's space service. */
export const MAX_LIVE_SPACES = 8;
export const SPACE_NAME_MAX_LENGTH = 40;

/** Created for every user, in this order, on first sign-in (and by the migration for existing users). */
export const DEFAULT_SPACE_NAMES = ["Personal", "Work"] as const;

/** Accents of the default spaces: Personal violet, Work blue. Never the brand green. */
export const DEFAULT_SPACE_ACCENTS = { Personal: "#6c5ce7", Work: "#2b5bdc" } as const;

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

const spaceNameSchema = z
  .string()
  .trim()
  .min(1, "name must not be empty")
  .max(SPACE_NAME_MAX_LENGTH);
const spaceEmojiSchema = z.string().max(16);
/** `#rrggbb` with enough contrast on the light and the dark background (see `accentProblem`). */
export const accentSchema = z.string().superRefine((value, ctx) => {
  const problem = accentProblem(value);
  if (problem) ctx.addIssue({ code: "custom", message: problem });
});

export const createSpaceInputSchema = z.object({
  name: spaceNameSchema,
  emoji: spaceEmojiSchema.nullable().default(null),
  accent: accentSchema.nullable().default(null),
});
export type CreateSpaceInput = z.input<typeof createSpaceInputSchema>;

/** A partial edit. At least one field is required; `null` clears the emoji or the accent. */
export const updateSpaceInputSchema = z
  .object({
    name: spaceNameSchema.optional(),
    emoji: spaceEmojiSchema.nullable().optional(),
    accent: accentSchema.nullable().optional(),
    position: z.number().finite().min(0).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: "provide a name, emoji, accent or position to update",
  });
export type UpdateSpaceInput = z.input<typeof updateSpaceInputSchema>;

export const spaceListSchema = z.object({ spaces: z.array(spaceSchema) });

export const spaceIdParamSchema = z.object({ id: z.string().uuid("id must be a UUID") });

/** Query of `DELETE /spaces/{id}`: where the space's live tasks go before it is archived. */
export const archiveSpaceQuerySchema = z.object({ moveTo: z.string().uuid().optional() });

/** Body of `PUT /tasks/{id}/space`. */
export const setTaskSpaceInputSchema = z.object({ spaceId: z.string().uuid() });
export type SetTaskSpaceInput = z.infer<typeof setTaskSpaceInputSchema>;
