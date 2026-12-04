# Adding and removing a tester

Runbook for letting someone else use Week, and for taking them out again. Replace `<app>` with the Fly app name from `fly.toml` and `<host>` with the public host. Never write real emails, tokens or secrets in this file, a commit or a ticket.

## What a tester is

A tester is a Google account on the allowlist. The first time it signs in, the API creates a user row for it. From then on every query is scoped to that user: a tester sees and changes only their own tasks and tokens. The first address in `ALLOWED_EMAILS` is the owner (it also owns the data that existed before multi-user).

## Add a tester

1. **Allow the address in the API.** `ALLOWED_EMAILS` is the whole list, comma-separated and compared case-insensitively. `fly secrets set` replaces the value, so repeat the existing entries (the owner first) and add the new one:

   ```sh
   fly secrets set -a <app> ALLOWED_EMAILS="owner@example.com,existing@example.com,new@example.com"
   ```

   Setting a secret restarts the Machine. `fly secrets list -a <app>` shows that `ALLOWED_EMAILS` is set, but not its value. If you cannot remember the list, check the password manager copy you keep of it.
2. **Add the address as a Google test user.** Google Cloud console > APIs & Services > OAuth consent screen > Audience (Test users) > Add users. While the app is in "Testing" mode Google refuses any account that is not listed, even if the API would accept it.
3. **Tell them the URL**: `https://<host>`. They click "Sign in with Google" and pick the account you added.
4. **Check.** `fly logs -a <app>` shows no errors, and the tester sees the empty first-run screen. If they get "not allowed", the address is missing from `ALLOWED_EMAILS` (typo, or the secret was replaced without it). If Google shows an "access blocked" page, step 2 is missing.

### Limits

Google "Testing" mode allows up to 100 listed test users. Listed users may also see an "unverified app" warning (Advanced > Go to app); that is expected. In Testing mode Google may expire the grant after 7 days, so a tester may have to sign in again. Moving to "In production" with only the basic sign-in scopes (`openid`, `email`, `profile`) needs no Google review, but then Google lets any account reach the consent screen. The allowlist still blocks everyone not on it.

## A tester's own personal access token (for MCP)

Tokens belong to the user who creates them and only reach that user's data. A signed-in tester manages their own in the web app, with no command line:

1. Signed in at `https://<host>`, open **Settings**, and in the **Account** section press **New token**. Give it a name (up to 100 characters) and a scope: `full` for MCP, `capture` for a phone shortcut or the Android widget.
2. Copy the secret (`wk_...`) with **Copy token**. It is shown once, is not kept anywhere in the browser, and only its hash is stored. Press **Done** to hide it for good.
3. The list shows each active token with its scope, created date and last used date (updated at most once a minute). To revoke one, press **Revoke** and confirm; it stops working at once. If a tester loses a secret, revoke that token and create another.
4. If the Account section cannot load or create tokens, the page says why (for example the server is unreachable); retry, and check `fly logs -a <app>` for `503`.
5. Register it with Claude Code, exporting the token in the shell first (never in a file):

   ```sh
   export WEEK_API_TOKEN=wk_...
   claude mcp add week --scope user \
     --env WEEK_API_URL=https://<host> --env WEEK_API_TOKEN="$WEEK_API_TOKEN" \
     -- pnpm --silent --dir /absolute/path/to/week --filter @week/mcp start
   ```

As the owner you can also mint one for a user who has already signed in once: `fly ssh console -a <app> -C "node_modules/.bin/tsx src/create-token.ts <name> --email <address>"`. Send the secret over a private channel.

## Remove a tester

1. Remove the address from `ALLOWED_EMAILS` (set the list again without it):

   ```sh
   fly secrets set -a <app> ALLOWED_EMAILS="owner@example.com,existing@example.com"
   ```

   Do not remove the first entry: it is the owner.
2. Optionally remove them from the Google test users (OAuth consent screen > Audience).

**What happens.** The allowlist is checked on every request, so once the Machine has restarted their session cookie and their tokens stop working (`401`/`403`) and they cannot sign in again. Nothing is deleted: their user row, tasks, tokens and rollover state stay in the database, and adding the same address back restores access to the same data.

## Delete a tester's data

Only do this when the tester asked for it or you are sure you will not add them back. First remove them from the allowlist (above) so they cannot create new data while you delete.

> **DESTRUCTIVE. IRREVERSIBLE.** This deletes the user and everything they own. There is no soft delete and the foreign keys do not cascade, so the order below matters. Take a backup first (`pg_dump`, or your provider backup), run it against the right database, and check the email twice.

Connect to the production database (for example `fly mpg connect -a <app>`, or a `psql "$DATABASE_URL"` over a `fly proxy` tunnel), then run:

```sql
BEGIN;

-- Set the address (lower case) once; every statement uses it.
CREATE TEMP TABLE target AS
  SELECT id FROM users WHERE email = 'tester@example.com';

-- Must show exactly one row. If it shows none, ROLLBACK; and stop.
SELECT id, email FROM users WHERE id IN (SELECT id FROM target);

DELETE FROM tasks               WHERE user_id IN (SELECT id FROM target);
DELETE FROM access_tokens       WHERE user_id IN (SELECT id FROM target);
DELETE FROM user_rollover_state WHERE user_id IN (SELECT id FROM target);
DELETE FROM users               WHERE id      IN (SELECT id FROM target);

-- Check the counts above look right, then COMMIT; otherwise ROLLBACK;
COMMIT;
```

Never run it for the owner's address: that deletes the data that predates multi-user. If you add a table with a `user_id` column, add its `DELETE` here, before the `users` one.

## Privacy note (tell testers)

- The app shows each person only their own tasks, and the API refuses every other user's ids (`404`). This is enforced and tested (`apps/api/src/isolation.test.ts`).
- The owner runs the service and has access to the database, so they can technically read every task. Tasks are not end-to-end encrypted. Do not put anything in Week you would not want the owner to be able to read.
- Data lives in the Fly.io Postgres database and Google only provides the sign-in (email and name). Ask the owner to delete your data at any time.
