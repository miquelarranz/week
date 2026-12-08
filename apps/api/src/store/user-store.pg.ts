import type { Theme } from "@week/shared";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { users } from "../db/schema";
import { seedDefaultSpaces } from "./space-seed";
import { StoreUnavailableError } from "./task-store";
import type { NewUser, User, UserSettingsPatch, UserStore } from "./user-store";

const toUser = (row: typeof users.$inferSelect): User => ({
  ...row,
  theme: row.theme as Theme,
  createdAt: row.createdAt.toISOString(),
});

async function guard<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (cause) {
    throw new StoreUnavailableError("database error", { cause });
  }
}

export class PgUserStore implements UserStore {
  constructor(private readonly db: Db) {}

  findByEmail(email: string): Promise<User | null> {
    return guard(async () => {
      const [row] = await this.db
        .select()
        .from(users)
        .where(eq(users.email, email.trim().toLowerCase()));
      return row ? toUser(row) : null;
    });
  }

  findById(id: string): Promise<User | null> {
    return guard(async () => {
      const [row] = await this.db.select().from(users).where(eq(users.id, id));
      return row ? toUser(row) : null;
    });
  }

  updateSettings(id: string, settings: UserSettingsPatch): Promise<User | null> {
    return guard(async () => {
      const [row] = await this.db
        .update(users)
        .set({ timezone: settings.timezone, theme: settings.theme })
        .where(eq(users.id, id))
        .returning();
      return row ? toUser(row) : null;
    });
  }

  findOrCreate(user: NewUser): Promise<User> {
    return guard(async () => {
      const email = user.email.trim().toLowerCase();
      return this.db.transaction(async (tx) => {
        await tx
          .insert(users)
          .values({ ...user, email })
          .onConflictDoNothing({ target: users.email });
        const [row] = await tx.select().from(users).where(eq(users.email, email));
        if (!row) throw new Error("user missing after insert");
        // Personal and Work for a new user; a no-op when they already have spaces.
        await seedDefaultSpaces(tx, row.id);
        return toUser(row);
      });
    });
  }
}
