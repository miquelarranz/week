import type { Hook } from "@hono/zod-openapi";
import type { ApiError } from "@week/shared";
import type { Env } from "hono";

export function error(code: string, message: string): ApiError {
  return { error: code, message };
}

/** Turns a failed Zod validation into the API's 400 error shape. */
// biome-ignore lint/suspicious/noExplicitAny: the hook is shared by sub-apps with different routes
export const validationHook: Hook<any, Env, any, any> = (result, c) => {
  if (!result.success) {
    const message = result.error.issues
      .map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`)
      .join("; ");
    return c.json(error("invalid_request", message), 400);
  }
};
