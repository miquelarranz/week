# Connect Claude to the remote MCP server

Step by step guide to use your Week tasks from Claude Code against production. Replace `<host>` with the public host (`week.miquelarranz.com`). Never write a real token in a file, a commit, a ticket or a chat.

The endpoint is `https://<host>/mcp` (streamable HTTP, stateless). Every request carries your token and acts as you: you only see and change your own tasks.

## 1. Create a token

1. Sign in at `https://<host>` with an allowed Google account.
2. Open **Settings**, find **Account**, and press **New token**. Name it (for example `claude-code`) and pick the scope `full`.
3. Press **Copy token**. It is shown once, is not stored in the browser, and only its hash is stored on the server. The page also shows an example of the command below with a placeholder where the token goes.

As the owner you can also mint one from the server: `fly ssh console -a <app> -C "node_modules/.bin/tsx src/create-token.ts claude-code"`.

Use the `full` scope for MCP. A `capture` token can only create tasks, so the other tools fail with `403`.

## 2. Register it in Claude Code

Put the token in an environment variable of your shell (not in a file), then add the server:

```sh
read -rs WEEK_API_TOKEN && export WEEK_API_TOKEN   # paste the token, press Enter
claude mcp add --transport http week https://<host>/mcp \
  --scope user \
  --header "Authorization: Bearer $WEEK_API_TOKEN"
```

Note that `claude mcp add` stores the header value in your Claude config (`~/.claude.json`), so keep that file private.

## 3. Check

1. `claude mcp list` shows `week` as connected.
2. In Claude Code, ask "list my backlog" or run `/mcp`. The tools are `add_task`, `list_backlog`, `plan_task`, `list_today`, `complete_task`, `list_archived`, `restore_task`, `change_quadrant`, `edit_task`, `set_status`, `delete_task` (destructive), `reorder_task`, `list_week`, `list_matrix`, `list_spaces` and `move_to_space`. `add_task` and the list tools take an optional `space` (name or id): `add_task` without it uses the default space and says which; the lists without it show all spaces, with the space name on each task. An unknown or archived space is a tool error.
3. If it fails: `401` means the token is missing, mistyped or revoked (create another); `429` means more than 120 requests a minute (wait for `Retry-After`); an unreachable error means the Machine is waking up, retry in a few seconds.

claude.ai and the Claude app do not use a token: add `https://<host>/mcp` as a custom connector instead (see [MCP server](mcp-server.md)).

## Revoke a token

1. In **Settings**, **Account**, find the token in the list (name, scope, created, last used) and press **Revoke**, then confirm.

   The token stops working on its next request. Then remove it from Claude Code: `claude mcp remove week`.

Connectors added in claude.ai are separate: disconnect them with `DELETE /api/oauth/grants/<id>` (ids from `GET /api/oauth/grants`).

## Security

- A `full` token can do everything you can do through the API: read, create, plan, complete and delete your tasks, and create or revoke your tokens. It cannot reach another user's data.
- Only a hash is stored on the server, and the secret never appears in logs. Anyone holding the secret acts as you until it is revoked. It does not expire.
- **If it leaks** (pasted in a chat, committed, shown on a screen): revoke it right away as above, create a new one, and register that one. Check your tasks for changes you did not make. If you cannot sign in to revoke it, the owner removes the address from `ALLOWED_EMAILS` (`docs/adding-a-tester.md`), which locks the account out, tokens included.
- Use one token per client with a clear name, so you can revoke just that one.
