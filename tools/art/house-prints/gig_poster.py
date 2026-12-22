"""Print the game's own ships like one of its card posters: four flat inks and a coarse halftone.

A cut-out:  python tools/art/house-prints/gig_poster.py <cutout.png> <out.png> [--ink #FFB000] [--size 2480x1160]
                                                        [--width 0.8] [--tilt 0] [--at 0.5x0.5]
The haul:   python tools/art/house-prints/gig_poster.py --haul ship_wasp*8,ship_drifter,ship_bastion
                                                        --ship ship_kestrel <out.png> [--ink ...] [--size 1080x1920]
The store:  python tools/art/house-prints/gig_poster.py --store <folder>      every store picture at its own size

--haul draws the picture that sells the game: the pilot's ship dragging a ball of dead ships on the Rope, made of the
ship pictures in assets/ui/renders/hulls. The four inks: near-black #0E1013, bone #F4E5C8, the flood, and the flood at
72 percent. The charge-sheet picture a player saves does the same in the browser (src/ui/sheetPicture.js); keep the
numbers in both the same. Nothing here is generated: every ship is a render of the game's own model.
"""
import argparse
import io
import math
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

NIGHT, BONE = np.array([14, 16, 19]), np.array([244, 229, 200])
DARK = .72                      # the second plane is the flood at this much
CUTS = (.42, .66, .86)          # share of the ship printed night, then dark, then flood; the rest is bone
EDGE, GRID = 15, 16             # px on a 1080-wide print: the bone line round the ship, the halftone's step
HULLS = 'assets/ui/renders/hulls/{}.hero.webp'
STENCIL = 'styles/fonts/spaceface-stencil.woff2'

# The ball. All px are for a print 1080 wide. Seats run out from the middle; the biggest ship sits in the middle.
PILOT_AT, PILOT_WIDE, PILOT_TILT, PILOT_TALL = (865, 815), 410, 38, 410     # never taller than PILOT_TALL once turned
BALL_AT, ROPE_WIDE, SEAM = (385, 1110), 12, 7
TURNS = (20, -50, 75, -15, 110, 45, -80, 150, 5, -120, 60, -35)
SIZES = {'ship_wasp': .92, 'ship_hornet': 1.12, 'ship_drifter': 1.18, 'ship_bastion': 1.3, 'ship_leviathan': 1.4}
#       ships from  radius  ship width  how far out the seats go
BALLS = ((8, 300, 1.18, .68), (5, 255, 1.30, .50), (0, 215, 1.45, .34))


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
    """Print a cut-out on the flood, its middle at cx, cy."""
    solid, print_ = tones(ship, ink)
    lay(a, grown(solid, EDGE * scale), BONE, cx, cy)
    lay(a, solid, print_, cx, cy)


def ship_picture(ship_id, wide, tilt, mirrored=False, pad=30):
    im = Image.open(HULLS.format(ship_id)).convert('RGBA')
    im = im.crop(im.getbbox())
    if mirrored:
        im = im.transpose(Image.FLIP_LEFT_RIGHT)
    im = im.resize((int(wide), int(im.height * wide / im.width)), Image.LANCZOS)
    im = im.rotate(tilt, expand=True, resample=Image.BICUBIC)
    room = Image.new('RGBA', (im.width + 2 * pad, im.height + 2 * pad))
    room.paste(im, (pad, pad))
    return room


def tones(ship, ink):
    px = np.asarray(ship).astype(float) / 255
    solid = px[..., 3] > .5
    light = px[..., :3] @ np.array([.3, .59, .11])
    lo, mid, hi = np.quantile(light[solid], CUTS)
    out = np.zeros(solid.shape + (3,)) + NIGHT
    out[light >= lo], out[light >= mid], out[light >= hi] = ink * DARK, ink, BONE
    return solid, out


def grown(mask, px):
    """The shape, wider by half of px on every side: many small steps, because one big one takes minutes."""
    im, left = Image.fromarray((mask * 255).astype('uint8')), int(px) // 2
    while left > 0:
        step = min(left, 4)
        im = im.filter(ImageFilter.MaxFilter(2 * step + 1))
        left -= step
    return np.asarray(im) > 0


def lay(a, mask, colour, cx, cy):
    h, w = mask.shape
    top, left = int(cy - h / 2), int(cx - w / 2)
    y0, x0, y1, x1 = max(0, top), max(0, left), min(a.shape[0], top + h), min(a.shape[1], left + w)
    cut = np.s_[y0 - top:y1 - top, x0 - left:x1 - left]
    m = mask[cut]
    a[y0:y1, x0:x1][m] = colour if colour.ndim == 1 else colour[cut][m]


