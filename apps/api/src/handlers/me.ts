import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { errorSchema, settingsSchema, updateSettingsInputSchema } from "@week/shared";
import type { AuthService } from "../services/auth";
import { SpaceNotFoundError, type SpaceService } from "../services/spaces";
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
  summary: "Change the signed-in user's settings (timezone, theme, default space)",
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
    400: { description: "Empty body, or an invalid timezone, theme or id", content: errorContent },
    401: { description: "No valid session or token", content: errorContent },
    404: {
      description: "The user no longer exists, or defaultSpaceId is not one of their live spaces",
      content: errorContent,
    },
    413: { description: "Request body too large", content: errorContent },
    503: { description: "Database unavailable", content: errorContent },
  },
});

export function meHandlers(auth: AuthService, spaces: SpaceService) {
  const app = new OpenAPIHono<AuthEnv>({ defaultHook: validationHook });
  const body = async ({ id, email, name, timezone, theme }: AuthEnv["Variables"]["user"]) => ({
    id,
    email,
    name,
    timezone,
    theme,
    defaultSpaceId: await spaces.defaultSpaceId(id),
  });
  app.openapi(getMeRoute, async (c) => c.json(await body(c.get("user")), 200));
  app.openapi(patchMeRoute, async (c) => {
    const { timezone, theme, defaultSpaceId } = c.req.valid("json");
    const userId = c.get("user").id;
    try {
      if (defaultSpaceId !== undefined) await spaces.setDefault(userId, defaultSpaceId);
    } catch (err) {
      if (err instanceof SpaceNotFoundError) {
        return c.json(error("space_not_found", err.message), 404);
      }
      throw err;
    }
    const user =
      timezone === undefined && theme === undefined
        ? c.get("user")
        : await auth.updateSettings(userId, { timezone, theme });
    if (!user) return c.json(error("user_not_found", "user not found"), 404);
    return c.json(await body(user), 200);
  });
  return app;
}
