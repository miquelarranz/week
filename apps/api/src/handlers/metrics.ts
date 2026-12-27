import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { errorSchema, metricsQuerySchema, metricsSchema } from "@week/shared";
import type { TaskService } from "../services/tasks";
import { validationHook } from "./errors";
import type { AuthEnv } from "./require-auth";

const errorContent = { "application/json": { schema: errorSchema } };

export const getMetricsRoute = createRoute({
  method: "get",
  path: "/metrics",
  tags: ["metrics"],
  summary: "Weekly numbers for the Metrics page, for all tasks or those of one space",
  request: { query: metricsQuerySchema },
  responses: {
    200: {
      description: "The caller's metrics",
      content: { "application/json": { schema: metricsSchema } },
    },
    400: { description: "Invalid space id", content: errorContent },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export function metricsHandlers(service: TaskService) {
  const app = new OpenAPIHono<AuthEnv>({ defaultHook: validationHook });
  app.openapi(getMetricsRoute, async (c) => {
    const { id, timezone } = c.get("user");
    return c.json(await service.metrics(id, timezone, c.req.valid("query").space), 200);
  });
  return app;
}
