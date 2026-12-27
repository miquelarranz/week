import { OpenAPIHono } from "@hono/zod-openapi";
import { bodyLimit } from "hono/body-limit";
import { createMiddleware } from "hono/factory";
import type { GoogleOAuth } from "./google";
import { archiveHandlers } from "./handlers/archive";
import { type AuthHandlerOptions, authHandlers } from "./handlers/auth";
import { error, validationHook } from "./handlers/errors";
import { healthHandlers } from "./handlers/health";
import { meHandlers } from "./handlers/me";
import { metricsHandlers } from "./handlers/metrics";
import { oauthGrantHandlers } from "./handlers/oauth-grants";
import { planHandlers } from "./handlers/plan";
import { quadrantHandlers } from "./handlers/quadrant";
import { reorderHandlers } from "./handlers/reorder";
import { type AuthEnv, requireAuth } from "./handlers/require-auth";
import { rolloverHandlers } from "./handlers/rollover";
import { spaceHandlers } from "./handlers/spaces";
import { taskHandlers } from "./handlers/tasks";
import { tokenHandlers } from "./handlers/tokens";
import { createRestRateLimits, type RestRateLimits } from "./rate-limit";
import type { AuthService } from "./services/auth";
import type { OAuthService } from "./services/oauth";
import type { SpaceService } from "./services/spaces";
import type { TaskService } from "./services/tasks";
import { StoreUnavailableError } from "./store/task-store";

/** Maximum request body, in bytes. Larger bodies get 413 before any parsing. */
export const MAX_BODY_BYTES = 64 * 1024;

export interface AuthDeps {
  auth: AuthService;
  google: GoogleOAuth;
  cookies: AuthHandlerOptions;
  oauth: OAuthService;
  spaces: SpaceService;
  /** REST rate limits (defaults when unset); `now` is for tests. */
  rateLimits?: { limits?: RestRateLimits; now?: () => number };
}

export function createApp(
  service: TaskService,
  { auth, google, cookies, oauth, spaces, rateLimits }: AuthDeps,
) {
  const app = new OpenAPIHono<AuthEnv>({ defaultHook: validationHook });

  app.use(
    "*",
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) => c.json(error("payload_too_large", "request body too large"), 413),
    }),
  );
  // Everything below needs a session or token, except the paths in PUBLIC_PATHS.
  const limits = createRestRateLimits(rateLimits?.limits, rateLimits?.now);
  // Per-IP limits (no credentials, `/auth/*`, token guessing) run before the credential check...
  app.use("*", limits.before);
  app.use("*", requireAuth(auth));
  // ...and the per-user limits right after it, once the caller is known.
  app.use("*", limits.afterAuth);

  // Lazy maintenance: the first task, notice or metrics request of a new week runs the rollover, and the
  // first of a day archives the tasks done for longer than the threshold.
  const rollover = createMiddleware<AuthEnv>(async (c, next) => {
    const { id, timezone } = c.get("user");
    await service.rolloverIfNeeded(id, timezone);
    await service.archiveIfNeeded(id, timezone);
    await next();
  });
  app.use("/tasks", rollover);
  app.use("/tasks/*", rollover);
  app.use("/rollover/*", rollover);
  app.use("/metrics", rollover);

  app.route("/", healthHandlers(service));
  app.route("/", authHandlers(auth, google, cookies));
  app.route("/", tokenHandlers(auth));
  app.route("/", oauthGrantHandlers(oauth));
  app.route("/", meHandlers(auth, spaces));
  // Before taskHandlers so `/tasks/archived` is never read as a task id.
  app.route("/", archiveHandlers(service));
  app.route("/", spaceHandlers(spaces));
  app.route("/", taskHandlers(service));
  app.route("/", planHandlers(service));
  app.route("/", quadrantHandlers(service));
  app.route("/", reorderHandlers(service));
  app.route("/", rolloverHandlers(service));
  app.route("/", metricsHandlers(service));

  app.doc("/openapi.json", {
    openapi: "3.0.3",
    info: { title: "Week API", version: "0.0.0" },
  });

  app.notFound((c) => c.json(error("not_found", "route not found"), 404));
  app.onError((err, c) => {
    if (err instanceof StoreUnavailableError) {
      return c.json(error("database_unavailable", "the database is unavailable"), 503);
    }
    // Malformed JSON bodies surface from Hono as HTTPException with a response.
    if ("getResponse" in err && typeof err.getResponse === "function") {
      return c.json(error("invalid_request", "malformed request body"), 400);
    }
    console.error(err);
    return c.json(error("internal_error", "unexpected error"), 500);
  });

  return app;
}
