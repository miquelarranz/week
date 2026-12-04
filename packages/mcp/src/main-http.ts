import { serve } from "@hono/node-server";
import { createHttpHandler } from "./http";

const baseUrl = process.env.WEEK_API_URL?.trim();
if (!baseUrl) {
  console.error("WEEK_API_URL is not set (for example http://localhost:3000).");
  process.exit(1);
}

const handler = createHttpHandler({ baseUrl });
const port = Number(process.env.PORT ?? 3001);

serve({ port, fetch: (request) => handler(request) }, (info) => {
  // Never log request headers or tokens.
  console.error(`Week MCP (HTTP) listening on :${info.port}, API ${baseUrl}`);
});
