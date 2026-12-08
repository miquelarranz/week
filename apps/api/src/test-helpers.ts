import { createApp } from "./app";
import type { GoogleOAuth, GoogleProfile } from "./google";
import { mcpResourceUrl } from "./handlers/oauth";
import { withOAuth } from "./oauth-endpoint";
import type { RestRateLimits } from "./rate-limit";
import { type AuthService, createAuthService } from "./services/auth";
import { createOAuthService } from "./services/oauth";
import { createSpaceService } from "./services/spaces";
import { createTaskService, DEFAULT_USER_ID, type TaskService } from "./services/tasks";
import { MemoryOAuthStore } from "./store/oauth-store.memory";
import { MemorySpaceStore } from "./store/space-store.memory";
import { MemoryTaskStore } from "./store/task-store.memory";
import { MemoryTokenStore } from "./store/token-store.memory";
import { MemoryUserStore } from "./store/user-store.memory";

export const ALLOWED_EMAIL = "me@example.com";
export const OTHER_EMAIL = "second@example.com";
/** Fixed id of the second test user. */
export const OTHER_USER_ID = "00000000-0000-7000-8000-000000000002";
export const SESSION_TTL_SECONDS = 3600;
/** Public URL of the test app (the OAuth issuer). */
export const BASE_URL = "https://week.test";

/** A Google double: `profile` is what the next code exchange returns; `fail` makes it throw. */
export class FakeGoogle implements GoogleOAuth {
  profile: GoogleProfile = { email: ALLOWED_EMAIL, emailVerified: true };
  fail = false;
  authorizationUrl(state: string): string {
    return `https://accounts.example/auth?state=${state}`;
  }
  async exchangeCode(): Promise<GoogleProfile> {
    if (this.fail) throw new Error("google refused");
    return this.profile;
  }
}

/**
 * In-memory task and space stores that know each other, so tasks can be moved, counted and
 * filtered by space. Pass `spaceStore` to `createTestApp` (last argument) and
 * `createTaskService(tasks, undefined, { spaces })` for the task service.
 */
export function createMemoryBackend() {
  const tasks = new MemoryTaskStore();
  const spaceStore = new MemorySpaceStore(tasks);
  const spaces = createSpaceService(spaceStore);
  return { tasks, spaceStore, spaces, service: createTaskService(tasks, undefined, { spaces }) };
}

/** Builds the app with in-memory auth and returns a `request` that sends a valid token. */
export async function createTestApp(
  service: TaskService,
  now?: () => number,
  allowedEmails: string[] = [ALLOWED_EMAIL],
  /** Ids of the two test users; Postgres tests pass the ids they seeded. */
  ids: { user: string; other: string } = { user: DEFAULT_USER_ID, other: OTHER_USER_ID },
  /** Also create a second allowed user (see `createTwoUserApp`). */
  withOther = false,
  /** REST rate limits (defaults when unset). */
  rateLimits?: RestRateLimits,
  /** The space store behind the app (see `createMemoryBackend` to share it with the task service). */
  spaceStore: MemorySpaceStore = new MemorySpaceStore(),
) {
  const tokens = new MemoryTokenStore();
  const users = new MemoryUserStore();
  users.add({ id: ids.user, email: ALLOWED_EMAIL, name: "me" });
  if (withOther) users.add({ id: ids.other, email: OTHER_EMAIL, name: "other" });
  await spaceStore.seedDefaults(ids.user);
  if (withOther) await spaceStore.seedDefaults(ids.other);
  const spaces = createSpaceService(spaceStore);
  const google = new FakeGoogle();
  const oauthStore = new MemoryOAuthStore();
  const auth: AuthService = createAuthService(
    tokens,
    users,
    {
      allowedEmails,
      sessionSecret: "test-secret-test-secret-test-secret-1234",
      sessionTtlSeconds: SESSION_TTL_SECONDS,
      now,
    },
    oauthStore,
  );
  const oauth = createOAuthService(oauthStore, auth, { resource: mcpResourceUrl(BASE_URL), now });
  const app = createApp(service, {
    auth,
    oauth,
    spaces,
    google,
    rateLimits: { limits: rateLimits, now },
    cookies: { secureCookies: false, afterLoginUrl: "/", sessionTtlSeconds: SESSION_TTL_SECONDS },
  });
  const { token } = await auth.createToken(ids.user, "test");
  const otherToken = withOther ? (await auth.createToken(ids.other, "test")).token : "";
  const requestWith =
    (secret: string) =>
    (path: string, init: RequestInit = {}) =>
      app.request(path, {
        ...init,
        headers: { authorization: `Bearer ${secret}`, ...(init.headers as Record<string, string>) },
      });
  const request = requestWith(token);
  /** The second user: same app, a different token. Use it to check a route is scoped by user. */
  const other = { id: ids.other, token: otherToken, request: requestWith(otherToken) };
  /** The OAuth endpoints in front of the API, as `server.ts` wires them (`/authorize`, `/token`...). */
  const front = withOAuth(app, auth, oauth, { baseUrl: BASE_URL, secureCookies: false, now });
  return { app, front, auth, oauth, oauthStore, google, tokens, users, token, request, other };
}

/**
 * Two signed-in users on one app, for isolation tests: `request` acts as user A, `other.request`
 * as user B. Use it for every new route: create data as A, then check B gets 404 or an empty list.
 */
export function createTwoUserApp(
  service: TaskService,
  now?: () => number,
  ids?: { user: string; other: string },
  spaceStore?: MemorySpaceStore,
) {
  return createTestApp(
    service,
    now,
    [ALLOWED_EMAIL, OTHER_EMAIL],
    ids,
    true,
    undefined,
    spaceStore,
  );
}
