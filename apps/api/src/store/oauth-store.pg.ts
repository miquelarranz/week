import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { oauthClients, oauthCodes, oauthTokens } from "../db/schema";
import type {
  AuthCodeRecord,
  Grant,
  OAuthClient,
  OAuthStore,
  RefreshOutcome,
  TokenPairRecord,
} from "./oauth-store";
import { StoreUnavailableError } from "./task-store";

async function guard<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (cause) {
    throw new StoreUnavailableError("database error", { cause });
  }
}

function parseUris(value: string): string[] {
  const parsed: unknown = JSON.parse(value);
  return Array.isArray(parsed) ? parsed.filter((u): u is string => typeof u === "string") : [];
}

const toCode = (row: typeof oauthCodes.$inferSelect): AuthCodeRecord => ({
  grantId: row.grantId,
  clientId: row.clientId,
  userId: row.userId,
  redirectUri: row.redirectUri,
  codeChallenge: row.codeChallenge,
  expiresAt: row.expiresAt,
});

export class PgOAuthStore implements OAuthStore {
  constructor(private readonly db: Db) {}

  createClient(client: OAuthClient): Promise<void> {
    return guard(async () => {
      await this.db.insert(oauthClients).values({
        id: client.id,
        name: client.name,
        redirectUris: JSON.stringify(client.redirectUris),
      });
    });
  }

  findClient(id: string): Promise<OAuthClient | null> {
    return guard(async () => {
      const [row] = await this.db.select().from(oauthClients).where(eq(oauthClients.id, id));
      return row ? { id: row.id, name: row.name, redirectUris: parseUris(row.redirectUris) } : null;
    });
  }

  createCode(codeHash: string, code: AuthCodeRecord): Promise<void> {
    return guard(async () => {
      await this.db.insert(oauthCodes).values({ codeHash, ...code });
    });
  }

  consumeCode(codeHash: string) {
    return guard(async () => {
      // One UPDATE decides who spends the code; a second caller sees no row and a replay.
      const [fresh] = await this.db
        .update(oauthCodes)
        .set({ consumedAt: sql`now()` })
        .where(and(eq(oauthCodes.codeHash, codeHash), isNull(oauthCodes.consumedAt)))
        .returning();
      if (fresh) return { code: toCode(fresh), replay: false };
      const [used] = await this.db
        .select()
        .from(oauthCodes)
        .where(eq(oauthCodes.codeHash, codeHash));
      return used ? { code: toCode(used), replay: true } : null;
    });
  }

  createTokens(pair: TokenPairRecord): Promise<void> {
    return guard(async () => {
      await this.db.insert(oauthTokens).values(pair);
    });
  }

  findAccess(accessHash: string, now: Date) {
    return guard(async () => {
      const [row] = await this.db
        .select({ userId: oauthTokens.userId })
        .from(oauthTokens)
        .where(
          and(
            eq(oauthTokens.accessHash, accessHash),
            isNull(oauthTokens.revokedAt),
            gt(oauthTokens.accessExpiresAt, now),
          ),
        );
      return row ?? null;
    });
  }

  takeRefresh(refreshHash: string, clientId: string, now: Date): Promise<RefreshOutcome> {
    return guard(async () => {
      const [taken] = await this.db
        .update(oauthTokens)
        .set({ refreshUsedAt: now })
        .where(
          and(
            eq(oauthTokens.refreshHash, refreshHash),
            eq(oauthTokens.clientId, clientId),
            isNull(oauthTokens.refreshUsedAt),
            isNull(oauthTokens.revokedAt),
            gt(oauthTokens.refreshExpiresAt, now),
          ),
        )
        .returning({ grantId: oauthTokens.grantId, userId: oauthTokens.userId });
      if (taken) return { status: "ok", ...taken };
      const [row] = await this.db
        .select({ grantId: oauthTokens.grantId, usedAt: oauthTokens.refreshUsedAt })
        .from(oauthTokens)
        .where(and(eq(oauthTokens.refreshHash, refreshHash), eq(oauthTokens.clientId, clientId)));
      return row?.usedAt ? { status: "reused", grantId: row.grantId } : { status: "invalid" };
    });
  }

  revokeGrant(grantId: string): Promise<void> {
    return guard(async () => {
      await this.db
        .update(oauthTokens)
        .set({ revokedAt: sql`coalesce(${oauthTokens.revokedAt}, now())` })
        .where(eq(oauthTokens.grantId, grantId));
    });
  }

  listGrants(userId: string, now: Date): Promise<Grant[]> {
    return guard(async () => {
      const rows = await this.db
        .select({
          id: oauthTokens.grantId,
          clientName: oauthClients.name,
          issuedAt: oauthTokens.createdAt,
        })
        .from(oauthTokens)
        .innerJoin(oauthClients, eq(oauthClients.id, oauthTokens.clientId))
        .where(
          and(
            eq(oauthTokens.userId, userId),
            isNull(oauthTokens.revokedAt),
            isNull(oauthTokens.refreshUsedAt),
            gt(oauthTokens.refreshExpiresAt, now),
          ),
        )
        .orderBy(desc(oauthTokens.createdAt));
      return rows.map((r) => ({ ...r, issuedAt: r.issuedAt.toISOString() }));
    });
  }

  revokeUserGrant(userId: string, grantId: string): Promise<boolean> {
    return guard(async () => {
      const rows = await this.db
        .update(oauthTokens)
        .set({ revokedAt: sql`coalesce(${oauthTokens.revokedAt}, now())` })
        .where(and(eq(oauthTokens.grantId, grantId), eq(oauthTokens.userId, userId)))
        .returning({ id: oauthTokens.id });
      return rows.length > 0;
    });
  }
}
