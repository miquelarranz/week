import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { loadConfig } from "./config";
import { createDb } from "./db/client";
import { createGoogleOAuth } from "./google";
import { mcpResourceUrl } from "./handlers/oauth";
import { withMcp } from "./mcp-endpoint";
import { withOAuth } from "./oauth-endpoint";
import { createAuthService } from "./services/auth";
import { createOAuthService } from "./services/oauth";
import { createSpaceService } from "./services/spaces";
import { createTaskService } from "./services/tasks";
import { PgOAuthStore } from "./store/oauth-store.pg";
import { PgSpaceStore } from "./store/space-store.pg";
import { PgTaskStore } from "./store/task-store.pg";
import { PgTokenStore } from "./store/token-store.pg";
import { PgUserStore } from "./store/user-store.pg";
import { withWeb } from "./web";

const config = loadConfig();
const { db, close } = createDb(config.DATABASE_URL);
const baseUrl = config.BASE_URL.replace(/\/+$/, "");
const users = new PgUserStore(db);
const spaces = createSpaceService(new PgSpaceStore(db));
const oauthStore = new PgOAuthStore(db);
const auth = createAuthService(
  new PgTokenStore(db),
  users,
  {
    allowedEmails: config.allowedEmails,
    sessionSecret: config.SESSION_SECRET,
    sessionTtlSeconds: config.SESSION_TTL_SECONDS,
  },
  oauthStore,
);
const oauth = createOAuthService(oauthStore, auth, { resource: mcpResourceUrl(baseUrl) });
const secureCookies = baseUrl.startsWith("https://");
const api = createApp(
  createTaskService(new PgTaskStore(db), undefined, {
    archiveAfterDays: config.ARCHIVE_AFTER_DAYS,
    spaces,
  }),
  {
    auth,
    oauth,
    spaces,
    rateLimits: { limits: config.restRateLimits },
    google: createGoogleOAuth({
      clientId: config.GOOGLE_CLIENT_ID,
      clientSecret: config.GOOGLE_CLIENT_SECRET,
      redirectUri: `${baseUrl}/auth/callback`,
    }),
    cookies: {
      secureCookies,
      afterLoginUrl: config.AFTER_LOGIN_URL,
      sessionTtlSeconds: config.SESSION_TTL_SECONDS,
    },
  },
);

// /mcp is mounted first, so the web app's single-page fallback never sees it.
const withEndpoint = withMcp(withOAuth(api, auth, oauth, { baseUrl, secureCookies }), {
  publicUrl: baseUrl,
});
const app = config.WEB_DIST ? withWeb(withEndpoint, config.WEB_DIST) : withEndpoint;

const server = serve({ fetch: app.fetch, port: config.PORT }, (info) => {
  console.log(`week api listening on :${info.port}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close();
    void close().finally(() => process.exit(0));
  });
}
