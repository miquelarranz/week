import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { createTaskInputSchema, errorSchema, taskListSchema, taskSchema } from "@week/shared";
import type { TaskService } from "../services/tasks";
import { validationHook } from "./errors";

const errorContent = { "application/json": { schema: errorSchema } };

export const createTaskRoute = createRoute({
  method: "post",
  path: "/tasks",
  tags: ["tasks"],
  summary: "Create a task",
  request: {
    body: { content: { "application/json": { schema: createTaskInputSchema } }, required: true },
  },
  responses: {
    201: {
      description: "The created task",
      content: { "application/json": { schema: taskSchema } },
    },
    400: { description: "Invalid input", content: errorContent },
    413: { description: "Request body too large", content: errorContent },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export const listTasksRoute = createRoute({
  method: "get",
  path: "/tasks",
  tags: ["tasks"],
  summary: "List all tasks",
  responses: {
    200: { description: "All tasks", content: { "application/json": { schema: taskListSchema } } },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export function taskHandlers(service: TaskService) {
  const app = new OpenAPIHono({ defaultHook: validationHook });
  app.openapi(createTaskRoute, async (c) => {
    const input = c.req.valid("json");
    return c.json(await service.create(input), 201);
  });
  app.openapi(listTasksRoute, async (c) => c.json({ tasks: await service.list() }, 200));
  return app;
}
