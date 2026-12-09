#!/usr/bin/env python3
"""Rebuilds the raster icons from the brand geometry in brand/week-icon.svg.

Run from apps/web:  python3 scripts/build-icons.py   (needs Pillow)

The squares below mirror the <rect>s of the SVG (64x64 viewBox). Icons with a background
(apple-touch, PWA, maskable) get a white tile; the maskable one keeps the squares inside the
central 80% safe zone. The favicon.ico has no tile.
"""
from pathlib import Path
from PIL import Image, ImageDraw

SQUARES = [  # x, y, size, radius, colour (viewBox units)
    (5, 5, 26, 7, "#b9e3cc"), (33, 5, 26, 7, "#7cc7a1"),
    (5, 33, 26, 7, "#3fa073"), (33, 33, 26, 7, "#17573b"),
]
ICON_VERSION = 2  # keep equal to ICON_VERSION in src/pwa-icons.ts; bump when the icon changes
SS = 4  # supersampling for smooth edges
PUBLIC = Path(__file__).resolve().parent.parent / "public"


def render(size, scale=1.0, tile=None, radius_frac=0.0):
    """The mark at `scale` of the canvas, centred, optionally on a (rounded) tile."""
    big = size * SS
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if tile:
        d.rounded_rectangle((0, 0, big - 1, big - 1), radius=int(big * radius_frac), fill=tile)
    k = big * scale / 64
    off = big * (1 - scale) / 2
    for x, y, s, r, c in SQUARES:
        d.rounded_rectangle((off + x * k, off + y * k, off + (x + s) * k - 1, off + (y + s) * k - 1),
                            radius=r * k, fill=c)
    return img.resize((size, size), Image.LANCZOS)


def main():
    render(180, 0.72, "#ffffff").convert("RGB").save(PUBLIC / f"apple-touch-icon-v{ICON_VERSION}.png")
    render(192, 0.72, "#ffffff", 0.2).save(PUBLIC / f"pwa-192-v{ICON_VERSION}.png")
    render(512, 0.72, "#ffffff", 0.2).save(PUBLIC / f"pwa-512-v{ICON_VERSION}.png")
    # Maskable: full-bleed white, the mark inside the 80% safe circle (64 * 0.62 diagonal fits).
    render(512, 0.62, "#ffffff").save(PUBLIC / f"pwa-maskable-512-v{ICON_VERSION}.png")
    render(256).save(PUBLIC / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
    # Link preview, 1200x630: the mark and the name on white.
    card = Image.new("RGB", (1200, 630), "#ffffff")
    card.paste(render(360), (170, 135), render(360))
    d = ImageDraw.Draw(card)
    try:
        from PIL import ImageFont
        font = ImageFont.truetype("DejaVuSans-Bold.ttf", 150)
        small = ImageFont.truetype("DejaVuSans.ttf", 44)
    except OSError:
        font = small = None
    d.text((580, 215), "Week", fill="#1f6b4a", font=font)
    d.text((584, 395), "A calm weekly planner", fill="#5b6472", font=small)
    card.save(PUBLIC / "og-image.png")


if __name__ == "__main__":
    main()
