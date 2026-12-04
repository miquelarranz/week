import type { AccessToken } from "@week/shared";

export interface NewAccessToken {
  id: string;
  name: string;
  tokenHash: string;
}

export interface TokenStore {
  create(userId: string, token: NewAccessToken): Promise<AccessToken>;
  /** The user's tokens, newest first, revoked ones included. Every method is scoped to that user. */
  list(userId: string): Promise<AccessToken[]>;
  /** Marks the token revoked. Idempotent. Returns false when no such token exists. */
  revoke(userId: string, id: string): Promise<boolean>;
  /** True when a token with this hash exists and is not revoked. */
  isActive(tokenHash: string): Promise<boolean>;
}
