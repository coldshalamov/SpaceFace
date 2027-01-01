"""marks — the SPACEFACE logotype, the fourteen faction crests, mode/arena marks, insignia.

The logotype follows P14's own method: explore in raster, choose, **vectorise to outlined
paths**. Archivo Expanded 900's outlines are the armature; the bridges that make it a stencil
are cut in raster (a real stencil bridges the counters, it does not slice every stem), and the
result is traced back to polygons with OpenCV. What ships is paths — never a `<text>` element
with a font-family, which is the fake P14 names.

The crests keep each faction's existing subject from `src/ui/station/icons.js` and are redrawn
to one construction: three plate silhouettes, one interior emblem, one accent slot.

    python marks.py [--out DIR]
"""
from __future__ import annotations

import argparse
import math
import pathlib
import re

import cv2
import numpy as np
from PIL import Image, ImageDraw

import fontkit

VB = 240  # marks are drawn on a 240 grid (conventions §3)


# ---------------------------------------------------------------- raster -> paths


def trace(mask: np.ndarray, scale: float, epsilon: float = 0.9,
          min_area: float = 12.0) -> list[str]:
    """Vectorise a binary mask to SVG subpaths, outer contours and their holes.

    RETR_CCOMP gives a two-level hierarchy — outer boundaries and the holes inside them — which
    is exactly what an even-odd fill needs, so counters stay open instead of filling in.
    """
    contours, hierarchy = cv2.findContours(mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    out = []
    for c in contours:
        if cv2.contourArea(c) < min_area:
            continue
        approx = cv2.approxPolyDP(c, epsilon, True)
        pts = [(p[0][0] / scale, p[0][1] / scale) for p in approx]
        if len(pts) < 3:
            continue
        out.append("M" + " L".join("%.2f,%.2f" % p for p in pts) + "Z")
    return out


def wordmark_mask(text: str, cap_px: int, tracking: float, bridge: float,
                  weight: int = 900, width: int = 125) -> Image.Image:
    """The wordmark as a raster stencil: set the face, then bridge the closed counters."""
    font = fontkit.face("archivo", cap_px, wght=weight, wdth=width)
    pad = cap_px // 3
    advances = [font.getlength(ch) for ch in text]
    total = sum(advances) + tracking * cap_px * (len(text) - 1)
    asc, desc = font.getmetrics()
    img = Image.new("L", (int(total) + pad * 2, asc + desc + pad * 2), 0)
    d = ImageDraw.Draw(img)
    x = float(pad)
    for ch, adv in zip(text, advances):
        d.text((x, pad), ch, font=font, fill=255)
        x += adv + tracking * cap_px
    img = img.crop(img.getbbox())

    a = np.asarray(img).copy()
    binary = (a > 127).astype(np.uint8)
    # find the counters: holes inside the letterforms
    contours, hierarchy = cv2.findContours(binary, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    if hierarchy is None:
        return Image.fromarray((binary * 255).astype(np.uint8), "L")
    bar = max(2, int(cap_px * bridge))
    cut = Image.fromarray((binary * 255).astype(np.uint8), "L")
    dd = ImageDraw.Draw(cut)
    for c, h in zip(contours, hierarchy[0]):
        if h[3] < 0:            # an outer boundary, not a counter
            continue
        if cv2.contourArea(c) < (cap_px * 0.05) ** 2:
            continue
        x0, y0, w, h0 = cv2.boundingRect(c)
        # break the ink above and below the counter: the island is held by the plate there,
        # which is what a stencil bridge looks like once it is printed
        cx = x0 + w // 2
        dd.rectangle([cx - bar // 2, y0 - cap_px, cx + bar // 2, y0 + 2], fill=0)
        dd.rectangle([cx - bar // 2, y0 + h0 - 2, cx + bar // 2, y0 + h0 + cap_px], fill=0)
    return cut


def logotype_paths(text="SPACEFACE", cap_px=512, tracking=0.02, bridge=0.045,
                   weight=900, width=125) -> tuple[list[str], tuple[float, float]]:
    mask = wordmark_mask(text, cap_px, tracking, bridge, weight, width)
    a = (np.asarray(mask) > 127).astype(np.uint8)
    h, w = a.shape
    scale = h / 60.0                      # normalise to a 60-unit cap height
    return trace(a, scale, epsilon=1.1), (w / scale, h / scale)


# ---------------------------------------------------------------- mark drawing grammar


class M:
    """A 240-grid drawing context for marks. Same primitives as the icon family, wider."""

    def __init__(self):
        self.body: list[str] = []
        self.accent: list[str] = []

    def path(self, d, to=None):
        (to if to is not None else self.body).append(d)
        return d

    def poly(self, pts, to=None):
        return self.path("M" + " L".join("%.2f,%.2f" % p for p in pts) + "Z", to)

    def rect(self, x, y, w, h, r=8, to=None):
        r = max(0.0, min(r, w / 2, h / 2))
        return self.path(
            f"M{x + r:.2f},{y:.2f}H{x + w - r:.2f}A{r:.2f},{r:.2f} 0 0 1 {x + w:.2f},{y + r:.2f}"
            f"V{y + h - r:.2f}A{r:.2f},{r:.2f} 0 0 1 {x + w - r:.2f},{y + h:.2f}"
            f"H{x + r:.2f}A{r:.2f},{r:.2f} 0 0 1 {x:.2f},{y + h - r:.2f}"
            f"V{y + r:.2f}A{r:.2f},{r:.2f} 0 0 1 {x + r:.2f},{y:.2f}Z", to)

    def circle(self, cx, cy, rad, to=None):
        return self.path(
            f"M{cx - rad:.2f},{cy:.2f}a{rad:.2f},{rad:.2f} 0 1 0 {2 * rad:.2f},0"
            f"a{rad:.2f},{rad:.2f} 0 1 0 {-2 * rad:.2f},0Z", to)

    def ring(self, cx, cy, rad, t, to=None):
        ri = max(1.0, rad - t)
        return self.path(
            f"M{cx - rad:.2f},{cy:.2f}a{rad:.2f},{rad:.2f} 0 1 0 {2 * rad:.2f},0"
            f"a{rad:.2f},{rad:.2f} 0 1 0 {-2 * rad:.2f},0Z"
            f"M{cx - ri:.2f},{cy:.2f}a{ri:.2f},{ri:.2f} 0 1 1 {2 * ri:.2f},0"
            f"a{ri:.2f},{ri:.2f} 0 1 1 {-2 * ri:.2f},0Z", to)

    def bar(self, x1, y1, x2, y2, w=14, to=None):
        dx, dy = x2 - x1, y2 - y1
        ln = math.hypot(dx, dy) or 1.0
        nx, ny = -dy / ln * w / 2, dx / ln * w / 2
        return self.poly([(x1 + nx, y1 + ny), (x2 + nx, y2 + ny),
                          (x2 - nx, y2 - ny), (x1 - nx, y1 - ny)], to)

    def acc(self, fn, *a, **kw):
        kw["to"] = self.accent
        return fn(*a, **kw)

    def svg(self, vb=VB) -> str:
        parts = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {vb} {vb}" '
                 f'width="{vb}" height="{vb}" fill="none">']
        if self.body:
            parts.append('<path fill="currentColor" fill-rule="evenodd" d="%s"/>'
                         % "".join(self.body))
        if self.accent:
            parts.append('<path fill="currentColor" class="accent" d="%s"/>'
                         % "".join(self.accent))
        return "".join(parts) + "</svg>"


# ---- the three crest plate silhouettes (one construction, three shapes) -----------------

def plate_shield(m: M):
    m.poly([(120, 16), (212, 54), (212, 132), (120, 226), (28, 132), (28, 54)])


def plate_hex(m: M):
    m.poly([(120, 14), (208, 63), (208, 177), (120, 226), (32, 177), (32, 63)])


def plate_disc(m: M):
    """A disc with a flat top and one machined cut — the same signature angle as the plates."""
    m.poly([(60, 22), (180, 22), (206, 48), (214, 116), (120, 226), (26, 116), (34, 48)])


_COORD = re.compile(r"(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)")


def _scale_path(d: str, k: float, cx=120.0, cy=124.0) -> str:
    """Scale a path about the crest centre, coordinate pair by coordinate pair."""
    def repl(mo):
        x, y = float(mo.group(1)), float(mo.group(2))
        return "%.2f,%.2f" % (cx + (x - cx) * k, cy + (y - cy) * k)
    return _COORD.sub(repl, d)


def crest_field(m: M, shape):
    """A SOLID plate with one machined groove near its edge, and the emblem cut into it.

    Even-odd alternates, so plate + one inset copy leaves a hollow outline — which is what
    turns a crest into a wireframe. Three nested copies (solid, cut, fill) give a solid plate
    carrying a thin groove, and the emblem then reads as cut metal, like the logotype.
    """
    shape(m)
    inner = M()
    shape(inner)
    base = inner.body[0]
    m.body.append(_scale_path(base, 0.88))
    m.body.append(_scale_path(base, 0.82))


CRESTS = {
    # Plate silhouettes for the large kit badges.
    "scn": plate_shield,
    "mts": plate_hex,
    "dmc": plate_disc,
    "reach": plate_shield,
    "quiet": plate_disc,
    "vael": plate_shield,
    "free": plate_disc,
    "choir": plate_hex,
    "helix": plate_hex,
    "understory": plate_shield,
    "fulfillment": plate_hex,
    "archive": plate_disc,
    "pitborn": plate_shield,
    "verge_layers": plate_hex,
}


# The small device sits inside the plate groove, with clear air on all sides.
# Every stroke is a closed silhouette. Crossings would punch holes in even-odd ink.
DEVICES = {
    "scn": "M120 51L131 84H166L138 105L149 138L120 118L91 138L102 105L74 84H109Z M94 148L120 132L146 148L120 165Z",
    "mts": "M115 63H125V78H166V88H125V146H141V156H99V146H115V88H74V78H115Z M77 95L54 126Q77 147 100 126Z M77 111L86 124H68Z M163 95L140 126Q163 147 186 126Z M163 111L172 124H154Z",
    "dmc": "M61 118Q84 51 174 65L157 80Q131 77 114 92L157 135L143 149L99 104L75 131Z",
    "reach": "M111 86L111 133Q97 132 92 117L101 116L78 96L72 128L81 124Q89 150 120 165Q151 150 159 124L168 128L162 96L139 116L148 117Q143 132 129 133V86Q154 53 120 50Q86 53 111 86Z M111 68L120 59L129 68L120 77Z",
    "quiet": "M62 104Q120 27 178 104Q120 181 62 104Z M80 104Q120 55 160 104Q120 153 80 104Z M120 83L128 104L120 125L112 104Z",
    "vael": "M120 104Q75 78 122 47Q102 76 120 104Q135 55 178 90Q145 78 120 104Q172 105 151 140Q147 115 120 104Q137 140 109 169Q126 137 120 104Q88 152 68 112Q89 127 120 104Z",
    "free": "M120 51L130 89L165 66L143 100L179 109L133 119L120 161L107 119L64 109L108 99Z M120 96L132 108L120 120L108 108Z",
    "choir": "M82 159V111Q82 81 120 53Q158 81 158 111V159Z M96 145H114V93Q96 108 96 126Z M144 145H126V93Q144 108 144 126Z M65 84L76 68L82 76L70 93Z M175 84L164 68L158 76L170 93Z",
    "helix": "M87 59H101Q101 88 124 101Q153 119 153 164H139Q139 130 115 114Q87 96 87 59Z M139 59H153Q153 86 138 99L127 90Q139 78 139 59Z M87 164Q87 136 103 119L115 129Q101 141 101 164Z M110 65H130V75H110Z M110 149H130V159H110Z",
    "understory": "M66 105Q73 70 111 62L103 87L122 59Q163 62 174 105Z M110 114H130V131L149 139L141 148L126 142L120 166L114 142L99 148L110 131Z",
    "fulfillment": "M120 53L165 78L120 102L75 78Z M69 90L112 113V165L69 141Z M128 113L171 90V141L128 165Z",
    "archive": "M65 65L113 82V152L65 134Z M175 65L127 82V152L175 134Z M77 85L102 94V104L77 95Z M163 85L138 94V104L163 95Z",
    "pitborn": "M71 85L83 68L110 89V56H130V89L157 68L169 85L130 112V160L110 144V112Z M71 99L98 119V134L71 115Z M169 99L142 119V134L169 115Z",
    "verge_layers": "M66 104L120 58L174 104L172 120L120 80L68 120Z M77 132L120 98L163 132L152 142L120 119L88 142Z M95 151L120 133L145 151L120 169Z",
}


def emblem(key: str, m: M):
    m.path(DEVICES[key])


def crest(key: str) -> str:
    m = M()
    crest_field(m, CRESTS[key])
    emblem(key, m)
    return m.svg()


# ---- mode, arena, insignia and system marks --------------------------------------------

def _emblem_plate(m: M):
    """Modes and arenas are emblems: a circle-plate with an interior symbol, never
    illustrations, and never the icon family with a circle drawn round it."""
    m.ring(120, 120, 104, 13)
    m.ring(120, 120, 86, 5)


MODES = {
    "swarm": "many small masses converging on one",
    "gauntlet": "a narrowing run between two walls",
    "daily": "one filled segment of a ring",
    "weekly": "seven segments, one struck",
    "ghost": "an outline of the swarm mark, open at the base",
}
ARENAS = {
    "ricochet-foundry": "hard banks and a bounced line",
    "lagrange-crucible": "two wells and the point between them",
    "cinder-sluice": "a channel with falling mass",
    "cryo-drift": "a shattered lattice",
    "storm-lattice": "a charged grid",
}


def mode_mark(key: str) -> str:
    m = M()
    _emblem_plate(m)
    if key == "swarm":
        m.circle(120, 120, 22)
        for i in range(8):
            a = math.radians(i * 45 + 12)
            m.circle(120 + math.cos(a) * 56, 120 + math.sin(a) * 56, 10)
        m.acc(m.circle, 120, 120, 12)
    elif key == "gauntlet":
        m.poly([(46, 48), (86, 48), (110, 120), (86, 192), (46, 192), (74, 120)])
        m.poly([(194, 48), (154, 48), (130, 120), (154, 192), (194, 192), (166, 120)])
        m.acc(m.circle, 120, 120, 13)
    elif key == "daily":
        pts = [(120, 120)]
        for i in range(19):
            a = math.radians(-90 + i * 5)
            pts.append((120 + math.cos(a) * 72, 120 + math.sin(a) * 72))
        m.poly(pts)
        m.acc(m.bar, 120, 48, 120, 78, 13)
    elif key == "weekly":
        for i in range(7):
            a = math.radians(-90 + i * 51.4)
            x, y = 120 + math.cos(a) * 58, 120 + math.sin(a) * 58
            if i == 3:
                m.ring(x, y, 17, 6)
            else:
                m.circle(x, y, 13)
        m.acc(m.circle, 120 + math.cos(math.radians(64.2)) * 58,
              120 + math.sin(math.radians(64.2)) * 58, 11)
    elif key == "ghost":
        m.ring(120, 120, 24, 8)
        for i in range(8):
            a = math.radians(i * 45 + 12)
            if 100 < (i * 45 + 12) < 260:
                continue
            m.ring(120 + math.cos(a) * 56, 120 + math.sin(a) * 56, 11, 5)
    return m.svg()


def arena_mark(key: str) -> str:
    m = M()
    _emblem_plate(m)
    if key == "ricochet-foundry":
        m.poly([(44, 56), (70, 56), (70, 184), (44, 184)])
        m.poly([(170, 56), (196, 56), (196, 184), (170, 184)])
        m.bar(70, 78, 170, 128, w=12)
        m.bar(170, 128, 70, 176, w=12)
        m.acc(m.circle, 170, 128, 14)
    elif key == "lagrange-crucible":
        m.ring(76, 120, 34, 12)
        m.ring(164, 120, 34, 12)
        m.acc(m.circle, 120, 120, 15)
    elif key == "cinder-sluice":
        m.poly([(62, 48), (94, 48), (126, 192), (94, 192)])
        m.poly([(146, 48), (178, 48), (146, 192), (114, 192)])
        for cy in (86, 128, 170):
            m.circle(120, cy, 9)
        m.acc(m.circle, 120, 170, 9)
    elif key == "cryo-drift":
        for i in range(6):
            a = math.radians(i * 60)
            m.bar(120, 120, 120 + math.cos(a) * 74, 120 + math.sin(a) * 74, w=11)
        m.poly([(120, 120), (172, 90), (166, 132)])
        m.acc(m.circle, 120, 120, 14)
    elif key == "storm-lattice":
        for v in (76, 120, 164):
            m.bar(v, 52, v, 188, w=9)
            m.bar(52, v, 188, v, w=9)
        m.acc(m.poly, [(128, 60), (100, 124), (122, 124), (106, 184), (146, 112), (122, 112)])
    return m.svg()


def insignia(step: int) -> str:
    m = M()
    for i in range(4):
        y = 187 - i * 44
        points = [(48, y), (120, y - 30), (192, y), (192, y + 24),
                  (120, y - 6), (48, y + 24)]
        m.poly(points)
        if i >= step:
            m.poly([(56, y + 5), (120, y - 22), (184, y + 5),
                    (184, y + 12), (120, y - 14), (56, y + 12)])
        elif i == step - 1:
            m.acc(m.poly, points)
    return m.svg()


SYSTEM = ["crucible", "map", "codex", "save", "load", "photo", "ship", "footprint", "range"]


def system_mark(key: str) -> str:
    m = M()
    if key == "crucible":
        m.poly([(56, 46), (184, 46), (160, 130), (160, 194), (80, 194), (80, 130)])
        m.body.append("M86.00,70.00 L154.00,70.00 L140.00,126.00 L100.00,126.00Z")
        m.acc(m.bar, 80, 168, 160, 168, 18)
    elif key == "map":
        m.poly([(34, 66), (94, 44), (146, 68), (206, 46), (206, 176), (146, 198),
                (94, 174), (34, 196)])
        m.body.append("M94.00,44.00 L100.00,44.00 L100.00,174.00 L94.00,174.00Z")
        m.body.append("M146.00,68.00 L152.00,68.00 L152.00,198.00 L146.00,198.00Z")
        m.acc(m.circle, 146, 118, 16)
    elif key == "codex":
        m.rect(48, 44, 144, 152, r=10)
        m.body.append("M78.00,44.00 L88.00,44.00 L88.00,196.00 L78.00,196.00Z")
        for y in (88, 120, 152):
            m.bar(106, y, 168, y, w=12)
        m.acc(m.bar, 106, 152, 140, 152, 12)
    elif key == "save":
        m.rect(44, 44, 152, 152, r=10)
        m.body.append("M84.00,44.00 L156.00,44.00 L156.00,96.00 L84.00,96.00Z")
        m.body.append("M76.00,124.00 L164.00,124.00 L164.00,196.00 L76.00,196.00Z")
        m.acc(m.rect, 128, 52, 20, 36, r=4)
    elif key == "load":
        m.rect(44, 76, 152, 120, r=10)
        m.bar(120, 30, 120, 106, w=20)
        m.poly([(84, 84), (156, 84), (120, 132)])
        m.acc(m.poly, [(94, 90), (146, 90), (120, 124)])
    elif key == "photo":
        m.rect(36, 68, 168, 124, r=12)
        m.poly([(88, 46), (152, 46), (162, 70), (78, 70)])
        m.ring(120, 130, 40, 15)
        m.acc(m.circle, 120, 130, 18)
    elif key == "ship":
        m.poly([(30, 120), (92, 92), (196, 104), (196, 136), (92, 148)])
        m.poly([(96, 60), (128, 96), (96, 96)])
        m.poly([(96, 180), (128, 144), (96, 144)])
        m.acc(m.circle, 46, 120, 15)
    elif key == "footprint":
        m.circle(58, 72, 20)
        m.circle(182, 72, 20)
        m.circle(120, 178, 20)
        m.bar(58, 72, 120, 178, w=11)
        m.bar(182, 72, 120, 178, w=11)
        m.bar(58, 72, 182, 72, w=11)
        m.acc(m.circle, 120, 178, 15)
    elif key == "range":
        m.rect(30, 158, 180, 38, r=8)
        m.bar(62, 154, 62, 58, w=13)
        m.bar(178, 154, 178, 58, w=13)
        m.ring(120, 92, 40, 14)
        m.acc(m.circle, 120, 92, 15)
    return m.svg()


# ---------------------------------------------------------------- output


def explorations(out: pathlib.Path):
    """The raster explorations P14 asks to document, with the chosen one annotated."""
    variants = [
        ("A  Expanded 900 · tracking .02 · bridge .045   ← CHOSEN", 900, 125, 0.02, 0.045),
        ("B  Expanded 900 · tracking .06 · bridge .045", 900, 125, 0.06, 0.045),
        ("C  Expanded 800 · tracking .02 · bridge .030", 800, 125, 0.02, 0.030),
        ("D  Semi-expanded 900 · tracking .02 · no bridge", 900, 108, 0.02, 0.0),
    ]
    label = fontkit.role("legend", 18)
    rows = []
    for text, wght, wdth, trk, br in variants:
        mask = wordmark_mask("SPACEFACE", 120, trk, br, wght, wdth)
        rows.append((text, mask))
    W = max(m.width for _t, m in rows) + 80
    H = sum(m.height + 58 for _t, m in rows) + 40
    sheet = Image.new("RGB", (W, H), (0x0C, 0x0A, 0x08))
    d = ImageDraw.Draw(sheet)
    y = 24
    for text, mask in rows:
        d.text((40, y), text, font=label, fill=(0x8A, 0x82, 0x78))
        y += 30
        tint = Image.new("RGB", mask.size, (0xEA, 0xE6, 0xDF))
        sheet.paste(tint, (40, y), mask)
        y += mask.height + 28
    out.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(pathlib.Path(__file__).resolve().parents[1] / "marks"))
    a = ap.parse_args()
    out = pathlib.Path(a.out)
    sym = []

    # ---- logotype
    d = out / "logotype"
    d.mkdir(parents=True, exist_ok=True)
    paths, (w, h) = logotype_paths()
    body = '<path fill="currentColor" fill-rule="evenodd" d="%s"/>' % "".join(paths)
    (d / "spaceface-logotype.svg").write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %.1f %.1f" fill="none">%s</svg>'
        % (w, h, body), encoding="utf-8")
    sym.append('<symbol id="mark-logotype" viewBox="0 0 %.1f %.1f">%s</symbol>' % (w, h, body))

    top, (tw, th) = logotype_paths("SPACE", cap_px=512)
    bot, (bw, bh) = logotype_paths("FACE", cap_px=512)
    shift = "".join(bot)
    stacked = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %.1f %.1f" fill="none">'
               '<path fill="currentColor" fill-rule="evenodd" d="%s"/>'
               '<g transform="translate(%.1f,%.1f)"><path fill="currentColor" '
               'fill-rule="evenodd" d="%s"/></g></svg>'
               % (max(tw, bw), th + bh + 6, "".join(top), (tw - bw) / 2, th + 6, shift))
    (d / "spaceface-logotype-stacked.svg").write_text(stacked, encoding="utf-8")

    mono, (mw, mh) = logotype_paths("SF", cap_px=512, tracking=0.0)
    k = 200.0 / max(mw, mh)
    (d / "spaceface-monogram.svg").write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" '
        'height="240" fill="none"><g transform="translate(%.1f,%.1f) scale(%.4f)">'
        '<path fill="currentColor" fill-rule="evenodd" d="%s"/></g></svg>'
        % (120 - mw * k / 2, 120 - mh * k / 2, k, "".join(mono)), encoding="utf-8")
    explorations(d / "_explorations.png")

    # ---- crests, modes, arenas, insignia, system
    groups = [("crests", {k: crest(k) for k in CRESTS}, "crest"),
              ("modes", {k: mode_mark(k) for k in MODES}, "mark"),
              ("arenas", {k: arena_mark(k) for k in ARENAS}, "mark"),
              ("insignia", {"difficulty-%d" % i: insignia(i) for i in (1, 2, 3, 4)}, "insignia"),
              ("system", {k: system_mark(k) for k in SYSTEM}, "mark")]
    n = 0
    for folder, items, prefix in groups:
        dd = out / folder
        dd.mkdir(parents=True, exist_ok=True)
        for key, svg in items.items():
            (dd / ("%s-%s.svg" % (prefix, key))).write_text(svg, encoding="utf-8")
            inner = svg[svg.index(">") + 1:-len("</svg>")]
            sym.append('<symbol id="%s-%s" viewBox="0 0 240 240">%s</symbol>'
                       % (prefix, key, inner))
            n += 1

    (out / "_sprite.svg").write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" style="display:none">%s</svg>' % "".join(sym),
        encoding="utf-8")
    print("logotype (3 lockups + explorations) and %d marks -> %s" % (n, out))


if __name__ == "__main__":
    main()
