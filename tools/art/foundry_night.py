"""The Foundry's Night Shift surfaces: one script, every baked plate the hall draws.

  assets/background/foundry-deck-x3.webp          1024 x 1024  one 129 WU deck plate, gasket to gasket
  assets/background/foundry-night-steel.webp      1024 x 1024  the machines' steel sheet (rectangles in steel() below)
  assets/background/foundry-press-slats-x3.webp   1024 x 128   die bed: slats on the 64 px pitch buildSlatGrateGeometry cuts
  assets/background/foundry-press-slider-x3.webp  1024 x 128   ram rack: twelve teeth, 84.8 px apart, first centred at 47 px

    python tools/art/foundry_night.py [deck|steel|slats|slider ...] [--preview=dir]

Every surface is a small height field drawn in world units (WU) from signed distances, shaded by its own occlusion and
wear: deep pockets fall dark, rubbed lips and pin heads go bare. No light direction is baked in, so quarter turns and
the hall's own lamps stay true. Deterministic (seeded numpy), drawn at SS times size and averaged down in linear light.
The rectangle table is mirrored by ISLANDS in src/render/arenaSets/foundrySteelSheet.js.
"""
import os
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'assets', 'background')
SS = 2
GUTTER = 8

lin = lambda s: np.where(np.asarray(s) <= 0.04045, np.asarray(s) / 12.92, ((np.asarray(s) + 0.055) / 1.055) ** 2.4)
srgb = lambda l: np.where(l <= 0.0031308, l * 12.92, 1.055 * np.clip(l, 0, None) ** (1 / 2.4) - 0.055)


def hexl(value):
    return lin(np.array([(value >> 16) & 255, (value >> 8) & 255, value & 255]) / 255.0)


BLACK = hexl(0x3d3f41)     # blackened structural steel
SOOT = hexl(0x17181a)
BARE = hexl(0x97958f)      # where the black has rubbed off
RUST = hexl(0x6b3a20)
OXBLOOD = hexl(0x803829)
OCHRE = hexl(0x93602b)
IRON = hexl(0x4e5051)
AMBER = hexl(0xb86a22)


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