def haul(a, ink, ship_ids, ship, scale=1.0, dx=0, dy=0):
    """The pilot's ship, the Rope and the ball, on a flood that is already printed."""
    at = lambda p: (p[0] * scale + dx, p[1] * scale + dy)
    pilot, ball = at(PILOT_AT), at(BALL_AT)
    im = Image.fromarray(a.astype('uint8'))
    d = ImageDraw.Draw(im)
    d.line([pilot, ball], fill=tuple(int(v) for v in BONE), width=int((ROPE_WIDE + EDGE - 1) * scale))
    d.line([pilot, ball], fill=tuple(int(v) for v in NIGHT), width=int(ROPE_WIDE * scale))
    a[:] = np.asarray(im)
    ids = sorted(ship_ids, key=lambda k: -SIZES.get(k, 1))
    n = len(ids)
    _, radius, wide, out = next(b for b in BALLS if n >= b[0])
    golden = math.pi * (3 - math.sqrt(5))
    seats = []
    for i, k in enumerate(ids):
        r = radius * out * (math.sqrt(i / (n - 1)) if n > 4 else 1)
        t = i * (golden if n > 4 else math.tau / n) + .9
        pic = ship_picture(k, radius * wide * SIZES.get(k, 1) * scale, TURNS[i % len(TURNS)], i % 2 == 1, int(30 * scale))
        seats.append((r, ball[0] + r * scale * math.cos(t), ball[1] + r * scale * math.sin(t)) + tones(pic, ink))
    seats.sort(key=lambda s: -s[0])                              # the outer ones first, so the middle lies on top
    for _, x, y, solid, _ in seats:
        lay(a, grown(solid, EDGE * scale), BONE, x, y)           # one bone line round the whole ball
    for _, x, y, solid, print_ in seats:
        lay(a, grown(solid, SEAM * scale), NIGHT, x, y)
        lay(a, solid, print_, x, y)
    pic = ship_picture(ship, PILOT_WIDE * scale, PILOT_TILT, False, int(30 * scale))
    tall = pic.getbbox()[3] - pic.getbbox()[1]
    if tall > PILOT_TALL * scale:
        pic = ship_picture(ship, PILOT_WIDE * scale * PILOT_TALL * scale / tall, PILOT_TILT, False, int(30 * scale))
    solid, print_ = tones(pic, ink)
    lay(a, grown(solid, EDGE * scale), BONE, *pilot)
    lay(a, solid, print_, *pilot)



def stencil():
    """The house face as bytes PIL can open (it does not read woff2)."""
    from fontTools.ttLib import TTFont
    font, out = TTFont(STENCIL), io.BytesIO()
    font.flavor = None
    font.save(out)
    return out.getvalue()


# id: width, height, the name on it or not. The sizes are STEAM_STORE_ASSETS in scripts/build-store-assets.mjs.
STORE = {
    'header_capsule': (920, 430, True), 'small_capsule': (462, 174, True), 'main_capsule': (1232, 706, True),
    'vertical_capsule': (748, 896, True), 'library_capsule': (600, 900, True), 'library_header': (920, 430, True),
    'library_hero': (3840, 1240, False),
}
STORE_BALL = ['ship_wasp'] * 8 + ['ship_drifter', 'ship_hornet', 'ship_bastion']


def store_picture(w, h, named, ink, face):
    """Wide: the name at the left in two lines, the ball just biting into it. Tall: the name on top."""
    k = 1 if w > 2000 else 2                                     # small ones are drawn at twice the size, then reduced
    w, h = w * k, h * k
    tall = w / h < 1.2
    a = flood(w, h, ink, max(1, min(w, h) / 1080))
    if tall:
        scale = min(w / 1090, h / 1640)
        x, y = w / 2, h * .625
    else:
        scale = min(h / 860, w / 1840)
        x, y = (w - 485 * scale if named else w / 2), h / 2
    haul(a, ink, STORE_BALL, 'ship_kestrel', scale, x - 590 * scale, y - 990 * scale)
    im = Image.fromarray(a.astype('uint8'))
    if named:
        d, left = ImageDraw.Draw(im), (.058 if tall else .035) * w
        room = w - 2 * left if tall else x - 455 * scale - left
        size = 900 * k
        while ImageFont.truetype(io.BytesIO(face), size).getlength('SPACE') > room or (tall and size * 1.75 > h * .33):
            size -= 2
        font = ImageFont.truetype(io.BytesIO(face), size)
        top = left if tall else h / 2 - size * .80
        for i, line in enumerate(('SPACE', 'FACE')):
            d.text((left, top + i * size * .86), line, font=font, fill=tuple(int(v) for v in NIGHT), anchor='lt')
    return im.resize((w // k, h // k), Image.LANCZOS)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('cutout', nargs='?')
    ap.add_argument('out', nargs='?')
    ap.add_argument('--store', metavar='FOLDER', help='print every store picture into this folder')
    ap.add_argument('--haul', help='the dead ships, comma separated, ship_wasp*8 for eight')
    ap.add_argument('--ship', default='ship_kestrel', help='the pilot, with --haul')
    ap.add_argument('--ink', default='#FFB000')
    ap.add_argument('--size', default='2480x1160')
    ap.add_argument('--width', type=float, default=.8, help='how much of the picture the cut-out fills')
    ap.add_argument('--tilt', type=float, default=0)
    ap.add_argument('--at', default='0.5x0.5', help='where its middle stands')
    args = ap.parse_args()
    if args.store:
        os.makedirs(args.store, exist_ok=True)
        face = stencil()
        for name, (w, h, named) in STORE.items():
            store_picture(w, h, named, rgb(args.ink), face).save(os.path.join(args.store, f'{name}.png'), optimize=True)
        return
    if args.haul and args.cutout and not args.out:
        args.cutout, args.out = None, args.cutout                # with --haul the one name given is the output
    if not args.out:
        raise SystemExit('name the picture to write')
    w, h = map(int, args.size.split('x'))
    fx, fy = map(float, args.at.split('x'))
    if args.haul:
        ids = []
        for part in args.haul.split(','):
            name, _, count = part.partition('*')
            ids += [name] * int(count or 1)
        # The scene is about 1060 px wide and 850 high round (590, 990); --width says how much of the picture it fills.
        scale = w * args.width / 1060
        a = flood(w, h, rgb(args.ink), max(1, w / 1920))
        haul(a, rgb(args.ink), ids, args.ship, scale, fx * w - 590 * scale, fy * h - 990 * scale)
        Image.fromarray(a.astype('uint8')).save(args.out)
        return
    if not args.cutout:
        raise SystemExit('name a cut-out, or use --haul')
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
