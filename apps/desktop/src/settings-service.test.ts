import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createConfigStore, type SecretCipher } from "./config-store";
import { saveSettings } from "./settings-service";
import type { ShortcutStatus } from "./shortcut";

const cipher = (available = true): SecretCipher => ({
  isEncryptionAvailable: () => available,
  encryptString: (s) => Buffer.from(s.split("").reverse().join("")),
  decryptString: (b) => b.toString().split("").reverse().join(""),
});

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "week-desktop-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const input = { apiUrl: "https://week.test/", shortcut: "Alt+K", token: "tok" };
const run = (over: Partial<typeof input>, status: ShortcutStatus = "registered", secure = true) => {
  const store = createConfigStore(dir, cipher(secure));
  const applied: string[] = [];
  const outcome = saveSettings(
    {
      store,
      applyShortcut: (a) => {
        applied.push(a);
        return status;
      },
    },
    { ...input, ...over },
  );
  return { store, outcome, applied };
};

describe("saveSettings", () => {
  it("stores the URL, shortcut and token", () => {
    const { store, outcome } = run({});
    expect(outcome).toEqual({ ok: true, shortcutStatus: "registered" });
    expect(store.load()).toEqual({
      settings: { apiUrl: "https://week.test", shortcut: "Alt+K" },
      token: "tok",
    });
  });

  it("rejects an invalid URL without storing anything", () => {
    const { store, outcome } = run({ apiUrl: "nope" });
    expect(outcome.ok).toBe(false);
    expect(store.load()).toEqual({ settings: null, token: null });
  });

  it("asks for a token when none is stored", () => {
    const { outcome } = run({ token: "  " });
    expect(outcome).toEqual({ ok: false, error: "Enter the capture token." });
  });

  it("keeps the stored token when the field is left empty", () => {
    run({});
    const { store, outcome } = run({ token: "", apiUrl: "https://other.test" });
    expect(outcome.ok).toBe(true);
    expect(store.load().token).toBe("tok");
    expect(store.load().settings?.apiUrl).toBe("https://other.test");
  });

  it("fails clearly, storing nothing, when there is no secure storage", () => {
    const { store, outcome } = run({}, "registered", false);
    expect(outcome.ok).toBe(false);
    expect(outcome.ok === false && outcome.error).toMatch(/secure storage/);
    expect(store.load().settings).toBeNull();
  });

  it("saves the URL and token but keeps the old shortcut when the new one is taken", () => {
    run({ shortcut: "Alt+J" });
    const { store, outcome } = run({ shortcut: "Alt+K" }, "taken");
    expect(outcome).toEqual({ ok: true, shortcutStatus: "taken" });
    expect(store.load().settings?.shortcut).toBe("Alt+J");
  });

  it("never echoes the token in a result", () => {
    expect(JSON.stringify(run({ token: "very-secret" }).outcome)).not.toContain("very-secret");
  });
});
