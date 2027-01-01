"""Draw the link preview image: the 2.0 icon inside rings of speaker photos that run off every edge.

Every ring holds the same number of photos, turned half a step so each photo sits in a gap of
the ring inside it. The script tries many layouts and keeps one with exactly one visible spot
per speaker, even gaps and few slivers.

Run `npm run build` first, because speakers come from dist/leaderboard.json. Needs NumPy,
Pillow, Playwright for Python and Google Chrome.

Usage: python3 scripts/draw-share-image.py [--output public/og.jpg] [--growth 0.65]
"""

import argparse
import io
import json
import math
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
WIDTH, HEIGHT = 1200, 630  # drawn at double this size

# Sample points inside a circle, for estimating how much of a photo is on the canvas.
_t = np.linspace(-1, 1, 41)
_x, _y = np.meshgrid(_t, _t)
_inside = _x**2 + _y**2 <= 1
SAMPLE_X, SAMPLE_Y = _x[_inside], _y[_inside]


def lay_out(count, first_ring, gap, offset, growth):
    """Return visible spots as (x, y, photo radius, share visible), and how uneven the gaps are.

    count is photos per ring, and gap is a share of photo width.
    """
    first_width = 2 * first_ring * math.sin(math.pi / count) / (1 + gap)

    def width(ring):
        return first_width * (ring / first_ring) ** growth

    rings = [first_ring]
    half_step = math.cos(math.pi / count)
    while rings[-1] - width(rings[-1]) / 2 < math.hypot(WIDTH, HEIGHT) / 2:
        last = rings[-1]
        ring = last * 1.02
        # Slide the next ring out until it clears its two neighbors, and the ring before those.
        while math.sqrt(last * last + ring * ring - 2 * last * ring * half_step) < (1 + gap) * (width(last) + width(ring)) / 2 or (
            len(rings) > 1 and ring - rings[-2] < (1 + gap) * (width(rings[-2]) + width(ring)) / 2
        ):
            ring += 0.5
        rings.append(ring)

    spots, side_gaps = [], []
    for index, ring in enumerate(rings):
        radius = width(ring) / 2
        seen = False
        for i in range(count):
            angle = 2 * math.pi * (i + ((index + offset) % 2) / 2) / count - math.pi / 2
            x, y = ring * math.cos(angle), ring * math.sin(angle)
            if abs(x) < WIDTH / 2 + radius and abs(y) < HEIGHT / 2 + radius:
                visible = float(np.mean((abs(x + SAMPLE_X * radius) < WIDTH / 2) & (abs(y + SAMPLE_Y * radius) < HEIGHT / 2)))
                if visible > 0.005:
                    spots.append((x, y, radius, visible))
                    seen = True
        if seen:
            side_gaps.append(2 * ring * math.sin(math.pi / count) / (2 * radius) - 1)
    return spots, max(side_gaps) - gap


def best_layout(speaker_count, growth):
    options = []
    # An even number of photos per ring always gives an even number of spots, so an odd
    # number of speakers needs an odd number per ring.
    for count in range(12 + speaker_count % 2, 27, 2):
        for first_ring in np.arange(135, 235, 3.0):
            for gap in (0.3, 0.34, 0.38):
                for offset in (0, 1):
                    spots, uneven = lay_out(count, first_ring, gap, offset, growth)
                    if len(spots) != speaker_count:
                        continue
                    slivers = sum(max(0, 0.45 - spot[3]) * 2 for spot in spots)
                    too_small = max(0, 48 - min(spot[2] for spot in spots) * 2) * 0.05
                    score = round(slivers + uneven * 1.5 + too_small, 3)
                    options.append((score, count, float(first_ring), gap, offset))
    if not options:
        raise SystemExit(f"No layout has exactly {speaker_count} visible spots. Try another --growth, such as 0.6 or 0.7.")
    _, count, first_ring, gap, offset = min(options)
    spots, _ = lay_out(count, first_ring, gap, offset, growth)
    return spots, first_ring


def build_page(speakers, spots, first_ring):
    # Speakers with the most airtime get the biggest uncropped spots.
    spots = sorted(spots, key=lambda spot: (spot[3] < 0.97, -round(spot[3] * spot[2], 1)))
    # Leave clear space between the icon and the first ring.
    icon = (first_ring - min(spot[2] for spot in spots)) * 0.68
    logo = (ROOT / "public/pc20.svg").read_text()
    for dark, light in (("#444", "#d4d4d8"), ("#777", "#a1a1aa"), ("#111", "#fff")):
        logo = logo.replace(dark, light)
    photos = "".join(
        f'<img src="{(ROOT / "public" / speaker["avatarUrl"].lstrip("/")).as_uri()}" '
        f'style="left:{WIDTH / 2 + x - r:.2f}px;top:{HEIGHT / 2 + y - r:.2f}px;width:{2 * r:.2f}px;height:{2 * r:.2f}px">'
        for speaker, (x, y, r, _) in zip(speakers, spots, strict=True)
    )
    return f"""<!doctype html><meta charset=utf-8><style>
*{{margin:0;box-sizing:border-box}}
body{{width:{WIDTH}px;height:{HEIGHT}px;overflow:hidden;background:#09090b;position:relative}}
img{{position:absolute;border-radius:50%;object-fit:cover;background:#27272a;outline:1px solid rgb(255 255 255 / .22);outline-offset:-1px}}
.icon{{position:absolute;left:{WIDTH / 2 - icon:.2f}px;top:{HEIGHT / 2 - icon:.2f}px;width:{2 * icon:.2f}px}}
.icon svg{{display:block;width:100%;height:auto}}
</style><div class=icon>{logo}</div>{photos}"""


def render(html):
    with tempfile.TemporaryDirectory() as folder, sync_playwright() as playwright:
        page_file = Path(folder) / "share-image.html"
        page_file.write_text(html)
        browser = playwright.chromium.launch(channel="chrome")
        page = browser.new_page(viewport={"width": WIDTH, "height": HEIGHT}, device_scale_factor=2)
        page.goto(page_file.as_uri(), wait_until="networkidle")
        missing = page.evaluate("[...document.images].filter(i => !i.naturalWidth).map(i => i.src)")
        if missing:
            raise SystemExit("Photos that did not load: " + ", ".join(missing))
        image = Image.open(io.BytesIO(page.screenshot())).convert("RGB")
        browser.close()
    return image


def main():
    parser = argparse.ArgumentParser(description="Draw the link preview image.")
    parser.add_argument("--output", type=Path, default=ROOT / "public/og.jpg")
    parser.add_argument("--growth", type=float, default=0.65, help="0 keeps photos the same size; 1 grows them with distance")
    args = parser.parse_args()

    leaderboard = ROOT / "dist/leaderboard.json"
    if not leaderboard.exists():
        raise SystemExit("dist/leaderboard.json is missing. Run npm run build first.")
    speakers = sorted(json.loads(leaderboard.read_text()), key=lambda speaker: -speaker["minutesSpoken"])
    spots, first_ring = best_layout(len(speakers), args.growth)
    image = render(build_page(speakers, spots, first_ring))
    image.save(args.output, quality=86, optimize=True, progressive=True)
    print(f"Drew {len(speakers)} speakers in {args.output}")


if __name__ == "__main__":
    main()
