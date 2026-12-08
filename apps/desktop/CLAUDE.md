# @week/desktop

Electron tray app (ADR 0012, MIQ-53): a tray icon, a configurable global shortcut and a small frameless window. Type a task, Enter saves it to the backlog, Escape closes the window.

## Run

```sh
pnpm --filter @week/desktop start   # builds with esbuild into dist/, then runs electron
pnpm --filter @week/desktop test
```

On Ubuntu 24.04 the Chromium sandbox helper fails (AppArmor): add `--no-sandbox` to local runs only. It must never be part of a release.

First run shows a setup form: API URL, capture token, shortcut. Create the token with `pnpm --filter @week/api token:create <name> --scope capture` or `POST /tokens` with `{"scope": "capture"}` (ADR 0007). A capture token can create tasks and do nothing else.

## Layout

Main process (`src/`), all logic behind small interfaces so tests need no Electron:

- `main.ts`: wiring only (tray, window, IPC, single-instance lock). Not unit tested; check by hand.
- `task-client.ts`: `POST /tasks` with `Authorization: Bearer` and an `Idempotency-Key`. Returns a `PostResult` kind (`saved`, `empty`, `too-long`, `rejected`, `unauthorized`, `network`, `server`); never throws.
- `capture-service.ts`: loads the config, keeps the idempotency key of a failed text so Enter retries the same request (ADR 0011).
- `config.ts` / `config-store.ts`: URL and shortcut in `settings.json`, token encrypted with Electron `safeStorage` in `token.enc`, both in the user-data folder. If the OS has no secure storage (no keyring, or Linux `basic_text`), the token is not saved and the form says so.
- `settings-service.ts`: validate and save the form. An empty token keeps the stored one. A shortcut that cannot be registered does not block saving the URL and token; the previous shortcut stays.
- `shortcut.ts`: one global shortcut at a time; reports `registered`, `taken` or `invalid`.
- `preload.ts` / `ipc.ts`: the only bridge to the window. The token never goes to the window.
- `renderer/`: `index.html` (strict CSP), `renderer.ts` (DOM), `view-model.ts` (what each result shows; tested).

## States

- Saved: "Saved to the backlog", the window closes.
- Failed (no network, server error, rejected): the text stays in the box, Enter retries with the same idempotency key.
- Spaces: no `spaceId` is sent, so tasks go to the default space; a capture token cannot choose one (403).
- Wrong or revoked token (401/403): message plus the settings form.
- Empty text: nothing is sent.
- Not configured: the setup form opens instead of the capture box.
- Shortcut taken or invalid: a warning in the window; the tray icon always works.

## Rules

- Never log, print or write the token, or put it in a result, error or test snapshot. Only `https` API URLs (and `http` for localhost) are accepted.
- Not in the Docker image (the Dockerfile filters to the API and web workspaces).
- Wayland (GNOME): global shortcuts do not fire from other apps (ADR 0012). Use the tray icon, or a GNOME custom keyboard shortcut that runs the app again: a second launch toggles the window of the running instance.
- GNOME needs the AppIndicator extension for the tray icon.
- The tray icon is the monochrome four-square Week glyph generated in memory (`src/tray-icon.ts`, same geometry as `apps/web/brand/week-icon.svg`, template image so the OS tints it); no binary assets. The frameless capture window has no icon of its own. Packaging: `electron-builder.yml` builds AppImage and deb (`pnpm --filter @week/desktop package`, output in `release/`); the deb post-install handles the sandbox and the AppArmor profile. `.github/workflows/desktop-release.yml` builds on `vX.Y.Z` tags and attaches both to a release (actions pinned by commit, no `pull_request_target`, write permission only in the release job). Install guide is in the root README.
