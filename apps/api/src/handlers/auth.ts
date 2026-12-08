import { randomBytes } from "node:crypto";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { errorSchema, safeReturnPath, sessionSchema } from "@week/shared";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { GoogleOAuth } from "../google";
import { type AuthService, safeEqual } from "../services/auth";
import { error, validationHook } from "./errors";
import {
  type AuthEnv,
  OAUTH_RETURN_COOKIE,
  SESSION_COOKIE,
  WEB_RETURN_COOKIE,
} from "./require-auth";

const STATE_COOKIE = "week_oauth_state";
const STATE_TTL_SECONDS = 600;

const errorContent = { "application/json": { schema: errorSchema } };

export const loginRoute = createRoute({
  method: "get",
  path: "/auth/login",
  tags: ["auth"],
  summary: "Start the Google sign-in",
  request: {
    query: z.object({
      return: z
        .string()
        .optional()
        .describe(
          "Same-origin relative path to open after signing in (for example `/tasks/abc`); anything else is ignored",
        ),
    }),
  },
  responses: { 302: { description: "Redirect to Google" } },
});

export const callbackRoute = createRoute({
  method: "get",
  path: "/auth/callback",
  tags: ["auth"],
  summary: "Google redirects here after sign-in",
  request: {
    query: z.object({
      code: z.string().optional(),
      state: z.string().optional(),
      error: z.string().optional(),
    }),
  },
  responses: {
    302: {
      description:
        "Redirect to the app: signed in (session cookie set), or `?signin=not_allowed` when the Google account is not on the allowlist",
    },
    400: { description: "Missing or mismatching state", content: errorContent },
    403: { description: "Google sign-in was not completed", content: errorContent },
    502: { description: "Google refused the code", content: errorContent },
  },
});

export const logoutRoute = createRoute({
  method: "post",
  path: "/auth/logout",
  tags: ["auth"],
  summary: "Clear the session cookie",
  responses: { 204: { description: "Signed out" } },
});

export const meRoute = createRoute({
  method: "get",
  path: "/auth/me",
  tags: ["auth"],
  summary: "The signed-in user (session cookie or token)",
  responses: {
    200: { description: "Session", content: { "application/json": { schema: sessionSchema } } },
    401: { description: "No valid session or token", content: errorContent },
  },
});

export interface AuthHandlerOptions {
  /** Whether the public URL is https: marks cookies Secure. */
  secureCookies: boolean;
  /** Where to send the browser after signing in. */
  afterLoginUrl: string;
  sessionTtlSeconds: number;
}

/** `path` on the origin of `afterLoginUrl` (configuration, never user input); just `path` when that is relative. */
function withOrigin(afterLoginUrl: string, path: string): string {
  try {
    return `${new URL(afterLoginUrl).origin}${path}`;
  } catch {
    return path;
  }
}

export function authHandlers(auth: AuthService, google: GoogleOAuth, options: AuthHandlerOptions) {
  const app = new OpenAPIHono<AuthEnv>({ defaultHook: validationHook });
  const cookie = {
    httpOnly: true,
    sameSite: "Lax",
    secure: options.secureCookies,
    path: "/",
  } as const;

  app.openapi(loginRoute, (c) => {
    const state = randomBytes(24).toString("base64url");
    setCookie(c, STATE_COOKIE, state, { ...cookie, maxAge: STATE_TTL_SECONDS });
    // Remember where a deep link wanted to go; only a safe relative path is ever stored.
    const target = safeReturnPath(c.req.valid("query").return);
    if (target) {
      setCookie(c, WEB_RETURN_COOKIE, auth.signBlob(target, STATE_TTL_SECONDS), {
        ...cookie,
        maxAge: STATE_TTL_SECONDS,
      });
    } else {
      deleteCookie(c, WEB_RETURN_COOKIE, { path: "/" });
    }
    return c.redirect(google.authorizationUrl(state), 302);
  });

  app.openapi(callbackRoute, async (c) => {
    const { code, state, error: oauthError } = c.req.valid("query");
    const expected = getCookie(c, STATE_COOKIE);
    deleteCookie(c, STATE_COOKIE, { path: "/" });
    // A connector sign-in (/authorize) left the page to resume; it is used at most once.
    const returnCookie = getCookie(c, OAUTH_RETURN_COOKIE);
    deleteCookie(c, OAUTH_RETURN_COOKIE, { path: "/" });
    const resumeAt = returnCookie ? auth.openBlob(returnCookie) : null;
    // A deep link to resume in the web app: signed, expiring, used once, and checked again here.
    const webCookie = getCookie(c, WEB_RETURN_COOKIE);
    deleteCookie(c, WEB_RETURN_COOKIE, { path: "/" });
    const webTarget = safeReturnPath(webCookie ? auth.openBlob(webCookie) : null);

    if (!expected || !state || !safeEqual(state, expected)) {
      return c.json(error("invalid_state", "sign-in state missing or does not match"), 400);
    }
    if (oauthError || !code) {
      return c.json(error("access_denied", "Google sign-in was not completed"), 403);
    }

    let profile: Awaited<ReturnType<GoogleOAuth["exchangeCode"]>>;
    try {
      profile = await google.exchangeCode(code);
    } catch (err) {
      console.error(err);
      return c.json(error("oauth_failed", "could not complete the Google sign-in"), 502);
    }
    const user = profile.emailVerified ? await auth.signIn(profile.email) : null;
    if (!user) {
      // A browser navigation: send it back to the app, which explains the refusal.
      const sep = options.afterLoginUrl.includes("?") ? "&" : "?";
      return c.redirect(`${options.afterLoginUrl}${sep}signin=not_allowed`, 302);
    }

    setCookie(c, SESSION_COOKIE, auth.createSession(user), {
      ...cookie,
      maxAge: options.sessionTtlSeconds,
    });
    if (resumeAt?.startsWith("/authorize?")) return c.redirect(resumeAt, 302);
    return c.redirect(
      webTarget ? withOrigin(options.afterLoginUrl, webTarget) : options.afterLoginUrl,
      302,
    );
  });

  app.openapi(logoutRoute, (c) => {
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
    return c.body(null, 204);
  });

  // Behind requireAuth, which puts the user on the context.
  app.openapi(meRoute, (c) => {
    const { id, email, name, timezone, theme } = c.get("user");
    return c.json({ id, email, name, timezone, theme }, 200);
  });

  return app;
}
