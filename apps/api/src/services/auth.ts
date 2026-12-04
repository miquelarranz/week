import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { AccessToken, CreatedAccessToken } from "@week/shared";
import { v7 as uuidv7 } from "uuid";
import type { TokenStore } from "../store/token-store";

export const TOKEN_PREFIX = "wk_";

export interface AuthOptions {
  /** The Google accounts allowed to sign in. */
  allowedEmails: readonly string[];
  sessionSecret: string;
  sessionTtlSeconds: number;
  /** Clock in milliseconds, injectable for tests. */
  now?: () => number;
}

export interface AuthService {
  isAllowedEmail(email: string): boolean;
  /** Signed, expiring session value for the cookie. */
  createSession(email: string): string;
  /** The session's email, or null when tampered, expired or for another account. */
  verifySession(value: string): { email: string } | null;
  createToken(name: string): Promise<CreatedAccessToken>;
  listTokens(): Promise<AccessToken[]>;
  /** False when no such token exists. Revoking twice is fine. */
  revokeToken(id: string): Promise<boolean>;
  /** True for a token that exists and is not revoked. */
  verifyToken(token: string): Promise<boolean>;
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Session and token rules. Knows nothing about HTTP or SQL. */
export function createAuthService(store: TokenStore, options: AuthOptions): AuthService {
  const now = options.now ?? Date.now;
  const normalize = (email: string) => email.trim().toLowerCase();
  const allowed = new Set(options.allowedEmails.map(normalize));
  const isAllowedEmail = (email: string) => allowed.has(normalize(email));
  const sign = (payload: string) =>
    createHmac("sha256", options.sessionSecret).update(payload).digest("base64url");

  return {
    isAllowedEmail,

    createSession(email) {
      const exp = Math.floor(now() / 1000) + options.sessionTtlSeconds;
      const payload = Buffer.from(JSON.stringify({ email, exp })).toString("base64url");
      return `${payload}.${sign(payload)}`;
    },

    verifySession(value) {
      const [payload, signature, ...rest] = value.split(".");
      if (!payload || !signature || rest.length > 0) return null;
      if (!safeEqual(signature, sign(payload))) return null;
      try {
        const data: unknown = JSON.parse(Buffer.from(payload, "base64url").toString());
        if (typeof data !== "object" || data === null) return null;
        const { email, exp } = data as { email?: unknown; exp?: unknown };
        if (typeof email !== "string" || typeof exp !== "number") return null;
        if (exp * 1000 <= now()) return null;
        // Re-checked on every request so changing ALLOWED_EMAIL signs the old account out.
        if (!isAllowedEmail(email)) return null;
        return { email };
      } catch {
        return null;
      }
    },

    async createToken(name) {
      const token = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
      const record = await store.create({ id: uuidv7(), name, tokenHash: hashToken(token) });
      return { ...record, token };
    },

    listTokens: () => store.list(),
    revokeToken: (id) => store.revoke(id),

    verifyToken(token) {
      if (!token.startsWith(TOKEN_PREFIX)) return Promise.resolve(false);
      return store.isActive(hashToken(token));
    },
  };
}
