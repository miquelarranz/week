import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  errorSchema,
  setPlannedDateInputSchema,
  taskIdParamSchema,
  taskSchema,
} from "@week/shared";
import { PlannedInPastError, TaskNotFoundError, type TaskService } from "../services/tasks";
import { error, validationHook } from "./errors";
import type { AuthEnv } from "./require-auth";

const errorContent = { "application/json": { schema: errorSchema } };

export const setPlannedDateRoute = createRoute({
  method: "put",
  path: "/tasks/{id}/planned-date",
  tags: ["tasks"],
  summary: "Plan a task to a day, or send it back to the backlog with null",
  request: {
    params: taskIdParamSchema,
    body: {
      content: { "application/json": { schema: setPlannedDateInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: "The updated task",
      content: { "application/json": { schema: taskSchema } },
    },
    400: { description: "Invalid id or date", content: errorContent },
    404: { description: "Unknown task", content: errorContent },
    413: { description: "Request body too large", content: errorContent },
    422: { description: "The date is in the past", content: errorContent },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export function planHandlers(service: TaskService) {
  const app = new OpenAPIHono<AuthEnv>({ defaultHook: validationHook });
  app.openapi(setPlannedDateRoute, async (c) => {
    const { id } = c.req.valid("param");
    const { plannedDate } = c.req.valid("json");
    try {
      const { id: userId, timezone } = c.get("user");
      return c.json(await service.setPlannedDate(userId, id, plannedDate, timezone), 200);
    } catch (err) {
      if (err instanceof TaskNotFoundError)
        return c.json(error("task_not_found", err.message), 404);
      if (err instanceof PlannedInPastError)
        return c.json(error("planned_in_past", err.message), 422);
      throw err;
    }
  });
  return app;
}
