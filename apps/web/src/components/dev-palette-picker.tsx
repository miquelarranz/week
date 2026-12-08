import { useState } from "react";
import { PALETTES, type Palette, parsePalette, readStoredPalette, setPalette } from "@/theme/theme";

/** Dev-only palette switch, until the theme is saved on the account. */
export function DevPalettePicker() {
  const [palette, setCurrent] = useState<Palette>(readStoredPalette);
  if (!import.meta.env.DEV) return null;
  return (
    <select
      aria-label="Palette (dev)"
      value={palette}
      onChange={(event) => {
        const next = parsePalette(event.target.value);
        setPalette(next);
        setCurrent(next);
      }}
      className="h-8 rounded-md border border-border bg-surface px-2 text-xs text-muted coarse:h-11"
    >
      {PALETTES.map((name) => (
        <option key={name} value={name}>
          {name}
        </option>
      ))}
    </select>
  );
}
