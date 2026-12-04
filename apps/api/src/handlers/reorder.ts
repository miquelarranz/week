import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { errorSchema, reorderTaskInputSchema, taskIdParamSchema, taskSchema } from "@week/shared";
import {
  InvalidReorderError,
  ReorderConflictError,
  TaskNotFoundError,
  type TaskService,
} from "../services/tasks";
import { error, validationHook } from "./errors";
import type { AuthEnv } from "./require-auth";

const errorContent = { "application/json": { schema: errorSchema } };

export const reorderRoute = createRoute({
  method: "put",
  path: "/tasks/{id}/position",
  tags: ["tasks"],
  summary: "Place a task between two neighbours of its column",
  request: {
    params: taskIdParamSchema,
    body: {
      content: { "application/json": { schema: reorderTaskInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: "The updated task",
      content: { "application/json": { schema: taskSchema } },
    },
    400: { description: "Invalid id or neighbours", content: errorContent },
    404: { description: "Unknown task", content: errorContent },
    409: { description: "The column changed under you", content: errorContent },
    413: { description: "Request body too large", content: errorContent },
    422: { description: "A task cannot sit next to itself", content: errorContent },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export function reorderHandlers(service: TaskService) {
  const app = new OpenAPIHono<AuthEnv>({ defaultHook: validationHook });
  app.openapi(reorderRoute, async (c) => {
    const { id } = c.req.valid("param");
    try {
      return c.json(await service.reorder(c.get("user").id, id, c.req.valid("json")), 200);
    } catch (err) {
      if (err instanceof TaskNotFoundError)
        return c.json(error("task_not_found", err.message), 404);
      if (err instanceof ReorderConflictError)
        return c.json(error("reorder_conflict", err.message), 409);
      if (err instanceof InvalidReorderError)
        return c.json(error("invalid_reorder", err.message), 422);
      throw err;
    }
  });
  return app;
}
