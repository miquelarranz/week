/** The two backgrounds an accent has to stay readable on: the default palette in light and in dark. */
export const LIGHT_BACKGROUND = "#f4f6f8";
export const DARK_BACKGROUND = "#0f1117";

/**
 * Smallest contrast ratio an accent needs against both backgrounds. 3:1 is the WCAG limit for
 * interface components. 4.5:1 (text) cannot be met: the two backgrounds are only about 17.5:1 apart
 * and an accent needs 4.5:1 on each side, which takes at least 20:1 between them.
 */
export const MIN_ACCENT_CONTRAST = 3;

export const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const linear = (channel: number) => {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** WCAG relative luminance of a `#rrggbb` colour. */
function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return (
    0.2126 * linear((n >> 16) & 255) + 0.7152 * linear((n >> 8) & 255) + 0.0722 * linear(n & 255)
  );
}

/** WCAG contrast ratio (1 to 21) between two `#rrggbb` colours. */
export function contrastRatio(a: string, b: string): number {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Why the accent is refused (not `#rrggbb`, or too low contrast on a background), or null when fine. */
export function accentProblem(accent: string, minimum = MIN_ACCENT_CONTRAST): string | null {
  if (!HEX_COLOR.test(accent)) return "accent must be a colour like #3b82f6";
  for (const [label, background] of [
    ["light", LIGHT_BACKGROUND],
    ["dark", DARK_BACKGROUND],
  ] as const) {
    const ratio = contrastRatio(accent, background);
    if (ratio < minimum) {
      return `accent has contrast ${ratio.toFixed(2)}:1 on the ${label} background, needs ${minimum}:1`;
    }
  }
  return null;
}
