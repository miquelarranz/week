import type { Context, MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import type { AuthService, CurrentUser } from "../services/auth";
import { error } from "./errors";

export const SESSION_COOKIE = "week_session";

/** Hono environment of every route behind `requireAuth`: the signed-in user is `c.get("user")`. */
export type AuthEnv = { Variables: { user: CurrentUser } };

/** Routes reachable without a session or token. Everything else requires one. */
export const PUBLIC_PATHS = ["/status", "/health", "/auth/login", "/auth/callback", "/auth/logout"];

/** 401 unless the request has a valid session cookie or a live personal access token. */
export function requireAuth(auth: AuthService): MiddlewareHandler<AuthEnv> {
  return async (c: Context<AuthEnv>, next) => {
    if (PUBLIC_PATHS.includes(c.req.path)) return next();

    const header = c.req.header("authorization");
    if (header !== undefined) {
      const match = /^Bearer (\S+)$/i.exec(header);
      const user = match?.[1] ? await auth.verifyToken(match[1]) : null;
      if (!user) return c.json(error("unauthorized", "invalid or revoked token"), 401);
      c.set("user", user);
      return next();
    }
    const cookie = getCookie(c, SESSION_COOKIE);
    const user = cookie ? await auth.verifySession(cookie) : null;
    if (!user) return c.json(error("unauthorized", "sign in or provide a token"), 401);
    c.set("user", user);
    return next();
  };
}
