/** Light or dark. Follows the system until the user toggles it. */
export type Theme = "light" | "dark";

/** The colour palettes. Each is defined in `src/index.css` as `[data-theme="<name>"]`. */
export const PALETTES = ["original", "paper", "linen", "slate", "dune", "fjord", "bloom"] as const;
export type Palette = (typeof PALETTES)[number];
export const DEFAULT_PALETTE: Palette = "original";

export const THEME_STORAGE_KEY = "week-theme";
export const PALETTE_STORAGE_KEY = "week-palette";

export function isPalette(value: unknown): value is Palette {
  return typeof value === "string" && (PALETTES as readonly string[]).includes(value);
}

/** An unknown, missing or corrupted name falls back to Original. */
export function parsePalette(value: unknown): Palette {
  return isPalette(value) ? value : DEFAULT_PALETTE;
}

export function readStoredTheme(): Theme | null {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

export function readStoredPalette(): Palette {
  try {
    return parsePalette(localStorage.getItem(PALETTE_STORAGE_KEY));
  } catch {
    return DEFAULT_PALETTE;
  }
}

export function systemTheme(): Theme {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** A stored choice wins; otherwise follow the system. */
export function resolveTheme(): Theme {
  return readStoredTheme() ?? systemTheme();
}

/** Keep the PWA `theme-color` meta in step with the active background. */
function syncThemeColor() {
  const background = getComputedStyle(document.documentElement)
    .getPropertyValue("--background")
    .trim();
  if (!background) return;
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    meta.setAttribute("content", background);
  }
}

export function applyTheme(theme: Theme, palette: Palette = readStoredPalette()) {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.setAttribute("data-theme", parsePalette(palette));
  syncThemeColor();
}

export function storeTheme(theme: Theme) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Storage blocked: the choice lasts for this session only.
  }
}

export function storePalette(palette: Palette) {
  try {
    localStorage.setItem(PALETTE_STORAGE_KEY, palette);
  } catch {
    // Storage blocked: the choice lasts for this session only.
  }
}

/** Pick a palette now (dev switch; saving it on the account comes later). */
export function setPalette(palette: Palette) {
  storePalette(palette);
  const dark = document.documentElement.classList.contains("dark");
  applyTheme(dark ? "dark" : "light", palette);
}
