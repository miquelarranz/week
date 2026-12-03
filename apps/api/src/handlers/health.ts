import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { healthSchema, rootSchema } from "@week/shared";
import type { TaskService } from "../services/tasks";
import { validationHook } from "./errors";

export const healthRoute = createRoute({
  method: "get",
  path: "/health",
  tags: ["health"],
  summary: "Liveness and database check",
  responses: {
    200: { description: "Healthy", content: { "application/json": { schema: healthSchema } } },
    503: {
      description: "Database unreachable",
      content: { "application/json": { schema: healthSchema } },
    },
  },
});

export const rootRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["health"],
  summary: "API status and pointer to /health",
  responses: {
    200: { description: "API is up", content: { "application/json": { schema: rootSchema } } },
  },
});

export function healthHandlers(service: TaskService) {
  const app = new OpenAPIHono({ defaultHook: validationHook });
  app.openapi(healthRoute, async (c) => {
    const database = await service.isHealthy();
    return database
      ? c.json({ status: "ok" as const, database }, 200)
      : c.json({ status: "degraded" as const, database }, 503);
  });
  app.openapi(rootRoute, (c) => c.json({ name: "Week API", health: "/health" }, 200));
  return app;
}
