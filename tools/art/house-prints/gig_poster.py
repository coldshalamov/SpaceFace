"""Print a real render of the game like one of its card posters: four flat inks and a coarse halftone.

usage: python tools/art/house-prints/gig_poster.py <cutout.png> <out.png> [--ink #FFB000] [--size 2480x1160]
                                                   [--width 0.8] [--tilt 0] [--at 0.5x0.5]

The cut-out needs a transparent background. The four inks: near-black #0E1013, bone #F4E5C8, the flood, and
the flood at 72 percent. Used for the store capsule and the weekly pictures. The charge-sheet picture a
player saves does the same in the browser (src/ui/sheetPicture.js); keep the numbers in both the same.
"""
import argparse

import numpy as np
from PIL import Image, ImageFilter

NIGHT, BONE = np.array([14, 16, 19]), np.array([244, 229, 200])
DARK = .72                      # the second plane is the flood at this much
CUTS = (.42, .66, .86)          # share of the ship printed night, then dark, then flood; the rest is bone
EDGE, GRID = 15, 16             # px on a 1080-wide print: the bone line round the ship, the halftone's step


def rgb(code):
    return np.array([int(code[i:i + 2], 16) for i in (1, 3, 5)])


def flood(w, h, ink, scale=1.0):
    """The background: the ink, with dots of its dark shade growing towards the lower left."""
    y, x = np.mgrid[0:h, 0:w]
    g = GRID * scale
    u, v = ((x + y) / 2 ** .5) % g - g / 2, ((x - y) / 2 ** .5) % g - g / 2
    r = np.clip(.9 * y / h - .35 * x / w + .05, 0, 1) * g * .56
    a = np.zeros((h, w, 3)) + ink
    a[u * u + v * v < r * r] = ink * DARK
    return a


def stamp(a, ship, ink, cx, cy, scale=1.0):
    """Print the cut-out on the flood, its middle at cx, cy."""
    px = np.asarray(ship).astype(float) / 255
    solid = px[..., 3] > .5
    light = px[..., :3] @ np.array([.3, .59, .11])
    lo, mid, hi = np.quantile(light[solid], CUTS)
    out = np.zeros(solid.shape + (3,)) + NIGHT
    out[light >= lo], out[light >= mid], out[light >= hi] = ink * DARK, ink, BONE
    size = int(EDGE * scale) // 2 * 2 + 1
    fat = np.asarray(Image.fromarray((solid * 255).astype('uint8')).filter(ImageFilter.MaxFilter(size))) > 0
    h, w = solid.shape
    top, left = int(cy - h / 2), int(cx - w / 2)
    y0, x0, y1, x1 = max(0, top), max(0, left), min(a.shape[0], top + h), min(a.shape[1], left + w)
    cut = np.s_[y0 - top:y1 - top, x0 - left:x1 - left]
    a[y0:y1, x0:x1][fat[cut]] = BONE
    a[y0:y1, x0:x1][solid[cut]] = out[cut][solid[cut]]


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('cutout')
    ap.add_argument('out')
    ap.add_argument('--ink', default='#FFB000')
    ap.add_argument('--size', default='2480x1160')
    ap.add_argument('--width', type=float, default=.8, help='how much of the picture the cut-out fills')
    ap.add_argument('--tilt', type=float, default=0)
    ap.add_argument('--at', default='0.5x0.5', help='where its middle stands')
    args = ap.parse_args()
    w, h = map(int, args.size.split('x'))
    fx, fy = map(float, args.at.split('x'))
    ship = Image.open(args.cutout).convert('RGBA')
    pad = int(EDGE * w / 1080) + 2
    ship = ship.crop(ship.getbbox()).rotate(args.tilt, expand=True, resample=Image.BICUBIC)
    ship = ship.resize((int(w * args.width), int(ship.height * w * args.width / ship.width)), Image.LANCZOS)
    room = Image.new('RGBA', (ship.width + 2 * pad, ship.height + 2 * pad))
    room.paste(ship, (pad, pad))
    a = flood(w, h, rgb(args.ink), w / 1080)
    stamp(a, room, rgb(args.ink), fx * w, fy * h, w / 1080)
    Image.fromarray(a.astype('uint8')).save(args.out)


if __name__ == '__main__':
    main()
