import type { Context, MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import type { AuthScope, AuthService, CurrentUser } from "../services/auth";
import { error } from "./errors";

export const SESSION_COOKIE = "week_session";

/** Hono environment of every route behind `requireAuth`: the signed-in user is `c.get("user")`. */
export type AuthEnv = { Variables: { user: CurrentUser; scope: AuthScope } };

/** Routes reachable without a session or token. Everything else requires one. */
export const PUBLIC_PATHS = ["/status", "/health", "/auth/login", "/auth/callback", "/auth/logout"];

/** Short-lived signed cookie holding the `/authorize` URL to resume after the Google sign-in. */
export const OAUTH_RETURN_COOKIE = "week_oauth_return";

/** Short-lived signed cookie holding the web path (a deep link) to open after the Google sign-in. */
export const WEB_RETURN_COOKIE = "week_return";

/** The REST calls the MCP tools make; a connector token may make these and nothing else. */
const MCP_ROUTES: { method: string; path: RegExp }[] = [
  { method: "GET", path: /^\/me$/ },
  { method: "GET", path: /^\/tasks$/ },
  { method: "GET", path: /^\/spaces$/ },
  { method: "PUT", path: /^\/tasks\/[^/]+\/space$/ },
  { method: "GET", path: /^\/tasks\/archived$/ },
  { method: "POST", path: /^\/tasks\/[^/]+\/restore$/ },
  { method: "POST", path: /^\/tasks$/ },
  { method: "PUT", path: /^\/tasks\/[^/]+\/planned-date$/ },
  { method: "PATCH", path: /^\/tasks\/[^/]+\/status$/ },
  { method: "PATCH", path: /^\/tasks\/[^/]+$/ },
  { method: "DELETE", path: /^\/tasks\/[^/]+$/ },
  { method: "PUT", path: /^\/tasks\/[^/]+\/quadrant$/ },
  { method: "PUT", path: /^\/tasks\/[^/]+\/position$/ },
];
const mcpMayCall = (method: string, path: string) =>
  MCP_ROUTES.some((r) => r.method === method && r.path.test(path));

/** 401 unless the request has a valid session cookie or a live personal access token. */
export function requireAuth(auth: AuthService): MiddlewareHandler<AuthEnv> {
  return async (c: Context<AuthEnv>, next) => {
    if (PUBLIC_PATHS.includes(c.req.path)) return next();

    const header = c.req.header("authorization");
    if (header !== undefined) {
      const match = /^Bearer (\S+)$/i.exec(header);
      const verified = match?.[1] ? await auth.verifyToken(match[1]) : null;
      if (!verified) return c.json(error("unauthorized", "invalid or revoked token"), 401);
      // A capture token only adds tasks: POST /tasks and nothing else (ADR 0007).
      if (verified.scope === "capture" && !(c.req.method === "POST" && c.req.path === "/tasks")) {
        return c.json(error("forbidden", "this token can only create tasks"), 403);
      }
      // A connector token only makes the calls the MCP tools need (ADR 0008).
      if (verified.scope === "mcp" && !mcpMayCall(c.req.method, c.req.path)) {
        return c.json(error("forbidden", "this token cannot call this route"), 403);
      }
      c.set("user", verified.user);
      c.set("scope", verified.scope);
      return next();
    }
    const cookie = getCookie(c, SESSION_COOKIE);
    const user = cookie ? await auth.verifySession(cookie) : null;
    if (!user) return c.json(error("unauthorized", "sign in or provide a token"), 401);
    c.set("user", user);
    c.set("scope", "full");
    return next();
  };
}
