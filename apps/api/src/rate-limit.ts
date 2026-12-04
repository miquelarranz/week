import { createMiddleware } from "hono/factory";
import { error } from "./handlers/errors";

export type RateLimiter = (key: string) => { ok: true } | { ok: false; retryAfterSeconds: number };

/** Fixed-window counter per key, in memory (one Machine; a restart only resets the counters). */
export function createRateLimiter(
  limit: number,
  windowMs: number,
  now: () => number = Date.now,
): RateLimiter {
  const windows = new Map<string, { start: number; count: number }>();
  return (key) => {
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
export const clientKey = (request: Request) => request.headers.get("fly-client-ip") ?? "unknown";

/** Hono middleware answering 429 with `Retry-After` once a client exceeds its window. */
export const rateLimit = (check: RateLimiter) =>
  createMiddleware(async (c, next) => {
    const result = check(clientKey(c.req.raw));
    if (result.ok) return next();
    return c.json(error("rate_limited", "too many requests"), 429, {
      "retry-after": String(result.retryAfterSeconds),
    });
  });
