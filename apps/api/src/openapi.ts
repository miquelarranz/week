import { writeFileSync } from "node:fs";
import { createApp } from "./app";
import { createAuthService } from "./services/auth";
import { createOAuthService } from "./services/oauth";
import { createSpaceService } from "./services/spaces";
import { createTaskService } from "./services/tasks";
import { MemoryOAuthStore } from "./store/oauth-store.memory";
import { MemorySpaceStore } from "./store/space-store.memory";
import { MemoryTaskStore } from "./store/task-store.memory";
import { MemoryTokenStore } from "./store/token-store.memory";
import { MemoryUserStore } from "./store/user-store.memory";

/** Writes the OpenAPI document to the path in argv[2]. The web client types are generated from it. */
const auth = createAuthService(new MemoryTokenStore(), new MemoryUserStore(), {
  allowedEmails: ["x@example.com"],
  sessionSecret: "x".repeat(32),
  sessionTtlSeconds: 1,
});
const app = createApp(createTaskService(new MemoryTaskStore()), {
  auth,
  oauth: createOAuthService(new MemoryOAuthStore(), auth, { resource: "http://localhost/mcp" }),
  spaces: createSpaceService(new MemorySpaceStore()),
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
