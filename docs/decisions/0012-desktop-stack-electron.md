# 0012. Desktop app stack: Electron

Status: accepted (MIQ-52)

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
| Global shortcut on Linux | Plugin uses X11 key grabs; no Wayland support | `globalShortcut` uses X11 grabs, and the XDG GlobalShortcuts portal on Wayland (flag `GlobalShortcutsPortal`) |
| Build and release | Needs a Rust toolchain (not installed here), per-OS native builds, Linux packages via the Tauri bundler | Pure Node. `electron-builder` or Forge make AppImage, deb, dmg. CI is simple |
| Reuse of the repo | Frontend can reuse `apps/web`, but anything in the main process is Rust, so no `packages/shared` there | Main and renderer are TypeScript: Zod schemas, API types and the capture queue logic are shared directly |
| Maintenance | Two languages for a one-person project | One language |

Wayland is the deciding factor. The global shortcut is the core feature, and a global key grab is not possible for a normal client on Wayland. Electron has a path (the portal); Tauri's shortcut plugin has none today. Size and memory favour Tauri, but for a tray app that runs one small window they are a cost, not a blocker.

## Decision

Use **Electron**, in `apps/desktop`, written in TypeScript, reusing `@week/shared` and the web capture UI.

## Consequences

- Accept a big install and higher idle memory. Mitigation: create the capture window lazily and hide it instead of destroying it.
- On GNOME the tray needs the AppIndicator extension. Document it for users.
- On Wayland the shortcut goes through the portal, so the first run shows a system prompt, and the compositor may let the user rebind it. Fall back to a tray click when registration fails.
- On Ubuntu 24.04 the Chromium sandbox helper fails without the setuid bit (AppArmor user namespace restriction). Packaged builds must ship a working sandbox (deb post-install sets it, or an AppArmor profile); dev runs need an explicit opt-out that must never reach a release.
- Revisit Tauri if its shortcut plugin gains Wayland support and size becomes a problem.

## Proof of concept

Kept in `apps/desktop/src/main.cjs` (about 70 lines, no production code, no network, no secrets). It creates a tray icon, registers `Ctrl+Shift+K` through `globalShortcut` and toggles a small frameless capture window. Run `pnpm --filter @week/desktop poc`.

Status: the code is written and Electron installs. It could not be run to completion in the automated session: the Chromium sandbox aborts on this Ubuntu machine (see above) and the opt-out was not allowed there. **Someone must run it once by hand** (add `--no-sandbox` for a local run, or fix the sandbox helper) and confirm that the tray icon shows and the shortcut toggles the window under Wayland. If the portal does not register the shortcut, this decision needs to be revisited.

## Follow-up work

1. Sandbox and packaging on Ubuntu (AppArmor, setuid helper) plus AppImage and deb builds with `electron-builder`.
2. Move the PoC to TypeScript, build with Vite or esbuild, add tests for the shortcut and window logic with the Electron APIs behind an interface.
3. Capture window that reuses the web capture form and posts to `POST /tasks` with an idempotency key (ADR 0011).
4. Sign-in: store an access token in the OS keychain (`safeStorage`), never in a plain file.
5. Offline queue shared with the web app (MIQ-72).
6. Autostart on login, single-instance lock, settings for the shortcut.
7. macOS build and notarisation, if wanted.
