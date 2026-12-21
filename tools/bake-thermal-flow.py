"""Finish the two 4x4 thermal atlases, then bake their shared displacement field.
Run from the repo root with Python, numpy and opencv-python.

The painted opening of each film (fire 0-6, smoke 0-8) is kept. Its last kept frame
is carried through one flow to make every later frame. Later frames read only kept
frames and a fixed seed, so running the bake again writes the same sheets.

The motion field is linear: RG carries fire flow and BA smoke flow in signed UV units.
"""
from pathlib import Path

import cv2
import numpy as np

cv2.setNumThreads(1)
ROOT = Path(__file__).resolve().parents[1] / 'assets/fx/sprites'
SIZE = 128
LIMIT = 0.16

TILE = 256
MARGIN = 4  # transparent texels inside every tile edge
Y, X = np.indices((TILE, TILE), dtype=np.float32)
DX, DY = X - (TILE - 1) / 2, Y - (TILE - 1) / 2
RADIUS = np.hypot(DX, DY) / (TILE / 2)
EDGE = np.maximum(np.abs(DX), np.abs(DY))


def smooth(low, high, value):
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, weight):
    return a + (b - a) * weight


def noise(rng, cells, octaves):
    """Smooth 0..1 field, centred on 0.5."""
    field = np.zeros((TILE, TILE), np.float32)
    for octave in range(octaves):
        n = cells * 2 ** octave + 1
        grid = rng.random((n, n)).astype(np.float32)
        field += cv2.resize(grid, (TILE, TILE), interpolation=cv2.INTER_CUBIC) * .5 ** octave
    return np.clip((field - field.mean()) / (4.4 * field.std()) + .5, 0, 1).astype(np.float32)


def fill(rgb, solid):
    """Spread colour from solid texels under everything else, inside this tile only."""
    assert solid.any(), 'a frame has no visible matter'
    rgb = rgb.astype(np.float32)
    weight = solid.astype(np.float32)
    out = np.where(solid[:, :, None], rgb, rgb[solid].mean(axis=0))
    todo = ~solid
    for sigma in (1.5, 5, 10):
        total = cv2.GaussianBlur(weight, (0, 0), sigma)
        spread = cv2.GaussianBlur(rgb * weight[:, :, None], (0, 0), sigma)
        hit = todo & (total > .02)
        out[hit] = spread[hit] / total[hit][:, None]
        todo &= ~hit
    return np.clip(np.rint(out), 0, 255).astype(np.uint8)


