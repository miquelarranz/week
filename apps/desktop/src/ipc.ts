import type { SubmitResult } from "./capture-service";
import type { ShortcutStatus } from "./shortcut";

/** What the window may know. The token never goes to the window, only whether one is stored. */
export type AppState = {
  configured: boolean;
  apiUrl: string;
  shortcut: string;
  shortcutStatus: ShortcutStatus;
  secureStorage: boolean;
  /** Which screen to show when the window opens. */
  screen: "capture" | "settings";
};

export type SettingsInput = { apiUrl: string; shortcut: string; token: string };
export type SettingsResult = { ok: true; state: AppState } | { ok: false; error: string };

export type WeekApi = {
  getState(): Promise<AppState>;
  submit(text: string): Promise<SubmitResult>;
  saveSettings(input: SettingsInput): Promise<SettingsResult>;
  openSettings(): Promise<void>;
  close(): Promise<void>;
  /** Called each time the window is shown, with the screen to display. */
  onShow(callback: (state: AppState) => void): void;
};

export const CHANNELS = {
  getState: "week:get-state",
  submit: "week:submit",
  saveSettings: "week:save-settings",
  openSettings: "week:open-settings",
  close: "week:close",
  show: "week:show",
} as const;
