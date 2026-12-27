import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { SERVER_PATH_SEGMENTS } from "@week/shared";
import { Hono } from "hono";
import { error } from "./handlers/errors";

/** `/api` is accepted as a prefix for every API route. */
export const API_PREFIX = "/api";

/** What `withWeb` needs from the API app: its fetch. */
interface ApiApp {
  fetch: (request: Request) => Response | Promise<Response>;
}

const firstSegment = (path: string) => path.split("/")[1] ?? "";
const lastSegment = (path: string) => path.split("/").pop() ?? "";

/**
 * Wraps the API so one process serves everything:
 * - `/api/*` is the API with the prefix stripped (the web app's default base URL);
 * - API routes also keep working at the root (`/auth/callback`, scripts, the MCP server);
 * - built web files are served from `webRoot`;
 * - a browser navigation (GET/HEAD accepting HTML) gets `index.html`, so every client-side route
 *   (`/week`, `/tasks/abc`, `/capture`) survives a reload and a pasted link, except:
 *   - the server's own areas (`SERVER_PATH_SEGMENTS`: `/api`, `/auth`, `/mcp`, `/.well-known`,
 *     `/health`, `/status`, the OAuth endpoints), which keep their own behaviour;
 *   - paths that name a file (`/assets/app.js`, `/favicon.ico`): a missing one is a 404, not HTML.
 *   `/tasks` and `/metrics` are both a view and an API area; the `Accept` header tells them apart (API clients
 *   never ask for HTML).
 */
export function withWeb(api: ApiApp, webRoot: string): Hono {
  const root = resolve(webRoot);
  const index = readFileSync(resolve(root, "index.html"), "utf8");

  const app = new Hono();
  app.mount(API_PREFIX, api.fetch);
  app.use("*", serveStatic({ root }));
  app.use("*", async (c, next) => {
    const path = c.req.path;
    const server = SERVER_PATH_SEGMENTS.has(firstSegment(path));
    const readsPage = c.req.method === "GET" || c.req.method === "HEAD";
    // Looks like a file: not a view. The API's own root file stays with the API.
    const file = lastSegment(path).includes(".") && path !== "/openapi.json";
    if (readsPage && !server && file) {
      return c.json(error("not_found", "file not found"), 404);
    }
    if (readsPage && !server && (c.req.header("accept") ?? "").includes("text/html")) {
      return c.html(index);
    }
    await next();
  });
  app.all("*", (c) => api.fetch(c.req.raw));
  return app;
}
