import { randomUUID } from "node:crypto";
import { join } from "node:path";
import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  safeStorage,
  Tray,
} from "electron";
import { createCaptureService } from "./capture-service";
import { DEFAULT_SHORTCUT } from "./config";
import { createConfigStore } from "./config-store";
import { type AppState, CHANNELS, type SettingsInput } from "./ipc";
import { saveSettings } from "./settings-service";
import { createShortcutManager, type ShortcutStatus } from "./shortcut";
import { postTask } from "./task-client";
import { TRAY_ICON_SIZE, trayIconBitmap } from "./tray-icon";

const CAPTURE_SIZE = { width: 480, height: 150 };
const SETTINGS_SIZE = { width: 480, height: 400 };

let tray: Tray | null = null;
let win: BrowserWindow | null = null;
let shortcutStatus: ShortcutStatus = "registered";
let screen: AppState["screen"] = "capture";

const store = createConfigStore(app.getPath("userData"), safeStorage);
const capture = createCaptureService({
  load: () => store.load(),
  post: postTask,
  newKey: randomUUID,
});
const shortcuts = createShortcutManager(globalShortcut, () => toggle());

function state(): AppState {
  const { settings, token } = store.load();
  return {
    configured: settings !== null && token !== null,
    apiUrl: settings?.apiUrl ?? "",
    shortcut: settings?.shortcut ?? DEFAULT_SHORTCUT,
    shortcutStatus,
    secureStorage: store.secureStorageAvailable(),
    screen,
  };
}

/** The monochrome four-square glyph, made in memory so the app ships no binary asset. */
function makeIcon() {
  const image = nativeImage.createFromBitmap(trayIconBitmap(), {
    width: TRAY_ICON_SIZE,
    height: TRAY_ICON_SIZE,
  });
  image.setTemplateImage(true);
  return image;
}

function createWindow(): BrowserWindow {
  const w = new BrowserWindow({
    ...CAPTURE_SIZE,
    show: false,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  w.loadFile(join(__dirname, "index.html"));
  // The capture box dismisses itself when it loses focus; the settings form must not lose typing.
  w.on("blur", () => {
    if (screen === "capture") w.hide();
  });
  w.webContents.on("will-navigate", (event) => event.preventDefault());
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  return w;
}

function show(next: AppState["screen"]) {
  screen = next;
  win ??= createWindow();
  const size = next === "capture" ? CAPTURE_SIZE : SETTINGS_SIZE;
  win.setSize(size.width, size.height);
  win.center();
  win.webContents.send(CHANNELS.show, state());
  win.show();
  win.focus();
}

function toggle() {
  if (win?.isVisible()) win.hide();
  else show(state().configured ? "capture" : "settings");
}

ipcMain.handle(CHANNELS.getState, () => state());
ipcMain.handle(CHANNELS.submit, (_event, text: unknown) =>
  capture.submit(typeof text === "string" ? text : ""),
);
ipcMain.handle(CHANNELS.saveSettings, (_event, input: SettingsInput) => {
  const outcome = saveSettings(
    {
      store,
      applyShortcut: (accelerator) => {
        shortcutStatus = shortcuts.apply(accelerator);
        return shortcutStatus;
      },
    },
    {
      apiUrl: String(input?.apiUrl ?? ""),
      shortcut: String(input?.shortcut ?? ""),
      token: String(input?.token ?? ""),
    },
  );
  if (!outcome.ok) return outcome;
  show("capture");
  return { ok: true, state: state() };
});
ipcMain.handle(CHANNELS.openSettings, () => show("settings"));
ipcMain.handle(CHANNELS.close, () => win?.hide());

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // Launching the app again (for example from a GNOME custom keyboard shortcut, where global shortcuts
  // do not work on Wayland) toggles the capture window of the running instance.
  app.on("second-instance", () => toggle());

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    tray = new Tray(makeIcon());
    tray.setToolTip("Week capture");
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: "Capture a task", click: () => toggle() },
        { label: "Settings", click: () => show("settings") },
        { type: "separator" },
        { label: "Quit", click: () => app.quit() },
      ]),
    );
    tray.on("click", () => toggle());

    const { settings } = store.load();
    shortcutStatus = shortcuts.apply(settings?.shortcut ?? DEFAULT_SHORTCUT);
    // The first run asks for the API URL and the token.
    if (!state().configured) show("settings");
  });

  // Stay in the tray when the window is hidden or closed.
  app.on("window-all-closed", () => {});
  app.on("will-quit", () => shortcuts.dispose());
}
