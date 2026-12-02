import type { AccessToken } from "@week/shared";

export interface NewAccessToken {
  id: string;
  name: string;
  tokenHash: string;
}

export interface TokenStore {
  create(token: NewAccessToken): Promise<AccessToken>;
  /** All tokens, newest first, revoked ones included. */
  list(): Promise<AccessToken[]>;
  /** Marks the token revoked. Idempotent. Returns false when no such token exists. */
  revoke(id: string): Promise<boolean>;
  /** True when a token with this hash exists and is not revoked. */
  isActive(tokenHash: string): Promise<boolean>;
}
