import { useCallback, useEffect, useState } from "react";
import { applyTheme, readStoredTheme, resolveTheme, storeTheme, type Theme } from "./theme";

/** Fired when one switch changes the theme, so every other `useTheme` follows. */
const THEME_EVENT = "week-theme-change";

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(resolveTheme);

  // The palette is read from storage inside `applyTheme`, so every instance agrees.
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // Follow the system while the user has not chosen a theme.
  useEffect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (readStoredTheme() === null) setTheme(query.matches ? "dark" : "light");
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    // The new theme travels with the event: storage may be blocked.
    const onChange = (event: Event) => setTheme((event as CustomEvent<Theme>).detail);
    window.addEventListener(THEME_EVENT, onChange);
    return () => window.removeEventListener(THEME_EVENT, onChange);
  }, []);

  const toggle = useCallback(() => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    storeTheme(next);
    setTheme(next);
    window.dispatchEvent(new CustomEvent<Theme>(THEME_EVENT, { detail: next }));
  }, [theme]);

  return { theme, toggle };
}
