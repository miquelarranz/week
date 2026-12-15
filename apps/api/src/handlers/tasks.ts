import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  createTaskInputSchema,
  errorSchema,
  setTaskSpaceInputSchema,
  taskListSchema,
  taskSchema,
  updateTaskInputSchema,
  updateTaskStatusInputSchema,
} from "@week/shared";
import { z } from "zod";
import { SpaceNotFoundError } from "../services/spaces";
import {
  IdempotencyKeyReusedError,
  TaskConflictError,
  TaskNotFoundError,
  type TaskService,
} from "../services/tasks";
import { error, validationHook } from "./errors";
import type { AuthEnv } from "./require-auth";

const errorContent = { "application/json": { schema: errorSchema } };

export const createTaskRoute = createRoute({
  method: "post",
  path: "/tasks",
  tags: ["tasks"],
  summary: "Create a task",
  description:
    "Goes to `plannedDate` (`YYYY-MM-DD`) when given, else the backlog. Goes to `spaceId` (one of the caller's live spaces) or, when omitted, to the caller's default space. Send an `Idempotency-Key` header (a UUID you generate) to retry safely: the same key with the same body returns the same task (200 on a repeat, 201 the first time), and creates only one. The same key with a different body is 422. Keys are remembered for 7 days, per user.",
  request: {
    headers: z.object({
      "idempotency-key": z
        .string()
        .uuid()
        .optional()
        .openapi({ description: "A client-generated UUID that makes the request safe to retry" }),
    }),
    body: { content: { "application/json": { schema: createTaskInputSchema } }, required: true },
  },
  responses: {
    200: {
      description: "A repeat of an earlier request with the same Idempotency-Key: the same task",
      content: { "application/json": { schema: taskSchema } },
    },
    201: {
      description: "The created task",
      content: { "application/json": { schema: taskSchema } },
    },
    400: { description: "Invalid input or Idempotency-Key", content: errorContent },
    403: { description: "A capture token chose a space", content: errorContent },
    404: { description: "spaceId is not a live space of the caller", content: errorContent },
    413: { description: "Request body too large", content: errorContent },
    422: {
      description: "The Idempotency-Key was already used with a different body",
      content: errorContent,
    },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export const listTasksRoute = createRoute({
  method: "get",
  path: "/tasks",
  tags: ["tasks"],
  summary: "List all tasks, or those of one space",
  request: { query: z.object({ space: z.string().uuid().optional() }) },
  responses: {
    400: { description: "Invalid space id", content: errorContent },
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

export const setTaskSpaceRoute = createRoute({
  method: "put",
  path: "/tasks/{id}/space",
  tags: ["tasks"],
  summary: "Move a task to another space",
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: { content: { "application/json": { schema: setTaskSpaceInputSchema } }, required: true },
  },
  responses: {
    200: {
      description: "The moved task",
      content: { "application/json": { schema: taskSchema } },
    },
    400: { description: "Invalid id or spaceId", content: errorContent },
    404: { description: "No such task, or no such live space", content: errorContent },
    413: { description: "Request body too large", content: errorContent },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export function taskHandlers(service: TaskService) {
  const app = new OpenAPIHono<AuthEnv>({ defaultHook: validationHook });
  app.openapi(createTaskRoute, async (c) => {
    const input = c.req.valid("json");
    const key = c.req.valid("header")["idempotency-key"];
    // A capture token only fills the inbox: it cannot choose a space (ADR 0007) or a day.
    if (c.get("scope") === "capture" && input.spaceId !== undefined) {
      return c.json(error("forbidden", "this token cannot choose a space"), 403);
    }
    if (c.get("scope") === "capture" && input.plannedDate !== undefined) {
      return c.json(error("forbidden", "this token cannot choose a day"), 403);
    }
    try {
      if (key === undefined) return c.json(await service.create(c.get("user").id, input), 201);
      const { task, replayed } = await service.createIdempotent(c.get("user").id, input, key);
      return c.json(task, replayed ? 200 : 201);
    } catch (err) {
      if (err instanceof SpaceNotFoundError) {
        return c.json(error("space_not_found", err.message), 404);
      }
      if (err instanceof IdempotencyKeyReusedError) {
        return c.json(error("idempotency_key_reused", err.message), 422);
      }
      throw err;
    }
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
    c.json({ tasks: await service.list(c.get("user").id, c.req.valid("query").space) }, 200),
  );
  app.openapi(setTaskSpaceRoute, async (c) => {
    try {
      const { id } = c.req.valid("param");
      const { spaceId } = c.req.valid("json");
      return c.json(await service.setSpace(c.get("user").id, id, spaceId), 200);
    } catch (err) {
      if (err instanceof TaskNotFoundError) {
        return c.json(error("not_found", "task not found"), 404);
      }
      if (err instanceof SpaceNotFoundError) {
        return c.json(error("space_not_found", err.message), 404);
      }
      throw err;
    }
  });
  return app;
}
