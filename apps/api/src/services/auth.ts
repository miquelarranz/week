import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { AccessToken, CreatedAccessToken } from "@week/shared";
import { v7 as uuidv7 } from "uuid";
import type { TokenStore } from "../store/token-store";

export const TOKEN_PREFIX = "wk_";

export interface AuthOptions {
  /** The one Google account allowed to sign in. */
  allowedEmail: string;
  sessionSecret: string;
  sessionTtlSeconds: number;
  /** The user new tokens belong to (the owner until per-request users arrive, MIQ-63). */
  userId: string;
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
  const allowed = options.allowedEmail.trim().toLowerCase();
  const sign = (payload: string) =>
    createHmac("sha256", options.sessionSecret).update(payload).digest("base64url");

  return {
    isAllowedEmail: (email) => email.trim().toLowerCase() === allowed,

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
        if (email.trim().toLowerCase() !== allowed) return null;
        return { email };
      } catch {
        return null;
      }
    },

    async createToken(name) {
      const token = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
      const record = await store.create(options.userId, {
        id: uuidv7(),
        name,
        tokenHash: hashToken(token),
      });
      return { ...record, token };
    },

    listTokens: () => store.list(options.userId),
    revokeToken: (id) => store.revoke(options.userId, id),

    verifyToken(token) {
      if (!token.startsWith(TOKEN_PREFIX)) return Promise.resolve(false);
      return store.isActive(hashToken(token));
    },
  };
}
