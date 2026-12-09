/**
 * The installed-app icons. Phones cache an icon by URL and keep it after the file changes,
 * so the version is part of every file name: bump ICON_VERSION in `scripts/build-icons.py`
 * and here whenever the icon changes, then rebuild the icons. `pwa-icons.test.ts` checks it.
 */
export const ICON_VERSION = 2;

export const APPLE_TOUCH_ICON = `apple-touch-icon-v${ICON_VERSION}.png`;

interface ManifestIcon {
  src: string;
  sizes: string;
  type: "image/png";
  purpose?: "maskable";
}

/** The small icon, also used by the manifest shortcuts. */
export const PWA_ICON_192: ManifestIcon = {
  src: `pwa-192-v${ICON_VERSION}.png`,
  sizes: "192x192",
  type: "image/png",
};

export const MANIFEST_ICONS: ManifestIcon[] = [
  PWA_ICON_192,
  { src: `pwa-512-v${ICON_VERSION}.png`, sizes: "512x512", type: "image/png" },
  {
    src: `pwa-maskable-512-v${ICON_VERSION}.png`,
    sizes: "512x512",
    type: "image/png",
    purpose: "maskable",
  },
];
