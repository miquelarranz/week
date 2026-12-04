# 0009. Rate limits for the REST API

Status: accepted

## Context

A bug in a client or an abuser must not overload the small Fly Machine. `/mcp` and the OAuth endpoints already had per-address limits (ADR 0008); the REST routes had none.

## Decision

- **Where.** Two middlewares in `createApp` (`createRestRateLimits` in `src/rate-limit.ts`): one before `requireAuth` (per IP), one right after it (per user). They share `createRateLimiter` with `/mcp` and OAuth.
- **Limits** (fixed window, defaults generous so the web app's polling and optimistic updates never reach them; `0` disables a limit):
  - signed-in user (session or token): 600 per minute (`RATE_LIMIT_USER_PER_MINUTE`)
  - requests without credentials, and failed token guesses, per IP: 120 per minute (`RATE_LIMIT_IP_PER_MINUTE`)
  - `/auth/*` per IP: 30 per minute (`RATE_LIMIT_AUTH_PER_MINUTE`)
  - `POST /tokens` per user: 30 per hour (`RATE_LIMIT_TOKEN_CREATE_PER_HOUR`)
  - capture-token `POST /tasks` per user: 60 per minute (`RATE_LIMIT_CAPTURE_PER_MINUTE`)
- **Answer.** `429`, `Retry-After` in seconds, body `{ "error": "rate_limited", "message": ... }`. `/health` and `/status` are never limited.
- **Token guessing.** A request with a bearer token is blocked up front when its IP already has too many failed (401) attempts; only failures count, so valid clients are never hit by this.
- **Client IP.** Only Fly's `fly-client-ip` header, which Fly's proxy sets and overwrites. `X-Forwarded-For` is never read. Without the header (local development) every caller shares the `unknown` bucket.
- **Web.** A 429 shows a short "slow down" notice (`SlowDownNotice`) for a few seconds.

## Consequences

- Counters live in memory, so they are correct for **one Machine only**. A restart resets them (acceptable: the limits protect the Machine, not a quota).
- With a second Machine each one counts separately, so the effective limit doubles per Machine and a user's requests can land on either. Then the counters must move to a shared store (Postgres, or Redis) or Fly's load balancing must pin callers to a Machine; the limiter is behind a small interface for that reason.
- Counters are keyed by user id or IP only; nothing secret is stored or logged.