def keep(tile):
    """Preserve a painted frame, replacing only the stray colour in its rim and beyond."""
    alpha = tile[:, :, 3].copy()
    alpha[EDGE > TILE / 2 - MARGIN] = 0
    core = cv2.erode((alpha >= 40).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    return np.dstack((fill(tile[:, :, :3], core), alpha))


def finish(rgb, alpha):
    """Quantise a derived frame (0..1 straight alpha) and fill its transparent colour."""
    alpha = alpha * (1 - smooth(TILE / 2 - 18, TILE / 2 - MARGIN - 2, EDGE))
    alpha = np.clip(np.rint(alpha * 255), 0, 255).astype(np.uint8)
    return np.dstack((fill(np.clip(rgb, 0, 1) * 255, alpha > 0), alpha))


def backtraces(rng, count, growth, settle, curl, spin):
    """Yield, per later frame, where each texel came from in the last kept frame."""
    slope_y, slope_x = np.gradient(noise(rng, 3, 2))
    strength = curl / np.sqrt((slope_x ** 2 + slope_y ** 2).mean())
    inside = 1 - smooth(.66, .95, RADIUS)
    vx = (slope_y * strength - DY * spin) * inside
    vy = (-slope_x * strength + DX * spin) * inside
    origin = np.dstack((X, Y))
    for step in range(count):
        rate = growth * np.exp(-settle * step)
        origin = cv2.remap(origin, (X - vx - DX * rate).astype(np.float32),
                           (Y - vy - DY * rate).astype(np.float32),
                           cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        yield origin


def carry(field, origin):
    return cv2.remap(field.astype(np.float32), origin[:, :, 0], origin[:, :, 1],
                     cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def erosion(alpha, grain, reach, depth_share):
    """Order in which matter disappears: thin rims and low grain go first."""
    depth = cv2.distanceTransform((alpha >= .25).astype(np.uint8), cv2.DIST_L2, 5)
    return depth_share * np.clip(depth / reach, 0, 1) + (1 - depth_share) * grain


# Dull red at the cool end, yellow-white at the hot end, in the sheet's BGR order.
HEAT = (0, .3, .6, 1)
HEAT_BGR = ((.02, .03, .07, .45), (.04, .13, .42, .86), (.22, .62, .97, 1))


def ember(heat):
    return np.dstack([np.interp(heat, HEAT, channel) for channel in HEAT_BGR])


def late_fire(last, count):
    rng = np.random.default_rng(2901)
    paint = last[:, :, :3].astype(np.float32) / 255
    body = last[:, :, 3].astype(np.float32) / 255
    blue, green, red = cv2.split(paint)
    lum = .114 * blue + .587 * green + .299 * red
    hot = np.maximum(smooth(.12, .7, red - blue), smooth(.75, .95, lum))
    pocket, grain, relief = noise(rng, 5, 3), noise(rng, 6, 4), noise(rng, 8, 4)
    order = erosion(body, grain, 46, .42)
    shade = .55 * relief + .45 * (1 - hot) * np.clip(lum * 2, 0, 1)
    for step, origin in enumerate(backtraces(rng, count, .018, .35, 1.5, .016), 1):
        age = step / count
        source, cover, f = carry(paint, origin), carry(body, origin), carry(order, origin)
        heat, cooling, soot = carry(hot, origin), carry(pocket, origin), carry(shade, origin)
        edge = .58 * age ** 1.15
        # Fissures go out pocket by pocket while a broken hot rim follows the torn edge inward.
        heat = heat * (1 - smooth(cooling * .8 - .1, cooling * .8 + .3, age)) * (1 - .5 * age)
        rim = smooth(edge + .01, edge + .06, f) * (1 - smooth(edge + .08, edge + .22, f))
        rim = rim * smooth(0, .3, age) * (1 - age) ** .7 * (.3 + .7 * cooling)
        painted = 1 - smooth(0, .4, age)
        # The thermal pass adds mid greys as light and only dark texels occlude: cooled gas is soot.
        dark = (.12 + .17 * soot + .06 * age)[:, :, None] * np.float32((.84, .90, 1))
        rgb = mix(dark, source, painted)
        rgb = mix(rgb, ember(heat), (smooth(.08, .4, heat) * (1 - painted))[:, :, None])
        rgb = mix(rgb, ember(np.maximum(heat, rim)), smooth(.08, .4, rim)[:, :, None])
        alpha = cover * smooth(edge, edge + .06 + .26 * age, f) * (1 - .8 * smooth(.55, 1, age))
        yield finish(rgb, alpha)


def late_smoke(last, count):
    rng = np.random.default_rng(2902)
    paint = last[:, :, :3].astype(np.float32) / 255
    body = last[:, :, 3].astype(np.float32) / 255
    grain, relief = noise(rng, 5, 4), noise(rng, 7, 4)
    order = erosion(body, grain, 60, .5)
    for step, origin in enumerate(backtraces(rng, count, .012, .25, 2.2, -.012), 1):
        age = step / count
        f = carry(order, origin)
        edge = .5 * age ** 1.2
        rgb = carry(paint, origin) * (1 + .3 * age * (carry(relief, origin) - .5))[:, :, None]
        alpha = carry(body, origin) * smooth(edge, edge + .14 + .3 * age, f)
        yield finish(rgb, alpha * (1 - .72 * smooth(0, 1, age)))


def redraw(atlas, kept, later):
    assert atlas is not None and atlas.shape == (TILE * 4, TILE * 4, 4) and atlas.dtype == np.uint8
    tiles = [tile for row in np.vsplit(atlas, 4) for tile in np.hsplit(row, 4)]
    film = [keep(tile) for tile in tiles[:kept]]
    film +=later(film[-1], 16 - kept)
    return np.vstack([np.hstack(film[i:i + 4]) for i in range(0, 16, 4)])


def check(name, atlas):
    tiles = [tile for row in np.vsplit(atlas, 4) for tile in np.hsplit(row, 4)]
    density = [int(tile[:, :, 3].sum()) for tile in tiles]
    for tile in tiles:
        assert not tile[EDGE > TILE / 2 - MARGIN][:, 3].any(), name + ' touches a tile edge'
        assert tile[tile[:, :, 3] == 0][:, :3].any(axis=1).all(), name + ' has black under its transparent texels'
    assert all(a > b for a, b in zip(density[11:], density[12:])), (name, 'must thin out', density)
    assert density[15] > 0 and tiles[15][:, :, 3].max() <= 80, name + ' must end as a faint wisp'
    print(name, 'alpha per frame', density)


def draw_sheets():
    sheets = []
    for name, kept, later in (('fire_burst', 7, late_fire), ('smoke_billow', 9, late_smoke)):
        target = ROOT / (name + '_sheet.png')
        atlas = redraw(cv2.imread(str(target), cv2.IMREAD_UNCHANGED), kept, later)
        check(name, atlas)
        assert np.array_equal(redraw(atlas, kept, later), atlas), name + ' changes when baked again'
        sheets.append((target, atlas))
    # Neither source is replaced until both films pass.
    for target, atlas in sheets:
        if not cv2.imwrite(str(target), atlas, [cv2.IMWRITE_PNG_COMPRESSION, 9]):
            raise RuntimeError(target)
        print(target, target.stat().st_size, 'bytes')


def frames(name):
    atlas = cv2.imread(str(ROOT / (name + '_sheet.png')), cv2.IMREAD_UNCHANGED)
    assert atlas.shape[0] == atlas.shape[1] and atlas.shape[2] == 4
    for row in np.vsplit(atlas, 4):
        for tile in np.hsplit(row, 4):
            alpha = tile[:, :, 3].astype(np.float32) / 255
            lum = cv2.cvtColor(tile, cv2.COLOR_BGRA2GRAY)
            yield cv2.resize(((40 + 0.84 * lum) * alpha).astype(np.uint8),
                             (SIZE, SIZE), interpolation=cv2.INTER_AREA)


def offsets(name):
    film = list(frames(name))
    result = np.zeros((SIZE * 4, SIZE * 4, 2), np.float32)
    solver = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    y, x = np.indices((SIZE, SIZE), dtype=np.float32)
    for i, (a, b) in enumerate(zip(film, film[1:])):
        forward = solver.calc(a, b, None)
        backward = solver.calc(b, a, None)
        # Put both estimates at the midpoint of the interval so the renderer
        # can backtrace the two colour samples with one lookup per fragment.
        def midpoint(v):
            return cv2.remap(v, x - v[:, :, 0] * .5, y - v[:, :, 1] * .5, cv2.INTER_LINEAR)
        velocity = (midpoint(forward) - midpoint(backward)) * .5
        velocity = cv2.GaussianBlur(velocity, (7, 7), 1.5)
        velocity[:, :, 1] *= -1
        r, c = divmod(i, 4)
        result[r*SIZE:(r+1)*SIZE, c*SIZE:(c+1)*SIZE] = velocity / SIZE
    return np.clip(np.rint(result * (127 / LIMIT)) + 128, 1, 255).astype(np.uint8)


if __name__ == '__main__':
    draw_sheets()
    rgba = np.dstack((offsets('fire_burst'), offsets('smoke_billow')))
    target = ROOT / 'thermal_motion.png'
    if not cv2.imwrite(str(target), cv2.cvtColor(rgba, cv2.COLOR_RGBA2BGRA)):
        raise RuntimeError(target)
    print(target, target.stat().st_size, 'bytes')

