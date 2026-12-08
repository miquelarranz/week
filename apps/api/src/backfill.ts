import { eq, isNull, sql } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import type { Db } from "./db/client";
import { accessTokens, rolloverState, tasks, userRolloverState, users } from "./db/schema";
import { nameFromEmail } from "./owner";
import { seedDefaultSpaces } from "./store/space-seed";

export interface BackfillResult {
  ownerId: string;
  tasks: number;
  tokens: number;
}

/**
 * Step 2 of the ownership migration. Creates the owner user if missing and assigns every task and
 * token without an owner to them. One transaction, so a failure midway changes nothing, and
 * re-running it is a no-op (rows that already have an owner are never touched).
 */
export function backfillOwner(db: Db, ownerEmail: string): Promise<BackfillResult> {
  const email = ownerEmail.trim().toLowerCase();
  return db.transaction(async (tx) => {
    await tx
      .insert(users)
      .values({ id: uuidv7(), email, name: nameFromEmail(email) })
      .onConflictDoNothing({ target: users.email });
    const [owner] = await tx.select({ id: users.id }).from(users).where(eq(users.email, email));
    if (!owner) throw new Error("owner user missing after insert");
    const movedTasks = await tx
      .update(tasks)
      .set({ userId: owner.id })
      .where(isNull(tasks.userId))
      .returning({ id: tasks.id });
    const movedTokens = await tx
      .update(accessTokens)
      .set({ userId: owner.id })
      .where(isNull(accessTokens.userId))
      .returning({ id: accessTokens.id });
    // The rollover state used to be one global row; it belongs to the owner now. Copied once:
    // an existing per-user row is never overwritten, so re-running changes nothing.
    const [legacy] = await tx.select().from(rolloverState).where(eq(rolloverState.id, 1));
    if (legacy) {
      await tx
        .insert(userRolloverState)
        .values({
          userId: owner.id,
          weekStart: legacy.weekStart,
          pendingMoved: legacy.pendingMoved,
        })
        .onConflictDoNothing({ target: userRolloverState.userId });
    }
    // Spaces: the owner may be new (a database from before ownership), so give them Personal and
    // Work and put every task still without a space in its owner's Personal. Then, as the
    // migration could not while ownerless tasks existed, make `space_id` NOT NULL (a no-op if set).
    await seedDefaultSpaces(tx, owner.id);
    await tx.execute(sql`
      update tasks set space_id = s.id
      from spaces s
      where s.user_id = tasks.user_id and s.name = 'Personal' and tasks.space_id is null`);
    await tx.execute(sql`alter table tasks alter column space_id set not null`);
    return { ownerId: owner.id, tasks: movedTasks.length, tokens: movedTokens.length };
  });
}
