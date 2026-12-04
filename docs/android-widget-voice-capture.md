# Android widget: add a task by voice

A home-screen widget that asks for a spoken sentence and sends it to Week as a new backlog task. No app to build: it uses the free [HTTP Shortcuts](https://http-shortcuts.rmy.ch/) app (recommended) or Tasker. The widget holds a **capture-only token**, which can only create backlog tasks, so a lost phone exposes nothing else ([ADR 0007](decisions/0007-token-scopes.md)).

> Status: written from the API contract. Manual validation on the Pixel is still to be done by the assignee; record the result in [Tested on](#tested-on).

Placeholders below look like `wk_<your-capture-token>`. Never paste a real token into this repo, an issue or a chat.

## 1. Create the capture token

Use a separate token per device so you can revoke one without touching the others.

From the repo, against the production database:

```sh
pnpm --filter @week/api token:create pixel-widget --scope capture
```

Or through the API, signed in as yourself with a full token:

```sh
curl -X POST https://week.miquelarranz.com/tokens \
  -H "Authorization: Bearer wk_<your-full-token>" \
  -H "Content-Type: application/json" \
  -d '{"name": "pixel-widget", "scope": "capture"}'
```

The secret (`wk_...`) is shown once; only its hash is stored. Copy it straight into the phone's password manager or the app, and do not keep it anywhere else.

## 2. HTTP Shortcuts setup

1. Install **HTTP Shortcuts** from Google Play or F-Droid.
2. Tap **+**, then **Regular Shortcut**. Name it `Week capture`.
3. Under **Basic Request Settings**:
   - Method: `POST`
   - URL: `https://week.miquelarranz.com/tasks`
4. Under **Request Headers**, add:
   - `Authorization`: `Bearer wk_<your-capture-token>`
5. Under **Request Body**, choose **Custom Text**, content type `application/json`, and set the body to:

   ```json
   {"title": "{title}"}
   ```

6. Create the variable `title` (the **Variables** screen, then **+**):
   - Type: **Text**, with **Remember value** off and **Show as dialog** on.
   - Message: `What's the task?`
   - Keep **JSON-encode value** on so quotes in your speech do not break the body.
7. Under **Response Handling**, set the success message to `Added` (or use a toast showing the response) and the failure message to show the status code and body.
8. Save. Long-press the home screen, **Widgets**, **HTTP Shortcuts**, and drop the shortcut widget where you want it.

### Speaking instead of typing

Tapping the widget opens the dialog with the keyboard. Tap the **microphone key** on Gboard (or the mic in the keyboard's top row), say the task, then tap OK. Gboard's voice typing uses your system keyboard language, so set it to the language you speak (Settings, System, Languages, Gboard). Switch languages on the keyboard if you dictate in both English and Spanish.

For a fully hands-free flow, enable Gboard's "Voice typing" shortcut and keep the keyboard on the mic by default.

## 3. Tasker alternative

Tasker can show Google's speech dialog directly:

1. New **Task**, named `Week capture`.
2. Action **Input, Get Voice**: Language Model `Free Form`, Title `What's the task?`, Timeout `10`. The text lands in `%gv_heard`.
3. Action **Task, If**: `%gv_heard` is set. (This skips empty speech.)
4. Action **Net, HTTP Request**:
   - Method: `POST`
   - URL: `https://week.miquelarranz.com/tasks`
   - Headers: `Authorization: Bearer wk_<your-capture-token>` and `Content-Type: application/json`
   - Body: `{"title": "%gv_heard"}`
   - Timeout: `15`
5. Action **Alert, Flash**: `Added: %gv_heard`. Add an **Else** branch that flashes `Nothing heard`.
6. Add a Tasker **widget (v2)** or a task shortcut to the home screen pointing at the task.

Quotes in speech can break the JSON body in Tasker; add `Variables, Variable Search Replace` on `%gv_heard` (search `"`, replace `\"`) before the request if that bites.

## What you get

The task is created with the defaults: quadrant Do, no date, so it lands in the backlog. Plan it later in the web app.

## When it does not work

| Symptom | Cause | What to do |
| --- | --- | --- |
| Error about the connection, a timeout, or "unable to resolve host" | No network, or the API machine is waking up (it auto-stops when idle, the first request can take several seconds) | The task was **not** saved. Retry once you have signal; in HTTP Shortcuts raise the request timeout to 30 s so a cold start does not fail. |
| `401` | The token is wrong, mistyped, revoked, or the `Bearer ` prefix is missing | Check the header value is `Bearer wk_...` with one space and no trailing characters. If the token was revoked, create a new one and update the shortcut. |
| `403` | A capture token was used on a route other than `POST /tasks` | Check the URL is exactly `/tasks` and the method is `POST`. |
| `400` | The title is empty or invalid | See empty speech below. |
| Nothing was heard / empty text | Voice typing heard nothing (silence, mic permission denied, noisy room) | The API rejects an empty title with `400`, so no empty task is created. Say it again, or type it. If the mic is denied, allow it for Gboard / Google in Android settings. |

Nothing is queued: if a request fails, the task is not stored on the phone. Say it again when you are back online.

## Revoke the token, or lose the phone

1. From any device, list your tokens in the web app or with `GET /tokens` using a full token, find `pixel-widget`, and delete it:

   ```sh
   curl -X DELETE https://week.miquelarranz.com/tokens/<token-id> \
     -H "Authorization: Bearer wk_<your-full-token>"
   ```

2. The widget then gets `401` immediately. Nothing else on your account is affected, and the capture token could not read or change any existing task anyway.
3. For a replacement phone, create a new token with a new name (for example `pixel-widget-2`) and repeat section 2.

Also remove the token from your password manager, and sign out the lost phone's Google session if you used it for the web app.

## Tested on

- Device: Pixel (to fill in: model, Android version, HTTP Shortcuts version).
- Result: (to fill in by the assignee).
- Limits to record: dictation language follows the Gboard language; very long silences end the dictation and send nothing; the first request after the API has been idle can take a few seconds.
