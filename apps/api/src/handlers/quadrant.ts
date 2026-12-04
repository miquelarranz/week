import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { errorSchema, setQuadrantInputSchema, taskIdParamSchema, taskSchema } from "@week/shared";
import { TaskNotFoundError, type TaskService } from "../services/tasks";
import { error, validationHook } from "./errors";
import type { AuthEnv } from "./require-auth";

const errorContent = { "application/json": { schema: errorSchema } };

export const setQuadrantRoute = createRoute({
  method: "put",
  path: "/tasks/{id}/quadrant",
  tags: ["tasks"],
  summary: "Move a task to another Eisenhower quadrant",
  request: {
    params: taskIdParamSchema,
    body: {
      content: { "application/json": { schema: setQuadrantInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: "The updated task",
      content: { "application/json": { schema: taskSchema } },
    },
    400: { description: "Invalid id or quadrant", content: errorContent },
    404: { description: "Unknown task", content: errorContent },
    413: { description: "Request body too large", content: errorContent },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export function quadrantHandlers(service: TaskService) {
  const app = new OpenAPIHono<AuthEnv>({ defaultHook: validationHook });
  app.openapi(setQuadrantRoute, async (c) => {
    const { id } = c.req.valid("param");
    const { quadrant } = c.req.valid("json");
    try {
      return c.json(await service.setQuadrant(c.get("user").id, id, quadrant), 200);
    } catch (err) {
      if (err instanceof TaskNotFoundError)
        return c.json(error("task_not_found", err.message), 404);
      throw err;
    }
  });
  return app;
}
