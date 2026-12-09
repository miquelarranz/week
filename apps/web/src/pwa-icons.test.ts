import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APPLE_TOUCH_ICON, ICON_VERSION, MANIFEST_ICONS } from "./pwa-icons";

const html = readFileSync("index.html", "utf8");
const size = (file: string) => {
  const png = readFileSync(`public/${file}`);
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
};

describe("PWA icons", () => {
  it("carry the icon version in every file name, so installed apps fetch new ones", () => {
    for (const f of [APPLE_TOUCH_ICON, ...MANIFEST_ICONS.map((i) => i.src)]) {
      expect(f).toContain(`-v${ICON_VERSION}`);
    }
  });

  it("exist at the size they claim", () => {
    for (const icon of MANIFEST_ICONS) {
      const [w, h] = icon.sizes.split("x").map(Number);
      expect(size(icon.src)).toEqual([w, h]);
    }
    expect(size(APPLE_TOUCH_ICON)).toEqual([180, 180]);
  });

  it("include one maskable icon", () => {
    expect(MANIFEST_ICONS.filter((i) => i.purpose === "maskable")).toHaveLength(1);
  });

  it("are the ones the head links", () => {
    expect(html).toContain(`<link rel="apple-touch-icon" href="/${APPLE_TOUCH_ICON}" />`);
  });

  it("leave no unversioned copies behind", () => {
    for (const f of [
      "apple-touch-icon.png",
      "pwa-192.png",
      "pwa-512.png",
      "pwa-maskable-512.png",
    ]) {
      expect(() => readFileSync(`public/${f}`)).toThrow();
    }
  });
});
