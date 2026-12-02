import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { WeekApiError, WeekClient } from "./client";
import { createServer } from "./server";

try {
  const client = new WeekClient({
    baseUrl: process.env.WEEK_API_URL,
    token: process.env.WEEK_API_TOKEN,
  });
  await createServer(client).connect(new StdioServerTransport());
} catch (err) {
  // stdout is the protocol channel; report on stderr.
  console.error(err instanceof WeekApiError ? err.message : err);
  process.exit(1);
}
