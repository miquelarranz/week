import {
  contrastRatio,
  DARK_BACKGROUND,
  HEX_COLOR,
  LIGHT_BACKGROUND,
  MIN_ACCENT_CONTRAST,
} from "@week/shared";

const WHITE = "#ffffff";
const INK = "#0f1117";

const toHex = (channels: number[]) =>
  `#${channels.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

/** Moves `hex` a fraction `t` of the way to `target` (both `#rrggbb`). */
function mix(hex: string, target: string, t: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const m = Number.parseInt(target.slice(1), 16);
  const channel = (shift: number) => {
    const a = (n >> shift) & 255;
    const b = (m >> shift) & 255;
    return a + (b - a) * t;
  };
  return toHex([channel(16), channel(8), channel(0)]);
}

/**
 * The space's accent as the theme needs it: the accent itself when it reads on `background`
 * (3:1, the same limit the API enforces), else the nearest tint or shade that does. The
 * foreground is white or ink, whichever contrasts more with the result.
 */
export function deriveAccent(
  accent: string,
  background: string,
): { accent: string; foreground: string } {
  let result = accent;
  // Away from the background: lighter on a dark one, darker on a light one.
  const target = contrastRatio(background, WHITE) < contrastRatio(background, INK) ? WHITE : INK;
  for (
    let step = 1;
    contrastRatio(result, background) < MIN_ACCENT_CONTRAST && step <= 20;
    step++
  ) {
    result = mix(accent, target, step / 20);
  }
  const foreground = contrastRatio(result, WHITE) >= contrastRatio(result, INK) ? WHITE : INK;
  return { accent: result, foreground };
}

/** The colour behind the page now: the theme's `--background`, else the default palette's. */
export function currentBackground(root: HTMLElement = document.documentElement): string {
  const value = getComputedStyle(root).getPropertyValue("--background").trim();
  if (HEX_COLOR.test(value)) return value;
  return root.classList.contains("dark") ? DARK_BACKGROUND : LIGHT_BACKGROUND;
}

/** Overrides the theme accent on the page, or restores the theme's own with null. */
export function applySpaceAccent(
  accent: string | null,
  root: HTMLElement = document.documentElement,
) {
  if (accent === null || !HEX_COLOR.test(accent)) {
    root.style.removeProperty("--accent");
    root.style.removeProperty("--accent-foreground");
    return;
  }
  const derived = deriveAccent(accent, currentBackground(root));
  root.style.setProperty("--accent", derived.accent);
  root.style.setProperty("--accent-foreground", derived.foreground);
}
