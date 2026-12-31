"""The Gravity Core: a slug far too heavy for its size, sunk in a stepped throat and held down by three
screwed jaws. Its frame was a straight-sided hexagon once; every side has bowed in toward the slug.
The light runs down the throat and narrows as it goes, the way the dust round it falls
(src/render/vfx/hazardGravityVfx.js owns that, and the charge). Blender Z is glTF Y.

The game fits the longest side of the box to the collider's diameter and centres it, so two corners
stand at exactly R on the Y axis and the height puts the shoe on the Foundry's deck."""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import bmesh  # noqa: E402
import forge as F  # noqa: E402
import forge_export as E  # noqa: E402
from stencil import stamp  # noqa: E402

ASSET_ID = 'gravity-core'
R = 20.0                          # GRAVITY_CORE.radius
FOOT, TOP = -16.3, 16.3
DECK = 8.6                        # the frame's top face
SIDE = 15.6                       # how far out the middle of a bowed side still is
THROAT = 14.0
SLUG_R, SLUG_Z = 9.4, 6.9
JAWS = [math.pi / 2 + i * math.tau / 3 for i in range(3)]
EYES = [a + math.pi for a in JAWS]
SIDES = [i * math.tau / 6 for i in range(6)]
COLORS = {
    'paint': '#39424b',
    'deadmetal.recess': '#20252a',
    'bare': '#a9afad',
    'hazard': '#aa813d',
    'glow_cyan.fall': '#4aa2ff',
}
UV = 0.17


def polar(r, a, across=0.0):
    """A point `r` out along the bearing `a` and `across` to its left."""
    return (r * math.cos(a) - across * math.sin(a), r * math.sin(a) + across * math.cos(a))


def shell(ship, name, rings, bands, bevel=0.0, smooth=30.0, uv=UV):
    """Rings of points, bottom or outside first, joined by quads. `bands` names each strip's finish."""
    bm = bmesh.new()
    rows = [[bm.verts.new(p) for p in ring] for ring in rings]
    finishes = list(dict.fromkeys(bands))
    for low, high, finish in zip(rows, rows[1:], bands):
        for i in range(len(low)):
            j = (i + 1) % len(low)
            bm.faces.new((low[i], low[j], high[j], high[i])).material_index = finishes.index(finish)
    bm.faces.new(list(reversed(rows[0]))).material_index = finishes.index(bands[0])
    bm.faces.new(rows[-1]).material_index = finishes.index(bands[-1])
    obj = ship.add(F._new_object(name, bm, ship.slots(finishes), bevel=bevel, uv_scale=uv, smooth_angle=smooth))
    obj['forge_bevel_segments'] = 1
    return obj


def frame_outline(scale=1.0):
    """The bowed hexagon: a blunt cut corner, then a side that sags in to SIDE at its middle."""
    points = []
    for i in range(6):
        a = math.pi / 6 + i * math.tau / 6
        points += [polar(18.6, a, -4.6), polar(R, a, -3.0), polar(R, a, 3.0), polar(18.6, a, 4.6)]
        for turn, r in ((21, 16.3), (30, SIDE), (39, 16.3)):
            points.append(polar(r, a + math.radians(turn)))
    return [(x * scale, y * scale) for x, y in points]


