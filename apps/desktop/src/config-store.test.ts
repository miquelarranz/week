import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createConfigStore, type SecretCipher } from "./config-store";

// A fake cipher that visibly scrambles, so a test can tell encrypted bytes from plain text.
const fakeCipher = (over: Partial<SecretCipher> = {}): SecretCipher => ({
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from([...s].reverse().join(""), "utf8"),
  decryptString: (b) => [...b.toString("utf8")].reverse().join(""),
  ...over,
});

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "week-desktop-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("config store", () => {
  it("is empty on first run", () => {
    expect(createConfigStore(dir, fakeCipher()).load()).toEqual({ settings: null, token: null });
  });

  it("round-trips the settings and the token", () => {
    const store = createConfigStore(dir, fakeCipher());
    store.saveSettings({ apiUrl: "https://week.test", shortcut: "Alt+K" });
    expect(store.saveToken("tok-123")).toBe(true);
    expect(store.load()).toEqual({
      settings: { apiUrl: "https://week.test", shortcut: "Alt+K" },
      token: "tok-123",
    });
  });

  it("never writes the token in plain text", () => {
    const store = createConfigStore(dir, fakeCipher());
    store.saveSettings({ apiUrl: "https://week.test", shortcut: "Alt+K" });
    store.saveToken("tok-123");
    for (const name of readdirSync(dir)) {
      expect(readFileSync(join(dir, name), "utf8")).not.toContain("tok-123");
    }
  });

  it("refuses to store the token without OS secure storage", () => {
    const none = createConfigStore(dir, fakeCipher({ isEncryptionAvailable: () => false }));
    expect(none.saveToken("tok-123")).toBe(false);
    const plain = createConfigStore(
      dir,
      fakeCipher({ getSelectedStorageBackend: () => "basic_text" }),
    );
    expect(plain.saveToken("tok-123")).toBe(false);
    expect(readdirSync(dir)).toEqual([]);
  });

  it("treats a corrupt settings file or token as not configured", () => {
    writeFileSync(join(dir, "settings.json"), "{ not json");
    writeFileSync(join(dir, "token.enc"), "garbage");
    const store = createConfigStore(
      dir,
      fakeCipher({
        decryptString: () => {
          throw new Error("cannot decrypt");
        },
      }),
    );
    expect(store.load()).toEqual({ settings: null, token: null });
  });

  it("ignores stored settings with an invalid API URL and defaults a missing shortcut", () => {
    writeFileSync(join(dir, "settings.json"), JSON.stringify({ apiUrl: "http://evil.example" }));
    expect(createConfigStore(dir, fakeCipher()).load().settings).toBeNull();
    writeFileSync(join(dir, "settings.json"), JSON.stringify({ apiUrl: "https://week.test" }));
    expect(createConfigStore(dir, fakeCipher()).load().settings?.shortcut).toBe(
      "CommandOrControl+Shift+K",
    );
  });

  it("clears the token", () => {
    const store = createConfigStore(dir, fakeCipher());
    store.saveToken("tok-123");
    store.clearToken();
    expect(store.load().token).toBeNull();
  });
});
