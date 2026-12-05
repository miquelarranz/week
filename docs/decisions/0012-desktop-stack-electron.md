# 0012. Desktop app stack: Electron

Status: accepted (MIQ-52), with a known gap: on this GNOME Wayland machine no global shortcut fires from other apps; the tray click is the reliable trigger

## Context

The desktop app does one job: a tray icon, a global shortcut and a small capture window that creates a task. Target is Linux first (this machine: Ubuntu, GNOME on Wayland), macOS if cheap. The repo is a TypeScript monorepo; `packages/shared` holds the Zod schemas and the API client types.

## Options

**Tauri 2** (Rust core, system WebView).
**Electron** (Node main process, bundled Chromium).

## Comparison

| Criterion | Tauri 2 | Electron |
| --- | --- | --- |
| Install size | Small (a few MB; uses the system WebKitGTK) | Large. Measured here: the Electron 39 runtime is 284 MB unpacked; installers are roughly 80-100 MB |
| Memory | Lower (WebKitGTK, order of 50-100 MB, not measured) | Higher (Chromium, order of 100-200 MB, not measured) |
| Tray on Linux | `libayatana-appindicator` needed; GNOME needs the AppIndicator extension | Built in (StatusNotifier); same GNOME extension needed (`ubuntu-appindicators` is enabled here) |
| Global shortcut on Linux | Plugin uses X11 key grabs; no Wayland support | `globalShortcut` uses X11 grabs. On Wayland the XDG GlobalShortcuts portal exists on this GNOME (version 1), but registration returned `false` in the proof of concept even with the `GlobalShortcutsPortal` flag |
| Build and release | Needs a Rust toolchain (not installed here), per-OS native builds, Linux packages via the Tauri bundler | Pure Node. `electron-builder` or Forge make AppImage, deb, dmg. CI is simple |
| Reuse of the repo | Frontend can reuse `apps/web`, but anything in the main process is Rust, so no `packages/shared` there | Main and renderer are TypeScript: Zod schemas, API types and the capture queue logic are shared directly |
| Maintenance | Two languages for a one-person project | One language |

Wayland is the hard part. A normal client cannot grab keys globally on Wayland. Neither stack was shown to solve it here: Electron's portal route did not register on this machine, and Tauri's shortcut plugin is documented as X11 only (not tried, no Rust toolchain here). Electron still wins on the other criteria: one language, shared `@week/shared`, simple Linux and macOS builds. Size and memory favour Tauri, but for a tray app with one small window they are a cost, not a blocker.

## Decision

Use **Electron**, in `apps/desktop`, written in TypeScript, reusing `@week/shared` and the web capture UI.

## Consequences

- Accept a big install and higher idle memory. Mitigation: create the capture window lazily and hide it instead of destroying it.
- On GNOME the tray needs the AppIndicator extension. Document it for users.
- On Wayland, the Electron shortcut either does not register (portal) or does not fire from other apps (XWayland). The tray click must always work, and a GNOME custom shortcut that re-launches the app is the planned keyboard route on Linux. macOS and X11 sessions use the normal `globalShortcut`.
- On Ubuntu 24.04 the Chromium sandbox helper fails without the setuid bit (AppArmor user namespace restriction). Packaged builds must ship a working sandbox (deb post-install sets it, or an AppArmor profile); dev runs need an explicit opt-out that must never reach a release.
- Revisit Tauri if its shortcut plugin gains Wayland support and size becomes a problem.

## Proof of concept

Kept in `apps/desktop/src/main.cjs` (about 70 lines, no production code, no network, no secrets). It creates a tray icon, registers `Ctrl+Shift+K` through `globalShortcut` and toggles a small frameless capture window. Run `pnpm --filter @week/desktop poc`.

Results on this machine (Ubuntu, GNOME Wayland, Electron 39.8.10, run with `--no-sandbox`, a local dev opt-out that must never reach a release):

| Run | Tray icon | `Ctrl+Shift+K` registered | Capture window |
| --- | --- | --- | --- |
| Wayland (default, `GlobalShortcutsPortal` flag) | yes, menu Capture / Quit works | **no** (`false`) | not opened by the shortcut |
| XWayland (`--ozone-platform=x11`) | yes | **yes** (`true`), but pressing it from the browser did nothing | yes, opens with the input field (from the tray) |

A second key combination (`Alt+Shift+J`, via `POC_SHORTCUT`) also returned `false` on Wayland, and `Super+Shift+J` did not open the window, so the failure is not a clash with another shortcut. macOS was not measured.

Under XWayland, registration succeeds but GNOME delivers the key only to X11 windows, so pressing the shortcut while a native Wayland app (the browser) had focus did nothing. In the terminal the key press was handled by the terminal itself. No global shortcut was shown to work from other apps on this machine, with either `Ctrl+Shift+K` or other combinations.

So the Wayland portal route did not work here, and the earlier claim that Electron has a working portal path is withdrawn. The reliable trigger on Wayland is the tray icon (click, then Capture). A workaround to test next: a custom GNOME keyboard shortcut (Settings, Keyboard, Custom Shortcuts) that runs the app's launch command, with a single-instance lock so the second launch toggles the capture window of the running instance. Tauri was not tried (no Rust toolchain here) and its shortcut plugin is documented as X11 only, so it would not be better on this point.

## Follow-up work

Done in MIQ-53: items 0 (single-instance lock; the GNOME custom shortcut itself is still manual), 2, 3, 4 and the shortcut setting of 6. Not done: packaging (1), offline queue (5), autostart (6), macOS (7), voice (8, 9).

0. Linux keyboard trigger: single-instance lock plus a GNOME custom shortcut that runs the app and toggles the capture window; revisit the portal route with a newer Electron.
1. Sandbox and packaging on Ubuntu (AppArmor, setuid helper) plus AppImage and deb builds with `electron-builder`.
2. Move the PoC to TypeScript, build with Vite or esbuild, add tests for the shortcut and window logic with the Electron APIs behind an interface.
3. Capture window that reuses the web capture form and posts to `POST /tasks` with an idempotency key (ADR 0011).
4. Sign-in: store an access token in the OS keychain (`safeStorage`), never in a plain file.
5. Offline queue shared with the web app (MIQ-72).
6. Autostart on login, single-instance lock, settings for the shortcut.
7. macOS build and notarisation, if wanted.
8. Voice capture: a record button in the capture window (microphone via `getUserMedia`, a microphone usage description on macOS), transcription with a free local model such as whisper.cpp (no per-use cost), then `POST /tasks` with no planned date so the task lands in the backlog.
9. Record shortcut: a global shortcut that starts (and stops) a voice recording without opening the capture window first, with the tray icon showing a recording state. Same Wayland limitation as item 0; the tray click stays the fallback.
