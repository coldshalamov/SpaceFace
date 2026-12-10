#!/usr/bin/env python3
"""Build "SpaceFace Stencil" from the vendored Archivo variable face.

    python styles/fonts/vendor-stencil-face.py

Step A: instantiate Archivo at wght 800, and wdth 112 when the source fvar
has a wdth axis (the vendored latin file does: 62-125); wght only otherwise.
Step B: cut stencil bridges — subtract the rectangles in BRIDGES (font units,
upem 1000, gap 60 = 0.06 em) from A B D O P Q R 0 4 6 8 9 with skia-pathops
through fontTools pens. FALLBACK, taken without asking when skia-pathops
will not import: ship the wght 800/wdth 112 instance uncut; the `.sf-stencil`
utility in styles/fonts.css (letter-spacing + a 1 px mask gap every 0.5 em)
supplies the stencil break in CSS instead.
Step C: subset to Latin A-Z, a-z, 0-9 and .,:;!?-+x/% (plus space), rename
name IDs 1/4/6/16 to SpaceFace Stencil (the Archivo reserved name is not
reused), write woff2, and render a 28 px specimen PNG.

Requires fonttools + brotli (woff2). The source is OFL (see OFL-Archivo.txt
beside this script); the derived face keeps that licence.
"""
from __future__ import annotations

import argparse
import io
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'styles/fonts/archivo-var-latin-standard-normal.woff2'
OUTPUT = ROOT / 'styles/fonts/spaceface-stencil.woff2'
FAMILY = 'SpaceFace Stencil'
WEIGHT = 800
WIDTH = 112
GAP = 60  # 0.06 em at upem 1000

# Bridge rectangles (x1, y1, x2, y2) in font units, measured on the
# wght 800 / wdth 112 instance (cap height 687, overshoot to 699).
# Each rect's short side is GAP wide and spans from inside the counter
# to outside the glyph, so the cut opens the counter to the exterior
# instead of leaving a detached island. 'four' has no enclosed counter
# in Archivo (open-top form), so its rect notches the stem above the
# crossbar without severing it. Glyph names are the cmap names.
BRIDGES = {
    'A': [(384, 440, 444, 720)],
    'B': [(540, 453, 820, 513), (540, 182, 820, 242)],
    'D': [(550, 313, 830, 373)],
    'O': [(423, 520, 483, 730)],
    'P': [(520, 426, 790, 486)],
    'Q': [(423, 520, 483, 730)],
    'R': [(540, 430, 840, 490)],
    'zero': [(321, 540, 381, 730)],
    'four': [(380, 340, 500, 400)],
    'six': [(440, 189, 690, 249)],
    'eight': [(430, 463, 690, 523), (430, 171, 690, 231)],
    'nine': [(420, 438, 690, 498)],
}

SUBSET_CHARS = (
    ' '
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    'abcdefghijklmnopqrstuvwxyz'
    '0123456789'
    '.,:;!?-+x/%'
)


def instantiate() -> tuple:
    from fontTools.ttLib import TTFont
    from fontTools.varLib.instancer import instantiateVariableFont

    font = TTFont(SOURCE)
    font.recalcTimestamp = False  # byte-deterministic rebuilds: keep source head.modified
    axes = {axis.axisTag: [axis.minValue, axis.defaultValue, axis.maxValue]
            for axis in font['fvar'].axes}
    if 'wght' not in axes:
        raise ValueError(f'source has no wght axis: {axes}')
    pins = {'wght': WEIGHT}
    if 'wdth' in axes:
        pins['wdth'] = WIDTH
    instantiateVariableFont(font, pins, inplace=True)
    return font, {'sourceAxes': axes, 'pins': pins}


def glyph_to_path(glyph, glyf, pathops):
    from fontTools.pens.recordingPen import RecordingPen

    rec = RecordingPen()
    glyph.draw(rec, glyf)
    path = pathops.Path()
    pen = pathops.PathPen(path)
    for op, args in rec.value:
        getattr(pen, op)(*args)
    return path


