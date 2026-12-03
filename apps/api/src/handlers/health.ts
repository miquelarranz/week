import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { healthSchema, statusSchema } from "@week/shared";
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

export const statusRoute = createRoute({
  method: "get",
  path: "/status",
  tags: ["health"],
  summary: "API status and pointer to /health",
  responses: {
    200: { description: "API is up", content: { "application/json": { schema: statusSchema } } },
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
  app.openapi(statusRoute, (c) => c.json({ name: "Week API", health: "/health" }, 200));
  return app;
}
