import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  accessTokenListSchema,
  createAccessTokenInputSchema,
  createdAccessTokenSchema,
  errorSchema,
} from "@week/shared";
import type { AuthService } from "../services/auth";
import { error, validationHook } from "./errors";
import type { AuthEnv } from "./require-auth";

const errorContent = { "application/json": { schema: errorSchema } };

export const createTokenRoute = createRoute({
  method: "post",
  path: "/tokens",
  tags: ["tokens"],
  summary: "Create a personal access token (the secret is shown once)",
  request: {
    body: {
      content: { "application/json": { schema: createAccessTokenInputSchema } },
      required: true,
    },
  },
  responses: {
    201: {
      description: "The token, including its secret",
      content: { "application/json": { schema: createdAccessTokenSchema } },
    },
    400: { description: "Invalid input", content: errorContent },
    401: { description: "Not signed in", content: errorContent },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export const listTokensRoute = createRoute({
  method: "get",
  path: "/tokens",
  tags: ["tokens"],
  summary: "List tokens, newest first (no secrets)",
  responses: {
    200: {
      description: "Tokens",
      content: { "application/json": { schema: accessTokenListSchema } },
    },
    401: { description: "Not signed in", content: errorContent },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export const revokeTokenRoute = createRoute({
  method: "delete",
  path: "/tokens/{id}",
  tags: ["tokens"],
  summary: "Revoke a token",
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    204: { description: "Revoked" },
    400: { description: "Invalid id", content: errorContent },
    401: { description: "Not signed in", content: errorContent },
    404: { description: "No such token", content: errorContent },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export function tokenHandlers(auth: AuthService) {
  const app = new OpenAPIHono<AuthEnv>({ defaultHook: validationHook });
  app.openapi(createTokenRoute, async (c) => {
    const { name, scope } = c.req.valid("json");
    return c.json(await auth.createToken(c.get("user").id, name, scope), 201);
  });
  app.openapi(listTokensRoute, async (c) =>
    c.json({ tokens: await auth.listTokens(c.get("user").id) }, 200),
  );
  app.openapi(revokeTokenRoute, async (c) => {
    const { id } = c.req.valid("param");
    if (!(await auth.revokeToken(c.get("user").id, id)))
      return c.json(error("not_found", "no such token"), 404);
    return c.body(null, 204);
  });
  return app;
}
