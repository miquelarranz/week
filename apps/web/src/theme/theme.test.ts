import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  applyTheme,
  PALETTE_STORAGE_KEY,
  PALETTES,
  parsePalette,
  readStoredPalette,
  setPalette,
} from "./theme";

describe("applyTheme", () => {
  it("sets data-theme and the dark class", () => {
    applyTheme("dark", "fjord");
    expect(document.documentElement.getAttribute("data-theme")).toBe("fjord");
    expect(document.documentElement).toHaveClass("dark");
    applyTheme("light", "bloom");
    expect(document.documentElement.getAttribute("data-theme")).toBe("bloom");
    expect(document.documentElement).not.toHaveClass("dark");
  });

  it("falls back to Original for an unknown palette", () => {
    applyTheme("light", "nope" as never);
    expect(document.documentElement.getAttribute("data-theme")).toBe("original");
    expect(parsePalette(null)).toBe("original");
    expect(parsePalette(42)).toBe("original");
  });

  it("reads a missing, corrupted or blocked stored palette as Original", () => {
    expect(readStoredPalette()).toBe("original");
    localStorage.setItem(PALETTE_STORAGE_KEY, "{broken");
    expect(readStoredPalette()).toBe("original");
    localStorage.setItem(PALETTE_STORAGE_KEY, "slate");
    expect(readStoredPalette()).toBe("slate");
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readStoredPalette()).toBe("original");
    vi.restoreAllMocks();
  });

  it("setPalette stores the choice and keeps the mode", () => {
    document.documentElement.classList.add("dark");
    setPalette("dune");
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe("dune");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dune");
    expect(document.documentElement).toHaveClass("dark");
  });

  it("puts the active background into the theme-color meta", () => {
    document.head.innerHTML = '<meta name="theme-color" content="#000" media="(x)">';
    document.documentElement.style.setProperty("--background", "#123456");
    applyTheme("light", "paper");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe(
      "#123456",
    );
    document.documentElement.style.removeProperty("--background");
    document.head.innerHTML = "";
  });
});

// Contrast of every palette, read from index.css.
const css = readFileSync("src/index.css", "utf8");

function vars(selector: string): Record<string, string> {
  const escaped = selector.replace(/[.[\]"]/g, "\\$&");
  const match = new RegExp(`(?:^|\\n)${escaped} \\{([^}]*)\\}`).exec(css);
  if (!match?.[1]) throw new Error(`missing ${selector}`);
  return Object.fromEntries(
    [...match[1].matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], (m[2] ?? "").trim()]),
  );
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (channels[0] ?? 0) + 0.7152 * (channels[1] ?? 0) + 0.0722 * (channels[2] ?? 0);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

describe.each(PALETTES)("%s palette contrast", (name) => {
  for (const mode of ["light", "dark"] as const) {
    it(`${mode}: text is at least 4.5:1`, () => {
      const base = vars(mode === "light" ? ":root" : ".dark");
      const own =
        name === "original"
          ? {}
          : vars(`:root[data-theme="${name}"]${mode === "dark" ? ".dark" : ""}`);
      const v = { ...base, ...own };
      const get = (key: string) => v[key] as string;
      const grounds = [
        get("background"),
        get("surface"),
        get("q-do"),
        get("q-schedule"),
        get("q-delegate"),
        get("q-eliminate"),
      ];
      for (const ground of grounds) {
        expect(contrast(get("foreground"), ground)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(get("muted"), ground)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(get("accent"), ground)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(get("danger"), ground)).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(get("accent-foreground"), get("accent"))).toBeGreaterThanOrEqual(4.5);
      // Quadrant dots are non-text marks: 3:1 on the tint they sit on.
      for (const q of ["do", "schedule", "delegate", "eliminate"]) {
        expect(contrast(get(`q-dot-${q}`), get(`q-${q}`))).toBeGreaterThanOrEqual(3);
        expect(contrast(get(`q-dot-${q}`), get("background"))).toBeGreaterThanOrEqual(3);
      }
    });
  }
});
