import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { AccessToken, CreatedAccessToken, Theme, TokenScope } from "@week/shared";
import { v7 as uuidv7 } from "uuid";
import { nameFromEmail } from "../owner";
import type { OAuthStore } from "../store/oauth-store";
import type { TokenStore } from "../store/token-store";
import type { User, UserSettingsPatch, UserStore } from "../store/user-store";

export const TOKEN_PREFIX = "wk_";
/** OAuth access and refresh tokens (MCP connectors). Both start with `wk_` so `/mcp` accepts them. */
export const OAUTH_ACCESS_PREFIX = "wk_oa_";
export const OAUTH_REFRESH_PREFIX = "wk_or_";

/** What a credential may do: a token scope, or `mcp` for OAuth connector tokens (ADR 0008). */
export type AuthScope = TokenScope | "mcp";

/** The signed-in user a request acts as. */
export interface CurrentUser {
  id: string;
  email: string;
  name: string;
  /** IANA zone the user's today and week are in. */
  timezone: string;
  theme: Theme;
}

const toCurrent = (u: User): CurrentUser => ({
  id: u.id,
  email: u.email,
  name: u.name,
  timezone: u.timezone,
  theme: u.theme,
});

export interface AuthOptions {
  /** Google accounts allowed to sign in, lower-cased. Checked again on every request. */
  allowedEmails: string[];
  sessionSecret: string;
  sessionTtlSeconds: number;
  /** Clock in milliseconds, injectable for tests. */
  now?: () => number;
}

export interface AuthService {
  isAllowedEmail(email: string): boolean;
  /** Finds or creates the user for an allowed email. Null (and no row created) when not allowed. */
  signIn(email: string): Promise<CurrentUser | null>;
  /** Signed, expiring session value for the cookie. */
  createSession(user: CurrentUser): string;
  /** The session's user, or null when tampered, expired, removed from the list or deleted. */
  verifySession(value: string): Promise<CurrentUser | null>;
  createToken(userId: string, name: string, scope?: TokenScope): Promise<CreatedAccessToken>;
  listTokens(userId: string): Promise<AccessToken[]>;
  /** False when the user has no such token. Revoking twice is fine. */
  revokeToken(userId: string, id: string): Promise<boolean>;
  /** The token's owner and scope, or null for an unknown or revoked token or an owner no longer allowed. */
  verifyToken(token: string): Promise<{ user: CurrentUser; scope: AuthScope } | null>;
  /** The user, only while their email is still on the allowlist. */
  userById(id: string): Promise<CurrentUser | null>;
  /** Signed, expiring value for a short-lived cookie or form field (not a session). */
  signBlob(data: string, ttlSeconds: number): string;
  /** The data of a value from `signBlob`, or null when tampered or expired. */
  openBlob(value: string): string | null;
  /** Changes the given settings (already validated). Null when the user no longer exists. */
  updateSettings(userId: string, settings: UserSettingsPatch): Promise<CurrentUser | null>;
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Session and token rules. Knows nothing about HTTP or SQL. */
export function createAuthService(
  tokens: TokenStore,
  users: UserStore,
  options: AuthOptions,
  oauth?: Pick<OAuthStore, "findAccess">,
): AuthService {
  const now = options.now ?? Date.now;
  const allowed = new Set(options.allowedEmails.map((e) => e.trim().toLowerCase()));
  const isAllowedEmail = (email: string) => allowed.has(email.trim().toLowerCase());
  const sign = (payload: string) =>
    createHmac("sha256", options.sessionSecret).update(payload).digest("base64url");

  /** The user row, only while their email is still on the list (so removal locks them out). */
  async function activeUser(id: string): Promise<CurrentUser | null> {
    const user = await users.findById(id);
    if (!user || !isAllowedEmail(user.email)) return null;
    return toCurrent(user);
  }

  return {
    isAllowedEmail,
    userById: activeUser,

    signBlob(data, ttlSeconds) {
      const payload = Buffer.from(
        JSON.stringify({ d: data, exp: Math.floor(now() / 1000) + ttlSeconds }),
      ).toString("base64url");
      // The prefix keeps a blob from ever verifying as a session signature, or the reverse.
      return `${payload}.${sign(`blob.${payload}`)}`;
    },

    openBlob(value) {
      const [payload, signature, ...rest] = value.split(".");
      if (!payload || !signature || rest.length > 0) return null;
      if (!safeEqual(signature, sign(`blob.${payload}`))) return null;
      try {
        const data = JSON.parse(Buffer.from(payload, "base64url").toString()) as {
          d?: unknown;
          exp?: unknown;
        };
        if (typeof data.d !== "string" || typeof data.exp !== "number") return null;
        return data.exp * 1000 > now() ? data.d : null;
      } catch {
        return null;
      }
    },

    async signIn(email) {
      if (!isAllowedEmail(email)) return null;
      const normalized = email.trim().toLowerCase();
      const user = await users.findOrCreate({
        id: uuidv7(),
        email: normalized,
        name: nameFromEmail(normalized),
      });
      return toCurrent(user);
    },

    createSession(user) {
      const exp = Math.floor(now() / 1000) + options.sessionTtlSeconds;
      const payload = Buffer.from(
        JSON.stringify({ uid: user.id, email: user.email, exp }),
      ).toString("base64url");
      return `${payload}.${sign(payload)}`;
    },

    async verifySession(value) {
      const [payload, signature, ...rest] = value.split(".");
      if (!payload || !signature || rest.length > 0) return null;
      if (!safeEqual(signature, sign(payload))) return null;
      let uid: string;
      try {
        const data: unknown = JSON.parse(Buffer.from(payload, "base64url").toString());
        if (typeof data !== "object" || data === null) return null;
        const fields = data as { uid?: unknown; exp?: unknown };
        if (typeof fields.uid !== "string" || typeof fields.exp !== "number") return null;
        if (fields.exp * 1000 <= now()) return null;
        uid = fields.uid;
      } catch {
        return null;
      }
      // Looked up on every request so changing the allowlist signs the user out at once.
      return activeUser(uid);
    },

    async createToken(userId, name, scope = "full") {
      const token = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
      const record = await tokens.create(userId, {
        id: uuidv7(),
        name,
        scope,
        tokenHash: hashToken(token),
      });
      return { ...record, token };
    },

    listTokens: (userId) => tokens.list(userId),
    revokeToken: (userId, id) => tokens.revoke(userId, id),

    async updateSettings(userId, settings) {
      const user = await users.updateSettings(userId, settings);
      return user ? toCurrent(user) : null;
    },

    async verifyToken(token) {
      if (!token.startsWith(TOKEN_PREFIX)) return null;
      if (token.startsWith(OAUTH_ACCESS_PREFIX)) {
        const found = oauth ? await oauth.findAccess(hashToken(token), new Date(now())) : null;
        const user = found ? await activeUser(found.userId) : null;
        return user ? { user, scope: "mcp" } : null;
      }
      const found = await tokens.findActive(hashToken(token));
      const user = found ? await activeUser(found.userId) : null;
      if (!found || !user) return null;
      // Last-used is a nicety: a failed write must not turn a valid token into a 401.
      await tokens.touch(found.id, new Date(now())).catch(() => {});
      return { user, scope: found.scope };
    },
  };
}
