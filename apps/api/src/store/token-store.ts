import type { AccessToken, TokenScope } from "@week/shared";

export interface NewAccessToken {
  id: string;
  name: string;
  tokenHash: string;
  scope: TokenScope;
}

export interface TokenStore {
  create(userId: string, token: NewAccessToken): Promise<AccessToken>;
  /** The user's tokens, newest first, revoked ones included. Every method is scoped to that user. */
  list(userId: string): Promise<AccessToken[]>;
  /** Marks the token revoked. Idempotent. Returns false when no such token exists. */
  revoke(userId: string, id: string): Promise<boolean>;
  /** The owner's user id and scope when a token with this hash exists, is not revoked and has an owner. */
  findActive(tokenHash: string): Promise<{ userId: string; scope: TokenScope } | null>;
}
