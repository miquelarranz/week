import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { errorSchema, taskIdParamSchema, taskListSchema, taskSchema } from "@week/shared";
import type { Context } from "hono";
import { TaskNotFoundError, type TaskService, TaskStateError } from "../services/tasks";
import { error, validationHook } from "./errors";
import type { AuthEnv } from "./require-auth";

const errorContent = { "application/json": { schema: errorSchema } };

export const listArchivedRoute = createRoute({
  method: "get",
  path: "/tasks/archived",
  tags: ["archive"],
  summary: "List the archived tasks, most recently archived first",
  responses: {
    200: {
      description: "The archived tasks of the caller",
      content: { "application/json": { schema: taskListSchema } },
    },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export const archiveTaskRoute = createRoute({
  method: "post",
  path: "/tasks/{id}/archive",
  tags: ["archive"],
  summary: "Archive a done task by hand (already archived is a no-op)",
  request: { params: taskIdParamSchema },
  responses: {
    200: {
      description: "The archived task",
      content: { "application/json": { schema: taskSchema } },
    },
    400: { description: "Invalid id", content: errorContent },
    404: { description: "Unknown task", content: errorContent },
    409: { description: "The task is not done", content: errorContent },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export const restoreTaskRoute = createRoute({
  method: "post",
  path: "/tasks/{id}/restore",
  tags: ["archive"],
  summary: "Restore an archived task (back to Done, not archived)",
  request: { params: taskIdParamSchema },
  responses: {
    200: {
      description: "The restored task",
      content: { "application/json": { schema: taskSchema } },
    },
    400: { description: "Invalid id", content: errorContent },
    404: { description: "Unknown task", content: errorContent },
    409: { description: "The task is not archived", content: errorContent },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export function archiveHandlers(service: TaskService) {
  const app = new OpenAPIHono<AuthEnv>({ defaultHook: validationHook });
  app.openapi(listArchivedRoute, async (c) =>
    c.json({ tasks: await service.listArchived(c.get("user").id) }, 200),
  );
  app.openapi(archiveTaskRoute, async (c) => {
    try {
      return c.json(await service.archive(c.get("user").id, c.req.valid("param").id), 200);
    } catch (err) {
      return mapError(c, err);
    }
  });
  app.openapi(restoreTaskRoute, async (c) => {
    try {
      return c.json(await service.restore(c.get("user").id, c.req.valid("param").id), 200);
    } catch (err) {
      return mapError(c, err);
    }
  });
  return app;
}

function mapError(c: Context<AuthEnv>, err: unknown) {
  if (err instanceof TaskNotFoundError) return c.json(error("task_not_found", err.message), 404);
  if (err instanceof TaskStateError) return c.json(error(err.code, err.message), 409);
  throw err;
}
