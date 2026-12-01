import { OpenAPIHono } from "@hono/zod-openapi";
import { bodyLimit } from "hono/body-limit";
import { error, validationHook } from "./handlers/errors";
import { healthHandlers } from "./handlers/health";
import { taskHandlers } from "./handlers/tasks";
import type { TaskService } from "./services/tasks";
import { StoreUnavailableError } from "./store/task-store";

/** Maximum request body, in bytes. Larger bodies get 413 before any parsing. */
export const MAX_BODY_BYTES = 64 * 1024;

export function createApp(service: TaskService) {
  const app = new OpenAPIHono({ defaultHook: validationHook });

  app.use(
    "*",
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) => c.json(error("payload_too_large", "request body too large"), 413),
    }),
  );

  app.route("/", healthHandlers(service));
  app.route("/", taskHandlers(service));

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
