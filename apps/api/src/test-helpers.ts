import { createApp } from "./app";
import type { GoogleOAuth, GoogleProfile } from "./google";
import { type AuthService, createAuthService } from "./services/auth";
import { DEFAULT_USER_ID, type TaskService } from "./services/tasks";
import { MemoryTokenStore } from "./store/token-store.memory";
import { MemoryUserStore } from "./store/user-store.memory";

export const ALLOWED_EMAIL = "me@example.com";
export const SESSION_TTL_SECONDS = 3600;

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

/** Builds the app with in-memory auth and returns a `request` that sends a valid token. */
export async function createTestApp(
  service: TaskService,
  now?: () => number,
  allowedEmails: string[] = [ALLOWED_EMAIL],
) {
  const tokens = new MemoryTokenStore();
  const users = new MemoryUserStore();
  users.add({ id: DEFAULT_USER_ID, email: ALLOWED_EMAIL, name: "me" });
  const google = new FakeGoogle();
  const auth: AuthService = createAuthService(tokens, users, {
    allowedEmails,
    sessionSecret: "test-secret-test-secret-test-secret-1234",
    sessionTtlSeconds: SESSION_TTL_SECONDS,
    now,
  });
  const app = createApp(service, {
    auth,
    google,
    cookies: { secureCookies: false, afterLoginUrl: "/", sessionTtlSeconds: SESSION_TTL_SECONDS },
  });
  const { token } = await auth.createToken(DEFAULT_USER_ID, "test");
  const request = (path: string, init: RequestInit = {}) =>
    app.request(path, {
      ...init,
      headers: { authorization: `Bearer ${token}`, ...(init.headers as Record<string, string>) },
    });
  return { app, auth, google, tokens, users, token, request };
}
