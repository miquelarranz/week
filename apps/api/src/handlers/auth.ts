import { randomBytes } from "node:crypto";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { errorSchema, sessionSchema } from "@week/shared";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { GoogleOAuth } from "../google";
import { type AuthService, safeEqual } from "../services/auth";
import { error, validationHook } from "./errors";
import { SESSION_COOKIE, sessionFromRequest } from "./require-auth";

const STATE_COOKIE = "week_oauth_state";
const STATE_TTL_SECONDS = 600;

const errorContent = { "application/json": { schema: errorSchema } };

export const loginRoute = createRoute({
  method: "get",
  path: "/auth/login",
  tags: ["auth"],
  summary: "Start the Google sign-in",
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
    302: { description: "Signed in: session cookie set, redirect to the app" },
    400: { description: "Missing or mismatching state", content: errorContent },
    403: { description: "Google account not allowed", content: errorContent },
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
  summary: "The signed-in account (session cookie only)",
  responses: {
    200: { description: "Session", content: { "application/json": { schema: sessionSchema } } },
    401: { description: "No valid session", content: errorContent },
  },
});

export interface AuthHandlerOptions {
  /** Whether the public URL is https: marks cookies Secure. */
  secureCookies: boolean;
  /** Where to send the browser after signing in. */
  afterLoginUrl: string;
  sessionTtlSeconds: number;
}

export function authHandlers(auth: AuthService, google: GoogleOAuth, options: AuthHandlerOptions) {
  const app = new OpenAPIHono({ defaultHook: validationHook });
  const cookie = {
    httpOnly: true,
    sameSite: "Lax",
    secure: options.secureCookies,
    path: "/",
  } as const;

  app.openapi(loginRoute, (c) => {
    const state = randomBytes(24).toString("base64url");
    setCookie(c, STATE_COOKIE, state, { ...cookie, maxAge: STATE_TTL_SECONDS });
    return c.redirect(google.authorizationUrl(state), 302);
  });

  app.openapi(callbackRoute, async (c) => {
    const { code, state, error: oauthError } = c.req.valid("query");
    const expected = getCookie(c, STATE_COOKIE);
    deleteCookie(c, STATE_COOKIE, { path: "/" });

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
    if (!profile.emailVerified || !auth.isAllowedEmail(profile.email)) {
      return c.json(error("forbidden", "this Google account is not allowed"), 403);
    }

    setCookie(c, SESSION_COOKIE, auth.createSession(profile.email), {
      ...cookie,
      maxAge: options.sessionTtlSeconds,
    });
    return c.redirect(options.afterLoginUrl, 302);
  });

  app.openapi(logoutRoute, (c) => {
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
    return c.body(null, 204);
  });

  app.openapi(meRoute, (c) => {
    const session = sessionFromRequest(c, auth);
    if (!session) return c.json(error("unauthorized", "sign in required"), 401);
    return c.json({ email: session.email }, 200);
  });

  return app;
}
