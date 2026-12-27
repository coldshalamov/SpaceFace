"""Foundry stencil atlas: assets/background/foundry-stencils-v1.png

White paint on alpha (the set tints each decal), 1024 x 1024. Deterministic: seeded numpy noise, no wall time.
The top 896 px hold a 4 x 4 sheet of 256 x 224 cells, each glyph in the 208 px square at the cell's centre (drawn at 512
and downsampled). Cells (index = row * 4 + column):
  0-9 stencil digits, 10 BAY, 11 lane arrow, 12 X-eyed spray smiley (the game's logo mark, from
  assets/brand/punk-smiley-spray-white.png), 13 hazard triangle, 14 KEEP HANDS. CLEAR.
Cell 15 holds the works' four wear masks. The second smiley reverses cell 12 in UV.
The bottom 128 px are the machines' danger paint: a 512 x 128 abraded black band (machine edge up, traffic edge down), two
224 x 128 chevron arms (traffic end left) and a 64 x 128 worn solid swatch for the striped press faces.
Wear is baked in: every cell is eroded by blotchy noise so paint reads chipped and scuffed.

    python tools/art/foundry_stencil_atlas.py
"""
import os
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from foundry_wear import machine_wear

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'assets', 'background', 'foundry-stencils-v1.png')
CELL = 512
rng = np.random.default_rng(20261208)
FONT = 'C:/Windows/Fonts/impact.ttf'


def blank():
    return Image.new('L', (CELL, CELL), 0)


def fit_text(text, size, font_path=FONT, box=(40, 40, 472, 472)):
    img = blank()
    d = ImageDraw.Draw(img)
    font = ImageFont.truetype(font_path, size)
    l, t, r, b = d.textbbox((0, 0), text, font=font)
    w, h = r - l, b - t
    sc = min((box[2] - box[0]) / w, (box[3] - box[1]) / h)
    if sc < 1:
        font = ImageFont.truetype(font_path, int(size * sc))
        l, t, r, b = d.textbbox((0, 0), text, font=font)
        w, h = r - l, b - t
    d.text(((CELL - w) / 2 - l, (CELL - h) / 2 - t), text, fill=255, font=font)
    return img


def punch_bridges(img, cuts):
    d = ImageDraw.Draw(img)
    for x0, y0, x1, y1 in cuts:
        d.rectangle((x0, y0, x1, y1), fill=0)
    return img


