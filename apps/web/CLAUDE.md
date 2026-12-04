# @week/web

React + Vite PWA: Tailwind v4, shadcn/ui components, TanStack Query, `vite-plugin-pwa`. Screens today: Google sign-in, quick-add, backlog, task detail (edit title and Markdown notes, delete with undo), capture (`/capture`), Today and Week views (seven stacked days, Monday to Sunday), planning a task to a day from a select on every task, a Matrix view (four quadrants; tap Move on a task to open a sheet and pick a quadrant), and an Archive view with Restore.

The Triage view (`features/triage`) is the Monday flow: one backlog task per card, tap a quadrant (optional, defaults to the task's current one), then tap a day to place it, or Skip. It works on a snapshot of the backlog taken when the view opens, reuses `useSetQuadrant` and `useSetPlannedDate`, sets the day last so a task only leaves the backlog when both calls succeed, and on a failed call stays on the card with an error so the same tap retries. Empty backlog and "all done" states are explicit; skipped tasks stay in the backlog.

## Rules

- Mobile-first; the week view shows all seven days without horizontal scroll.
- Types and schemas come from `@week/shared`; do not redefine API types.
- File names are kebab-case (`task-row.tsx` exports `TaskRow`); Biome fails lint otherwise.
- Style: minimalist, light and dark themes, palette from miquelarranz.com.

## Design tokens

Defined once in `src/index.css` as CSS variables (`:root` light, `.dark` dark) and mapped to Tailwind names with `@theme inline`. Use the semantic classes (`bg-background`, `bg-surface`, `text-foreground`, `text-muted`, `border-border`, `text-accent`, `text-danger`), never raw hex values.

- Accent: `#3b6ef7` light, `#6b8fff` dark. Background: `#f4f6f8` / `#0f1117`.
- Headings use the serif font (Newsreader, `font-serif`, applied to `h1`-`h3`); small labels use `font-mono`.
- Quadrant colours added later must stay muted on top of this palette.

## Theme

`src/theme/theme.ts` holds the logic: a stored choice (`localStorage` key `week-theme`) wins, otherwise the system theme. The `dark` class on `<html>` switches the tokens. The inline script in `index.html` applies it before first paint; keep it in sync with `theme.ts`.

## Components

shadcn/ui style: components live in `src/components/ui` (add more with the shadcn CLI, config in `components.json`), use `cn()` from `src/lib/utils.ts` and the `@/` alias for `src/`. Feature components live in `src/components`.

## API access

`src/lib/api.ts` (`API_URL`, `VITE_API_URL`, default `/api`; the dev proxy strips the prefix). Every screen that depends on the API must show a clear message when it is unreachable. The service worker never answers `/api/*` or `/auth/*` navigations from its cache (`src/sw-navigation.ts`, used as `navigateFallbackDenylist`): Google redirects to `/auth/callback` at the root, and serving the app shell there would skip the callback, so sign-in would hang until a hard refresh.

- `src/api/client.ts` wraps `openapi-fetch`, typed by `src/api/schema.d.ts`, generated from the API's OpenAPI document. After changing an API route run `pnpm --filter @week/web generate:api` and commit `openapi.json` and `schema.d.ts`. Components get the client from `useApi()` (context), so tests pass a fake `WeekApi`.
- Status changes are optimistic (`useSetTaskStatus`, `TaskRow`): the checkbox toggles todo/done, an "In progress" button toggles in_progress. They roll back with a message on failure; the request carries `expectedStatus`, so a stale edit (409) is refused. Done unplanned tasks are listed under "Done" so they can be reopened.
- Account menu (`app.tsx`): the header shows the signed-in name (else the email) and Sign out. A failed sign-out keeps the user signed in and shows an error (`api.logout` throws on a non-2xx other than 401). A Google account that is not on the allowlist is redirected by the API to `/?signin=not_allowed`; `features/session/sign-in.tsx` shows "not on the allowlist, ask the person who runs this planner" and cleans the URL.
- First run: `features/tasks/welcome.tsx` (`Welcome`) replaces the empty list in Backlog, Triage, Today, Week and Matrix when the user has no tasks at all, with a quick-add (Backlog already has one above its list). Views with tasks but nothing planned keep their own empty text.
- `createTask(input, { idempotencyKey })` sends an `Idempotency-Key` header when given (the offline queue will); the mock keeps one task per key, 422 for another title, 400 for a malformed key. The UI does not send keys yet.
- Any 401 drops the app to the signed-out screen with an "expired" notice (`features/session/session-expiry.ts`).
- Any 429 shows a short "slow down" notice (`features/session/slow-down-notice.tsx`; state in `SLOW_DOWN_KEY`, set by the query client in `session-expiry.ts`, hidden after `SLOW_DOWN_MS`). No new client call, so no mock change.
- Notes render through `src/components/markdown.tsx` (react-markdown). It never parses raw HTML and filters `javascript:` URLs; do not add `rehype-raw` or a custom `urlTransform`. Editing lives in `features/tasks/task-detail.tsx` (`useUpdateTask`; not optimistic, shows an error and keeps the text if the save fails). Open it from the Edit button on a backlog row.
- Delete lives in `features/tasks/pending-delete.tsx`: the task is hidden at once and an Undo toast shows for `UNDO_WINDOW_MS` (5 s); the `DELETE` call is only sent when the window ends (or on sign-out, or when another task is deleted). Closing the tab inside the window cancels the delete. A 404 counts as deleted; other failures show a message and the task returns.
- Adding a task is optimistic (`useAddTask`): it shows at once and rolls back with a message if the API fails.
- Planning is optimistic too (`useSetPlannedDate`, `features/plan`): the task moves at once and rolls back with a message on failure. "Today" is `useToday()`: `todayIn(new Date(), timezone)` from `@week/core` with the user's timezone from the session, never a UTC date.
- Moving a quadrant is optimistic (`useSetQuadrant`, `features/matrix`) with rollback and a message. Quadrant tints are `--q-do/schedule/delegate/eliminate` in `index.css` (`bg-q-*`), muted in both themes.
- Weekly rollover notice (`features/rollover`): `RolloverNotice` shows "N tasks moved to backlog" above the views until Dismiss is clicked. The notice query only runs after the task list loaded (that request triggers the rollover on the server); the count lives on the server, so it shows once across reloads.
- Reordering (`features/order`): `ReorderableList` wraps every day list (Today, Week) and every quadrant. Desktop drags by the grip handle with dnd-kit (pointer and keyboard); on a phone (`< sm`) up and down buttons do the same. `useReorderTask` is optimistic (`applyReorder`), sends the new neighbours (`placeAt` from `@week/core`) and rolls back with a message on failure, including a 409. Dragging between columns is not built; use Move or Plan.
- Settings (`features/settings`): a Settings view in the nav with a timezone `<select>` (all zones from `supportedTimezones()`), saved on change (`useSetTimezone`, `api.setTimezone`). The zone lives on the session (`/auth/me`, `useTimezone`); a save updates that cache and reloads tasks and the rollover notice. A failed save keeps the old zone and shows a message.
- Account (`features/account`, rendered at the end of the Settings view): `TokensSection` lists the user's active tokens (`api.listTokens`, revoked ones are filtered out: name, scope, created, last used or "never"), creates one (`api.createToken`; name trimmed, 1 to 100 characters, scope `full` or `capture`, checked before the call) and revokes with an inline confirmation (`useRevokeToken`; a 404 means another tab already revoked it and counts as done). The secret from a create lives only in the component state of the one-time panel (copy button, examples with `<YOUR_TOKEN>` as a placeholder, Done discards it): never put it in the query cache, `useMutation` (its result stays in the mutation cache), `localStorage` or `sessionStorage`, and never log it. A test checks all of those.
- Archive (`features/archive`): an Archive view in the nav lists archived tasks (`api.listArchived`, newest first, as the API returns them) with a Restore button each (`useRestoreTask`, `api.restoreTask`). Not optimistic: both lists reload afterwards, so a restored task is back under Done. A 404 or 409 (restored or deleted elsewhere) counts as done and the task just leaves the list; other failures show a message and keep the task. Loading, empty and error (with Try again) states are explicit. The Done list in Backlog shows "N older tasks are archived. View the archive" (`onOpenArchive`) when the archive is not empty; if that request fails the note is simply hidden. The mock seeds two archived tasks.
- Feature code lives in `src/features/<feature>` (components and hooks in separate files), so parallel slices do not collide. `ApiStatus` is no longer rendered: the session check covers an unreachable API.

## Mock API (PR previews)

`VITE_MOCK_API=true` at build time swaps the real client for `src/api/mock-api.ts` (in-memory seed data, simulated sign-in), chosen in `src/api/select-api.ts`. The flag is a compile-time constant, so the production build contains no mock code (`select-api.build.test.ts` builds both ways and greps). `.github/workflows/preview.yml` deploys that build to Netlify per pull request; it is not a required check and skips without the Netlify secrets. Run it locally with `VITE_MOCK_API=true pnpm --filter @week/web dev`.

**Every new endpoint or client call (a new `WeekApi` method) needs a matching handler in `mock-api.ts` and a test in `mock-api.test.ts`**, so previews keep working. TypeScript enforces the method exists; the behaviour is yours to keep realistic.

## Capture

`/capture` is picked in `app.tsx` from `window.location.pathname` (no router yet), behind the same session gate. `features/capture` holds the page and `use-speech.ts`, a wrapper over `SpeechRecognition`/`webkitSpeechRecognition`. A final transcript is saved at once with default fields; failures (denied, empty, network, unsupported) show a message and the text field stays usable. The manifest `shortcuts` entry in `vite.config.ts` opens it from the home-screen icon. Tests fake the recognition class on `window`.

`useSpeech(onTranscript, lang)` is the one dictation implementation. `QuickAdd` (`features/tasks`) uses it for a mic button: the transcript only fills the box, the user taps Add; the button is hidden when `speechSupported()` is false, and denied/empty/network/failed show a message. The language comes from `useSpeechLanguage()` (`features/settings/use-speech-language.ts`): `localStorage` key `week-speech-language` (`en-US` or `es-ES`), else the browser language. It is a device setting chosen in Settings, so no API or mock change. Capture uses it too.

## Dev sign-in

Sign-in only works same-origin. Set `BASE_URL=http://localhost:5173/api` and `AFTER_LOGIN_URL=http://localhost:5173/` in `.env` (see `docs/local-development.md`).

## Test

- `pnpm --filter @week/web test`: Vitest with Testing Library (jsdom).
- `pnpm --filter @week/web e2e`: Playwright against `vite build` + `vite preview` (Pixel 7 profile). CI installs Chromium and runs it.
- Biome parses Tailwind directives (`css.parser.tailwindDirectives` in `biome.json`).
