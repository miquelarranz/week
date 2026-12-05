// MIQ-52 proof of concept: tray icon + global shortcut + small capture window.
// Not production code. Run with `pnpm --filter @week/desktop poc`.
const { app, BrowserWindow, Tray, Menu, globalShortcut, nativeImage } = require("electron");

// Override with POC_SHORTCUT to test another key combination, e.g. "Alt+Shift+J".
const SHORTCUT = process.env.POC_SHORTCUT ?? "CommandOrControl+Shift+K";

// On Wayland there is no X11 key grab; Electron needs the XDG GlobalShortcuts portal.
app.commandLine.appendSwitch("enable-features", "GlobalShortcutsPortal");

let tray = null;
let win = null;

function makeIcon() {
  // 16x16 solid square generated in memory, so the PoC ships no binary asset.
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    buf.set([0x1d, 0x4e, 0xd8, 0xff], i * 4); // BGRA/RGBA, a blue square either way
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

function toggleCapture() {
  if (win?.isVisible()) {
    win.hide();
    return;
  }
  if (!win) {
    win = new BrowserWindow({
      width: 420,
      height: 120,
      show: false,
      frame: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
    });
    win.loadURL(
      `data:text/html,${encodeURIComponent(
        '<body style="margin:0;font:16px sans-serif;padding:16px"><input autofocus placeholder="Capture a task" style="width:100%;font-size:18px;padding:8px"></body>',
      )}`,
    );
    win.on("blur", () => win?.hide());
  }
  win.show();
  win.focus();
}

app.whenReady().then(() => {
  tray = new Tray(makeIcon());
  tray.setToolTip("Week capture (PoC)");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Capture", click: toggleCapture },
      { label: "Quit", click: () => app.quit() },
    ]),
  );
  tray.on("click", toggleCapture);

  const ok = globalShortcut.register(SHORTCUT, toggleCapture);
  console.log(`tray created: ${tray !== null}`);
  console.log(
    `global shortcut ${SHORTCUT} registered: ${ok && globalShortcut.isRegistered(SHORTCUT)}`,
  );
  console.log(`session: ${process.env.XDG_SESSION_TYPE ?? "unknown"}`);

  if (process.env.POC_AUTOQUIT) setTimeout(() => app.quit(), Number(process.env.POC_AUTOQUIT));
});

app.on("window-all-closed", () => {});
app.on("will-quit", () => globalShortcut.unregisterAll());
