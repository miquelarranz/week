# 0008: OAuth sign-in for the remote MCP endpoint

Status: accepted (2026-12-04), implemented in MIQ-67

claude.ai and the Claude app add `https://week.miquelarranz.com/mcp` as a custom connector. They cannot send a personal access token header; they sign the person in with OAuth. The API is its own authorization server and reuses the existing Google sign-in and email allowlist (no second login).

## What the specifications and Claude require

Sources read on 2026-12-04: the MCP authorization specification (version 2025-11-25) and Claude's "Authentication for connectors" documentation (claude.com/docs/connectors/building/authentication).

MCP authorization (2025-11-25):

- The MCP server is an OAuth 2.1 resource server and MUST implement protected resource metadata (RFC 9728), with `authorization_servers` listing at least one issuer. It MUST say where the metadata is, either in the `resource_metadata` parameter of the `WWW-Authenticate` header of a `401`, or at a well-known URI (`/.well-known/oauth-protected-resource`, optionally with the MCP path appended).
- The authorization server MUST offer RFC 8414 metadata (`/.well-known/oauth-authorization-server`) or OpenID discovery. Clients SHOULD use Client ID Metadata Documents; dynamic client registration (RFC 7591) is optional but Claude uses it by default.
- PKCE is mandatory and clients must use `S256`; the authorization server advertises `code_challenge_methods_supported`.
- Clients send the `resource` parameter (RFC 8707) to `/authorize` and `/token`. The token must be bound to this server as audience: the server must not accept tokens issued for anything else and must not pass tokens through.
- Access tokens go in the `Authorization: Bearer` header only, never the query string. Redirect URIs must be `https` or loopback `http`. Public clients must get rotated refresh tokens. A consent screen must show the client name and the redirect host.

Claude (claude.ai, Desktop, mobile, Claude Code):

- A `401` is required to start sign-in; a `WWW-Authenticate` header on a `200` is ignored.
- The `resource` in the metadata must equal the MCP URL exactly as the person typed it (`https://week.miquelarranz.com/mcp`). Claude uses only the first entry of `authorization_servers`.
- The hosted apps use one callback: `https://claude.ai/api/mcp/auth_callback` (the docs say it may later move to a `claude.com` host). Claude Code uses a loopback redirect on a changing port (`http://localhost:PORT/callback`, `http://127.0.0.1:PORT/callback`), so loopback URIs must match with the port ignored.
- DCR registers Claude as a public client (`token_endpoint_auth_method: none`). `/token` must accept `application/x-www-form-urlencoded`, `/register` takes JSON. Refresh failures must be `invalid_grant`. Claude refreshes on a `401` and up to five minutes before expiry, and gives discovery, registration and token endpoints 10 seconds.
- Anthropic's servers call the discovery endpoints from their published IP range, so nothing may block them (Fly has no WAF in front).

## Decision

