import { z } from "zod";

/** IANA zone names the app accepts: the runtime's list plus UTC. Sorted. */
export function supportedTimezones(): string[] {
  const zones = new Set<string>(Intl.supportedValuesOf("timeZone"));
  zones.add("UTC");
  return [...zones].sort();
}

const SUPPORTED = new Set(supportedTimezones());

function isTimezone(zone: string): boolean {
  if (SUPPORTED.has(zone)) return true;
  // Current names the runtime lists under an older alias (Asia/Kolkata for Asia/Calcutta):
  // `Area/City`-shaped, and the runtime resolves it to a listed zone. Offsets and empty fail.
  if (!/^[A-Z][A-Za-z]+\/[A-Z][A-Za-z_+\-0-9/]*$/.test(zone)) return false;
  try {
    return SUPPORTED.has(
      new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone,
    );
  } catch {
    return false;
  }
}

/** An IANA zone name the runtime knows; anything else (empty, unknown, an offset) fails. */
export const timezoneSchema = z.string().refine(isTimezone, {
  message: "not a supported IANA timezone, e.g. Europe/Madrid",
});

/** The colour themes an account can pick. `original` is the default. */
export const THEMES = ["original", "paper", "linen", "slate", "dune", "fjord", "bloom"] as const;
export const themeSchema = z.enum(THEMES);
export type Theme = z.infer<typeof themeSchema>;
export const DEFAULT_THEME: Theme = "original";

/** The signed-in user's settings, as returned by `GET /me`. */
export const settingsSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  timezone: timezoneSchema,
  theme: themeSchema,
  /** Where new tasks go: the chosen default space, else the first live one. Null with no live space. */
  defaultSpaceId: z.string().uuid().nullable(),
});
export type Settings = z.infer<typeof settingsSchema>;

/** Change the timezone, the theme and/or the default space (one of the caller's live spaces). */
export const updateSettingsInputSchema = z
  .object({
    timezone: timezoneSchema,
    theme: themeSchema,
    defaultSpaceId: z.string().uuid(),
  })
  .partial()
  .refine(
    (v) => v.timezone !== undefined || v.theme !== undefined || v.defaultSpaceId !== undefined,
    {
      message: "send at least one of timezone, theme, defaultSpaceId",
    },
  );
export type UpdateSettingsInput = z.infer<typeof updateSettingsInputSchema>;
