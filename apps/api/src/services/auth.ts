import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { AccessToken, CreatedAccessToken, TokenScope } from "@week/shared";
import { v7 as uuidv7 } from "uuid";
import { nameFromEmail } from "../owner";
import type { TokenStore } from "../store/token-store";
import type { User, UserStore } from "../store/user-store";

export const TOKEN_PREFIX = "wk_";

/** The signed-in user a request acts as. */
export interface CurrentUser {
  id: string;
  email: string;
  name: string;
  /** IANA zone the user's today and week are in. */
  timezone: string;
}

const toCurrent = (u: User): CurrentUser => ({
  id: u.id,
  email: u.email,
  name: u.name,
  timezone: u.timezone,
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
  verifyToken(token: string): Promise<{ user: CurrentUser; scope: TokenScope } | null>;
  /** Changes the user's timezone (already validated). Null when the user no longer exists. */
  setTimezone(userId: string, timezone: string): Promise<CurrentUser | null>;
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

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

    async setTimezone(userId, timezone) {
      const user = await users.setTimezone(userId, timezone);
      return user ? toCurrent(user) : null;
    },

    async verifyToken(token) {
      if (!token.startsWith(TOKEN_PREFIX)) return null;
      const found = await tokens.findActive(hashToken(token));
      const user = found ? await activeUser(found.userId) : null;
      return found && user ? { user, scope: found.scope } : null;
    },
  };
}
