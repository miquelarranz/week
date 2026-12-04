import { z } from "zod";
import { resolveAllowedEmails } from "./owner";

const configSchema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().positive().default(3000),
  /** Public URL of this API; the Google callback is `${BASE_URL}/auth/callback`. */
  BASE_URL: z.string().url().default("http://localhost:3000"),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  /** Allowed accounts (one, or comma-separated); used when `ALLOWED_EMAILS` is not set. */
  ALLOWED_EMAIL: z.string().optional(),
  /** Comma-separated Google accounts allowed to sign in (case-insensitive). */
  ALLOWED_EMAILS: z.string().optional(),
  /** Signs the session cookie. Generate with `openssl rand -base64 48`. */
  SESSION_SECRET: z.string().min(32, "must be at least 32 characters"),
  SESSION_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(60 * 60 * 24 * 30),
  /** Where the browser goes after signing in. */
  AFTER_LOGIN_URL: z.string().min(1).default("/"),
  /** Built web app to serve at `/` (unset: API only, as in dev). */
  WEB_DIST: z.string().min(1).optional(),
});

export type Config = z.infer<typeof configSchema> & { allowedEmails: string[] };

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = configSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid configuration: ${problems.join("; ")}`);
  }
  let allowedEmails: string[];
  try {
    allowedEmails = resolveAllowedEmails(env);
  } catch (err) {
    throw new Error(
      `Invalid configuration: ALLOWED_EMAILS/ALLOWED_EMAIL: ${(err as Error).message}`,
    );
  }
  return { ...parsed.data, allowedEmails };
}
