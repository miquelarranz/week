import type { Settings } from "./config";
import { validateSettings } from "./config";
import type { ConfigStore } from "./config-store";
import type { SettingsInput } from "./ipc";
import type { ShortcutStatus } from "./shortcut";

export type SaveOutcome =
  | { ok: true; shortcutStatus: ShortcutStatus }
  | { ok: false; error: string };

type Deps = {
  store: ConfigStore;
  applyShortcut: (accelerator: string) => ShortcutStatus;
};

/**
 * Validates and stores what the setup form sends. An empty token keeps the stored one. A shortcut that
 * cannot be registered (taken, invalid) does not block saving the URL and token: the previous shortcut
 * stays and the status says why.
 */
export function saveSettings({ store, applyShortcut }: Deps, input: SettingsInput): SaveOutcome {
  const check = validateSettings(input);
  if (!check.ok) return check;

  const token = input.token.trim();
  const stored = store.load();
  if (token === "" && !stored.token) return { ok: false, error: "Enter the capture token." };
  if (token !== "" && !store.saveToken(token)) {
    return {
      ok: false,
      error:
        "This computer has no secure storage for the token (on Linux, install and unlock a keyring such as GNOME Keyring). Nothing was saved.",
    };
  }

  const shortcutStatus = applyShortcut(check.settings.shortcut);
  const settings: Settings =
    shortcutStatus === "registered"
      ? check.settings
      : { ...check.settings, shortcut: stored.settings?.shortcut ?? check.settings.shortcut };
  store.saveSettings(settings);
  return { ok: true, shortcutStatus };
}
