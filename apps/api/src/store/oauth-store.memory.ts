import type {
  AuthCodeRecord,
  Grant,
  OAuthClient,
  OAuthStore,
  RefreshOutcome,
  TokenPairRecord,
} from "./oauth-store";
import { StoreUnavailableError } from "./task-store";

interface TokenRow extends TokenPairRecord {
  refreshUsed: boolean;
  revoked: boolean;
  createdAt: Date;
}

/** In-memory OAuth store for tests. `setAvailable(false)` simulates the database being down. */
export class MemoryOAuthStore implements OAuthStore {
  private clients = new Map<string, OAuthClient>();
  private codes = new Map<string, { code: AuthCodeRecord; used: boolean }>();
  private tokens: TokenRow[] = [];
  private available = true;

  setAvailable(available: boolean): void {
    this.available = available;
  }

  private assertAvailable(): void {
    if (!this.available) throw new StoreUnavailableError("memory store marked unavailable");
  }

  async createClient(client: OAuthClient): Promise<void> {
    this.assertAvailable();
    this.clients.set(client.id, { ...client, redirectUris: [...client.redirectUris] });
  }

  async findClient(id: string): Promise<OAuthClient | null> {
    this.assertAvailable();
    return this.clients.get(id) ?? null;
  }

  async createCode(codeHash: string, code: AuthCodeRecord): Promise<void> {
    this.assertAvailable();
    this.codes.set(codeHash, { code, used: false });
  }

  async consumeCode(codeHash: string) {
    this.assertAvailable();
    const entry = this.codes.get(codeHash);
    if (!entry) return null;
    const replay = entry.used;
    entry.used = true;
    return { code: entry.code, replay };
  }

  async createTokens(pair: TokenPairRecord): Promise<void> {
    this.assertAvailable();
    this.tokens.push({ ...pair, refreshUsed: false, revoked: false, createdAt: new Date() });
  }

  async findAccess(accessHash: string, now: Date) {
    this.assertAvailable();
    const row = this.tokens.find((t) => t.accessHash === accessHash);
    if (!row || row.revoked || row.accessExpiresAt <= now) return null;
    return { userId: row.userId };
  }

  async takeRefresh(refreshHash: string, clientId: string, now: Date): Promise<RefreshOutcome> {
    this.assertAvailable();
    const row = this.tokens.find((t) => t.refreshHash === refreshHash);
    if (!row || row.clientId !== clientId) return { status: "invalid" };
    if (row.refreshUsed) return { status: "reused", grantId: row.grantId };
    if (row.revoked || row.refreshExpiresAt <= now) return { status: "invalid" };
    row.refreshUsed = true;
    return { status: "ok", grantId: row.grantId, userId: row.userId };
  }

  async revokeGrant(grantId: string): Promise<void> {
    this.assertAvailable();
    for (const t of this.tokens) if (t.grantId === grantId) t.revoked = true;
  }

  async listGrants(userId: string, now: Date): Promise<Grant[]> {
    this.assertAvailable();
    return this.tokens
      .filter(
        (t) => t.userId === userId && !t.revoked && !t.refreshUsed && t.refreshExpiresAt > now,
      )
      .reverse()
      .map((t) => ({
        id: t.grantId,
        clientName: this.clients.get(t.clientId)?.name ?? "Unknown client",
        issuedAt: t.createdAt.toISOString(),
      }));
  }

  async revokeUserGrant(userId: string, grantId: string): Promise<boolean> {
    this.assertAvailable();
    const rows = this.tokens.filter((t) => t.grantId === grantId && t.userId === userId);
    if (rows.length === 0) return false;
    for (const t of rows) t.revoked = true;
    return true;
  }
}
