import { createHash, randomBytes } from "node:crypto";
import { v7 as uuidv7 } from "uuid";
import type { Grant, OAuthClient, OAuthStore } from "../store/oauth-store";
import {
  type AuthService,
  hashToken,
  OAUTH_ACCESS_PREFIX,
  OAUTH_REFRESH_PREFIX,
  safeEqual,
} from "./auth";

export const OAUTH_SCOPE = "mcp";
export const CODE_TTL_SECONDS = 60;
export const ACCESS_TTL_SECONDS = 60 * 60;
export const REFRESH_TTL_SECONDS = 60 * 60 * 24 * 30;
export const MAX_REDIRECT_URIS = 5;
export const CLIENT_NAME_MAX_LENGTH = 100;

/** An OAuth error as RFC 6749 section 5.2 names it; the handler turns it into the JSON response. */
export class OAuthError extends Error {
  constructor(
    readonly code:
      | "invalid_request"
      | "invalid_client"
      | "invalid_grant"
      | "unsupported_grant_type"
      | "invalid_client_metadata"
      | "invalid_redirect_uri",
    description: string,
    readonly status: 400 | 401 = 400,
  ) {
    super(description);
  }
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** A redirect URI a client may register: https, or http on a loopback host. No fragment. */
export function isAllowedRedirectUri(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.hash !== "" || url.username !== "" || url.password !== "") return false;
  if (url.protocol === "https:") return true;
  return url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname);
}

/** Exact match, except that a registered loopback URI matches on any port (RFC 8252 section 7.3). */
export function redirectUriMatches(registered: string[], candidate: string): boolean {
  if (registered.includes(candidate)) return true;
  let want: URL;
  try {
    want = new URL(candidate);
  } catch {
    return false;
  }
  if (want.protocol !== "http:" || !LOOPBACK_HOSTS.has(want.hostname)) return false;
  return registered.some((r) => {
    const have = new URL(r);
    return (
      have.protocol === "http:" &&
      have.hostname === want.hostname &&
      have.pathname === want.pathname &&
      have.search === want.search
    );
  });
}

const VERIFIER = /^[A-Za-z0-9\-._~]{43,128}$/;
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
export const isValidChallenge = (value: string) => CHALLENGE.test(value);

const challengeOf = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");

const secret = (prefix: string) => `${prefix}${randomBytes(32).toString("base64url")}`;

export interface AuthorizeParams {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  /** The `resource` parameter (RFC 8707), when sent. */
  resource?: string | undefined;
}

export type TokenResponse = {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
};

export interface OAuthService {
  /** Registers a public client (RFC 7591). Throws `OAuthError` for invalid metadata. */
  registerClient(input: { name?: string; redirectUris: string[] }): Promise<OAuthClient>;
  findClient(id: string): Promise<OAuthClient | null>;
  /** The client and the redirect URI the request names, or null when either is not registered. */
  checkClient(clientId: string, redirectUri: string): Promise<OAuthClient | null>;
  /** True when `resource` is absent or names this MCP server. */
  isOwnResource(resource: string | undefined): boolean;
  /** The authorization code for a user who approved the request. */
  issueCode(userId: string, params: AuthorizeParams): Promise<string>;
  /** Authorization-code grant. Throws `OAuthError`. */
  exchangeCode(input: {
    clientId: string;
    code: string;
    redirectUri: string;
    codeVerifier: string;
  }): Promise<TokenResponse>;
  /** Refresh-token grant with rotation. Throws `OAuthError`. */
  refresh(input: { clientId: string; refreshToken: string }): Promise<TokenResponse>;
  listGrants(userId: string): Promise<Grant[]>;
  /** False when the user has no such grant. */
  revokeGrant(userId: string, grantId: string): Promise<boolean>;
}

export interface OAuthOptions {
  /** The MCP server URL, the only valid `resource`. */
  resource: string;
  now?: () => number;
}

