import { DEFAULT_SPACE_ACCENTS } from "@week/shared";
import { sql } from "drizzle-orm";
import type { Db } from "../db/client";

/** A `Db` or a transaction of one. */
type Executor = Pick<Db, "execute">;

/**
 * Gives the user Personal (first) and Work, once: nothing happens when the user already has any
 * space (live or archived), so a renamed or archived default is never brought back. Safe for
 * simultaneous first sign-ins: `(user_id, name)` is unique and a conflict inserts nothing.
 */
export async function seedDefaultSpaces(db: Executor, userId: string): Promise<void> {
  await db.execute(sql`
    insert into spaces (id, user_id, name, accent, position)
    select gen_random_uuid(), ${userId}::uuid, v.name, v.accent, v.position
    from (values ('Personal', ${DEFAULT_SPACE_ACCENTS.Personal}, 1), ('Work', ${DEFAULT_SPACE_ACCENTS.Work}, 2)) as v(name, accent, position)
    where not exists (select 1 from spaces where user_id = ${userId}::uuid)
    on conflict do nothing`);
}
