import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { loadConfig } from "./config";
import { createDb } from "./db/client";
import { createTaskService } from "./services/tasks";
import { PgTaskStore } from "./store/task-store.pg";

const config = loadConfig();
const { db, close } = createDb(config.DATABASE_URL);
const app = createApp(createTaskService(new PgTaskStore(db)));

const server = serve({ fetch: app.fetch, port: config.PORT }, (info) => {
  console.log(`week api listening on :${info.port}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close();
    void close().finally(() => process.exit(0));
  });
}
