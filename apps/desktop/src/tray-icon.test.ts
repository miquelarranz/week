import { describe, expect, it } from "vitest";
import { TRAY_ICON_SIZE, trayIconBitmap } from "./tray-icon";

const alpha = (buf: Buffer, size: number, x: number, y: number) => buf[(y * size + x) * 4 + 3];

describe("trayIconBitmap", () => {
  const size = TRAY_ICON_SIZE;
  const buf = trayIconBitmap();

  it("has the size of a BGRA bitmap", () => {
    expect(buf.length).toBe(size * size * 4);
  });

  it("draws four squares with a gap between them and a transparent margin", () => {
    const q = size / 4;
    for (const [x, y] of [
      [q, q],
      [3 * q, q],
      [q, 3 * q],
      [3 * q, 3 * q],
    ] as const) {
      expect(alpha(buf, size, x, y)).toBe(0xff);
    }
    expect(alpha(buf, size, size / 2, size / 2)).toBe(0);
    expect(alpha(buf, size, 0, 0)).toBe(0);
  });

  it("is monochrome: every drawn pixel is black", () => {
    for (let i = 0; i < size * size; i++) {
      if (buf[i * 4 + 3] !== 0) expect([...buf.subarray(i * 4, i * 4 + 3)]).toEqual([0, 0, 0]);
    }
  });
});
