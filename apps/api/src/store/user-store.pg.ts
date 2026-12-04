import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { users } from "../db/schema";
import { StoreUnavailableError } from "./task-store";
import type { User, UserStore } from "./user-store";

export class PgUserStore implements UserStore {
  constructor(private readonly db: Db) {}

  async findByEmail(email: string): Promise<User | null> {
    try {
      const [row] = await this.db
        .select()
        .from(users)
        .where(eq(users.email, email.trim().toLowerCase()));
      return row ? { ...row, createdAt: row.createdAt.toISOString() } : null;
    } catch (cause) {
      throw new StoreUnavailableError("database error", { cause });
    }
  }
}
