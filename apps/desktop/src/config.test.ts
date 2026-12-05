import { describe, expect, it } from "vitest";
import { validateSettings } from "./config";

const ok = (apiUrl: string, shortcut = "Alt+K") => validateSettings({ apiUrl, shortcut });

describe("validateSettings", () => {
  it("accepts https and strips trailing slashes", () => {
    expect(ok(" https://week.example.com// ")).toEqual({
      ok: true,
      settings: { apiUrl: "https://week.example.com", shortcut: "Alt+K" },
    });
  });

  it("accepts http for a local server only", () => {
    expect(ok("http://localhost:8787").ok).toBe(true);
    expect(ok("http://127.0.0.1:8787").ok).toBe(true);
    expect(ok("http://week.example.com").ok).toBe(false);
  });

  it("rejects what is not a URL or not http(s)", () => {
    expect(ok("not a url").ok).toBe(false);
    expect(ok("ftp://week.example.com").ok).toBe(false);
    expect(ok("").ok).toBe(false);
  });

  it("rejects credentials in the URL", () => {
    expect(ok("https://user:pass@week.example.com").ok).toBe(false);
  });

  it("rejects an empty shortcut", () => {
    expect(ok("https://week.example.com", "  ").ok).toBe(false);
  });
});
