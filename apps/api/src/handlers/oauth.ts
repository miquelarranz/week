import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie, setCookie } from "hono/cookie";
import { cors } from "hono/cors";
import { createRateLimiter, rateLimit } from "../rate-limit";
import type { AuthService } from "../services/auth";
import { isValidChallenge, OAUTH_SCOPE, OAuthError, type OAuthService } from "../services/oauth";
import { OAUTH_RETURN_COOKIE, SESSION_COOKIE } from "./require-auth";

/** The MCP server URL under a public base URL. */
export const mcpResourceUrl = (baseUrl: string) => `${baseUrl}/mcp`;

const RETURN_TTL_SECONDS = 600;
const CONSENT_TTL_SECONDS = 600;
const FORM_MAX_BYTES = 8 * 1024;

export interface OAuthEndpointOptions {
  /** Public URL of the API (`BASE_URL`, no trailing slash): the issuer. */
  baseUrl: string;
  secureCookies: boolean;
  /** Requests per client per window; defaults are generous for one person, hostile to scripts. */
  limits?: {
    register?: { limit: number; windowMs: number };
    authorize?: { limit: number; windowMs: number };
    token?: { limit: number; windowMs: number };
  };
  now?: () => number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

const PAGE_HEADERS = {
  "cache-control": "no-store",
  "x-frame-options": "DENY",
  "referrer-policy": "same-origin",
  // No form-action: Chrome applies it to the redirect after the POST, which goes to the client.
  "content-security-policy":
    "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
};

function page(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:28rem;margin:4rem auto;padding:0 1rem}
button{font:inherit;padding:.5rem 1rem;margin-right:.5rem}code{word-break:break-all}</style></head>
<body><h1>${escapeHtml(title)}</h1>${body}</body></html>`;
}

interface AuthorizeRequest {
  clientId: string;
  redirectUri: string;
  responseType: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  state: string | undefined;
  resource: string | undefined;
}

const field = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

function readAuthorize(get: (name: string) => unknown): AuthorizeRequest {
  return {
    clientId: field(get("client_id")) ?? "",
    redirectUri: field(get("redirect_uri")) ?? "",
    responseType: field(get("response_type")) ?? "",
    codeChallenge: field(get("code_challenge")) ?? "",
    codeChallengeMethod: field(get("code_challenge_method")) ?? "",
    state: field(get("state")),
    resource: field(get("resource")),
  };
}

/** The OAuth 2.1 authorization server for MCP connectors (ADR 0008), outside the REST API. */
export function oauthHandlers(
  auth: AuthService,
  oauth: OAuthService,
  options: OAuthEndpointOptions,
) {
  const { baseUrl } = options;
  const app = new Hono();
  const limit = (
    name: "register" | "authorize" | "token",
    fallback: { limit: number; windowMs: number },
  ) => {
    const l = options.limits?.[name] ?? fallback;
    return rateLimit(createRateLimiter(l.limit, l.windowMs, options.now));
  };
  const open = cors({ origin: "*", allowMethods: ["GET", "POST", "OPTIONS"] });

  // --- Discovery ---------------------------------------------------------------------------
  const resourceMetadata = {
    resource: mcpResourceUrl(baseUrl),
    authorization_servers: [baseUrl],
    bearer_methods_supported: ["header"],
    scopes_supported: [OAUTH_SCOPE],
    resource_name: "Week",
  };
  const serverMetadata = {
    issuer: baseUrl,
    authorization_endpoint: `${baseUrl}/authorize`,
    token_endpoint: `${baseUrl}/token`,
    registration_endpoint: `${baseUrl}/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [OAUTH_SCOPE],
  };
  app.use("/.well-known/*", open);
  app.get("/.well-known/oauth-protected-resource", (c) => c.json(resourceMetadata));
  app.get("/.well-known/oauth-protected-resource/mcp", (c) => c.json(resourceMetadata));
  app.get("/.well-known/oauth-authorization-server", (c) => c.json(serverMetadata));

  // --- Dynamic client registration (RFC 7591) ----------------------------------------------
  app.use("/register", open);
  app.use("/register", limit("register", { limit: 20, windowMs: 60 * 60_000 }));
  app.use("/register", bodyLimit({ maxSize: FORM_MAX_BYTES, onError: (c) => tooLarge(c) }));
  app.post("/register", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json(
        { error: "invalid_client_metadata", error_description: "body must be JSON" },
        400,
      );
    }
    const meta = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
    const uris = meta.redirect_uris;
    if (!Array.isArray(uris) || !uris.every((u) => typeof u === "string")) {
      return c.json(
        { error: "invalid_redirect_uri", error_description: "redirect_uris must be strings" },
        400,
      );
    }
    const method = meta.token_endpoint_auth_method;
    if (method !== undefined && method !== "none") {
      return c.json(
        {
          error: "invalid_client_metadata",
          error_description: "only public clients (token_endpoint_auth_method none) are supported",
        },
        400,
      );
    }
    try {
      const client = await oauth.registerClient({
        ...(typeof meta.client_name === "string" ? { name: meta.client_name } : {}),
        redirectUris: uris,
      });
      return c.json(
        {
          client_id: client.id,
          client_name: client.name,
          redirect_uris: client.redirectUris,
          token_endpoint_auth_method: "none",
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          scope: OAUTH_SCOPE,
        },
        201,
        { "cache-control": "no-store" },
      );
    } catch (err) {
      if (err instanceof OAuthError) {
        return c.json({ error: err.code, error_description: err.message }, 400);
      }
      throw err;
    }
  });

  // --- Authorization endpoint --------------------------------------------------------------
  app.use("/authorize", limit("authorize", { limit: 60, windowMs: 10 * 60_000 }));

  const htmlError = (status: 400 | 401 | 403, title: string, message: string) =>
    new Response(page(title, `<p>${escapeHtml(message)}</p>`), {
      status,
      headers: { "content-type": "text/html; charset=utf-8", ...PAGE_HEADERS },
    });

  const redirectBack = (redirectUri: string, params: Record<string, string | undefined>) => {
    const url = new URL(redirectUri);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, v);
    return new Response(null, { status: 302, headers: { location: url.toString() } });
  };

  /**
   * The client and redirect URI are checked first and never redirected to when wrong; every other
   * problem is reported to the (now trusted) redirect URI.
   */
  async function validate(req: AuthorizeRequest) {
    const client = UUID.test(req.clientId)
      ? await oauth.checkClient(req.clientId, req.redirectUri)
      : null;
    if (!client) {
      return { response: htmlError(400, "Cannot connect", "Unknown client or redirect URI.") };
    }
    const fail = (error: string, description: string) => ({
      response: redirectBack(req.redirectUri, {
        error,
        error_description: description,
        state: req.state,
      }),
    });
    if (req.responseType !== "code")
      return fail("unsupported_response_type", "use response_type=code");
    if (req.codeChallengeMethod !== "S256" || !isValidChallenge(req.codeChallenge)) {
      return fail("invalid_request", "PKCE with code_challenge_method=S256 is required");
    }
    if (!oauth.isOwnResource(req.resource)) {
      return fail("invalid_target", "resource must be this MCP server");
    }
    return { client };
  }

  const hidden = (req: AuthorizeRequest, csrf: string) =>
    Object.entries({
      client_id: req.clientId,
      redirect_uri: req.redirectUri,
      response_type: req.responseType,
      code_challenge: req.codeChallenge,
      code_challenge_method: req.codeChallengeMethod,
      state: req.state,
      resource: req.resource,
      csrf,
    })
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => `<input type="hidden" name="${k}" value="${escapeHtml(String(v))}">`)
      .join("");

  async function sessionUser(cookieHeader: string | undefined) {
    return cookieHeader ? auth.verifySession(cookieHeader) : null;
  }

  app.get("/authorize", async (c) => {
    const url = new URL(c.req.url);
    const req = readAuthorize((k) => url.searchParams.get(k));
    const checked = await validate(req);
    if (!checked.client) return checked.response;

    const user = await sessionUser(getCookie(c, SESSION_COOKIE));
    if (!user) {
      // Sign in with Google through the normal flow, which resumes here afterwards.
      setCookie(
        c,
        OAUTH_RETURN_COOKIE,
        auth.signBlob(`/authorize${url.search}`, RETURN_TTL_SECONDS),
        {
          httpOnly: true,
          sameSite: "Lax",
          secure: options.secureCookies,
          path: "/",
          maxAge: RETURN_TTL_SECONDS,
        },
      );
      return c.redirect("/auth/login", 302);
    }

    const host = new URL(req.redirectUri).host;
    const csrf = auth.signBlob(user.id, CONSENT_TTL_SECONDS);
    return c.html(
      page(
        "Connect to Week",
        `<p><strong>${escapeHtml(checked.client.name)}</strong> wants to read and change the tasks of
<strong>${escapeHtml(user.email)}</strong> in Week.</p>
<p>After you approve, it returns to <code>${escapeHtml(host)}</code>.</p>
<form method="post" action="/authorize">${hidden(req, csrf)}
<button type="submit" name="decision" value="approve">Approve</button>
<button type="submit" name="decision" value="deny">Deny</button></form>`,
      ),
      200,
      PAGE_HEADERS,
    );
  });

  app.post(
    "/authorize",
    bodyLimit({ maxSize: FORM_MAX_BYTES, onError: (c) => tooLarge(c) }),
    async (c) => {
      const origin = c.req.header("origin");
      if (origin && origin !== new URL(baseUrl).origin) {
        return htmlError(403, "Cannot connect", "Request came from another site.");
      }
      const form = await c.req.parseBody();
      const req = readAuthorize((k) => form[k]);
      const checked = await validate(req);
      if (!checked.client) return checked.response;

      const user = await sessionUser(getCookie(c, SESSION_COOKIE));
      const csrf = field(form.csrf);
      if (!user || !csrf || auth.openBlob(csrf) !== user.id) {
        return htmlError(
          403,
          "Cannot connect",
          "Your session expired. Start the connection again.",
        );
      }
      if (form.decision !== "approve") {
        return redirectBack(req.redirectUri, {
          error: "access_denied",
          error_description: "the user denied the request",
          state: req.state,
        });
      }
      const code = await oauth.issueCode(user.id, {
        clientId: req.clientId,
        redirectUri: req.redirectUri,
        codeChallenge: req.codeChallenge,
      });
      return redirectBack(req.redirectUri, { code, state: req.state });
    },
  );

  // --- Token endpoint ----------------------------------------------------------------------
  app.use("/token", open);
  app.use("/token", limit("token", { limit: 60, windowMs: 60_000 }));
  app.use("/token", bodyLimit({ maxSize: FORM_MAX_BYTES, onError: (c) => tooLarge(c) }));
  app.post("/token", async (c) => {
    const noStore = { "cache-control": "no-store", pragma: "no-cache" };
    const fail = (status: 400 | 401, code: string, description: string) =>
      c.json({ error: code, error_description: description }, status, noStore);

    const form = await c.req.parseBody();
    const str = (k: string) => field(form[k]);
    const clientId = str("client_id");
    if (!clientId) return fail(400, "invalid_request", "client_id is required");
    if (!UUID.test(clientId) || !(await oauth.findClient(clientId))) {
      return fail(401, "invalid_client", "unknown client");
    }
    if (!oauth.isOwnResource(str("resource"))) {
      return fail(400, "invalid_target", "resource must be this MCP server");
    }

    try {
      const grantType = str("grant_type");
      if (grantType === "authorization_code") {
        const code = str("code");
        const redirectUri = str("redirect_uri");
        const codeVerifier = str("code_verifier");
        if (!code || !redirectUri || !codeVerifier) {
          return fail(400, "invalid_request", "code, redirect_uri and code_verifier are required");
        }
        return c.json(
          await oauth.exchangeCode({ clientId, code, redirectUri, codeVerifier }),
          200,
          noStore,
        );
      }
      if (grantType === "refresh_token") {
        const refreshToken = str("refresh_token");
        if (!refreshToken) return fail(400, "invalid_request", "refresh_token is required");
        return c.json(await oauth.refresh({ clientId, refreshToken }), 200, noStore);
      }
      return fail(400, "unsupported_grant_type", "use authorization_code or refresh_token");
    } catch (err) {
      if (err instanceof OAuthError) return fail(err.status, err.code, err.message);
      throw err;
    }
  });

  return app;
}

function tooLarge(c: { json: (body: unknown, status: 413) => Response }) {
  return c.json({ error: "invalid_request", error_description: "request body too large" }, 413);
}
