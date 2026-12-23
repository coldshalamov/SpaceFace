#!/usr/bin/env python3
"""Vendor "SpaceFace Symbols", the frontend's bundled symbol face.

The bundled text faces carry no arrows, comparison signs or shape marks, so every →, ≤ and ▲ in
the interface was drawn by whatever system font the player's OS picked: Segoe UI on
Windows, another face on macOS or a Steam Deck. The face has four parts, each subset to the marks
the game's UI uses, so every file is small and is fetched only when such a mark is on screen:

  * spaceface-symbols-var.woff2        arrows, comparison signs and the common shapes, with the
                                       weight axis, cut from Inter 4.1 (draws bold as real bold);
  * spaceface-symbols-extra.woff2      the marks Inter lacks, cut from Noto Sans Symbols 2;
  * spaceface-symbols-stations.woff2   the station and trade marks, cut from Noto Sans Symbols;
  * spaceface-symbols-math.woff2       operators, shade blocks and the rarer shapes, cut from
                                       Noto Sans Math.

Each part keeps what its source has of WANTED and leaves the rest for the parts after it, so no
mark is drawn twice and Inter (the only part with a weight axis) takes priority.

    python styles/fonts/vendor-symbol-faces.py --fetch   download the pinned sources, subset, write
    python styles/fonts/vendor-symbol-faces.py --check    verify the shipped files against fonts.css

Requires fonttools + brotli. All sources are OFL 1.1 (the licence text ships beside the faces);
the derived faces keep those licences. test/type-stacks.test.mjs fails on a mark the sources use
that no part carries: add it to WANTED and run --fetch.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FONTS = ROOT / 'styles/fonts'
CSS = ROOT / 'styles/fonts.css'
FAMILY = 'SpaceFace Symbols'

PARTS = (
    {
        'file': 'spaceface-symbols-var.woff2',
        'source': 'https://raw.githubusercontent.com/rsms/inter/v4.1/docs/font-files/InterVariable.ttf',
        'sha256': '4989b125924991b90d05b2d16e0e388c48f7d5bb8b30539bbf9c755278d0ccaf',
        'licence': 'OFL-Inter.txt',
        'postscript': 'SpaceFaceSymbols-Regular',
        # A part that loses one of its `must` marks is broken.
        'must': '←→≤≥−',
    },
    {
        'file': 'spaceface-symbols-extra.woff2',
        'source': ('https://raw.githubusercontent.com/notofonts/notofonts.github.io/main/fonts/'
                   'NotoSansSymbols2/full/ttf/NotoSansSymbols2-Regular.ttf'),
        'sha256': '3ce38effdb615dd929c8b0f52768dfa2cd21f206e3824bc7df61e4074b41ae52',
        'licence': 'OFL-NotoSansSymbols2.txt',
        'postscript': 'SpaceFaceSymbols-Extra',
        'must': '⛔✕▾',
    },
    {
        'file': 'spaceface-symbols-stations.woff2',
        'source': ('https://raw.githubusercontent.com/notofonts/notofonts.github.io/main/fonts/'
                   'NotoSansSymbols/full/ttf/NotoSansSymbols-Regular.ttf'),
        'sha256': '0088617baec0e8ac47e022cc1f38695f772301c9ef6d1f24a785abbef1e05d79',
        'licence': 'OFL-NotoSansSymbols.txt',
        'postscript': 'SpaceFaceSymbols-Stations',
        'must': '⚙⚒',
    },
    {
        'file': 'spaceface-symbols-math.woff2',
        'source': ('https://raw.githubusercontent.com/notofonts/notofonts.github.io/main/fonts/'
                   'NotoSansMath/full/ttf/NotoSansMath-Regular.ttf'),
        'sha256': '7283c396e9b22699bb542d9631030dc804a7e5b954f193d8f8f5b5f1162fbc61',
        'licence': 'OFL-NotoSansMath.txt',
        'postscript': 'SpaceFaceSymbols-Math',
        'must': '≋░',
    },
)

# Every mark the UI asks for that no bundled text face carries, plus the common ones a screen is
# likely to reach for. Each part keeps what its source has; Inter's share is the default because
# it is the part with the weight axis. (Quadrant blocks U+2596-9F are wanted and in no source.)
WANTED = (
    '\u2190\u2191\u2192\u2193\u2194\u2195\u2196\u2197\u2198\u2199\u21d2'      # arrows
    '\u2264\u2265\u2260\u2248\u2261\u00b1\u2212\u00d7\u00f7\u221e\u2229\u222a'  # comparison and math
    '\u25cf\u25cb\u25c6\u25c7\u25a0\u25a1\u25b2\u25b3\u25bc\u25bd'          # circle, diamond, square, triangle
    '\u2605\u2606\u25aa\u25fe'                                            # stars, small square
    '\u2713\u2714\u2715\u2716'                                            # ticks and crosses
    '\u26a0\u26d4\u26a1\u2622\u2699'                                      # warning, no-entry, bolt, radioactive, gear
    '\u25be\u25b8\u25c2\u25a3\u25ce\u2316'                          # small triangles, socket, target
    '\u2b21\u2b22\u2726\u2727\u25cd\u27a4'                                # hexagons, four-point stars, arrowhead
    '\u2080\u2081\u2082\u2083\u2084\u2085\u2086\u2087\u2088\u2089'          # subscripts
    '\u2295\u2297\u2298\u2299'                                            # circled operators
    '\u2600\u25ef\u24b6\u24b7\u24cd\u24ce\u25a2\u25b6\u21bb\u23cf'          # sun, gamepad buttons, dashed square, play, refresh, eject
    '\u2302\u25c8\u2b1f\u25d0\u25ec\u25c9\u271a\u25a4\u21af\u25ae\u25af\u25cc\u26cf'  # house, packed shapes, pick
    '\u2692\u26e8\u2301\u2696\u2694'                                      # hammer and pick, fort, electric arrow, scales, swords
    '\u224b\u2591\u2592\u2593\u2588\u258c\u29e1\u29e2\u27ea\u27eb\u2282\u2283\u21e2'  # triple tilde, shade and half blocks, rarer shapes
)


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def fetch(url: str) -> bytes:
    request = urllib.request.Request(url, headers={'User-Agent': 'SpaceFace-symbol-face-vendor'})
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read()


def rename(font, postscript: str) -> None:
    """Name the subset for what it is. Neither source declares a reserved font name."""
    names = font['name']
    values = {1: FAMILY, 2: 'Regular', 3: postscript, 4: FAMILY, 6: postscript}
    for record in list(names.names):
        if record.nameID in values:
            names.setName(values[record.nameID], record.nameID, record.platformID, record.platEncID, record.langID)


def subset(source: bytes, postscript: str, taken: set[int]) -> tuple[bytes, list[int], list[int], list]:
    from fontTools.ttLib import TTFont
    from fontTools.subset import Options, Subsetter

    font = TTFont(io.BytesIO(source))
    font.recalcTimestamp = False  # byte-deterministic rebuilds: keep the source head.modified
    cmap = font.getBestCmap()
    wanted = sorted({ord(c) for c in WANTED})
    # A later part keeps only what the earlier parts left, so the two unicode-ranges never overlap.
    keep = [cp for cp in wanted if cp in cmap and cp not in taken]
    axes = [(a.axisTag, a.minValue, a.defaultValue, a.maxValue) for a in font['fvar'].axes] if 'fvar' in font else []
    options = Options()
    options.flavor = 'woff2'
    options.name_IDs = [1, 2, 3, 4, 5, 6]
    options.name_legacy = True
    options.name_languages = ['*']
    options.layout_features = ['*']
    options.notdef_outline = True
    options.hinting = False
    subsetter = Subsetter(options=options)
    subsetter.populate(unicodes=keep)
    subsetter.subset(font)
    rename(font, postscript)
    out = io.BytesIO()
    font.flavor = 'woff2'
    font.save(out)
    return out.getvalue(), keep, [cp for cp in wanted if cp not in cmap], axes


def unicode_range(codepoints: list[int]) -> str:
    """The compact CSS unicode-range list for the codepoints a face carries."""
    spans, start, prev = [], None, None
    for cp in codepoints:
        if start is None:
            start = prev = cp
        elif cp == prev + 1:
            prev = cp
        else:
            spans.append((start, prev)); start = prev = cp
    if start is not None:
        spans.append((start, prev))
    return ', '.join(f'U+{a:04X}' if a == b else f'U+{a:04X}-{b:04X}' for a, b in spans)


def inspect(data: bytes, must: str) -> dict:
    from fontTools.ttLib import TTFont

    if data[:4] != b'wOF2':
        raise ValueError('Expected a WOFF2 font, not a download error page')
    font = TTFont(io.BytesIO(data))
    cmap = font.getBestCmap()
    lost = [c for c in must if ord(c) not in cmap]
    if lost:
        raise ValueError(f'the face lost a mark every screen reaches for: {lost!r}')
    axes = [(a.axisTag, a.minValue, a.defaultValue, a.maxValue) for a in font['fvar'].axes] if 'fvar' in font else []
    return {'bytes': len(data), 'sha256': sha256(data), 'family': font['name'].getDebugName(1),
            'codepoints': len(cmap), 'unicodeRange': unicode_range(sorted(cmap)), 'axes': axes}


def declared_range(css: str, filename: str) -> str | None:
    """The unicode-range styles/fonts.css gives this file, or None when it is not declared yet."""
    block = re.search(r'@font-face\s*\{[^}]*' + re.escape(filename) + r'[^}]*\}', css)
    if not block:
        return None
    found = re.search(r'unicode-range:\s*([^;]+);', block.group(0))
    return re.sub(r'\s+', '', found.group(1)) if found else ''


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--fetch', action='store_true')
    mode.add_argument('--check', action='store_true')
    args = parser.parse_args()
    report = {}
    taken: set[int] = set()
    for part in PARTS:
        target = FONTS / part['file']
        if not (FONTS / part['licence']).exists():
            raise FileNotFoundError(f'the licence must ship beside the font: {part["licence"]}')
        if args.fetch:
            source = fetch(part['source'])
            if sha256(source) != part['sha256']:
                raise ValueError(f'{part["source"]}: upstream bytes changed; review and re-pin')
            data, keep, missing, axes = subset(source, part['postscript'], taken)
            taken.update(keep)
            target.write_bytes(data)
            print(f'{part["file"]}: kept {len(keep)} codepoints, source lacks {len(missing)}: '
                  + ' '.join(f'U+{cp:04X}' for cp in missing), file=sys.stderr)
        if not target.exists():
            raise FileNotFoundError(f'NOT DONE: {target.name} has not been vendored')
        row = inspect(target.read_bytes(), part['must'])
        row['source'] = part['source']
        css = CSS.read_bytes().decode('utf-8')
        declared = declared_range(css, part['file'])
        # fonts.css may set the range across lines; only the codepoints have to agree.
        row['cssRangeMatches'] = declared is not None and re.sub(r'\s+', '', declared) == re.sub(r'\s+', '', row['unicodeRange'])
        if not row['cssRangeMatches']:
            if args.check:
                # --check holds the shipped files to what fonts.css declares for them.
                raise ValueError(f'styles/fonts.css gives {part["file"]} unicode-range {declared!r}; '
                                 f'the face carries {row["unicodeRange"]!r}')
            # --fetch reports the range to declare.
            row['action'] = 'declare this unicodeRange in styles/fonts.css'
        report[part['file']] = row
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(f'symbol-faces: {type(error).__name__}: {error}', file=sys.stderr)
        raise SystemExit(1)
