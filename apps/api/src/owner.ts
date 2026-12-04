import { z } from "zod";
import type { UserStore } from "./store/user-store";

const emailSchema = z.string().email();

/**
 * The owner is the first of `ALLOWED_EMAILS` (comma separated), else `ALLOWED_EMAIL`.
 * Lower-cased. Throws a clear error when neither is set, so a release stops before it changes anything.
 */
export function resolveOwnerEmail(env: Record<string, string | undefined> = process.env): string {
  const fromList = env.ALLOWED_EMAILS?.split(",")
    .map((e) => e.trim())
    .find((e) => e !== "");
  const raw = fromList ?? env.ALLOWED_EMAIL?.trim();
  if (!raw) {
    throw new Error("No owner email configured: set ALLOWED_EMAILS (first entry) or ALLOWED_EMAIL");
  }
  const parsed = emailSchema.safeParse(raw);
  if (!parsed.success) throw new Error(`Owner email is not a valid address: ${raw}`);
  return parsed.data.toLowerCase();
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
