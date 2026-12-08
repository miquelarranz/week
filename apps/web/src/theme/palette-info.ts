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
    description: "The default: cool grey with a Forest green accent.",
    background: "#f4f6f8",
    surface: "#ffffff",
    foreground: "#1a1d24",
    accent: "#1f6b4a",
  },
  paper: {
    label: "Paper",
    description: "Plain white, like a clean page.",
    background: "#ffffff",
    surface: "#ffffff",
    foreground: "#37352f",
    accent: "#1d6bb9",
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
    description: "Crisp and neutral with a violet accent.",
    background: "#fcfcfd",
    surface: "#ffffff",
    foreground: "#1b1b22",
    accent: "#5662c1",
  },
  dune: {
    label: "Dune",
    description: "Sandy warmth with earthy tones.",
    background: "#f8f3ea",
    surface: "#fffdf8",
    foreground: "#2d2620",
    accent: "#a14625",
  },
  fjord: {
    label: "Fjord",
    description: "Cold blue-grey, Nordic and calm.",
    background: "#eceff4",
    surface: "#ffffff",
    foreground: "#2e3440",
    accent: "#476283",
  },
  bloom: {
    label: "Bloom",
    description: "Rosy cream with a muted purple.",
    background: "#faf4ed",
    surface: "#fffaf3",
    foreground: "#575279",
    accent: "#904f62",
  },
};