- **Where.** The OAuth endpoints live in the API process, in front of the REST API (`src/oauth-endpoint.ts`, `src/handlers/oauth.ts`): `GET /.well-known/oauth-protected-resource` (also `/mcp` suffixed), `GET /.well-known/oauth-authorization-server`, `POST /register`, `GET`/`POST /authorize`, `POST /token`. They are outside `createApp` because they answer in OAuth's error format and need no session. The issuer is `BASE_URL`; the resource is `${BASE_URL}/mcp`. The `401` from `/mcp` carries `WWW-Authenticate: Bearer realm="week", resource_metadata="..."` (plus `error="invalid_token"` when a token was sent and refused).
- **Clients.** Open dynamic registration of public clients only (no secrets), stored in `oauth_clients`. At most five redirect URIs, each `https` or `http` on `localhost`/`127.0.0.1`/`[::1]`, no fragment or credentials. Matching at `/authorize` is exact, except for loopback URIs, which ignore the port. A wrong client id or redirect URI is an HTML error page and never redirects; every other error goes to the registered redirect URI. Registration is open on purpose (the client cannot be known in advance); what protects the data is that approving needs the allowlisted Google account. Registration is rate limited (20 per hour per client address) and bodies are capped at 8 KiB.
- **Sign-in.** `/authorize` without a session stores the authorize URL in a signed, 10-minute cookie (`week_oauth_return`) and sends the browser to `/auth/login`. The existing callback checks the allowlist as before; on success it resumes at `/authorize`, on refusal it behaves exactly as for the web app (`?signin=not_allowed`, no session, no code). With a session, a consent page names the client and the redirect host and the person approves or denies. The POST is protected by a signed per-user token (CSRF), an `Origin` check and the `SameSite=Lax` session cookie, and every parameter is validated again. The page sets `frame-ancestors 'none'` and `Referrer-Policy: same-origin`: with `no-referrer` Chrome sends `Origin: null` on the form post, which the `Origin` check rightly rejects. With `same-origin` the browser sends the real origin on the same-origin post and nothing to other sites. An opaque (`null`) or foreign `Origin` is still refused; there is no exception for it.
- **Codes.** 32 random bytes, valid 60 seconds, bound to client, redirect URI, user and PKCE challenge, stored hashed (SHA-256). `S256` only; `plain` and missing challenges are refused. Spending a code is one atomic `UPDATE`, so concurrent exchanges cannot both win. A replayed code revokes every token issued from it.
- **Tokens.** Access tokens (`wk_oa_...`) last one hour; refresh tokens (`wk_or_...`) last 30 days and rotate on every use. Both are random, stored only as SHA-256 hashes, and bound to the user and client. Both start with `wk_` so the existing `/mcp` handler accepts them. A refresh token that is used twice means it leaked: the whole grant (all its tokens) is revoked. Tokens are looked up on every request, together with the user's allowlist check, so removing an email locks out its connectors at once.
- **Grants and revocation.** One approval is one grant (`grant_id` on codes and tokens). `GET /oauth/grants` lists the signed-in user's connectors and `DELETE /oauth/grants/{id}` disconnects one (404 for another user's grant). These are normal routes, scoped by user, with isolation tests. Personal access tokens are revoked as before.
- **Scope.** Connector tokens get the scope `mcp`, which `requireAuth` limits to exactly the calls the MCP tools make: `GET /me`, `GET`/`POST /tasks`, `PUT /tasks/{id}/planned-date` and `PUT /tasks/{id}/status`. Everything else, including `/tokens`, `/oauth/grants` and `PATCH /me`, answers `403`. This follows ADR 0007 (an allowlist, so new routes are refused by default). `mcp` is not a value of `access_tokens.scope`, so a personal token cannot be created with it.
- **Audience.** The `resource` parameter is accepted when absent or equal to `${BASE_URL}/mcp` (trailing slash ignored) and refused otherwise (`invalid_target`). Tokens are opaque and only meaningful to this server.
- **Personal access tokens** (`wk_...`) are unchanged on `/mcp` and on the REST API.
- **Rate limits.** In memory per client address (`fly-client-ip`), like `/mcp`: `/register` 20 per hour, `/authorize` 60 per 10 minutes, `/token` 60 per minute. `429` with `Retry-After`. A restart resets the counters (one Machine).
- **Storage.** Migration `0007_oauth` adds `oauth_clients`, `oauth_codes` and `oauth_tokens` only; it changes no existing table, so it is safe on the production database (tested on a populated database in `migrate.pg.test.ts`). Only hashes of codes and tokens are stored. Redirect URIs are a JSON array in a text column (standard Postgres only).
- **Logging.** Nothing in this flow logs codes, tokens, verifiers or headers.

## Consequences

- Expired codes and unused clients are not deleted automatically; the volume is bounded by the rate limits and is tiny for one person. A cleanup job can come later if it matters.
- There is no web UI for disconnecting yet; the REST routes exist. Until then, `DELETE /oauth/grants/{id}` with a personal token or the session does it.
- Client ID Metadata Documents are not supported; Claude falls back to dynamic registration. Confidential clients and other scopes are not supported.
- Rotating refresh tokens with strict reuse detection means two simultaneous refreshes of the same token revoke the grant; the person just connects again.
- Claude's connector surface is verified by hand on a deployed instance (it needs the public URL and Google); automated tests cover the whole flow with the Google double.
