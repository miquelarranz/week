import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { loadConfig } from "./config";
import { createDb } from "./db/client";
import { createGoogleOAuth } from "./google";
import { loadOwnerId, resolveOwnerEmail } from "./owner";
import { createAuthService } from "./services/auth";
import { createTaskService } from "./services/tasks";
import { PgTaskStore } from "./store/task-store.pg";
import { PgTokenStore } from "./store/token-store.pg";
import { PgUserStore } from "./store/user-store.pg";
import { withWeb } from "./web";

const config = loadConfig();
const { db, close } = createDb(config.DATABASE_URL);
const baseUrl = config.BASE_URL.replace(/\/+$/, "");
// Until per-request users arrive (MIQ-63) everything belongs to the owner the release created.
const ownerId = await loadOwnerId(new PgUserStore(db), resolveOwnerEmail(process.env));
const api = createApp(createTaskService(new PgTaskStore(db), undefined, ownerId), {
  auth: createAuthService(new PgTokenStore(db), {
    allowedEmail: config.ALLOWED_EMAIL,
    sessionSecret: config.SESSION_SECRET,
    sessionTtlSeconds: config.SESSION_TTL_SECONDS,
    userId: ownerId,
  }),
  google: createGoogleOAuth({
    clientId: config.GOOGLE_CLIENT_ID,
    clientSecret: config.GOOGLE_CLIENT_SECRET,
    redirectUri: `${baseUrl}/auth/callback`,
  }),
  cookies: {
    secureCookies: baseUrl.startsWith("https://"),
    afterLoginUrl: config.AFTER_LOGIN_URL,
    sessionTtlSeconds: config.SESSION_TTL_SECONDS,
  },
});

const app = config.WEB_DIST ? withWeb(api, config.WEB_DIST) : api;

const server = serve({ fetch: app.fetch, port: config.PORT }, (info) => {
  console.log(`week api listening on :${info.port}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close();
    void close().finally(() => process.exit(0));
  });
}
