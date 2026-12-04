import { writeFileSync } from "node:fs";
import { createApp } from "./app";
import { createAuthService } from "./services/auth";
import { createTaskService, DEFAULT_USER_ID } from "./services/tasks";
import { MemoryTaskStore } from "./store/task-store.memory";
import { MemoryTokenStore } from "./store/token-store.memory";

/** Writes the OpenAPI document to the path in argv[2]. The web client types are generated from it. */
const app = createApp(createTaskService(new MemoryTaskStore()), {
  auth: createAuthService(new MemoryTokenStore(), {
    allowedEmail: "x@example.com",
    sessionSecret: "x".repeat(32),
    sessionTtlSeconds: 1,
    userId: DEFAULT_USER_ID,
  }),
  google: {
    authorizationUrl: () => "",
    exchangeCode: () => Promise.reject(new Error("not used")),
  },
  cookies: { secureCookies: false, afterLoginUrl: "/", sessionTtlSeconds: 1 },
});
const doc = app.getOpenAPIDocument({
  openapi: "3.0.3",
  info: { title: "Week API", version: "0.0.0" },
});
writeFileSync(process.argv[2] ?? "openapi.json", `${JSON.stringify(doc, null, 2)}\n`);
