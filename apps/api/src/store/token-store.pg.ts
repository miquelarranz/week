import type { AccessToken, TokenScope } from "@week/shared";
import { and, desc, eq, isNull, lt, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { accessTokens } from "../db/schema";
import { StoreUnavailableError } from "./task-store";
import { type NewAccessToken, TOUCH_INTERVAL_MS, type TokenStore } from "./token-store";

type Row = typeof accessTokens.$inferSelect;

const toScope = (value: string): TokenScope => (value === "capture" ? "capture" : "full");

function toToken(row: Row): AccessToken {
  return {
    id: row.id,
    name: row.name,
    scope: toScope(row.scope),
    createdAt: row.createdAt.toISOString(),
    revokedAt: row.revokedAt?.toISOString() ?? null,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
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

  create(userId: string, token: NewAccessToken): Promise<AccessToken> {
    return guard(async () => {
      const [row] = await this.db
        .insert(accessTokens)
        .values({ ...token, userId })
        .returning();
      if (!row) throw new Error("insert returned no row");
      return toToken(row);
    });
  }

  list(userId: string): Promise<AccessToken[]> {
    return guard(async () => {
      const rows = await this.db
        .select()
        .from(accessTokens)
        .where(eq(accessTokens.userId, userId))
        .orderBy(desc(accessTokens.createdAt));
      return rows.map(toToken);
    });
  }

  revoke(userId: string, id: string): Promise<boolean> {
    return guard(async () => {
      const rows = await this.db
        .update(accessTokens)
        .set({ revokedAt: sql`coalesce(${accessTokens.revokedAt}, now())` })
        .where(and(eq(accessTokens.id, id), eq(accessTokens.userId, userId)))
        .returning({ id: accessTokens.id });
      return rows.length > 0;
    });
  }

  touch(id: string, at: Date): Promise<void> {
    return guard(async () => {
      await this.db
        .update(accessTokens)
        .set({ lastUsedAt: at })
        .where(
          and(
            eq(accessTokens.id, id),
            or(
              isNull(accessTokens.lastUsedAt),
              lt(accessTokens.lastUsedAt, new Date(at.getTime() - TOUCH_INTERVAL_MS)),
            ),
          ),
        );
    });
  }

  findActive(tokenHash: string): Promise<{ id: string; userId: string; scope: TokenScope } | null> {
    return guard(async () => {
      const rows = await this.db
        .select({ id: accessTokens.id, userId: accessTokens.userId, scope: accessTokens.scope })
        .from(accessTokens)
        .where(and(eq(accessTokens.tokenHash, tokenHash), isNull(accessTokens.revokedAt)))
        .limit(1);
      const row = rows[0];
      return row?.userId ? { id: row.id, userId: row.userId, scope: toScope(row.scope) } : null;
    });
  }
}
