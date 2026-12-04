import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { OAUTH_SEGMENTS } from "./oauth-endpoint";

/** `/api` is accepted as a prefix for every API route. */
export const API_PREFIX = "/api";

/** What `withWeb` needs from the API app: its fetch and its route table. */
interface ApiApp {
  fetch: (request: Request) => Response | Promise<Response>;
  routes: { path: string }[];
}

const firstSegment = (path: string) => path.split("/")[1] ?? "";

/**
 * Wraps the API so one process serves everything:
 * - `/api/*` is the API with the prefix stripped (the web app's default base URL);
 * - API routes also keep working at the root (`/auth/callback`, scripts, the MCP server);
 * - built web files are served from `webRoot`;
 * - a browser navigation (GET/HEAD accepting HTML) to a path that is not an API route gets
 *   `index.html`, so client-side routes like `/capture` survive a reload.
 * `/health` is an API route, so it is never swallowed by the fallback.
 */
export function withWeb(api: ApiApp, webRoot: string): Hono {
  const root = resolve(webRoot);
  const index = readFileSync(resolve(root, "index.html"), "utf8");
  // Middleware registers wildcards ("*", "/tasks/*"); only real endpoints name an API area.
  const apiSegments = new Set(
    api.routes.map((r) => firstSegment(r.path)).filter((s) => s !== "" && s !== "*"),
  );
  apiSegments.add(firstSegment(API_PREFIX));
  // Mounted in front of the API (`withOAuth`), so they are not in its route table.
  for (const segment of OAUTH_SEGMENTS) apiSegments.add(segment);

  const app = new Hono();
  app.mount(API_PREFIX, api.fetch);
  app.use("*", serveStatic({ root }));
  app.use("*", async (c, next) => {
    const navigation =
      (c.req.method === "GET" || c.req.method === "HEAD") &&
      (c.req.header("accept") ?? "").includes("text/html") &&
      !apiSegments.has(firstSegment(c.req.path));
    if (navigation) return c.html(index);
    await next();
  });
  app.all("*", (c) => api.fetch(c.req.raw));
  return app;
}