def path_to_glyph(path, glyf):
    from fontTools.pens.ttGlyphPen import TTGlyphPen
    from pathops import PathVerb

    pen = TTGlyphPen(None)
    points = path.points
    index = 0
    for verb in path.verbs:
        if verb == PathVerb.MOVE:
            pen.moveTo(points[index]); index += 1
        elif verb == PathVerb.LINE:
            pen.lineTo(points[index]); index += 1
        elif verb == PathVerb.QUAD:
            pen.qCurveTo(points[index], points[index + 1]); index += 2
        elif verb == PathVerb.CUBIC:
            pen.curveTo(points[index], points[index + 1], points[index + 2]); index += 3
        elif verb == PathVerb.CLOSE:
            pen.closePath()
        else:
            raise ValueError(f'unsupported path verb in cut glyph: {verb}')
    glyph = pen.glyph()
    glyph.recalcBounds(glyf)
    return glyph


def cut_bridges(font) -> bool:
    """True when bridges were cut; False takes the documented CSS fallback."""
    try:
        import pathops
    except ImportError:
        print('skia-pathops will not import: shipping the instance uncut; '
              'the .sf-stencil CSS utility in fonts.css supplies the break',
              file=sys.stderr)
        return False
    glyf = font['glyf']
    for name, rects in BRIDGES.items():
        result = glyph_to_path(glyf[name], glyf, pathops)
        for x1, y1, x2, y2 in rects:
            rect = pathops.Path()
            rect.moveTo(x1, y1); rect.lineTo(x2, y1)
            rect.lineTo(x2, y2); rect.lineTo(x1, y2); rect.close()
            result = pathops.op(result, rect, pathops.PathOp.DIFFERENCE)
        glyf[name] = path_to_glyph(result, glyf)
    return True


def subset_and_rename(font) -> int:
    from fontTools import subset

    options = subset.Options(flavor='woff2', layout_features=['kern'])
    options.name_IDs = ['*']
    sub = subset.Subsetter(options=options)
    sub.populate(unicodes=sorted({ord(c) for c in SUBSET_CHARS}))
    sub.subset(font)

    names = {1: FAMILY, 4: FAMILY, 6: 'SpaceFaceStencil', 16: FAMILY}
    name_table = font['name']
    for name_id, text in names.items():
        name_table.setName(text, name_id, 3, 1, 0x409)  # Windows, en-US
        name_table.setName(text, name_id, 1, 0, 0)      # Macintosh, Roman
    font['OS/2'].usWeightClass = WEIGHT
    return len(font.getGlyphOrder())


def render_specimen(font, path: Path) -> None:
    from PIL import Image, ImageDraw, ImageFont

    ttf = io.BytesIO()
    font.flavor = None
    font.save(ttf)
    font.flavor = 'woff2'

    lines = [
        'ABOPQR 04689',
        'ROADBLOCK 4680',
        'abcdefghijklmnopqrstuvwxyz',
        '0123456789 .,;:!?-+x/%',
    ]
    size = 28
    probe = ImageFont.truetype(io.BytesIO(ttf.getvalue()), size)
    width = max(probe.getlength(line) for line in lines) + 24
    height = size * len(lines) + 16 * (len(lines) + 1)
    image = Image.new('RGB', (int(width), height), 'white')
    draw = ImageDraw.Draw(image)
    y = 16
    for line in lines:
        draw.text((12, y), line, font=probe, fill='black')
        y += size + 16
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--specimen', type=Path,
                        default=ROOT / '.devshots/stencil-specimen.png')
    args = parser.parse_args()

    font, report = instantiate()
    report['bridgesCut'] = cut_bridges(font)
    report['glyphs'] = subset_and_rename(font)
    render_specimen(font, args.specimen)
    font.flavor = 'woff2'
    font.save(OUTPUT)
    report['output'] = str(OUTPUT.relative_to(ROOT))
    report['bytes'] = OUTPUT.stat().st_size
    report['specimen'] = str(args.specimen)
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(f'stencil-face: {type(error).__name__}: {error}', file=sys.stderr)
        raise SystemExit(1)
