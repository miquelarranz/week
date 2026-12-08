import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  archiveSpaceQuerySchema,
  createSpaceInputSchema,
  errorSchema,
  spaceIdParamSchema,
  spaceListSchema,
  spaceSchema,
  updateSpaceInputSchema,
} from "@week/shared";
import {
  LastSpaceError,
  MoveTargetNotFoundError,
  SpaceLimitError,
  SpaceNameTakenError,
  SpaceNotEmptyError,
  SpaceNotFoundError,
  type SpaceService,
} from "../services/spaces";
import { error, validationHook } from "./errors";
import type { AuthEnv } from "./require-auth";

const errorContent = { "application/json": { schema: errorSchema } };

export const listSpacesRoute = createRoute({
  method: "get",
  path: "/spaces",
  tags: ["spaces"],
  summary: "The caller's live spaces, by position",
  responses: {
    200: { description: "Spaces", content: { "application/json": { schema: spaceListSchema } } },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export const createSpaceRoute = createRoute({
  method: "post",
  path: "/spaces",
  tags: ["spaces"],
  summary: "Create a space (last by position)",
  request: {
    body: { content: { "application/json": { schema: createSpaceInputSchema } }, required: true },
  },
  responses: {
    201: { description: "The space", content: { "application/json": { schema: spaceSchema } } },
    400: { description: "Invalid name, emoji or accent", content: errorContent },
    409: {
      description: "The name is taken (even by an archived space) or the user has 8 live spaces",
      content: errorContent,
    },
    413: { description: "Request body too large", content: errorContent },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export const updateSpaceRoute = createRoute({
  method: "patch",
  path: "/spaces/{id}",
  tags: ["spaces"],
  summary: "Edit a space's name, emoji, accent or position",
  request: {
    params: spaceIdParamSchema,
    body: { content: { "application/json": { schema: updateSpaceInputSchema } }, required: true },
  },
  responses: {
    200: {
      description: "The updated space",
      content: { "application/json": { schema: spaceSchema } },
    },
    400: { description: "Invalid input", content: errorContent },
    404: { description: "No such live space", content: errorContent },
    409: { description: "The name is taken", content: errorContent },
    413: { description: "Request body too large", content: errorContent },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export const archiveSpaceRoute = createRoute({
  method: "delete",
  path: "/spaces/{id}",
  tags: ["spaces"],
  summary: "Archive a space",
  description:
    "Archives the space (it is never deleted). Refused with 409 while it has live tasks, unless `moveTo` names another live space: the tasks move there first. The last live space cannot be archived (409). If it was the default space, the default goes back to the first live space.",
  request: { params: spaceIdParamSchema, query: archiveSpaceQuerySchema },
  responses: {
    200: {
      description: "The archived space",
      content: { "application/json": { schema: spaceSchema } },
    },
    400: { description: "Invalid id or moveTo", content: errorContent },
    404: {
      description: "No such live space, or moveTo is not another live space",
      content: errorContent,
    },
    409: { description: "Live tasks and no moveTo, or the last space", content: errorContent },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export function spaceHandlers(service: SpaceService) {
  const app = new OpenAPIHono<AuthEnv>({ defaultHook: validationHook });
  app.openapi(listSpacesRoute, async (c) =>
    c.json({ spaces: await service.list(c.get("user").id) }, 200),
  );
  app.openapi(createSpaceRoute, async (c) => {
    try {
      return c.json(await service.create(c.get("user").id, c.req.valid("json")), 201);
    } catch (err) {
      if (err instanceof SpaceNameTakenError) return c.json(error("name_taken", err.message), 409);
      if (err instanceof SpaceLimitError) return c.json(error("space_limit", err.message), 409);
      throw err;
    }
  });
  app.openapi(updateSpaceRoute, async (c) => {
    try {
      const { id } = c.req.valid("param");
      return c.json(await service.update(c.get("user").id, id, c.req.valid("json")), 200);
    } catch (err) {
      if (err instanceof SpaceNotFoundError) return c.json(error("not_found", err.message), 404);
      if (err instanceof SpaceNameTakenError) return c.json(error("name_taken", err.message), 409);
      throw err;
    }
  });
  app.openapi(archiveSpaceRoute, async (c) => {
    try {
      const { id } = c.req.valid("param");
      const { moveTo } = c.req.valid("query");
      return c.json(await service.archive(c.get("user").id, id, moveTo), 200);
    } catch (err) {
      if (err instanceof SpaceNotFoundError) return c.json(error("not_found", err.message), 404);
      if (err instanceof MoveTargetNotFoundError) {
        return c.json(error("move_target_not_found", err.message), 404);
      }
      if (err instanceof SpaceNotEmptyError)
        return c.json(error("space_not_empty", err.message), 409);
      if (err instanceof LastSpaceError) return c.json(error("last_space", err.message), 409);
      throw err;
    }
  });
  return app;
}
