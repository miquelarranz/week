import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { errorSchema, settingsSchema, updateSettingsInputSchema } from "@week/shared";
import type { AuthService } from "../services/auth";
import { error, validationHook } from "./errors";
import type { AuthEnv } from "./require-auth";

const errorContent = { "application/json": { schema: errorSchema } };

export const getMeRoute = createRoute({
  method: "get",
  path: "/me",
  tags: ["me"],
  summary: "The signed-in user and their settings",
  responses: {
    200: { description: "Settings", content: { "application/json": { schema: settingsSchema } } },
    401: { description: "No valid session or token", content: errorContent },
  },
});

export const patchMeRoute = createRoute({
  method: "patch",
  path: "/me",
  tags: ["me"],
  summary: "Change the signed-in user's settings (timezone, theme)",
  request: {
    body: {
      content: { "application/json": { schema: updateSettingsInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: "The updated settings",
      content: { "application/json": { schema: settingsSchema } },
    },
    400: { description: "Empty body, or an invalid timezone or theme", content: errorContent },
    401: { description: "No valid session or token", content: errorContent },
    404: { description: "The user no longer exists", content: errorContent },
    413: { description: "Request body too large", content: errorContent },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export function meHandlers(auth: AuthService) {
  const app = new OpenAPIHono<AuthEnv>({ defaultHook: validationHook });
  const body = ({ id, email, name, timezone, theme }: AuthEnv["Variables"]["user"]) => ({
    id,
    email,
    name,
    timezone,
    theme,
  });
  app.openapi(getMeRoute, (c) => c.json(body(c.get("user")), 200));
  app.openapi(patchMeRoute, async (c) => {
    const { timezone, theme } = c.req.valid("json");
    const user = await auth.updateSettings(c.get("user").id, { timezone, theme });
    if (!user) return c.json(error("user_not_found", "user not found"), 404);
    return c.json(body(user), 200);
  });
  return app;
}