/** OAuth 2.1 authorization server rules (ADR 0008). Knows nothing about HTTP or SQL. */
export function createOAuthService(
  store: OAuthStore,
  auth: AuthService,
  options: OAuthOptions,
): OAuthService {
  const now = options.now ?? Date.now;
  const after = (seconds: number) => new Date(now() + seconds * 1000);

  async function issue(grantId: string, clientId: string, userId: string): Promise<TokenResponse> {
    const accessToken = secret(OAUTH_ACCESS_PREFIX);
    const refreshToken = secret(OAUTH_REFRESH_PREFIX);
    await store.createTokens({
      id: uuidv7(),
      grantId,
      clientId,
      userId,
      accessHash: hashToken(accessToken),
      accessExpiresAt: after(ACCESS_TTL_SECONDS),
      refreshHash: hashToken(refreshToken),
      refreshExpiresAt: after(REFRESH_TTL_SECONDS),
    });
    return {
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: ACCESS_TTL_SECONDS,
      refresh_token: refreshToken,
      scope: OAUTH_SCOPE,
    };
  }

  return {
    async registerClient({ name, redirectUris }) {
      if (redirectUris.length === 0 || redirectUris.length > MAX_REDIRECT_URIS) {
        throw new OAuthError(
          "invalid_redirect_uri",
          `redirect_uris must hold 1 to ${MAX_REDIRECT_URIS} entries`,
        );
      }
      if (!redirectUris.every(isAllowedRedirectUri)) {
        throw new OAuthError(
          "invalid_redirect_uri",
          "redirect_uris must be https, or http on localhost, without a fragment",
        );
      }
      const client: OAuthClient = {
        id: uuidv7(),
        name: name?.trim().slice(0, CLIENT_NAME_MAX_LENGTH) || "Unnamed client",
        redirectUris: [...new Set(redirectUris)],
      };
      await store.createClient(client);
      return client;
    },

    findClient: (id) => store.findClient(id),

    async checkClient(clientId, redirectUri) {
      const client = await store.findClient(clientId);
      return client && redirectUriMatches(client.redirectUris, redirectUri) ? client : null;
    },

    isOwnResource: (resource) =>
      resource === undefined || resource.replace(/\/+$/, "") === options.resource,

    async issueCode(userId, params) {
      const code = secret("");
      await store.createCode(hashToken(code), {
        grantId: uuidv7(),
        clientId: params.clientId,
        userId,
        redirectUri: params.redirectUri,
        codeChallenge: params.codeChallenge,
        expiresAt: after(CODE_TTL_SECONDS),
      });
      return code;
    },

    async exchangeCode({ clientId, code, redirectUri, codeVerifier }) {
      const spent = await store.consumeCode(hashToken(code));
      if (!spent) throw new OAuthError("invalid_grant", "unknown authorization code");
      if (spent.replay) {
        // A replayed code means it leaked: nothing issued from it may stay alive.
        await store.revokeGrant(spent.code.grantId);
        throw new OAuthError("invalid_grant", "authorization code already used");
      }
      const c = spent.code;
      if (c.expiresAt.getTime() <= now()) {
        throw new OAuthError("invalid_grant", "authorization code expired");
      }
      if (c.clientId !== clientId || c.redirectUri !== redirectUri) {
        throw new OAuthError("invalid_grant", "code was issued to a different client or redirect");
      }
      if (!VERIFIER.test(codeVerifier) || !safeEqual(challengeOf(codeVerifier), c.codeChallenge)) {
        throw new OAuthError("invalid_grant", "PKCE verification failed");
      }
      // The sign-in may have been revoked since the code was issued.
      if (!(await auth.userById(c.userId))) {
        throw new OAuthError("invalid_grant", "user is no longer allowed");
      }
      return issue(c.grantId, c.clientId, c.userId);
    },

    async refresh({ clientId, refreshToken }) {
      if (!refreshToken.startsWith(OAUTH_REFRESH_PREFIX)) {
        throw new OAuthError("invalid_grant", "invalid refresh token");
      }
      const taken = await store.takeRefresh(hashToken(refreshToken), clientId, new Date(now()));
      if (taken.status === "reused") {
        await store.revokeGrant(taken.grantId);
        throw new OAuthError("invalid_grant", "refresh token already used; grant revoked");
      }
      if (taken.status === "invalid") {
        throw new OAuthError("invalid_grant", "invalid, expired or revoked refresh token");
      }
      if (!(await auth.userById(taken.userId))) {
        await store.revokeGrant(taken.grantId);
        throw new OAuthError("invalid_grant", "user is no longer allowed");
      }
      return issue(taken.grantId, clientId, taken.userId);
    },

    listGrants: (userId) => store.listGrants(userId, new Date(now())),
    revokeGrant: (userId, grantId) => store.revokeUserGrant(userId, grantId),
  };
}
