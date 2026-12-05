import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_SHORTCUT, type Settings, validateSettings } from "./config";

/** The part of Electron's `safeStorage` the store needs (the OS keychain / libsecret / DPAPI). */
export type SecretCipher = {
  isEncryptionAvailable(): boolean;
  encryptString(plain: string): Buffer;
  decryptString(encrypted: Buffer): string;
  /** Linux only: "basic_text" means no keyring, i.e. the data would not really be protected. */
  getSelectedStorageBackend?(): string;
};

export type Loaded = { settings: Settings | null; token: string | null };

/**
 * Keeps the non-secret settings in `settings.json` and the token encrypted by the OS secure storage in
 * `token.enc`, both in the app's user-data folder (never in the repo). Refuses to store the token when
 * the OS offers no real secure storage, instead of writing it in plain text.
 */
export function createConfigStore(dir: string, cipher: SecretCipher) {
  const settingsFile = join(dir, "settings.json");
  const tokenFile = join(dir, "token.enc");

  const secureStorageAvailable = () =>
    cipher.isEncryptionAvailable() && cipher.getSelectedStorageBackend?.() !== "basic_text";

  function readSettings(): Settings | null {
    try {
      const raw: unknown = JSON.parse(readFileSync(settingsFile, "utf8"));
      const { apiUrl, shortcut } = (raw ?? {}) as Record<string, unknown>;
      if (typeof apiUrl !== "string") return null;
      const check = validateSettings({
        apiUrl,
        shortcut: typeof shortcut === "string" ? shortcut : DEFAULT_SHORTCUT,
      });
      return check.ok ? check.settings : null;
    } catch {
      return null;
    }
  }

  function readToken(): string | null {
    try {
      const encrypted = readFileSync(tokenFile);
      return secureStorageAvailable() ? cipher.decryptString(encrypted) : null;
    } catch {
      return null;
    }
  }

  return {
    secureStorageAvailable,
    load(): Loaded {
      return { settings: readSettings(), token: readToken() };
    },
    saveSettings(settings: Settings): void {
      mkdirSync(dir, { recursive: true });
      writeFileSync(settingsFile, JSON.stringify(settings, null, 2));
    },
    /** Returns false (and stores nothing) when the OS has no secure storage. */
    saveToken(token: string): boolean {
      if (!secureStorageAvailable()) return false;
      mkdirSync(dir, { recursive: true });
      writeFileSync(tokenFile, cipher.encryptString(token), { mode: 0o600 });
      return true;
    },
    clearToken(): void {
      rmSync(tokenFile, { force: true });
    },
  };
}

export type ConfigStore = ReturnType<typeof createConfigStore>;
