import type { Db } from "../db/client";
import { spaces, users } from "../db/schema";

export const USER_ID = "01900000-0000-7000-8000-0000000000a1";
export const OTHER_USER_ID = "01900000-0000-7000-8000-0000000000a2";
/** Each test user's Personal space (their first, so the one new tasks go to). */
export const SPACE_ID = "01900000-0000-7000-8000-0000000000e1";
export const OTHER_SPACE_ID = "01900000-0000-7000-8000-0000000000e2";

/** Makes sure the two test users and their Personal spaces exist (tasks need an owner and a space). */
export async function seedUsers(db: Db): Promise<void> {
  await db
    .insert(users)
    .values([
      { id: USER_ID, email: "user@example.com", name: "user" },
      { id: OTHER_USER_ID, email: "other@example.com", name: "other" },
    ])
    .onConflictDoNothing();
  await db
    .insert(spaces)
    .values([
      { id: SPACE_ID, userId: USER_ID, name: "Personal", position: 1 },
      { id: OTHER_SPACE_ID, userId: OTHER_USER_ID, name: "Personal", position: 1 },
    ])
    .onConflictDoNothing();
}
