import type { AccessToken, TokenScope } from "@week/shared";
import { StoreUnavailableError } from "./task-store";
import type { NewAccessToken, TokenStore } from "./token-store";

type Row = AccessToken & { tokenHash: string; userId: string };

function strip({ tokenHash: _, userId: __, ...token }: Row): AccessToken {
  return token;
}

/** In-memory token store for tests. `setAvailable(false)` simulates the database being down. */
export class MemoryTokenStore implements TokenStore {
  private rows: Row[] = [];
  private available = true;

  setAvailable(available: boolean): void {
    this.available = available;
  }

  private assertAvailable(): void {
    if (!this.available) throw new StoreUnavailableError("memory store marked unavailable");
  }

  async create(userId: string, token: NewAccessToken): Promise<AccessToken> {
    this.assertAvailable();
    const row: Row = { ...token, userId, createdAt: new Date().toISOString(), revokedAt: null };
    this.rows.push(row);
    return strip(row);
  }

  async list(userId: string): Promise<AccessToken[]> {
    this.assertAvailable();
    return this.rows
      .filter((r) => r.userId === userId)
      .reverse()
      .map(strip);
  }

  async revoke(userId: string, id: string): Promise<boolean> {
    this.assertAvailable();
    const row = this.rows.find((r) => r.id === id && r.userId === userId);
    if (!row) return false;
    row.revokedAt ??= new Date().toISOString();
    return true;
  }

  async findActive(tokenHash: string): Promise<{ userId: string; scope: TokenScope } | null> {
    this.assertAvailable();
    const row = this.rows.find((r) => r.tokenHash === tokenHash && r.revokedAt === null);
    return row ? { userId: row.userId, scope: row.scope } : null;
  }
}
