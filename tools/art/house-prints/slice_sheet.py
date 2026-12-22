"""Cut one painted contact sheet (3 columns, 2 rows, black gutters) into six card posters.

usage: python tools/art/house-prints/slice_sheet.py <sheet.png> <id1> ... <id6> [--flood INK] [--out DIR]

Ids go left to right, top row first; write - for a cell to throw away. It finds the gutters itself, trims
7 px of them and writes 480 px WebP squares. It refuses a sheet whose grid it cannot see: paint it again.
A sheet is painted in one ink. To print a cell in another, name the sheet's ink with --flood and write the
cell as id=INK: "juggernaut_bow_load=juggernaut". INK is a name from INKS below or #rrggbb.
"""
import argparse
import os

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
POSTERS = os.path.normpath(os.path.join(HERE, '..', '..', '..', 'assets', 'ui', 'generated', 'card-posters'))


# The inks as they came off the first twelve sheets. src/ui/pilotCardPosters.js INK holds the same colours.
INKS = {
    'gunner': '#fa9810', 'bruiser': '#f94c2e', 'rigger': '#1dcee9', 'conjurer': '#ad6ff8',
    'juggernaut': '#7cd440', 'ghost': '#80a4da', 'legendary': '#fd6f03',
}
BONE = np.array([0xF4, 0xE5, 0xC8]) / 255


def ink(name):
    code = INKS.get(name, name)
    return np.array([int(code[i:i + 2], 16) for i in (1, 3, 5)]) / 255


def reink(im, old, new):
    """Read each pixel as so much ink plus so much bone on black, then print it again in the new ink."""
    a = np.asarray(im).astype(float) / 255
    mix = np.clip(a.reshape(-1, 3) @ np.linalg.pinv(np.stack([ink(old), BONE], 1)).T, 0, 1.2)
    out = np.clip(mix[:, :1] * ink(new) + mix[:, 1:] * BONE, 0, 1).reshape(a.shape)
    return Image.fromarray((out * 255).astype('uint8'))


def bands(mask, n):
    """The n longest runs of 'not gutter', in order."""
    runs, start = [], None
    for i, on in enumerate(list(mask) + [False]):
        if on and start is None:
            start = i
        if not on and start is not None:
            runs.append((start, i))
            start = None
    return sorted(sorted(runs, key=lambda r: r[0] - r[1])[:n])


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('sheet')
    ap.add_argument('ids', nargs=6)
    ap.add_argument('--flood', help='the ink the sheet was painted in, needed when a cell is printed in another')
    ap.add_argument('--out', default=POSTERS)
    args = ap.parse_args()
    im = Image.open(args.sheet).convert('RGB')
    bright = np.asarray(im).astype(int).max(axis=2) > 70
    cols, rows = bands(bright.mean(axis=0) > .12, 3), bands(bright.mean(axis=1) > .12, 2)
    if len(cols) != 3 or len(rows) != 2 or min(b - a for a, b in cols + rows) < im.width * .28:
        raise SystemExit(f'No clean 3 by 2 grid in {args.sheet}: columns {cols}, rows {rows}. Paint it again.')
    os.makedirs(args.out, exist_ok=True)
    for k, cell in enumerate(args.ids):
        if cell == '-':
            continue
        name, _, other = cell.partition('=')
        if other and not args.flood:
            raise SystemExit(f'{cell}: name the ink the sheet was painted in with --flood')
        c, r = cols[k % 3], rows[k // 3]
        path = os.path.join(args.out, f'{name}.webp')
        print_ = im.crop((c[0] + 7, r[0] + 7, c[1] - 7, r[1] - 7)).resize((480, 480), Image.LANCZOS)
        if other:
            print_ = reink(print_, args.flood, other)
        print_.save(path, 'WEBP', quality=80, method=6)
        print(name, os.path.getsize(path) // 1024, 'KB')


if __name__ == '__main__':
    main()
