import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { errorSchema, oauthGrantListSchema } from "@week/shared";
import type { OAuthService } from "../services/oauth";
import { error, validationHook } from "./errors";
import type { AuthEnv } from "./require-auth";

const errorContent = { "application/json": { schema: errorSchema } };

export const listGrantsRoute = createRoute({
  method: "get",
  path: "/oauth/grants",
  tags: ["oauth"],
  summary: "Connectors (claude.ai, the Claude app) the signed-in user has approved",
  responses: {
    200: {
      description: "Active grants, newest first",
      content: { "application/json": { schema: oauthGrantListSchema } },
    },
    401: { description: "Not signed in", content: errorContent },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export const revokeGrantRoute = createRoute({
  method: "delete",
  path: "/oauth/grants/{id}",
  tags: ["oauth"],
  summary: "Disconnect a connector: revokes its access and refresh tokens",
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    204: { description: "Revoked" },
    400: { description: "Invalid id", content: errorContent },
    401: { description: "Not signed in", content: errorContent },
    404: { description: "No such grant", content: errorContent },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export function oauthGrantHandlers(oauth: OAuthService) {
  const app = new OpenAPIHono<AuthEnv>({ defaultHook: validationHook });
  app.openapi(listGrantsRoute, async (c) =>
    c.json({ grants: await oauth.listGrants(c.get("user").id) }, 200),
  );
  app.openapi(revokeGrantRoute, async (c) => {
    const { id } = c.req.valid("param");
    if (!(await oauth.revokeGrant(c.get("user").id, id))) {
      return c.json(error("not_found", "no such grant"), 404);
    }
    return c.body(null, 204);
  });
  return app;
}
