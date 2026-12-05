import type { AppState, WeekApi } from "../ipc";
import { describeResult, describeShortcut } from "./view-model";

declare global {
  interface Window {
    week: WeekApi;
  }
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const captureForm = $<HTMLFormElement>("capture");
const settingsForm = $<HTMLFormElement>("settings");
const text = $<HTMLInputElement>("text");
const status = $<HTMLDivElement>("status");
const warning = $<HTMLDivElement>("warning");
const apiUrl = $<HTMLInputElement>("api-url");
const token = $<HTMLInputElement>("token");
const shortcut = $<HTMLInputElement>("shortcut");
const settingsStatus = $<HTMLDivElement>("settings-status");
let busy = false;

function setStatus(message: string, tone: "success" | "error" | "") {
  status.textContent = message;
  status.className = tone;
}

function render(state: AppState) {
  const settings = state.screen === "settings";
  captureForm.hidden = settings;
  settingsForm.hidden = !settings;
  warning.textContent = describeShortcut(state.shortcutStatus, state.shortcut) ?? "";
  if (settings) {
    apiUrl.value = state.apiUrl;
    shortcut.value = state.shortcut;
    token.value = "";
    settingsStatus.textContent = state.secureStorage
      ? ""
      : "No secure storage found on this computer. On Linux, install and unlock a keyring (GNOME Keyring); the token cannot be saved without it.";
    (state.apiUrl ? token : apiUrl).focus();
  } else {
    // A failed text stays in the box so Enter retries it; a new opening starts clean only after a save.
    setStatus("", "");
    text.focus();
    text.select();
  }
}

captureForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy) return;
  busy = true;
  setStatus("Saving...", "");
  const result = await window.week.submit(text.value);
  busy = false;
  const outcome = describeResult(result);
  setStatus(outcome.message, outcome.tone);
  if (outcome.close) {
    text.value = "";
    await window.week.close();
  } else if (outcome.openSettings) {
    await window.week.openSettings();
  }
});

settingsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const result = await window.week.saveSettings({
    apiUrl: apiUrl.value,
    shortcut: shortcut.value,
    token: token.value,
  });
  token.value = "";
  if (!result.ok) {
    settingsStatus.textContent = result.error;
    return;
  }
  render(result.state);
});

$<HTMLButtonElement>("open-settings").addEventListener("click", () => window.week.openSettings());

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") window.week.close();
});

window.week.onShow(render);
window.week.getState().then(render);
