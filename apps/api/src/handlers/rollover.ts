import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { errorSchema, rolloverNoticeSchema } from "@week/shared";
import type { TaskService } from "../services/tasks";
import { validationHook } from "./errors";
import type { AuthEnv } from "./require-auth";

const errorContent = { "application/json": { schema: errorSchema } };

export const getRolloverNoticeRoute = createRoute({
  method: "get",
  path: "/rollover/notice",
  tags: ["rollover"],
  summary: "How many tasks the weekly rollover moved to the backlog, until dismissed",
  responses: {
    200: {
      description: "The unseen count (0 when there is nothing to show)",
      content: { "application/json": { schema: rolloverNoticeSchema } },
    },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export const dismissRolloverNoticeRoute = createRoute({
  method: "delete",
  path: "/rollover/notice",
  tags: ["rollover"],
  summary: "Dismiss the rollover notice",
  responses: {
    204: { description: "Dismissed" },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export function rolloverHandlers(service: TaskService) {
  const app = new OpenAPIHono<AuthEnv>({ defaultHook: validationHook });
  app.openapi(getRolloverNoticeRoute, async (c) =>
    c.json({ moved: await service.rolloverNotice(c.get("user").id) }, 200),
  );
  app.openapi(dismissRolloverNoticeRoute, async (c) => {
    await service.dismissRolloverNotice(c.get("user").id);
    return c.body(null, 204);
  });
  return app;
}
