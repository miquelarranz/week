/**
 * The tray glyph: the Week four-square mark (apps/web/brand/week-icon.svg) as a monochrome
 * template image (black squares on transparent; the OS tints it). Made in memory, so the app
 * ships no binary asset. Returns raw BGRA bitmap data.
 */
export const TRAY_ICON_SIZE = 32;

// Same geometry as the SVG (64 unit viewBox): 26 unit squares, radius 7, at 5 and 33.
const SQUARES: [number, number][] = [
  [5, 5],
  [33, 5],
  [5, 33],
  [33, 33],
];
const SIDE = 26;
const RADIUS = 7;

function insideRounded(px: number, py: number, x: number, y: number): boolean {
  if (px < x || px > x + SIDE || py < y || py > y + SIDE) return false;
  const cx = Math.min(Math.max(px, x + RADIUS), x + SIDE - RADIUS);
  const cy = Math.min(Math.max(py, y + RADIUS), y + SIDE - RADIUS);
  return (px - cx) ** 2 + (py - cy) ** 2 <= RADIUS ** 2;
}

export function trayIconBitmap(size = TRAY_ICON_SIZE): Buffer {
  const buf = Buffer.alloc(size * size * 4);
  const k = 64 / size;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const px = (i + 0.5) * k;
      const py = (j + 0.5) * k;
      if (SQUARES.some(([x, y]) => insideRounded(px, py, x, y))) {
        buf.set([0, 0, 0, 0xff], (j * size + i) * 4);
      }
    }
  }
  return buf;
}
