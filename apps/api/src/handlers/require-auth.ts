import type { Context, MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import type { AuthService } from "../services/auth";
import { error } from "./errors";

export const SESSION_COOKIE = "week_session";

/** Routes reachable without a session or token. Everything else requires one. */
export const PUBLIC_PATHS = ["/status", "/health", "/auth/login", "/auth/callback", "/auth/logout"];

export function sessionFromRequest(c: Context, auth: AuthService): { email: string } | null {
  const value = getCookie(c, SESSION_COOKIE);
  return value ? auth.verifySession(value) : null;
}

/** 401 unless the request has a valid session cookie or a live personal access token. */
export function requireAuth(auth: AuthService): MiddlewareHandler {
  return async (c, next) => {
    if (PUBLIC_PATHS.includes(c.req.path)) return next();

    const header = c.req.header("authorization");
    if (header !== undefined) {
      const match = /^Bearer (\S+)$/i.exec(header);
      if (match?.[1] && (await auth.verifyToken(match[1]))) return next();
      return c.json(error("unauthorized", "invalid or revoked token"), 401);
    }
    if (sessionFromRequest(c, auth)) return next();
    return c.json(error("unauthorized", "sign in or provide a token"), 401);
  };
}
