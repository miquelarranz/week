import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { error } from "./handlers/errors";

export type RateLimitResult = { ok: true } | { ok: false; retryAfterSeconds: number };

export interface RateLimiter {
  /** Counts one hit for `key` and says whether it is within the limit. */
  (key: string): RateLimitResult;
  /** Says whether `key` is already over the limit, without counting a hit. */
  peek(key: string): RateLimitResult;
}

/** Fixed-window counter per key, in memory (one Machine; a restart only resets the counters). A limit of 0 or less never limits. */
export function createRateLimiter(
  limit: number,
  windowMs: number,
  now: () => number = Date.now,
): RateLimiter {
  const windows = new Map<string, { start: number; count: number }>();
  const retry = (start: number, t: number): RateLimitResult => ({
    ok: false,
    retryAfterSeconds: Math.max(1, Math.ceil((start + windowMs - t) / 1000)),
  });
  const check = ((key: string): RateLimitResult => {
    if (limit <= 0) return { ok: true };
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
    return w.count <= limit ? { ok: true } : retry(w.start, t);
  }) as RateLimiter;
  check.peek = (key) => {
    const t = now();
    const w = windows.get(key);
    if (limit <= 0 || !w || t - w.start >= windowMs || w.count < limit) return { ok: true };
    return retry(w.start, t);
  };
  return check;
}

/**
 * The caller's address as Fly's proxy sets it in `fly-client-ip`. `X-Forwarded-For` is never
 * read (a client can send it); without Fly's header every caller shares one bucket.
 */
export const clientKey = (request: Request) => request.headers.get("fly-client-ip") ?? "unknown";

export const tooManyRequests = (c: Context, retryAfterSeconds: number) =>
  c.json(error("rate_limited", "too many requests, slow down"), 429, {
    "retry-after": String(retryAfterSeconds),
  });

/** Hono middleware answering 429 with `Retry-After` once a client exceeds its window. */
export const rateLimit = (check: RateLimiter) =>
  createMiddleware(async (c, next) => {
    const result = check(clientKey(c.req.raw));
    if (result.ok) return next();
    return tooManyRequests(c, result.retryAfterSeconds);
  });

export interface RestRateLimits {
  /** Signed-in user (session or token), per minute. */
  userPerMinute: number;
  /** Requests without credentials, and failed token guesses, per IP per minute. */
  ipPerMinute: number;
  /** `/auth/*`, per IP per minute. */
  authPerMinute: number;
  /** `POST /tokens`, per user per hour. */
  tokenCreatePerHour: number;
  /** Capture-token `POST /tasks`, per user per minute. */
  capturePerMinute: number;
}

/** Generous defaults: the web app's polling and optimistic updates stay far below them. 0 disables a limit. */
export const DEFAULT_REST_LIMITS: RestRateLimits = {
  userPerMinute: 600,
  ipPerMinute: 120,
  authPerMinute: 30,
  tokenCreatePerHour: 30,
  capturePerMinute: 60,
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const UNMETERED_PATHS = ["/health", "/status"];

/** The REST API's limiters. `before` runs ahead of `requireAuth`, `afterAuth` right behind it. */
export function createRestRateLimits(
  limits: RestRateLimits = DEFAULT_REST_LIMITS,
  now: () => number = Date.now,
) {
  const ip = createRateLimiter(limits.ipPerMinute, MINUTE, now);
  const auth = createRateLimiter(limits.authPerMinute, MINUTE, now);
  const user = createRateLimiter(limits.userPerMinute, MINUTE, now);
  const tokens = createRateLimiter(limits.tokenCreatePerHour, HOUR, now);
  const capture = createRateLimiter(limits.capturePerMinute, MINUTE, now);
  const failures = createRateLimiter(limits.ipPerMinute, MINUTE, now);

  const before = createMiddleware(async (c, next) => {
    const path = c.req.path;
    if (UNMETERED_PATHS.includes(path)) return next();
    const key = clientKey(c.req.raw);
    const isAuthPath = path.startsWith("/auth/");
    if (isAuthPath) {
      const r = auth(key);
      if (!r.ok) return tooManyRequests(c, r.retryAfterSeconds);
    }
    const hasBearer = c.req.header("authorization") !== undefined;
    const hasCookie = (c.req.header("cookie") ?? "").includes("week_session=");
    if (!hasBearer && !hasCookie && !isAuthPath) {
      const r = ip(key);
      if (!r.ok) return tooManyRequests(c, r.retryAfterSeconds);
    }
    if (hasBearer) {
      // Blocks token guessing before the token is checked; only failures count.
      const blocked = failures.peek(key);
      if (!blocked.ok) return tooManyRequests(c, blocked.retryAfterSeconds);
      await next();
      if (c.res.status === 401) failures(key);
      return;
    }
    return next();
  });

  const afterAuth = createMiddleware<{
    Variables: { user: { id: string }; scope: string };
  }>(async (c, next) => {
    const id = c.get("user")?.id;
    if (!id) return next();
    const checks: RateLimitResult[] = [user(`user:${id}`)];
    if (c.req.method === "POST" && c.req.path === "/tokens") checks.push(tokens(`user:${id}`));
    if (c.get("scope") === "capture") checks.push(capture(`user:${id}`));
    for (const r of checks) if (!r.ok) return tooManyRequests(c, r.retryAfterSeconds);
    return next();
  });

  return { before, afterAuth };
}
