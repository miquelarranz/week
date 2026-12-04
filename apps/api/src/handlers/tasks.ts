import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  createTaskInputSchema,
  errorSchema,
  taskListSchema,
  taskSchema,
  updateTaskInputSchema,
  updateTaskStatusInputSchema,
} from "@week/shared";
import { z } from "zod";
import { TaskConflictError, TaskNotFoundError, type TaskService } from "../services/tasks";
import { error, validationHook } from "./errors";
import type { AuthEnv } from "./require-auth";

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

export const updateTaskRoute = createRoute({
  method: "patch",
  path: "/tasks/{id}",
  tags: ["tasks"],
  summary: "Edit a task's title and/or notes",
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: { content: { "application/json": { schema: updateTaskInputSchema } }, required: true },
  },
  responses: {
    200: {
      description: "The updated task",
      content: { "application/json": { schema: taskSchema } },
    },
    400: { description: "Invalid input", content: errorContent },
    404: { description: "No such task", content: errorContent },
    413: { description: "Request body too large", content: errorContent },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export const setTaskStatusRoute = createRoute({
  method: "patch",
  path: "/tasks/{id}/status",
  tags: ["tasks"],
  summary: "Set a task's status (complete, reopen, start)",
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: {
      content: { "application/json": { schema: updateTaskStatusInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: "The updated task",
      content: { "application/json": { schema: taskSchema } },
    },
    400: { description: "Invalid id or status", content: errorContent },
    404: { description: "Unknown task", content: errorContent },
    409: { description: "The task changed since expectedStatus", content: errorContent },
    413: { description: "Request body too large", content: errorContent },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export const deleteTaskRoute = createRoute({
  method: "delete",
  path: "/tasks/{id}",
  tags: ["tasks"],
  summary: "Delete a task",
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    204: { description: "Deleted" },
    400: { description: "Invalid id", content: errorContent },
    404: { description: "No such task", content: errorContent },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export function taskHandlers(service: TaskService) {
  const app = new OpenAPIHono<AuthEnv>({ defaultHook: validationHook });
  app.openapi(createTaskRoute, async (c) => {
    const input = c.req.valid("json");
    return c.json(await service.create(c.get("user").id, input), 201);
  });
  app.openapi(updateTaskRoute, async (c) => {
    try {
      return c.json(
        await service.update(c.get("user").id, c.req.valid("param").id, c.req.valid("json")),
        200,
      );
    } catch (err) {
      if (err instanceof TaskNotFoundError) {
        return c.json(error("not_found", "task not found"), 404);
      }
      throw err;
    }
  });
  app.openapi(setTaskStatusRoute, async (c) => {
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    try {
      return c.json(await service.setStatus(c.get("user").id, id, input), 200);
    } catch (err) {
      if (err instanceof TaskNotFoundError)
        return c.json(error("not_found", "task not found"), 404);
      if (err instanceof TaskConflictError) {
        return c.json(error("conflict", `task is already ${err.current.status}`), 409);
      }
      throw err;
    }
  });
  app.openapi(deleteTaskRoute, async (c) => {
    try {
      await service.delete(c.get("user").id, c.req.valid("param").id);
      return c.body(null, 204);
    } catch (err) {
      if (err instanceof TaskNotFoundError) {
        return c.json(error("not_found", "task not found"), 404);
      }
      throw err;
    }
  });
  app.openapi(listTasksRoute, async (c) =>
    c.json({ tasks: await service.list(c.get("user").id) }, 200),
  );
  return app;
}
