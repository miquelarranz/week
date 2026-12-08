import { useCallback, useEffect, useState } from "react";
import { applyTheme, readStoredTheme, resolveTheme, storeTheme, type Theme } from "./theme";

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

  const toggle = useCallback(() => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    storeTheme(next);
    setTheme(next);
  }, [theme]);

  return { theme, toggle };
}
