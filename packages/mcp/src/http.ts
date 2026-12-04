import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { WeekApiError, WeekClient } from "./client";
import { createServer } from "./server";

export interface HttpHandlerOptions {
  /** Base URL of the Week REST API. */
  baseUrl: string;
  fetch?: typeof fetch;
}

const TOKEN_PREFIX = "wk_";
const UNAUTHORIZED = { "www-authenticate": 'Bearer realm="week"' };

function jsonError(status: number, message: string, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function bearerToken(request: Request): string | undefined {
  const match = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "");
  const token = match?.[1];
  return token?.startsWith(TOKEN_PREFIX) ? token : undefined;
}

/**
 * Stateless streamable-HTTP handler: every request carries its own bearer token, which is
 * validated against the REST API (`GET /me`) and then used to call the API as that token's user.
 * Nothing is kept between requests, so the process can stop and start freely.
 */
export function createHttpHandler(options: HttpHandlerOptions) {
  return async (request: Request): Promise<Response> => {
    const token = bearerToken(request);
    if (!token) {
      return jsonError(
        401,
        "Missing or malformed Authorization: Bearer wk_... header.",
        UNAUTHORIZED,
      );
    }
    const client = new WeekClient({
      baseUrl: options.baseUrl,
      token,
      ...(options.fetch ? { fetch: options.fetch } : {}),
    });
    try {
      await client.timezone();
    } catch (err) {
      if (err instanceof WeekApiError && err.message.includes("rejected the token")) {
        return jsonError(401, "Invalid or revoked token.", UNAUTHORIZED);
      }
      return jsonError(502, err instanceof WeekApiError ? err.message : "Upstream API error.");
    }

    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
    const server = createServer(client);
    await server.connect(transport);
    try {
      return await transport.handleRequest(request);
    } finally {
      // JSON mode: the response is already buffered, so closing is safe.
      void server.close();
    }
  };
}