class Plate:
    """A w x h WU face drawn at (pw, ph) px. x runs right, y runs down, both from the top left corner."""

    def __init__(self, w, h, pw, ph, seed, base, wrap_x=False):
        self.w, self.h, self.pw, self.ph = w, h, pw * SS, ph * SS
        self.kx, self.ky = self.pw / w, self.ph / h
        ys, xs = np.mgrid[0:self.ph, 0:self.pw]
        self.x, self.y = (xs + 0.5) / self.kx, (ys + 0.5) / self.ky
        self.rng = np.random.default_rng(seed)
        self.mode = ('nearest', 'wrap') if wrap_x else ('nearest', 'nearest')
        self.wrap = wrap_x
        self.a = np.broadcast_to(base, (self.ph, self.pw, 3)).astype(np.float64).copy()
        self.z = np.zeros((self.ph, self.pw))

    # -- noise in world units -------------------------------------------------------------------
    def noise(self, wu, wu_y=None, mode=None):
        """Unit-variance noise with a feature size of `wu` (and `wu_y` down the face). Coarse features are drawn small."""
        sy, sx = max(0.4, (wu_y or wu) * self.ky), max(0.4, wu * self.kx)
        fy, fx = max(1, int(sy // 3)), max(1, int(sx // 3))
        small = (-(-self.ph // fy), -(-self.pw // fx))
        mode = mode or ('nearest', 'wrap')
        n = gaussian_filter(self.rng.standard_normal(small), (sy / fy, sx / fx), mode=mode)
        n /= n.std() + 1e-9
        if fy == 1 and fx == 1:
            return n
        at = [(np.arange(self.ph) + 0.5) * small[0] / self.ph - 0.5, (np.arange(self.pw) + 0.5) * small[1] / self.pw - 0.5]
        for axis in (0, 1):
            size = n.shape[axis]
            i0 = np.floor(at[axis]).astype(int)
            t = at[axis] - i0
            t = (t * t * (3 - 2 * t)).reshape((-1, 1) if axis == 0 else (1, -1))
            n = np.take(n, i0 % size, axis) * (1 - t) + np.take(n, (i0 + 1) % size, axis) * t
        return n

    def grime(self, scale=1.0):
        return 0.55 * self.noise(3.2 * scale) + 0.35 * self.noise(1.1 * scale) + 0.3 * self.noise(0.35 * scale)

    # -- signed distances (negative inside) -------------------------------------------------------
    def box(self, cx, cy, hw, hh, r=0.0, turn=0.0):
        dx, dy = self.x - cx, self.y - cy
        if self.wrap:
            dx = (dx + self.w / 2) % self.w - self.w / 2
        if turn:
            c, s = np.cos(turn), np.sin(turn)
            dx, dy = dx * c + dy * s, -dx * s + dy * c
        qx, qy = np.abs(dx) - hw + r, np.abs(dy) - hh + r
        return np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r

    def disc(self, cx, cy, r):
        dx = self.x - cx
        if self.wrap:
            dx = (dx + self.w / 2) % self.w - self.w / 2
        return np.hypot(dx, self.y - cy) - r

    def aa(self, d):
        return np.clip(0.5 - d * min(self.kx, self.ky), 0, 1)

    # -- paint --------------------------------------------------------------------------------------
    def fill(self, mask, color):
        self.a += (np.asarray(color) - self.a) * mask[..., None]

    def scale(self, mask, gain):
        self.a *= 1 + mask[..., None] * (gain - 1)

    def raise_(self, d, height, color=None, lip=0.5, wear=0.8, gap=0.45):
        """A plate standing proud: dark gasket round it, a rubbed lip just inside its edge."""
        m = self.aa(d)
        self.scale(np.exp(-(np.maximum(d, 0) / gap) ** 2) * (1 - m), 0.18)
        if color is not None:
            keep = self.a.copy()
            self.a = keep + (np.asarray(color) - keep) * m[..., None]
        self.z += m * height
        self.rub(np.exp(-((d + lip * 0.55) / (lip * 0.6)) ** 2) * m, wear)

    def rub(self, band, amount, color=BARE):
        # Chips bite unevenly: the band widens where the metal took a knock and closes to a hairline elsewhere.
        knock = 0.55 * self.noise(1.3) + 0.55 * self.noise(0.35) + 0.35 * self.noise(0.12)
        self.fill(smooth(0.56, 0.80, band * (0.72 + 0.30 * knock)) * np.clip(amount, 0, 1) * 0.92, color)

    def sink(self, d, depth, color, gap=0.3):
        m = self.aa(d)
        self.fill(m, color)
        self.z -= m * depth
        self.rub(np.exp(-((d - gap) / gap) ** 2) * (1 - m), 0.55)

    def bolt(self, x, y, r=0.9, hexed=True):
        """A pin or socket head: gasket shadow, black crown, rubbed rim, dark socket."""
        for cx in ((x, x - self.w, x + self.w) if self.wrap else (x,)):
            ix = slice(max(0, int((cx - 3 * r) * self.kx)), max(0, int((cx + 3 * r) * self.kx) + 1))
            iy = slice(max(0, int((y - 3 * r) * self.ky)), max(0, int((y + 3 * r) * self.ky) + 1))
            d = np.hypot(self.x[iy, ix] - cx, self.y[iy, ix] - y) - r
            if not d.size:
                continue
            a = self.a[iy, ix]
            a *= 1 - 0.75 * np.exp(-(np.maximum(d, 0) / (0.55 * r)) ** 2)[..., None]
            for mask, color in ((self.aa(d), BLACK * 1.5), (0.75 * np.exp(-((d + 0.22 * r) / (0.2 * r)) ** 2), BARE),
                                *(((self.aa(d + 0.52 * r), SOOT), (0.35 * self.aa(d + 0.8 * r), BARE)) if hexed else ())):
                a += (color - a) * mask[..., None]
            self.z[iy, ix] += self.aa(d) * 0.5

    def scratches(self, count, length, gain, angle=None, width=0.05):
        for _ in range(count):
            a = self.rng.uniform(0, np.pi) if angle is None else angle + self.rng.normal(0, 0.08)
            hw = self.rng.uniform(0.3, 1) * length / 2
            cx, cy, k = self.rng.uniform(0, self.w), self.rng.uniform(0, self.h), self.rng.uniform(0.3, 1)
            ix = slice(max(0, int((cx - hw - 1) * self.kx)), max(1, int((cx + hw + 1) * self.kx)))
            iy = slice(max(0, int((cy - hw - 1) * self.ky)), max(1, int((cy + hw + 1) * self.ky)))
            dx, dy = self.x[iy, ix] - cx, self.y[iy, ix] - cy
            u, v = dx * np.cos(a) + dy * np.sin(a), -dx * np.sin(a) + dy * np.cos(a)
            d = np.hypot(np.maximum(np.abs(u) - hw, 0), v)
            self.a[iy, ix] *= 1 + (np.exp(-(d / width) ** 2) * k * (gain - 1))[..., None]

    def patina(self, mottle=0.16, rust=0.5, soot=0.0, rust_color=RUST):
        g = self.grime()
        self.a *= np.exp(mottle * g)[..., None]
        streak = 0.6 * self.noise(0.25, 2.4) + 0.4 * self.noise(0.9)
        self.fill(smooth(1.25, 2.4, 0.7 * self.noise(0.55) + 0.7 * streak) * rust, rust_color)
        self.fill(smooth(2.0, 2.9, self.noise(0.14)) * 0.55, rust_color * 1.3)
        if soot:
            self.fill(smooth(0.35, 1.0, self.y / self.h + 0.12 * g) * soot, SOOT)

    def finish(self, ao=0.45, reach=3.0):
        """Occlusion from the height field at three reaches, composited at `ao`."""
        occ = np.zeros_like(self.z)
        for r, k in ((reach, 0.4), (reach * 0.4, 0.8), (reach * 0.14, 1.0)):
            occ += k * np.maximum(gaussian_filter(self.z, (r * 0.5 * self.ky, r * 0.5 * self.kx), mode=self.mode, truncate=2.5) - self.z, 0)
        shade = np.exp(-1.6 * occ)
        self.a *= (1 - ao + ao * shade)[..., None]
        a = self.a.reshape(self.ph // SS, SS, self.pw // SS, SS, 3).mean((1, 3))
        return np.clip(a, 0, 1)


def save(a, name, preview=None):
    im = Image.fromarray((np.clip(srgb(a), 0, 1) * 255 + 0.5).astype(np.uint8))
    path = os.path.join(preview or OUT, name if not preview else name.replace('.webp', '.png'))
    im.save(path, **({} if preview else dict(quality=93, method=6)))
    mean = float((lin(np.asarray(im) / 255.0) @ [0.2126, 0.7152, 0.0722]).mean())
    print(name, im.size, 'linear mean', round(mean, 6), os.path.getsize(path))


# ---- the deck plate -----------------------------------------------------------------------------------
def deck():
    p = Plate(129, 129, 1024, 1024, 1222, hexl(0x868d92))
    # Two passes of the roller, a fine cloth grain, and a slow drift that stays inside a few percent.
    p.a *= np.exp(0.050 * p.noise(5.0, 0.10) + 0.030 * p.noise(0.10, 4.0) + 0.050 * p.noise(0.16) + 0.045 * p.noise(16))[..., None]
    edge = np.minimum(np.minimum(p.x, p.y), np.minimum(129 - p.x, 129 - p.y))
    outer = 1 - smooth(1.5, 9.0, edge + 1.2 * p.noise(2.0))
    # Traffic: broken wipe arcs a hoist boot leaves, and bare patches the scrap has polished.
    for cx, cy, radii, a0, a1 in ((2, 126, (46, 58), -1.45, -0.35), (150, 24, (47, 58), 1.75, 3.0), (60, -14, (48, 56), 0.7, 1.9)):
        r, th = np.hypot(p.x - cx, p.y - cy), np.arctan2(p.y - cy, p.x - cx)
        fade = smooth(a0, a0 + 0.35, th) * (1 - smooth(a1 - 0.35, a1, th))
        lanes = smooth(0.4, 1.8, gaussian_filter(p.rng.standard_normal(4096), 2.2)[np.clip((r * 14).astype(int), 0, 4095)] * 4.2)
        broken = smooth(-0.7, 0.8, p.noise(3.0))
        band = np.exp(-((r - sum(radii) / 2) / ((radii[1] - radii[0]) * 0.55)) ** 2)
        p.scale(fade * lanes * broken * band, 1.5)
    for cx, cy, sx, sy in ((84, 52, 9, 13), (38, 88, 12, 7)):
        blob = np.exp(-(((p.x - cx) / sx) ** 2 + ((p.y - cy) / sy) ** 2))
        p.scale(np.clip(blob * (0.35 + 0.65 * smooth(-0.3, 1.5, 0.8 * p.noise(0.18, 3.6) + 0.5 * p.noise(1.5))), 0, 1), 1.34)
    p.scratches(26, 10, 1.30)
    p.scratches(16, 7, 0.72)
    # Oxide and pitting stay in the outer few WU, where the wash water sits.
    p.fill(outer * smooth(0.2, 1.7, 0.7 * p.noise(0.7) + 0.6 * p.noise(0.22)) * 0.62, RUST * 1.9)
    p.scale(outer * smooth(1.3, 2.2, p.noise(0.2)), 0.45)
    p.scale(outer * 0.55, 0.72)
    # A thin gusset cut across each corner, and the plate's one countersunk screw behind it.
    for sx in (0, 1):
        for sy in (0, 1):
            cx, cy = (129 if sx else 0), (129 if sy else 0)
            d = np.abs(np.abs(p.x - cx) + np.abs(p.y - cy) - 15) / np.sqrt(2)
            near = p.aa(np.maximum(np.abs(p.x - cx), np.abs(p.y - cy)) - 14.5)
            p.scale(np.exp(-(d / 0.16) ** 2) * near * 0.7, 0.45)
            bx, by = abs(cx - 5.0), abs(cy - 5.0)
            p.sink(p.disc(bx, by, 1.75), 0.8, SOOT * 1.2, gap=0.22)
            p.bolt(bx, by, 1.15)
    # The rolled lip: rubbed to copper and broken, then the gasket's dark line.
    chip = smooth(-0.7, 0.9, 0.8 * p.noise(1.6) + 0.5 * p.noise(0.3))
    p.fill(np.exp(-((edge - 1.05) / 0.36) ** 2) * (0.20 + 0.70 * chip), hexl(0xb87a4a))
    p.fill(p.aa(edge - 0.6), SOOT)
    p.z -= p.aa(edge - 0.6) * 1.0
    return p.finish()


# ---- the machines' steel sheet ----------------------------------------------------------------------
def island(pw, ph, w, h, seed, base, wrap_x=False):
    """A plate for a (pw, ph) rectangle, drawn inside its 8 px gutter."""
    return Plate(w, h, pw - 2 * GUTTER, ph - 2 * GUTTER, seed, base, wrap_x)


def smiley_mask(p, cx, cy, size):
    """The house mark, chalked: the X-eyed grin the crews spray (assets/brand)."""
    src = Image.open(os.path.join(ROOT, 'assets', 'brand', 'punk-smiley-spray-white.png')).convert('RGBA')
    im = np.asarray(src.split()[3], dtype=np.float64) / 255.0
    u, v = (p.x - cx) / size + 0.5, (p.y - cy) / size + 0.5
    out = map_coordinates(im, [v * im.shape[0], u * im.shape[1]], order=1, mode='constant')
    return np.clip(out, 0, 1) * ((u > 0) & (u < 1) & (v > 0) & (v < 1))


def cheek_top(tagged):
    w, h = 21.56, 18.92
    p = island(256, 512, w, h, 31 + tagged, OXBLOOD)
    p.patina(0.20, 0.55, rust_color=RUST * 0.8)
    p.scratches(10, 5, 1.5)
    p.scratches(8, 4, 0.5)
    # A welded frame round the slab, chipped enamel along it.
    rim = -p.box(w / 2, h / 2, w / 2, h / 2)
    p.scale(np.exp(-((rim - 2.0) / 0.22) ** 2), 0.35)
    p.rub(np.exp(-((rim - 0.25) / 0.42) ** 2), 1.0, hexl(0xb39a86))
    p.fill(np.exp(-(rim / 1.5) ** 2) * smooth(0.2, 1.4, p.noise(0.7)) * 0.7, BLACK * 0.8)
    # The caged work lamp, let into the outboard end (the right of the tagged half, the left of its mirror).
    ox = w - 2.6
    p.sink(p.box(ox, h / 2, 1.35, 4.5, 0.4), 1.6, SOOT)
    glass = p.box(ox, h / 2, 0.9, 3.9, 0.85)
    p.fill(p.aa(glass), AMBER)
    p.fill(np.exp(-((p.x - ox + 0.25) / 0.3) ** 2) * p.aa(glass) * 0.75, hexl(0xf0b45c))
    for k in range(-2, 3):
        p.fill(p.aa(p.box(ox, h / 2 + k * 1.75, 1.35, 0.2)), SOOT * 1.4)
    p.fill(p.aa(p.box(ox, h / 2, 0.13, 4.3)), SOOT * 1.4)
    for y in (2.2, h - 2.2):
        p.bolt(2.3, y, 0.85)
        p.bolt(w - 2.6, y, 0.85)
    if tagged:
        mark = smiley_mask(p, 8.6, h / 2 + 0.4, 9.4)
        p.fill(mark * (0.62 + 0.2 * smooth(-1, 1, p.noise(0.4))), hexl(0xd8d2c4))
    a = p.finish()
    return a if tagged else a[:, ::-1]


def cheek_side():
    w, h = 21.56, 32.0
    p = island(256, 512, w, h, 41, OXBLOOD * 0.9)
    p.patina(0.22, 0.7, soot=0.75, rust_color=RUST * 0.8)
    rim = -p.box(w / 2, h / 2, w / 2, h / 2)
    p.scale(np.exp(-((rim - 1.9) / 0.22) ** 2), 0.35)
    p.rub(np.exp(-((rim - 0.25) / 0.45) ** 2) * (p.y < h * 0.8), 0.9, hexl(0xa58a76))
    for x in (4.0, w - 4.0):
        p.sink(p.disc(x, 20.5, 2.2), 1.6, SOOT)
        p.bolt(x, 20.5, 1.1)
    p.sink(p.box(w / 2, 9.0, 5.2, 1.9, 0.5), 1.6, SOOT)
    glass = p.box(w / 2, 9.0, 4.6, 1.3, 1.2)
    p.fill(p.aa(glass), AMBER)
    p.fill(np.exp(-((p.y - 8.6) / 0.4) ** 2) * p.aa(glass) * 0.7, hexl(0xf0b45c))
    for k in range(-2, 3):
        p.fill(p.aa(p.box(w / 2 + k * 2.0, 9.0, 0.22, 1.9)), SOOT * 1.4)
    return p.finish()


def column():
    """One bay of a press column or slider housing: riveted cheeks, a recessed panel, soot at the foot."""
    w, h = 18.0, 36.0
    p = island(256, 512, w, h, 51, BLACK, wrap_x=True)
    p.patina(0.16, 0.45, soot=0.85)
    for x in (0.0, w):
        p.raise_(p.box(x, h / 2, 1.7, h / 2), 0.8, BLACK * 1.15, lip=0.5, wear=0.7)
    p.raise_(p.box(w / 2, 1.8, w, 1.8), 1.0, BLACK * 1.3, lip=0.6, wear=0.95)
    p.sink(p.box(w / 2, 16.5, 5.2, 10.0, 1.0), 1.4, BLACK * 0.45, gap=0.3)
    p.raise_(p.box(w / 2, 16.5, 1.1, 9.0, 0.3), 0.8, BLACK * 0.95, lip=0.4, wear=0.7)
    for y in (6.0, 13.0, 20.0, 27.0):
        p.bolt(0.0, y, 0.7)
    for x in (4.5, 13.5):
        p.bolt(x, 1.8, 0.7)
    return p.finish()


def strap():
    """The cross brace, 54 x 5.6 WU: blackened flat bar, a pin at each end, one broken white scrape."""
    w, h = 54.0, 5.6
    p = island(512, 128, w, h, 61, BLACK * 0.95)
    p.patina(0.15, 0.5)
    p.scratches(14, 6, 1.7, angle=0.1)
    rim = -p.box(w / 2, h / 2, w / 2, h / 2)
    p.rub(np.exp(-((rim - 0.16) / 0.26) ** 2), 1.0, hexl(0xa79483))
    p.scale(np.exp(-((rim - 0.75) / 0.14) ** 2), 0.45)
    for x in (3.4, w - 3.4):
        p.bolt(x, h / 2, 1.35)
    for x in (13.0, w - 13.0):
        p.bolt(x, h / 2, 0.6)
    run = np.exp(-((p.y - 1.9 - 0.05 * (p.x - 20)) / 0.42) ** 2) * smooth(17, 19, p.x) * (1 - smooth(33, 37, p.x))
    p.fill(run * smooth(-0.2, 0.7, p.noise(1.2, 0.2)) * 0.75, hexl(0xb9b3a4))
    return p.finish()


def flange():
    """The hearth's rim and ribs: 64 x 16 WU, bolts every 16, worn on the upper lip only, a recessed cable return."""
    w, h = 64.0, 16.0
    p = island(512, 128, w, h, 71, BLACK * 0.92, wrap_x=True)
    p.patina(0.17, 0.55)
    p.scratches(12, 9, 1.45, angle=0.0)
    p.rub(np.exp(-((p.y - 0.45) / 0.55) ** 2), 1.0, hexl(0xb08d6d))
    p.rub(np.exp(-((h - p.y - 0.35) / 0.35) ** 2), 0.45)
    p.sink(p.box(w / 2, 11.6, w, 0.8), 1.2, SOOT, gap=0.25)
    p.fill(p.aa(p.box(w / 2, 11.7, w, 0.28)), BLACK * 1.2)
    for i in range(4):
        p.bolt(8 + 16 * i, 5.4, 1.15)
    return p.finish()


def rail():
    """A press rail: bright rubbed running face, a cable channel under it."""
    w, h = 32.0, 8.0
    p = island(512, 128, w, h, 81, BLACK * 1.05, wrap_x=True)
    p.patina(0.14, 0.4)
    rub = np.exp(-((p.y - 2.4) / 1.0) ** 2) * smooth(-0.9, 0.8, p.noise(4.0, 0.25))
    p.fill(rub * 0.62, BARE * 0.95)
    p.rub(np.exp(-((p.y - 0.25) / 0.3) ** 2), 0.95)
    p.rub(np.exp(-((h - p.y - 0.25) / 0.25) ** 2), 0.55)
    p.sink(p.box(w / 2, 5.7, w, 0.85), 1.2, SOOT, gap=0.2)
    p.fill(p.aa(p.box(w / 2, 5.8, w, 0.25)), RUST * 0.9)
    for i in range(2):
        p.bolt(8 + 16 * i, 5.7, 0.95)
    return p.finish()


def wall_foot():
    """Where a wall meets the deck: a sooty recess under a bolted kick plate."""
    w, h = 48.0, 12.0
    p = island(512, 128, w, h, 91, BLACK * 0.9, wrap_x=True)
    p.patina(0.18, 0.6, soot=0.6)
    for x in (0.0, 24.0):
        p.scale(np.exp(-((np.abs((p.x - x + w / 2) % w - w / 2)) / 0.22) ** 2), 0.3)
    p.rub(np.exp(-((p.y - 0.4) / 0.45) ** 2), 0.9)
    p.sink(p.box(w / 2, 10.6, w, 1.4), 1.6, SOOT, gap=0.3)
    for i in range(4):
        p.bolt(4 + 12 * i, 3.4, 0.85)
    return p.finish()


def tooth(base, seed):
    """An Escapement tooth's cap, 16 x 16 WU: the working face at the top, the bite down the left, soot at the root."""
    p = island(128, 256, 16, 16, seed, base)
    p.patina(0.18, 0.35)
    p.scratches(12, 5, 1.6)
    rim = -p.box(8, 8, 8, 8)
    p.rub(np.exp(-((rim - 0.3) / 0.5) ** 2), 0.8)
    p.rub(np.exp(-((p.y - 0.6) / 0.9) ** 2), 0.95)
    p.rub(np.exp(-(p.x / 1.7) ** 2), 1.0)
    p.scale(np.exp(-((rim - 2.1) / 0.2) ** 2), 0.4)
    for x, y in ((3.6, 12.2), (12.4, 12.2), (3.6, 4.6), (12.4, 4.6)):
        p.bolt(x, y, 0.75)
    p.fill(smooth(11, 16, p.y + 0.9 * p.grime()) * 0.6, SOOT)
    return p.finish()


def hub():
    p = island(256, 256, 20, 20, 111, BLACK * 1.2)
    p.patina(0.15, 0.4)
    r = np.hypot(p.x - 10, p.y - 10)
    p.rub(np.exp(-((r - 9.0) / 0.5) ** 2), 0.9)
    p.scale(np.exp(-((r - 6.6) / 0.3) ** 2), 0.3)
    p.sink(p.disc(10, 10, 4.0), 1.5, SOOT, gap=0.4)
    p.bolt(10, 10, 2.6)
    for k in range(6):
        a = k * np.pi / 3 + 0.3
        p.bolt(10 + 7.9 * np.cos(a), 10 + 7.9 * np.sin(a), 0.6)
    return p.finish()


def ring_band():
    """Two 256 x 128 bands: a 30 degree ring segment over a spoke."""
    top = Plate(24, 10, 256 - 2 * GUTTER, 128 - 2 * GUTTER, 121, BLACK, True)
    top.patina(0.16, 0.45)
    top.scale(np.exp(-((np.minimum(top.x, 24 - top.x)) / 0.25) ** 2), 0.25)
    top.rub(np.exp(-((np.minimum(top.y, 10 - top.y) - 0.3) / 0.4) ** 2), 0.9)
    top.raise_(top.box(12, 5, 7.5, 2.7, 0.4), 0.7, BLACK * 1.2, lip=0.4, wear=0.7)
    top.bolt(6.5, 5, 0.8)
    top.bolt(17.5, 5, 0.8)
    spoke = Plate(26, 6, 256 - 2 * GUTTER, 128 - 2 * GUTTER, 122, BLACK, False)
    spoke.patina(0.16, 0.4)
    spoke.rub(np.exp(-((np.minimum(spoke.y, 6 - spoke.y) - 0.25) / 0.35) ** 2), 0.95)
    spoke.sink(spoke.box(13, 3, 9.5, 0.85, 0.5), 1.0, SOOT, gap=0.25)
    for x in (1.8, 24.2):
        spoke.bolt(x, 3, 0.8)
    return top.finish(), spoke.finish()


def rolled():
    """The plain rolled plate everything else wears: a seamless 60 WU square, near neutral, mean about 0.40."""
    src = np.asarray(Image.open(os.path.join(OUT, 'foundry-cold-rolled-v3.webp')).convert('RGB').resize((480, 480), Image.LANCZOS)) / 255.0
    p = Plate(60, 60, 240, 240, 131, hexl(0xaaaaaa), True)
    base = lin(src)
    p.a = base / base.mean() * 0.42 * np.array([1.0, 0.985, 0.97])
    n = lambda wu, wy=None: p.noise(wu, wy, mode='wrap')
    p.a *= np.exp(0.20 * n(5.0) + 0.14 * n(1.4) + 0.10 * n(0.35) + 0.08 * n(3.0, 0.2))[..., None]
    p.fill(smooth(1.1, 2.4, 0.7 * n(1.0) + 0.7 * n(0.3)) * 0.6, RUST * 1.2)
    p.scale(smooth(1.5, 2.4, n(0.22)), 0.45)
    p.scale(smooth(1.4, 2.6, n(3.6, 0.12)), 1.6)
    return p.finish(ao=0)


def steel():
    sheet = np.zeros((1024, 1024, 3))

    def put(a, x, y, w, h):
        assert a.shape[:2] == (h - 2 * GUTTER, w - 2 * GUTTER), (a.shape, w, h)
        sheet[y:y + h, x:x + w] = np.pad(a, ((GUTTER, GUTTER), (GUTTER, GUTTER), (0, 0)), mode='edge')

    def put_wrapped(a, x, y, w, h, both=False):
        a = np.pad(a, ((0, 0), (GUTTER, GUTTER), (0, 0)), mode='wrap')
        sheet[y:y + h, x:x + w] = np.pad(a, ((GUTTER, GUTTER), (0, 0), (0, 0)), mode='wrap' if both else 'edge')

    put(cheek_top(False), 0, 0, 256, 512)
    put(cheek_top(True), 256, 0, 256, 512)
    put(cheek_side(), 512, 0, 256, 512)
    put_wrapped(column(), 768, 0, 256, 512)
    put(strap(), 0, 512, 512, 128)
    put_wrapped(flange(), 0, 640, 512, 128)
    put_wrapped(rail(), 0, 768, 512, 128)
    put_wrapped(wall_foot(), 0, 896, 512, 128)
    put(tooth(IRON, 101), 512, 512, 128, 256)
    put(tooth(OCHRE, 102), 640, 512, 128, 256)
    put(hub(), 768, 512, 256, 256)
    seg, spoke = ring_band()
    put_wrapped(seg, 512, 768, 256, 128)
    put(spoke, 512, 896, 256, 128)
    put_wrapped(rolled(), 768, 768, 256, 256, both=True)
    return sheet


# ---- the press trim strips ----------------------------------------------------------------------------
SLAT_SPANS_PX = [(0, 16), (49, 81), (113, 147), (179, 212), (242, 277), (307, 341), (374, 408), (438, 468), (499, 531),
                 (561, 593), (623, 657), (687, 718), (750, 783), (815, 848), (878, 910), (942, 974), (1006, 1023)]


def slats():
    """Blackened die bed: two bolted rails and the slats between them. One px is one WU here."""
    p = Plate(1024, 128, 1024, 128, 141, SOOT * 0.35, True)
    for x0, x1 in SLAT_SPANS_PX:
        d = p.box((x0 + x1 + 1) / 2, 64, (x1 + 1 - x0) / 2, 48)
        m = p.aa(d)
        p.fill(m, BLACK * 0.75)
        p.scale(m * np.exp(-(((p.x - (x0 + x1) / 2) / ((x1 - x0) * 0.2)) ** 2)), 1.35)
        p.rub(np.exp(-((d + 1.6) / 1.5) ** 2) * m, 0.75)
    for y0, y1 in ((0, 20), (107, 128)):
        d = np.maximum(y0 - p.y, p.y - y1)
        m = p.aa(d)
        p.fill(m, BLACK * 0.95)
        p.rub(np.exp(-((d + 1.4) / 1.6) ** 2) * m, 0.85)
        # The working slide: one longitudinal run of bare steel down each rail.
        c = (y0 + y1) / 2
        p.fill(np.exp(-((p.y - c) / 2.2) ** 2) * m * smooth(-0.8, 0.9, p.noise(60, 1.5)) * 0.6, BARE * 0.8)
        for k in range(8):
            p.bolt(64 + 128 * k, c, 4.6)
    p.a *= np.exp(0.13 * p.noise(14) + 0.12 * p.noise(3))[..., None]
    p.fill(smooth(1.2, 2.4, 0.7 * p.noise(6) + 0.7 * p.noise(2)) * 0.5, RUST * 0.8)
    return p.finish(ao=0)


def slider():
    """The ram's rack: chipped iron teeth in blackened grooves between two slides."""
    p = Plate(1024, 128, 1024, 128, 151, SOOT * 0.4, True)
    for k in range(-1, 13):
        cx = 47 + 84.8 * k
        d = p.box(cx, 65, 18, 38, 3) if not p.wrap else np.maximum(np.abs(p.x - cx) - 18, np.abs(p.y - 65) - 38)
        m = p.aa(d)
        p.fill(m, IRON * 1.25)
        p.rub(np.exp(-((d + 2.0) / 1.8) ** 2) * m, 0.95)
        # The crown: worn bright where it meets the die, the last of its warning ochre chipped off.
        crown = smooth(82, 90, p.y + 4 * p.noise(4)) * m
        p.fill(crown * smooth(-0.3, 0.5, p.noise(3)) * 0.9, OCHRE)
        p.fill(crown * smooth(0.5, 1.4, p.noise(2.4)), BARE)
    for y0, y1 in ((0, 24), (104, 128)):
        d = np.maximum(y0 - p.y, p.y - y1)
        m = p.aa(d)
        p.fill(m, BLACK * 0.9)
        p.rub(np.exp(-((d + 1.4) / 1.6) ** 2) * m, 0.8)
        c = (y0 + y1) / 2
        p.fill(np.exp(-((p.y - c) / 3.0) ** 2) * m * smooth(-0.9, 0.6, p.noise(70, 1.2)) * 0.75, BARE * 0.95)
        for k in range(4):
            p.bolt(128 + 256 * k, c, 5.4)
    p.a *= np.exp(0.14 * p.noise(12) + 0.12 * p.noise(3))[..., None]
    p.fill(smooth(1.3, 2.5, 0.7 * p.noise(5) + 0.7 * p.noise(2)) * 0.5, RUST * 0.8)
    return p.finish(ao=0)


BAKES = {
    'deck': (deck, 'foundry-deck-x3.webp'),
    'steel': (steel, 'foundry-night-steel.webp'),
    'slats': (slats, 'foundry-press-slats-x3.webp'),
    'slider': (slider, 'foundry-press-slider-x3.webp'),
}

if __name__ == '__main__':
    preview = next((a.split('=', 1)[1] for a in sys.argv[1:] if a.startswith('--preview=')), None)
    wanted = [a for a in sys.argv[1:] if not a.startswith('--')] or list(BAKES)
    for name in wanted:
        bake, file = BAKES[name]
        save(bake(), file, preview)
