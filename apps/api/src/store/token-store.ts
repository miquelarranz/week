import type { AccessToken, TokenScope } from "@week/shared";

/** `lastUsedAt` is written at most this often per token. */
export const TOUCH_INTERVAL_MS = 60_000;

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
  /** The token id, owner's user id and scope when a token with this hash exists, is not revoked and has an owner. */
  findActive(tokenHash: string): Promise<{ id: string; userId: string; scope: TokenScope } | null>;
  /** Records a use at `at`, but only when the last recorded use is null or over a minute older. */
  touch(id: string, at: Date): Promise<void>;
}
