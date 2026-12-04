import { z } from "zod";
import type { UserStore } from "./store/user-store";

const emailSchema = z.string().email();

/**
 * The Google accounts allowed to sign in: `ALLOWED_EMAILS` (comma separated) when it has any entry,
 * else `ALLOWED_EMAIL`. Trimmed, lower-cased, without duplicates. Throws a clear error when there
 * is none or one is not an address, so the API (and the release) refuse to start.
 */
export function resolveAllowedEmails(
  env: Record<string, string | undefined> = process.env,
): string[] {
  const fromList = (env.ALLOWED_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim())
    .filter((e) => e !== "");
  const raw = fromList.length > 0 ? fromList : [env.ALLOWED_EMAIL?.trim() ?? ""].filter(Boolean);
  if (raw.length === 0) {
    throw new Error("No owner email configured: set ALLOWED_EMAILS (first entry) or ALLOWED_EMAIL");
  }
  const emails = raw.map((e) => {
    const parsed = emailSchema.safeParse(e);
    if (!parsed.success) throw new Error(`Owner email is not a valid address: ${e}`);
    return parsed.data.toLowerCase();
  });
  return [...new Set(emails)];
}

/** The owner is the first allowed email. Lower-cased. */
export function resolveOwnerEmail(env: Record<string, string | undefined> = process.env): string {
  return resolveAllowedEmails(env)[0] as string;
}

/**
 * The owner's user id. The release command creates the user before the new version starts, so a
 * missing one means the release did not run: fail loudly instead of serving tasks to nobody.
 */
export async function loadOwnerId(store: UserStore, email: string): Promise<string> {
  const owner = await store.findByEmail(email);
  if (!owner) {
    throw new Error(
      `Owner ${email} has no user row: run the release command (src/migrate.ts) first`,
    );
  }
  return owner.id;
}

/** Display name for the owner until profiles exist: the part before the `@`. */
export const nameFromEmail = (email: string): string => email.split("@")[0] ?? email;
