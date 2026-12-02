import type { AccessToken } from "@week/shared";
import { StoreUnavailableError } from "./task-store";
import type { NewAccessToken, TokenStore } from "./token-store";

type Row = AccessToken & { tokenHash: string };

function strip({ tokenHash: _, ...token }: Row): AccessToken {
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

  async create(token: NewAccessToken): Promise<AccessToken> {
    this.assertAvailable();
    const row: Row = { ...token, createdAt: new Date().toISOString(), revokedAt: null };
    this.rows.push(row);
    return strip(row);
  }

  async list(): Promise<AccessToken[]> {
    this.assertAvailable();
    return [...this.rows].reverse().map(strip);
  }

  async revoke(id: string): Promise<boolean> {
    this.assertAvailable();
    const row = this.rows.find((r) => r.id === id);
    if (!row) return false;
    row.revokedAt ??= new Date().toISOString();
    return true;
  }

  async isActive(tokenHash: string): Promise<boolean> {
    this.assertAvailable();
    return this.rows.some((r) => r.tokenHash === tokenHash && r.revokedAt === null);
  }
}