def noise(scale, seed):
    r = np.random.default_rng(seed)
    n = r.random((CELL // scale + 2, CELL // scale + 2)).astype(np.float32)
    im = Image.fromarray((n * 255).astype(np.uint8)).resize((CELL, CELL), Image.BICUBIC)
    return np.asarray(im, dtype=np.float32) / 255.0


def weather(img, seed, amount=0.5):
    """Chip the paint: blotches of worn-away coat plus fine specks; edges bitten a little."""
    a = np.asarray(img, dtype=np.float32) / 255.0
    blot = 0.55 * noise(64, seed) + 0.3 * noise(16, seed + 1) + 0.15 * noise(4, seed + 2)
    wear = np.clip((blot - (1.0 - amount * 0.62)) * 7.0, 0, 1)  # 1 = paint gone
    specks = (noise(2, seed + 3) > 0.9 - 0.06 * amount).astype(np.float32)
    keep = np.clip(1.0 - wear - specks * 0.8, 0, 1)
    # faded, uneven opacity where paint remains
    keep *= 0.82 + 0.18 * noise(32, seed + 4)
    return Image.fromarray((np.clip(a * keep, 0, 1) * 255).astype(np.uint8))


def smiley():
    src = Image.open(os.path.join(ROOT, 'assets', 'brand', 'punk-smiley-spray-white.png')).convert('RGBA')
    a = src.split()[3].resize((CELL - 24, CELL - 24), Image.LANCZOS)
    img = blank()
    img.paste(a, (12, 12))
    return img


def arrow():
    img = blank()
    d = ImageDraw.Draw(img)
    d.polygon([(256, 40), (440, 250), (330, 250), (330, 470), (182, 470), (182, 250), (72, 250)], fill=255)
    return punch_bridges(img, [(150, 330, 362, 346)])


def triangle():
    img = blank()
    d = ImageDraw.Draw(img)
    d.polygon([(256, 40), (480, 440), (32, 440)], fill=255)
    d.polygon([(256, 120), (402, 394), (110, 394)], fill=0)
    d.rectangle((238, 190, 274, 320), fill=255)
    d.ellipse((236, 336, 276, 376), fill=255)
    return punch_bridges(img, [(240, 30, 272, 44), (28, 410, 40, 446)])


def keep_clear():
    img = blank()
    d = ImageDraw.Draw(img)
    lines = ['KEEP HANDS.', 'CLEAR.']
    # Same discipline as fit_text: start at the cell's 150 px size and shrink
    # (both lines together) until the longest line fits the 432 px box, so the
    # longer first line never runs over the cell edge.
    size = 150
    while True:
        f = ImageFont.truetype(FONT, size)
        boxes = [d.textbbox((0, 0), line, font=f) for line in lines]
        widest = max(r - l for l, t, r, b in boxes)
        if widest <= 472 - 40 or size <= 1:
            break
        size -= 1
    # Keep the original layout proportions (190 px line pitch at 150 px type),
    # scaled to the fitted size, and centre the two-line block in the cell.
    pitch = 190 * size / 150
    glyph_h = max(b - t for l, t, r, b in boxes)
    top = (CELL - (pitch + glyph_h)) / 2
    for i, line in enumerate(lines):
        l, t, r, b = boxes[i]
        d.text(((CELL - (r - l)) / 2 - l, top + i * pitch - t), line, fill=255, font=f)
    return punch_bridges(img, [(0, 0, 0, 0)])


def field(w, h, scale, seed):
    """Smooth 0..1 noise, one lattice point every `scale` px."""
    n = np.random.default_rng(seed).random((h // scale + 3, w // scale + 3)).astype(np.float32)
    im = Image.fromarray((n * 255).astype(np.uint8)).resize(((w // scale + 3) * scale, (h // scale + 3) * scale), Image.BICUBIC)
    return np.asarray(im, dtype=np.float32)[:h, :w] / 255.0


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def abraded(w, h, seed, bare, traffic, torn):
    """Rolled paint worn by what crosses it. `bare` is the share of steel showing, `traffic` (0..1 per pixel) is where the
    chips cluster, `torn` how far (px) the long edges are bitten in."""
    chips = 0.36 * field(w, h, 17, seed) + 0.40 * field(w, h, 7, seed + 1) + 0.24 * field(w, h, 3, seed + 2) + 0.14 * traffic
    paint = 1 - smooth(-0.03, 0.03, chips - np.quantile(chips, 1 - bare))
    y = np.arange(h, dtype=np.float32)[:, None]
    bite = torn * (0.25 + 1.5 * field(w, h, 11, seed + 3) ** 2)
    edge = smooth(0, 2.5, np.minimum(y, h - 1 - y) - bite)
    drag = 0.86 + 0.14 * field(w, h, 5, seed + 4)[:, :1]  # roller drag, running the long way
    return paint * edge * drag


def danger_strip():
    """The bottom 128 px: band, two arms, swatch."""
    strip = np.zeros((128, 1024), np.float32)
    band_traffic = np.repeat(np.linspace(0, 1, 128, dtype=np.float32)[:, None] ** 2, 512, axis=1)
    strip[:, :512] = 0.62 * abraded(512, 128, 611, 0.15, band_traffic, 5)  # about .36 over the whole band
    along = np.repeat(np.linspace(1, 0, 224, dtype=np.float32)[None, :] ** 1.5, 128, axis=0)
    for i in range(2):
        strip[:, 512 + 224 * i:736 + 224 * i] = abraded(224, 128, 640 + 20 * i, 0.20, along, 6)
    strip[:, 960:] = 0.75 + 0.25 * field(64, 128, 9, 700)
    return Image.fromarray((np.clip(strip, 0, 1) * 255).astype(np.uint8))


def build():
    sheet = Image.new('L', (1024, 1024), 0)
    cells = []
    for dgt in range(10):
        img = fit_text(str(dgt), 460, box=(120, 30, 392, 482))
        img = punch_bridges(img, [(0, 250, CELL, 258)])  # the stencil bridge through each numeral
        cells.append(img)
    bay = fit_text('BAY', 300, box=(20, 150, 492, 362))
    cells.append(punch_bridges(bay, [(168, 130, 176, 380), (340, 130, 348, 380)]))
    cells.append(arrow())
    cells.append(smiley())
    cells.append(triangle())
    cells.append(keep_clear())
    for i, img in enumerate(cells):
        amount = 0.35 if i == 12 else 0.55
        img = weather(img, 100 + i * 7, amount)
        sheet.paste(img.resize((208, 208), Image.LANCZOS), ((i % 4) * 256 + 24, (i // 4) * 224 + 8))
    sheet.paste(danger_strip(), (0, 896))
    rgba = Image.new('RGBA', sheet.size, (255, 255, 255, 0))
    rgba.putalpha(sheet)
    rgba.paste(machine_wear(FONT), (768, 672))
    return rgba


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else OUT
    build().save(out, optimize=True)
    print('wrote', out, os.path.getsize(out), 'bytes')
