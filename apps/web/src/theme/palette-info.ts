import type { Palette } from "./theme";

/**
 * What a palette card in Settings shows: a name, a line, and the light-mode colours for the
 * mini preview. `palette-info.test.ts` checks the colours against `index.css`.
 */
export interface PaletteInfo {
  label: string;
  description: string;
  background: string;
  surface: string;
  foreground: string;
  accent: string;
}

export const PALETTE_INFO: Record<Palette, PaletteInfo> = {
  original: {
    label: "Original",
    description: "The default: neutral grey with a Forest green accent.",
    background: "#f7f8f8",
    surface: "#ffffff",
    foreground: "#16191a",
    accent: "#1f6b4a",
  },
  paper: {
    label: "Paper",
    description: "Plain white, like a clean page.",
    background: "#ffffff",
    surface: "#ffffff",
    foreground: "#2b2a27",
    accent: "#2b66c9",
  },
  linen: {
    label: "Linen",
    description: "Warm off-white, soft and quiet.",
    background: "#faf9f7",
    surface: "#ffffff",
    foreground: "#26252a",
    accent: "#6355d5",
  },
  slate: {
    label: "Slate",
    description: "The Linear look: cool neutrals and indigo.",
    background: "#fafafa",
    surface: "#ffffff",
    foreground: "#111113",
    accent: "#5560c8",
  },
  dune: {
    label: "Dune",
    description: "Sandy warmth with earthy tones.",
    background: "#f9f6f1",
    surface: "#fffdf9",
    foreground: "#2d2620",
    accent: "#a14625",
  },
  fjord: {
    label: "Fjord",
    description: "Cold blue-grey, Nordic and calm.",
    background: "#f3f5f8",
    surface: "#ffffff",
    foreground: "#2e3440",
    accent: "#476283",
  },
  bloom: {
    label: "Bloom",
    description: "Rosy cream with a muted plum.",
    background: "#faf6f1",
    surface: "#fffbf6",
    foreground: "#4e4a6b",
    accent: "#904f62",
  },
};
