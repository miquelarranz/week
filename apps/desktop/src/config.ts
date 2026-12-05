export const DEFAULT_SHORTCUT = "CommandOrControl+Shift+K";

/** What the capture app needs to reach the API. The token is kept apart, in the OS secure storage. */
export type Settings = { apiUrl: string; shortcut: string };

export type SettingsCheck = { ok: true; settings: Settings } | { ok: false; error: string };

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Checks the API URL (https, or http only for a local server) and returns it without a trailing slash. */
export function validateSettings(input: { apiUrl: string; shortcut: string }): SettingsCheck {
  let url: URL;
  try {
    url = new URL(input.apiUrl.trim());
  } catch {
    return { ok: false, error: "The API URL is not a valid URL." };
  }
  const isLocal = LOCAL_HOSTS.has(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocal)) {
    return { ok: false, error: "The API URL must use https (http is only allowed for localhost)." };
  }
  if (url.username || url.password) {
    return { ok: false, error: "Put the token in the token field, not in the URL." };
  }
  const shortcut = input.shortcut.trim();
  if (shortcut === "") return { ok: false, error: "The shortcut must not be empty." };
  return {
    ok: true,
    settings: { apiUrl: url.origin + url.pathname.replace(/\/+$/, ""), shortcut },
  };
}
