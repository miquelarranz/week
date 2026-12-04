import { createHttpHandler } from "@week/mcp";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { error } from "./handlers/errors";

/** The MCP endpoint path. It is mounted before the web app, so the SPA fallback never sees it. */
export const MCP_PATH = "/mcp";
/** Maximum `/mcp` request body, in bytes. MCP calls here are tiny; larger bodies get 413. */
export const MCP_MAX_BODY_BYTES = 32 * 1024;
/** Requests allowed per client per window on `/mcp`. */
export const MCP_RATE_LIMIT = 120;
export const MCP_RATE_WINDOW_MS = 60_000;

interface ApiApp {
  fetch: (request: Request) => Response | Promise<Response>;
}

export interface McpEndpointOptions {
  limit?: number;
  windowMs?: number;
  maxBodyBytes?: number;
  now?: () => number;
}

/** Fixed-window counter per key, in memory (one Machine; a restart only resets the counters). */
function createRateLimiter(limit: number, windowMs: number, now: () => number) {
  const windows = new Map<string, { start: number; count: number }>();
  return (key: string): { ok: true } | { ok: false; retryAfterSeconds: number } => {
    const t = now();
    if (windows.size > 10_000) {
      for (const [k, w] of windows) if (t - w.start >= windowMs) windows.delete(k);
    }
    let w = windows.get(key);
    if (!w || t - w.start >= windowMs) {
      w = { start: t, count: 0 };
      windows.set(key, w);
    }
    w.count += 1;
    if (w.count <= limit) return { ok: true };
    return {
      ok: false,
      retryAfterSeconds: Math.max(1, Math.ceil((w.start + windowMs - t) / 1000)),
    };
  };
}

/** Fly's proxy sets `fly-client-ip`; without it every caller shares one bucket. */
const clientKey = (request: Request) => request.headers.get("fly-client-ip") ?? "unknown";

/**
 * Serves the MCP streamable-HTTP endpoint at `/mcp` in the API process and hands every other
 * request to `api`. The MCP handler calls the API in-process (no network hop), so a token is
 * checked by the same code as a direct API call and acts as that token's user.
 */
export function withMcp(api: ApiApp, options: McpEndpointOptions = {}): Hono {
  const handler = createHttpHandler({
    baseUrl: "http://api.internal",
    fetch: ((input: string | URL | Request, init?: RequestInit) =>
      Promise.resolve(api.fetch(new Request(input, init)))) as typeof fetch,
  });
  const check = createRateLimiter(
    options.limit ?? MCP_RATE_LIMIT,
    options.windowMs ?? MCP_RATE_WINDOW_MS,
    options.now ?? Date.now,
  );

  const app = new Hono();
  // Rate limit first, so unauthenticated floods and token guessing are cut off cheaply.
  app.use(MCP_PATH, async (c, next) => {
    const result = check(clientKey(c.req.raw));
    if (result.ok) return next();
    return c.json(error("rate_limited", "too many requests"), 429, {
      "retry-after": String(result.retryAfterSeconds),
    });
  });
  app.use(
    MCP_PATH,
    bodyLimit({
      maxSize: options.maxBodyBytes ?? MCP_MAX_BODY_BYTES,
      onError: (c) => c.json(error("payload_too_large", "request body too large"), 413),
    }),
  );
  app.all(MCP_PATH, (c) => handler(c.req.raw));
  app.all("*", (c) => api.fetch(c.req.raw));
  return app;
}
