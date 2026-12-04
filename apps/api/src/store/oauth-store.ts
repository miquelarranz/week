export interface OAuthClient {
  id: string;
  name: string;
  /** Exact redirect URIs the client registered. */
  redirectUris: string[];
}

export interface AuthCodeRecord {
  grantId: string;
  clientId: string;
  userId: string;
  redirectUri: string;
  codeChallenge: string;
  expiresAt: Date;
}

export interface TokenPairRecord {
  id: string;
  grantId: string;
  clientId: string;
  userId: string;
  accessHash: string;
  accessExpiresAt: Date;
  refreshHash: string;
  refreshExpiresAt: Date;
}

/** A user's approval of a client, as listed to that user. */
export interface Grant {
  id: string;
  clientName: string;
  /** When the current token pair of the grant was issued (sign-in or latest refresh). */
  issuedAt: string;
}

export type RefreshOutcome =
  | { status: "ok"; grantId: string; userId: string }
  /** The refresh token was already used: the grant is compromised and must be revoked. */
  | { status: "reused"; grantId: string }
  | { status: "invalid" };

/** Clients, authorization codes and tokens of the OAuth flow. Only hashes of secrets are stored. */
export interface OAuthStore {
  createClient(client: OAuthClient): Promise<void>;
  findClient(id: string): Promise<OAuthClient | null>;

  createCode(codeHash: string, code: AuthCodeRecord): Promise<void>;
  /**
   * Marks the code used, atomically. `replay` is true when it had been used before (the caller
   * must then revoke the grant). Null for an unknown code. Expiry is the caller's check.
   */
  consumeCode(codeHash: string): Promise<{ code: AuthCodeRecord; replay: boolean } | null>;

  createTokens(pair: TokenPairRecord): Promise<void>;
  /** The owner of a live (not revoked, not expired) access token. */
  findAccess(accessHash: string, now: Date): Promise<{ userId: string } | null>;
  /**
   * Atomically spends a live refresh token of this client. A token that was spent before comes
   * back as `reused`; anything else unusable (unknown, expired, revoked, other client) as `invalid`.
   */
  takeRefresh(refreshHash: string, clientId: string, now: Date): Promise<RefreshOutcome>;

  /** Revokes every token of the grant. Idempotent. */
  revokeGrant(grantId: string): Promise<void>;
  /** The user's live grants, newest first. Every method below is scoped to that user. */
  listGrants(userId: string, now: Date): Promise<Grant[]>;
  /** False when the user has no such grant. */
  revokeUserGrant(userId: string, grantId: string): Promise<boolean>;
}
