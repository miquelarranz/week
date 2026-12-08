# MCP server (Claude Code)

`packages/mcp` exposes `add_task`, `list_backlog`, `plan_task`, `list_today`, `complete_task`, `list_archived`, `restore_task`, `change_quadrant`, `edit_task`, `set_status`, `delete_task` (destructive), `reorder_task`, `list_week`, `list_matrix`, `list_spaces` and `move_to_space` over stdio and HTTP (details in `packages/mcp/CLAUDE.md`). Create a token, then register it. Against production, use `https://week.miquelarranz.com` as the URL (for a local API, `http://localhost:3000`):

Spaces: `add_task` and the list tools take an optional `space` (name or id): `add_task` without it uses the default space and says which; the lists without it show all spaces, with the space name on each task. An unknown or archived space is a tool error.

```sh
claude mcp add week --scope user \
  --env WEEK_API_URL=https://week.miquelarranz.com --env WEEK_API_TOKEN="$WEEK_API_TOKEN" \
  -- pnpm --silent --dir /absolute/path/to/week --filter @week/mcp start
```

`WEEK_API_TOKEN` is a personal access token (see [authentication](authentication.md)): create it with `pnpm --filter @week/api token:create <name>` against a local database, or with `POST /tokens` or the `fly ssh console` command in the deploy runbook against production. Export it in your shell before running the command above. Never write it in a file or commit it.

Over HTTP (no local process per client): run `WEEK_API_URL=https://week.miquelarranz.com pnpm --filter @week/mcp start:http` (port `PORT`, default 3001), then `claude mcp add --transport http week http://localhost:3001/mcp --header "Authorization: Bearer $WEEK_API_TOKEN"`. Each request carries its own token, which is validated against the API and used as that user; the server is stateless.

Full guide (create a token, register, check, revoke, what to do if it leaks): [`docs/connect-claude-remote-mcp.md`](connect-claude-remote-mcp.md).

Production already serves it: the API process mounts the same handler at `https://week.miquelarranz.com/mcp` (no separate service, nothing to deploy beyond the normal image). Register it with `claude mcp add --transport http week https://week.miquelarranz.com/mcp --header "Authorization: Bearer $WEEK_API_TOKEN"`. Without a valid token (or with `GET /mcp` and no credentials) it answers `401`; more than 120 requests a minute from one client get `429` with `Retry-After`; bodies over 32 KiB get `413`.

## Connect from claude.ai and the Claude app (OAuth)

In claude.ai go to Settings, Connectors, Add custom connector, and enter `https://week.miquelarranz.com/mcp` (leave the client id and secret empty: Claude registers itself). Google asks you to sign in, Week shows a page naming the client, and you approve. The tools then work as your user. Only an email on `ALLOWED_EMAILS` can approve.

The API is its own OAuth authorization server ([ADR 0008](decisions/0008-mcp-oauth.md)): `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`, `POST /register` (dynamic client registration), `/authorize` (PKCE `S256` only, through the Google sign-in) and `POST /token`. The consent form only accepts a post that carries this server's own `Origin`, so the consent page is served with `Referrer-Policy: same-origin`. Access tokens last an hour, refresh tokens 30 days and rotate; both are stored hashed and bound to your user. Connector tokens can only make the calls the MCP tools make (`403` elsewhere). List your connectors with `GET /oauth/grants` and disconnect one with `DELETE /oauth/grants/{id}`. The endpoints are rate limited (`/register` 20 per hour, `/authorize` 60 per 10 minutes, `/token` 60 per minute per client). Personal access tokens keep working unchanged.

The REST routes are rate limited too ([ADR 0009](decisions/0009-rest-rate-limits.md)): per user 600 a minute, per IP 120 a minute for requests without credentials, `/auth/*` 30 a minute, token creation 30 an hour, capture tokens 60 a minute. Over the limit: `429` with `Retry-After`; the web app shows a short slow-down notice. Override with `RATE_LIMIT_USER_PER_MINUTE`, `RATE_LIMIT_IP_PER_MINUTE`, `RATE_LIMIT_AUTH_PER_MINUTE`, `RATE_LIMIT_TOKEN_CREATE_PER_HOUR`, `RATE_LIMIT_CAPTURE_PER_MINUTE` (`0` disables one). Counters are in memory, for a single Machine. No new environment variables: the issuer is `BASE_URL`, so it must be the public `https://` URL in production.

More in [`packages/mcp/CLAUDE.md`](../packages/mcp/CLAUDE.md).
