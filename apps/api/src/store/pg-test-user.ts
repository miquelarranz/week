import type { Db } from "../db/client";
import { users } from "../db/schema";

export const USER_ID = "01900000-0000-7000-8000-0000000000a1";
export const OTHER_USER_ID = "01900000-0000-7000-8000-0000000000a2";

/** Makes sure the two test users exist (tasks and tokens need an owner). */
export async function seedUsers(db: Db): Promise<void> {
  await db
    .insert(users)
    .values([
      { id: USER_ID, email: "user@example.com", name: "user" },
      { id: OTHER_USER_ID, email: "other@example.com", name: "other" },
    ])
    .onConflictDoNothing();
}