def build():
    F.reset_scene()
    core = F.Ship(ASSET_ID, COLORS)

    # The frame, one turned-over shell: shoe, waist, and the deck that hangs over it.
    outline = frame_outline()
    around = [math.atan2(y, x) for x, y in outline]

    def level(z, scale=1.0):
        return [(x * scale, y * scale, z) for x, y in outline]

    def bore(r, z):
        return [(r * math.cos(a), r * math.sin(a), z) for a in around]

    shell(core, 'Frame', [
        level(FOOT, 0.97), level(-12.4, 0.97), level(-11.2, 0.87), level(1.6, 0.87), level(3.2, 1.0),
        level(DECK - 0.9, 1.0), level(DECK, 0.955),
        bore(THROAT, DECK), bore(THROAT - 0.4, 6.0), bore(12.3, 5.6), bore(12.0, 3.2), bore(10.6, 2.8),
        bore(10.3, 0.4), bore(8.0, 0.0),
    ], ['deadmetal.recess', 'deadmetal.recess', 'paint', 'deadmetal.recess', 'paint', 'bare', 'paint',
        *['deadmetal.recess', 'paint'] * 3])

    # The slug, turned from one billet: a witness groove, a polished cap and nothing else on it. It has
    # no plates, so it takes no seams from the panel sheet either.
    def ball(deg, r=SLUG_R):
        t = math.radians(deg)
        return [(r * math.cos(t) * math.cos(a), r * math.cos(t) * math.sin(a), SLUG_Z + r * math.sin(t))
                for a in (i * math.tau / 24 for i in range(24))]
    shell(core, 'Slug', [ball(-35), ball(-5), ball(20), ball(33), ball(34, 8.9), ball(39, 8.9), ball(40),
                         ball(54), ball(67), ball(68, 8.8), ball(80, 8.8)],
          ['deadmetal.recess'] * 3 + ['bare'] * 3 + ['deadmetal.recess'] * 2 + ['bare'] * 2, smooth=40.0, uv=0.02)

    # Three jaws, broad at the rim and narrow at the slug, stepping down to it.
    for i, a in enumerate(JAWS):
        def cut(r, half, z, a=a):
            return [(*polar(r, a, -half), z), (*polar(r, a, half), z)]
        spine = [(18.4, 4.3, 13.4), (14.6, 4.0, 13.4), (13.4, 3.4, 12.0), (9.4, 1.8, 11.0), (7.2, 1.4, 11.0)]
        left = [cut(r, half, 0)[0][:2] for r, half, _ in spine]
        right = [cut(r, half, 0)[1][:2] for r, half, _ in spine]
        ring = left + right[::-1]
        tops = [z for *_, z in spine] + [z for *_, z in spine][::-1]
        shell(core, f'Jaw{i}', [[(x, y, DECK - 0.3) for x, y in ring][::-1],
                                [(x, y, z) for (x, y), z in zip(ring, tops)][::-1]], ['bare'], bevel=0.34)
        # The screw that winds it in, in a nut that fills the corner.
        F.box(core, f'JawNut{i}', (*polar(17.0, a), 14.0), (4.4, 6.6, 4.0), material='paint', bevel=0.4, rot_z=a,
              uv_scale=UV)['forge_bevel_segments'] = 1
        F.cylinder(core, f'JawScrew{i}', (*polar(15.0, a), 13.7), (*polar(10.6, a), 12.4), 1.5, 1.2,
                   material='deadmetal.recess', segments=8, bevel=0, uv_scale=UV)

    F.boxes(core, 'JawPlates', [((*polar(17.0, a), 16.1), (3.6, 5.8, 0.4), a) for a in JAWS], material='hazard',
            uv_scale=0.16)

    # Between them, three eyes for the Rope.
    for i, a in enumerate(EYES):
        F.annulus(core, f'RopeEye{i}', polar(16.6, a), 1.5, 3.1, DECK - 0.1, 2.0, material='bare',
                  side_material='paint', segments=12, bevel=0)

    # The light: six blades let into the steps, each narrowing on its way to the slug.
    blades = []
    for a in SIDES:
        ends = [(15.0, 1.6, DECK + 0.35), (13.6, 1.4, DECK + 0.35), (9.4, 0.3, 3.0)]
        blades.append([(polar(r, a, -half), polar(r, a, half), z) for r, half, z in ends])
    bm = bmesh.new()
    for blade in blades:
        rows = [[bm.verts.new((*p, z)) for p in (left, right)] for left, right, z in blade]
        feet = [[bm.verts.new((*p, z - 1.4)) for p in (left, right)] for left, right, z in blade]
        for (a0, a1), (b0, b1), (c0, c1), (d0, d1) in zip(rows, rows[1:], feet, feet[1:]):
            bm.faces.new((a0, a1, b1, b0))
            bm.faces.new((c0, a0, b0, d0))
            bm.faces.new((a1, c1, d1, b1))
        bm.faces.new((feet[0][0], feet[0][1], rows[0][1], rows[0][0]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    core.add(F._new_object('FallLight', bm, core.slots(['glow_cyan.fall']), bevel=0, uv_scale=UV))
    glow = core.mat('glow_cyan.fall')
    glow.node_tree.nodes.get('Principled BSDF').inputs['Emission Strength'].default_value = 1.2

    # Its weight, on the plate nearest the reader.
    stamp(core, 'WeightStencil', [('9O T', 2.2, 0.16)], (0.0, 17.0), 'JawPlates', 'deadmetal.recess',
          specks=0, chip=0, bite=0, angle=math.pi)

    core.socket('SOCKET_Gravity_Core', (0, 0, SLUG_Z))
    core.socket_names = tuple(core.sockets)
    return core


if __name__ == '__main__':
    E.export_place(build().finish(), {
        'file': ASSET_ID, 'asset_id': ASSET_ID, 'parts_dir': 'hazard-totems',
        'new_place': True, 'lod_levels': (0,), 'no_collision': True,
    }, preview='--live' not in sys.argv)
