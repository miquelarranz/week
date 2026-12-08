# @week/web

React + Vite PWA: Tailwind v4, shadcn/ui components, TanStack Query, `vite-plugin-pwa`. Screens today: Google sign-in, quick-add, backlog, task detail (edit title and Markdown notes, delete with undo), capture (`/capture`), Today and Week views (seven stacked days, Monday to Sunday; days before today collapse into a line such as "Mon to Tue: 2 done, 0 left" that expands on tap, and today scrolls into view), planning a task to a day from a select on every task, a Matrix view (four quadrants; tap Move on a task to open a sheet and pick a quadrant), and an Archive view with Restore.

The Triage view (`features/triage`) is the Monday flow: one backlog task per card, tap a quadrant (optional, defaults to the task's current one), then tap a day to place it, or Skip. It works on a snapshot of the backlog taken when the view opens, reuses `useSetQuadrant` and `useSetPlannedDate`, sets the day last so a task only leaves the backlog when both calls succeed, and on a failed call stays on the card with an error so the same tap retries. Empty backlog and "all done" states are explicit; skipped tasks stay in the backlog.

## Routing

TanStack Router (code-based, `src/routes.tsx`; `app.tsx` mounts it, `shell.tsx` is the root route: session gate, header, nav and `<Outlet />`). Every view has a URL, so Back, Forward, refresh and pasted links work.

| Path                                                | View                                                        |
| --------------------------------------------------- | ----------------------------------------------------------- |
| `/`                                                 | Backlog (default)                                           |
| `/triage`, `/today`, `/week`, `/matrix`, `/archive` | the view of that name                                       |
| `/account`                                          | Settings (timezone, dictation language, API tokens)         |
| `/capture`                                          | Capture (no nav)                                            |
| `/tasks/:id`                                        | task detail; a missing or foreign id shows "Task not found" |
| `/matrix?move=<id>`                                 | Matrix with the Move sheet open                             |
| anything else                                       | "Page not found" with a link to the backlog                 |

- Nav items are real links (`role=link`). Opening a task and the Move sheet push history entries; closing them calls `history.back()` when the app has an earlier entry, else replaces the URL (a pasted deep link never leaves the app on close).
- The unsent add-task text lives in `DraftProvider` (`features/tasks/use-draft.tsx`, owned by the shell), so it survives leaving the Backlog; the offline queue is provider-level and unaffected. Sign-out clears the draft.
- Focus moves to the page `h1` after a route change (`useFocusHeading` in `shell.tsx`), not on first load.
- `App` takes an optional `history` prop; tests pass `createMemoryHistory`, so they do not share `window.location`.
- Deep links (ADR 0013): the server (`withWeb`) and the Netlify preview (`public/_redirects`) serve `index.html` for these paths, and the service worker serves the cached shell for any in-scope navigation, offline too (denylist in `src/sw-navigation.ts`: server areas and file-like paths; keep it equal to `SERVER_PATH_SEGMENTS` in `@week/shared`, a test checks). Manifest `id`, `scope` and `start_url` are `/`, so links can open in the installed app.
- Sign-in return: `SignIn` links to `/auth/login?return=<path+query>` (`loginHref`, checked with `safeReturnPath` from `@week/shared`; nothing is sent from `/`). The server checks again and brings the user back. No client call changed, so no mock change. Tests: `features/session/sign-in-return.test.tsx`, `e2e/deep-links.spec.ts`.

## Phone navigation

Below `md` (768px, `useIsPhone` in `lib/use-phone.ts`; false without `matchMedia`, so jsdom renders desktop unless a test stubs it) the shell renders `PhoneNav` (`components/tab-bar.tsx`) instead of the top nav: a fixed bottom tab bar (Today, Week, Matrix, Backlog as real links with `aria-current`, and a More button; `pb-[env(safe-area-inset-bottom)]`, 56px tall) and a round "+" button above it. More is a sheet with Triage, Archive, Settings, the theme toggle and Sign out (the unsynced-tasks confirmation lives in the sheet); the header keeps only the title. "+" opens `CaptureSheet` (`features/tasks`): `QuickAdd` with the field focused and the mic, same `useAddTask` and offline queue; it closes when the task is sent or queued, and stays open with the text and an error when the add fails. The tab bar and "+" hide while a text field has focus (`useTextFieldFocused`), so the keyboard never meets them. `/capture` has no nav. The default landing view is still Backlog (`/`).

`VoiceCapture` (`features/capture/voice-capture.tsx`, rendered by `PhoneNav`) adds a 48px mic button above the "+" (bottom `8.5rem`, phone only, `md:hidden`). One tap dictates with `useSpeech` and the saved language, a second tap stops, and a final non-empty transcript (cut at 200 characters) is saved at once through `useCaptureQueue().capture` (default quadrant, unplanned, offline queue, idempotency key). A status line above it (`role="status"`, `aria-live="polite"`, at `12.5rem`, where the delete-Undo toast also sits) shows "Listening… <live text>", "Added: …" or "Saved on this device: …" with Undo (a sent task is deleted with `api.deleteTask`, a queued one is discarded from the queue; no new client call, so no mock change), and the problems. Denied, unsupported (the button stays and explains itself), empty ("Didn't catch that."), a mid-way error with text heard (the capture sheet opens with it through the draft) and a failed save (same, plus the error) lose nothing. It aborts on unmount, when the button hides (keyboard or a sheet open), on `visibilitychange` to hidden and `pagehide`. No pulsing animation.

`BottomSheet` (`components/bottom-sheet.tsx`) is the one sheet: bottom on a phone, centred from `sm`, lifted above the on-screen keyboard with `visualViewport`, Escape and backdrop close, focus trap, focus returns to the opener. The Move sheet uses it. The Undo toast sits above the "+" button on a phone.

## Rules

- Mobile-first; no view may scroll horizontally. Design for 360px, check 320 to 412px. `e2e/phone-layout.spec.ts` asserts `document.documentElement.scrollWidth <= window.innerWidth` on every route at 320, 360, 390 and 412px (plus sheets, the Undo toast, the offline state, landscape). A new view or sheet goes into its `PATHS` list.
- Rows that hold several controls use `flex-wrap`; title text uses `min-w-0 wrap-anywhere` (a long unbroken word must not widen the page); grid and flex children that hold text get `min-w-0`.
- Touch targets: on touch screens every interactive element has a 44x44px hit area. Use the `coarse:` variant (`@media (pointer: coarse)`, defined in `index.css`), e.g. `h-8 coarse:h-11`; `Button` and the checkbox label already do this. The control may look smaller than its hit area. `e2e/touch-targets.spec.ts` measures every link, button, select and input (a checkbox by its label) on each view at 360, 390 and 412px; a new view goes into its `ROUTES`. The older `h-11 md:h-10` pattern still works for width-based sizing.
- Task rows (`features/tasks/task-row.tsx`, `row-parts.tsx`): one design on Backlog, Today, Week and Matrix (`TaskLine`; `TaskRow` wraps it in an `li` for Backlog): checkbox, the title as a button that opens the detail (two lines at most, `RowTitle`), then a line with an accent dot when the task is in progress, the quadrant (Today and Week only: `QuadrantMark`, a dot from `--q-dot-*` plus the name, so never colour alone) and one control (the plan chip, a `select`; Matrix has Move). There is no Edit button; "In progress" is a toggle in the task detail. Archive and the offline queue rows reuse `RowTitle` and the chip style. Disabled primary buttons keep a readable label (`Button` default variant).
- E2E specs never depend on the real date: the app derives "today" and the visible week from `Date`, and Week collapses past days and only shows Monday to Sunday of this week, so a spec that plans a task for "tomorrow" fails on Sundays. Any spec with date-dependent mock data calls `pinClock(page)` from `e2e/fixed-clock.ts` (a fixed Wednesday midday) before `page.goto`, and builds dates with `ymd(offset)` from the same file, never `new Date()`.
- Types and schemas come from `@week/shared`; do not redefine API types.
- File names are kebab-case (`task-row.tsx` exports `TaskRow`); Biome fails lint otherwise.
- Style: minimalist, light and dark themes, palette from miquelarranz.com.

## Design tokens

Defined once in `src/index.css` as CSS variables (`:root` light, `.dark` dark) and mapped to Tailwind names with `@theme inline`. Use the semantic classes (`bg-background`, `bg-surface`, `text-foreground`, `text-muted`, `border-border`, `text-accent`, `text-danger`), never raw hex values.

- Accent: `#2b5bdc` light, `#6b8fff` dark. Background: `#f4f6f8` / `#0f1117`.
- Typography is Inter only (`@fontsource-variable/inter`, self-hosted, precached by the service worker: `globPatterns` includes `woff2` in `vite.config.ts`). Headings are Inter 600. Small labels are sentence case: `text-xs font-medium text-muted`, never uppercase. `font-mono` is only for tokens, code and notes.
- Themes: seven palettes (original, paper, linen, slate, dune, fjord, bloom), each light and dark, as `:root[data-theme="x"]` and `:root[data-theme="x"].dark` blocks in `index.css`; Original is the `:root`/`.dark` default. Palettes override colours only. New tokens: `--hover` (`bg-hover`) and `--border-subtle` (`border-border-subtle`). `src/theme/theme.test.ts` reads `index.css` and checks 4.5:1 text contrast (foreground, muted, accent, danger on background, surface and quadrant tints) and 3:1 for the quadrant dots in every palette and mode; a new palette is covered once it is in `PALETTES`.
- Quadrant colours added later must stay muted on top of this palette. `--q-dot-*` (`bg-q-dot-*`) are the stronger mid-tones for the small quadrant dot on rows; the `--q-*` tints are too pale to read as a dot.

## Accessibility

- Every modal sheet or dialog uses `BottomSheet` (`components/bottom-sheet.tsx`); do not write another focus trap. It gives focus move-in, a trap, Escape, backdrop close and focus return (it re-finds the opener by `aria-label` when the route change that closes it remounted the opener). If it opens through a route (`?move=`), closing goes through the router so Back closes it first. Inline confirmations (sign out, revoke token, the one-time token panel) are not modal and stay inline.
- Toasts (Undo, delete failure) are `role="status"` with `aria-live="polite"` and never take focus.
- `index.css` has a global `prefers-reduced-motion: reduce` block that zeroes animations and transitions; do not add motion that bypasses it.
- Contrast is AA (4.5:1 text) in both themes for `text-muted`, `text-accent`, `text-danger` on background, surface and the quadrant tints. The light accent is `#2b5bdc` for that reason (the old `#3b6ef7` was 4.1:1). Exception: disabled controls (`disabled:opacity-50`) are exempt under WCAG 1.4.3.
- Tests: `e2e/a11y.spec.ts` (Playwright).

## Theme

`src/theme/theme.ts` holds the logic: a stored light/dark choice (`localStorage` key `week-theme`) wins, otherwise the system theme. The `dark` class on `<html>` switches the mode; `data-theme` on `<html>` picks the palette (`week-palette` in `localStorage`; an unknown or corrupted value falls back to Original; no account persistence yet). `DevPalettePicker` is a dev-only select in the header. `applyTheme` also sets the `theme-color` meta to the active background. The inline script in `index.html` applies it before first paint; keep it in sync with `theme.ts`.

## Components

shadcn/ui style: components live in `src/components/ui` (add more with the shadcn CLI, config in `components.json`), use `cn()` from `src/lib/utils.ts` and the `@/` alias for `src/`. Feature components live in `src/components`.

## API access

`src/lib/api.ts` (`API_URL`, `VITE_API_URL`, default `/api`; the dev proxy strips the prefix). Every screen that depends on the API must show a clear message when it is unreachable. The service worker never answers `/api/*` or `/auth/*` navigations from its cache (`src/sw-navigation.ts`, used as `navigateFallbackDenylist`): Google redirects to `/auth/callback` at the root, and serving the app shell there would skip the callback, so sign-in would hang until a hard refresh.

- `src/api/client.ts` wraps `openapi-fetch`, typed by `src/api/schema.d.ts`, generated from the API's OpenAPI document. After changing an API route run `pnpm --filter @week/web generate:api` and commit `openapi.json` and `schema.d.ts`. Components get the client from `useApi()` (context), so tests pass a fake `WeekApi`.
- Status changes are optimistic (`useSetTaskStatus`, `TaskRow`): the row checkbox toggles todo/done, the "Mark in progress" toggle in the task detail sets in_progress (the row shows a dot). They roll back with a message on failure; the request carries `expectedStatus`, so a stale edit (409) is refused. Done unplanned tasks are listed under "Done" so they can be reopened.
- Account menu (`shell.tsx`): the header shows the signed-in name (else the email) and Sign out. A failed sign-out keeps the user signed in and shows an error (`api.logout` throws on a non-2xx other than 401). A Google account that is not on the allowlist is redirected by the API to `/?signin=not_allowed`; `features/session/sign-in.tsx` shows "not on the allowlist, ask the person who runs this planner" and cleans the URL.
- First run: `features/tasks/welcome.tsx` (`Welcome`) replaces the empty list in Backlog, Triage, Today, Week and Matrix when the user has no tasks at all, with a quick-add (Backlog already has one above its list). Views with tasks but nothing planned keep their own empty text.
- `createTask(input, { idempotencyKey })` sends an `Idempotency-Key` header when given (the offline queue does); the mock keeps one task per key, 422 for another title, 400 for a malformed key.
- Any 401 drops the app to the signed-out screen with an "expired" notice (`features/session/session-expiry.ts`).
- Any 429 shows a short "slow down" notice (`features/session/slow-down-notice.tsx`; state in `SLOW_DOWN_KEY`, set by the query client in `session-expiry.ts`, hidden after `SLOW_DOWN_MS`). No new client call, so no mock change.
- Notes render through `src/components/markdown.tsx` (react-markdown). It never parses raw HTML and filters `javascript:` URLs; do not add `rehype-raw` or a custom `urlTransform`. Editing lives in `features/tasks/task-detail.tsx` (`useUpdateTask`; not optimistic, shows an error and keeps the text if the save fails). Open it by tapping a task title.
- Delete lives in `features/tasks/pending-delete.tsx`: the task is hidden at once and an Undo toast shows for `UNDO_WINDOW_MS` (5 s); the `DELETE` call is only sent when the window ends (or on sign-out, or when another task is deleted). Closing the tab inside the window cancels the delete. A 404 counts as deleted; other failures show a message and the task returns.
- Adding a task is optimistic (`useAddTask`): it shows at once and rolls back with a message if the API fails with a 4xx. Offline, unreachable or 5xx adds go to the offline queue instead (see Offline capture).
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

`/capture` is a route (see Routing), behind the same session gate. `features/capture` holds the page and `use-speech.ts`, a wrapper over `SpeechRecognition`/`webkitSpeechRecognition`. A final transcript is saved at once with default fields; failures (denied, empty, network, unsupported) show a message and the text field stays usable. The manifest `shortcuts` entry in `vite.config.ts` opens it from the home-screen icon. Tests fake the recognition class on `window`.

`useSpeech(onTranscript, lang, onSalvage?)` is the one dictation implementation (interim results on: `heard` is the live text; a second `start()` while running is ignored; `cancel()` aborts; `onSalvage(text, problem)` fires when it fails mid-way with text heard, unless the mic was denied). `QuickAdd` (`features/tasks`) uses it for a mic button: the transcript only fills the box, the user taps Add; the button is hidden when `speechSupported()` is false, and denied/empty/network/failed show a message. The language comes from `useSpeechLanguage()` (`features/settings/use-speech-language.ts`): `localStorage` key `week-speech-language` (`en-US` or `es-ES`), else the browser language. It is a device setting chosen in Settings, so no API or mock change. Capture uses it too.

## Offline capture

`features/offline`. Only task capture is queued; everything else stays online-only and fails with a clear "you're offline" (`ApiError` status 0, message from `guard` in `api/client.ts`).

- `queue-store.ts`: IndexedDB database `week-offline` (stores `queue`, keyed by the idempotency key with a `userKey` index, and `meta` holding `activeUser`), plus an in-memory store for tests. An entry is `{ key, userKey, title, createdAt, state: waiting | rejected, attempts, nextAttemptAt, error? }`. `userKey` is the account email: the queue is per signed-in user, and the provider only reads its own user's entries.
- `sync.ts`: `syncQueue` sends waiting entries in order with `createTask(..., { idempotencyKey })`. Accepted: removed. No connection, 5xx or 429 (`isTransient`): stays waiting, backoff 2 s doubling to 5 min (`backoffMs`), the run stops. 401: kept as `rejected` ("signed out"), run stops. Other 4xx: kept as `rejected` with the message, run goes on. `retryEntry` (the Retry button) makes a rejected entry wait again, and a forced run ignores the backoff.
- `use-capture-queue.tsx`: `CaptureQueueProvider` (in `shell.tsx`, keyed by the session email) and `useCaptureQueue()`. `capture(title)` is `submit` plus what it made (`{ outcome: "sent", task }` or `{ outcome: "queued", key }`), so an add can be undone; `useAddTask` and `VoiceCapture` use it. `submit(title)` sends directly and resolves `"sent"`, or `"queued"` when offline or the failure is transient (same key as the direct try, so a lost response cannot duplicate); other errors reject. Syncs on mount, `online`, `focus`, `visibilitychange`, a timer for the next due entry and a `BroadcastChannel` message from the service worker. A 401 during sync sets the session-expired state. Without a provider the hook just sends (tests).
- `sync-status.tsx`: `SyncStatus` ("N waiting to sync", "Synced" for `SYNCED_NOTICE_MS`, rejected entries with Retry and Discard) is in the shell; `QueuedTaskList` lists waiting tasks in the Backlog view with the "waiting to sync" marker.
- Background Sync: `public/capture-sync.js` is added to the generated service worker with `workbox.importScripts`. On the `week-capture-sync` tag it sends the waiting entries of `meta.activeUser` (set by the provider, cleared on sign-out) with the same keys, so only the signed-in user's queue goes out. It assumes the default `/api` base. Browsers without Background Sync rely on the app's own triggers.
- Sign-out (`shell.tsx`): with entries in the queue it asks first (Stay signed in / Sign out and discard); after a successful logout the user's queue is cleared and `activeUser` reset.
- Offline start: `useSession` stores the last account (`week-last-session` in `localStorage`: email, name, timezone, no secrets) and uses it only when the call fails with no connection and `navigator.onLine` is false, so `/capture` opens offline. It is forgotten on sign-out and on a 401.
- The query client uses `networkMode: "always"` (`session-expiry.ts`): by default TanStack Query pauses mutations while offline, which would freeze the queue. Keep it.
- Mock: `createMockApi` fails every call except `session` with `ApiError(0, "you're offline")` while `navigator.onLine` is false, so previews can exercise the queue from DevTools.
- Tests: `sync.test.ts` (store and sync rules), `offline-capture.test.tsx` (the flows through `App`), `session/offline-session.test.tsx`, and `e2e/offline-capture.spec.ts` (Playwright goes offline, adds, reloads, comes back).

## Spaces

`features/spaces` (ADR 0014). `SpaceProvider` (in `shell.tsx`, around the draft provider) loads `api.listSpaces()` (`GET /spaces` plus the default from `GET /me`) and keeps the selection: `week-space` in `localStorage` (`all` or a space id). `useSpaces()` gives `spaces`, `activeId` (null in All), `captureSpaceId` and `byId`; without a provider it behaves as All, so isolated component tests need nothing. Once the spaces load, a stored space that is archived or gone falls back to All (and the storage is rewritten).

- Filtering is on the client: `useTasks()` and `useArchived()` select the active space's tasks from the one `GET /tasks` cache, so Backlog, Triage, Today, Week, Matrix and Archive filter together. The task detail uses `useTasks({ everySpace: true })`, so a link to a task in another space still opens. Triage re-keys its cards when the space changes.
- `SpaceSwitcher` (chips under the nav, hidden with fewer than two spaces). In All, `SpaceMark` puts a dot in the space colour on each row, with the name for screen readers.
- Accent: `SpaceProvider` sets `--accent` and `--accent-foreground` on `<html>` (inline style) while one space with an accent is selected, and removes them in All. `deriveAccent` (`space-accent.ts`) keeps the accent when it has 3:1 contrast (`MIN_ACCENT_CONTRAST`, from `@week/shared`) on the current `--background`, else mixes it towards white (dark) or ink (light) until it does, and picks a white or ink foreground. A `MutationObserver` on `class` and `data-theme` derives again when the theme or palette changes.
- Adding: `useAddTask`, the capture sheet, `/capture` and `VoiceCapture` pass `captureSpaceId` (the active space, else the default). `QuickAdd` says "Adds to X" (or "Adds to X (default space)" in All). The offline queue entry stores `spaceId` (optional; absent means default) and `sync.ts` and `public/capture-sync.js` send it. If the space was archived before the entry synced, the API answers 404 and the entry shows as rejected.
- Task detail has a Space select (`useMoveToSpace`, `PUT /tasks/{id}/space`): optimistic, rolled back with an error on failure.

## Dev sign-in

Sign-in only works same-origin. Set `BASE_URL=http://localhost:5173/api` and `AFTER_LOGIN_URL=http://localhost:5173/` in `.env` (see `docs/local-development.md`).

## Test

- `pnpm --filter @week/web test`: Vitest with Testing Library (jsdom).
- `pnpm --filter @week/web e2e`: Playwright against `vite build` + `vite preview` (Pixel 7 profile; `E2E_PORT` changes the port, default 4173). CI installs Chromium and runs it.
- Biome parses Tailwind directives (`css.parser.tailwindDirectives` in `biome.json`).
