import type { AccessToken } from "@week/shared";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { accessTokens } from "../db/schema";
import { StoreUnavailableError } from "./task-store";
import type { NewAccessToken, TokenStore } from "./token-store";

type Row = typeof accessTokens.$inferSelect;

function toToken(row: Row): AccessToken {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.createdAt.toISOString(),
    revokedAt: row.revokedAt?.toISOString() ?? null,
  };
}

async function guard<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (cause) {
    throw new StoreUnavailableError("database error", { cause });
  }
}

export class PgTokenStore implements TokenStore {
  constructor(private readonly db: Db) {}

  create(token: NewAccessToken): Promise<AccessToken> {
    return guard(async () => {
      const [row] = await this.db.insert(accessTokens).values(token).returning();
      if (!row) throw new Error("insert returned no row");
      return toToken(row);
    });
  }

  list(): Promise<AccessToken[]> {
    return guard(async () => {
      const rows = await this.db.select().from(accessTokens).orderBy(desc(accessTokens.createdAt));
      return rows.map(toToken);
    });
  }

  revoke(id: string): Promise<boolean> {
    return guard(async () => {
      const rows = await this.db
        .update(accessTokens)
        .set({ revokedAt: sql`coalesce(${accessTokens.revokedAt}, now())` })
        .where(eq(accessTokens.id, id))
        .returning({ id: accessTokens.id });
      return rows.length > 0;
    });
  }

  isActive(tokenHash: string): Promise<boolean> {
    return guard(async () => {
      const rows = await this.db
        .select({ id: accessTokens.id })
        .from(accessTokens)
        .where(and(eq(accessTokens.tokenHash, tokenHash), isNull(accessTokens.revokedAt)))
        .limit(1);
      return rows.length > 0;
    });
  }
}
