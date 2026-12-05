import { Hono } from "hono";
import { type OAuthEndpointOptions, oauthHandlers } from "./handlers/oauth";
import type { AuthService } from "./services/auth";
import type { OAuthService } from "./services/oauth";

/** First path segments served by `withOAuth`. Kept in step with `SERVER_PATH_SEGMENTS` (`@week/shared`), which `withWeb` uses. */
export const OAUTH_SEGMENTS = [".well-known", "register", "authorize", "token"];

interface ApiApp {
  fetch: (request: Request) => Response | Promise<Response>;
}

/**
 * Serves the OAuth endpoints MCP connectors need (`/.well-known/oauth-*`, `/register`,
 * `/authorize`, `/token`) in front of the API and hands every other request to `api`. They sit
 * outside `createApp` because they speak OAuth, not the REST API's error shape, and need no session.
 */
export function withOAuth(
  api: ApiApp,
  auth: AuthService,
  oauth: OAuthService,
  options: OAuthEndpointOptions,
): Hono {
  const app = new Hono();
  app.route("/", oauthHandlers(auth, oauth, options));
  app.all("*", (c) => api.fetch(c.req.raw));
  return app;
}
