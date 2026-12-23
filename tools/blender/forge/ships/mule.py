"""Mule, "Right of Way": the ram truck.

Five words: a stolen snowplow with teeth. Plan read at the chase camera: a wide shallow ivory V with
three teeth, and a squat olive tractor behind it carrying two cargo saddle-pods. Read from behind (the
pilot's view): two tall ram towers rocking over the pods, a recessed cab between them, the blade tips
sticking out past both shoulders, and a stern with a scowl.

The blade is a rigid part of its own (motion group `mule_blade`): a real contact (`blade:struck`)
drives it back into its rams, and the towers (`mule_towers`) rock with it. Its plan is measured into
the pilot's collision (tooth 9.2, tips 6.8 / 5.2); `blade.halfWidth` in src/data/ships.js is the 5.2.
"""
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import forge as F  # noqa: E402
import forge_export as E  # noqa: E402
import stencil  # noqa: E402
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'animations'))
import ANI_38  # noqa: E402

SHIP_ID = 'mule'
COLORS = {
    'paint': '#515c2d',         # olive drab
    'paint.primer': '#74371d',  # red-oxide panels off another truck
    'paint2': '#bbb094',        # dirty ivory: cargo lids and the blade's face
    'stripe': '#90cc10',        # acid green
    'hazard': '#b88a22',
    'gunmetal': '#565b60',
    'dark': '#101113',
    'bare.heat': '#7d6350',     # heat-stained steel: bells and shrouds
    'bare': '#b4b8b8',          # the lip, the ram rods and the tooth nobody painted
}

PY = 2.25          # saddle-pod centre line
POD_X0, POD_X1 = -5.0, 3.5
POD_W, POD_H = 1.95, 2.0
RIBS = (-3.1, -0.75, 1.6)

# --- the blade: plan and section ---------------------------------------------------------------------
TIP_Y = 5.2                      # half the blade's width
LIP_C, LIP_T = 8.42, 6.72        # lip X at the centre and at the tips (the teeth reach further)
LIP_Z = -1.15
BLADE_T = 0.16                   # sheet thickness
# Section from the lip up: (height share, set-back from the lip). A moldboard: scooped, curled over.
SECTION = ((0.0, 0.0), (0.10, 0.30), (0.24, 0.64), (0.42, 0.95), (0.60, 1.14), (0.78, 1.24), (0.92, 1.24), (1.0, 1.16))


def lip_x(y):
    k = abs(y) / TIP_Y
    return LIP_C + (LIP_T - LIP_C) * k ** 1.12


def top_z(y):
    """2.6 m at the centre; the cheeks sweep up so the pilot sees both tips from behind."""
    k = min(1.0, max(0.0, (abs(y) - 1.9) / (TIP_Y - 1.9)))
    return 1.45 + 1.2 * k * k * (3 - 2 * k)


def face(y, t, lift=0.0):
    """Point on the blade's face at span y, height share t, `lift` metres proud of it."""
    t = min(1.0, max(0.0, t))
    for (t0, b0), (t1, b1) in zip(SECTION, SECTION[1:]):
        if t <= t1:
            k = (t - t0) / (t1 - t0)
            back, slope = b0 + (b1 - b0) * k, (b1 - b0) / (t1 - t0)
            break
    h = top_z(y) - LIP_Z
    n = Vector((h, slope)).normalized()      # outward normal in the (x, z) section
    return Vector((lip_x(y) - back + n.x * lift, y, LIP_Z + h * t + n.y * lift))


def mesh_part(s, name, bm, finishes, bevel=0.03, smooth=35.0, uv_scale=1.0):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return s.add(F._new_object(name, bm, s.slots(finishes), bevel=bevel, smooth_angle=smooth, uv_scale=uv_scale))


def moldboard(s, name, spans=20):
    """The curved sheet, both cheeks in one mesh: ivory face scoured bare along the bottom, dark back."""
    bm = bmesh.new()
    ys = [-TIP_Y + 2 * TIP_Y * i / spans for i in range(spans + 1)]
    grids = [[[bm.verts.new(face(y, t, lift)) for t, _ in SECTION] for y in ys] for lift in (0.0, -BLADE_T)]
    front, back = grids
    n = len(SECTION)
    for i in range(spans):
        back_mat = 0 if abs(ys[i] + ys[i + 1]) / 2 > 3.4 else 1     # ivory where it shows past the shoulders
        for k in range(n - 1):
            bm.faces.new((front[i][k], front[i + 1][k], front[i + 1][k + 1], front[i][k + 1])).material_index = 0 if k else 2
            bm.faces.new((back[i][k], back[i][k + 1], back[i + 1][k + 1], back[i + 1][k])).material_index = back_mat
        for k in (0, n - 1):
            bm.faces.new((front[i][k], front[i + 1][k], back[i + 1][k], back[i][k]))
    for i in (0, spans):
        for k in range(n - 1):
            bm.faces.new((front[i][k], front[i][k + 1], back[i][k + 1], back[i][k]))
    return mesh_part(s, name, bm, ['paint2', 'dark', 'bare'], bevel=0.0, smooth=40.0, uv_scale=0.5)


def spray(s, name, strokes, finish, seed, flecks=0, lift=0.02):
    """Spray-can marks on the blade's face. strokes: (points [(y, t)], width m[, taper]). One mesh."""
    rng = random.Random(seed)
    bm = bmesh.new()

    def uv(y, t):
        return Vector((y, t * (top_z(y) - LIP_Z)))

    def put(p):
        return bm.verts.new(face(p.x, p.y / (top_z(p.x) - LIP_Z), lift))

    for pts, width, *rest in strokes:
        taper = rest[0] if rest else 1.0
        line = [uv(*p) for p in pts]
        rows = []
        for i, p in enumerate(line):
            d = (line[min(i + 1, len(line) - 1)] - line[max(i - 1, 0)]).normalized()
            k = i / max(1, len(line) - 1)
            w = width * (1 + (taper - 1) * k) * rng.uniform(0.92, 1.08) / 2
            side = Vector((-d.y, d.x)) * w
            rows.append((put(p + side), put(p - side)))
        for (a, b), (c, d) in zip(rows, rows[1:]):
            bm.faces.new((a, b, d, c))
        for _ in range(flecks):
            c = rng.choice(line) + Vector((rng.uniform(-1, 1), rng.uniform(-1, 1))) * width * 1.5
            r = rng.uniform(0.02, 0.05)
            bm.faces.new([put(c + Vector((math.cos(a), math.sin(a))) * r) for a in (0.3, 2.4, 4.5)])
    bm.normal_update()
    for f in bm.faces:
        if f.normal.x < 0:
            f.normal_flip()
    return s.add(F._new_object(name, bm, s.slots([finish]), bevel=0.0, smooth_angle=40.0))


def tooth(s, name, y, tip, width, finish, worn=0.45):
    """One ripper tooth: a shank bolted up the blade's face, thinning to a chisel tip at X=`tip`."""
    root = lip_x(y)
    crest = [face(y, t, 0.26) for t in (0.31, 0.22, 0.13)]
    outline = [(root - 0.55, LIP_Z - 0.22), (tip - 0.42, LIP_Z - 0.12), (tip, LIP_Z + 0.16), (tip - 0.05, LIP_Z + 0.34)]
    outline += [(p.x + 0.05, p.z) for p in reversed(crest)] + [(face(y, 0.31).x - 0.1, face(y, 0.33).z)]
    F.plate_v(s, name, outline, y - width / 2, width, material=finish, bevel=0.05)
    me = bpy.data.objects[name].data
    for v in me.vertices:   # pinch the plan toward the tip
        k = min(1.0, max(0.0, (v.co.x - (root - 0.25)) / (tip - root + 0.25)))
        v.co.y = y + (v.co.y - y) * (1 - 0.62 * k)
    if finish != 'bare':
        F.band(s, name, (tip, 0, 0), (1, 0, 0), worn * 2, 'bare')


def ram(s, name, p0, p1, split, r, mirror=True, barrel='gunmetal', rod='bare'):
    """A hydraulic ram p0 -> p1: barrel for `split` of its length, collar, bright rod. Returns its rod."""
    a, b = Vector(p0), Vector(p1)
    m = a.lerp(b, split)
    d = (b - a).normalized()
    F.cylinder(s, name, a, m, r, material=barrel, segments=20, mirror=mirror)
    F.cylinder(s, name + 'Collar', m - d * 0.2, m + d * 0.1, r * 1.22, material='dark', segments=20, mirror=mirror)
    F.cylinder(s, name + 'Rod', a.lerp(b, split * 0.55), b, r * 0.56, material=rod, segments=16, mirror=mirror)


def build_blade(s):
    """Everything that moves with the blade."""
    first = len(s.objects)
    moldboard(s, 'Blade')
    # One acid slash down each cheek, outboard of the grin.
    for sgn in (1, -1):
        F.band(s, 'Blade', (0, sgn * 4.0, 0.3), (0, sgn * 0.9, 0.44), 0.62, 'stripe', facing=(1, 0, 0.35), min_facing=0.1,
               region=(('y', sgn * 2.7, sgn * 5.2),))
    # Tip plates: thick, standing proud all round, so the cheeks end in an edge and not a sheet.
    ring = [face(TIP_Y, t, 0.10) for t, _ in SECTION] + [face(TIP_Y, t, -0.54) for t, _ in reversed(SECTION)]
    outline = [(p.x, p.z) for p in ring]
    F.plate_v(s, 'TipPlate', outline, TIP_Y - 0.2, 0.2, material='paint2', bevel=0.05, mirror=True)
    # The bare lip: thick replaceable segments between the teeth, one of them a shade out of line.
    for sgn in (1, -1):
        for i, (y0, y1) in enumerate(((0.76, 2.18), (3.62, 5.16))):
            a, b = Vector((lip_x(y0), sgn * y0, 0)), Vector((lip_x(y1), sgn * y1, 0))
            c = (a + b) / 2
            slip = 0.07 if (sgn, i) == (1, 1) else 0.0
            F.box(s, f'Lip{sgn}{i}', (c.x + 0.02 + slip, c.y, LIP_Z - 0.02), (0.52, (b - a).length, 0.34), material='bare',
                  bevel=0.05, rot_z=math.atan2(-(b.x - a.x), (b.y - a.y)))
    tooth(s, 'ToothCentre', 0.0, 9.2, 1.5, 'stripe')
    tooth(s, 'ToothPort', 2.9, 8.22, 1.4, 'stripe')
    tooth(s, 'ToothStarboard', -2.9, 8.22, 1.85, 'bare')     # the replacement, off a bigger truck
    # Half a grin on each cheek; the centre tooth is the nose.
    for sgn in (1, -1):
        arc = [(sgn * (0.42 + 2.75 * k), 0.40 + 0.27 * k ** 2.2) for k in (i / 10 for i in range(11))]
        ticks = [([(y, t - 0.10), (y + sgn * 0.04, t + 0.09)], 0.08) for (y, t) in arc[1:10:2]]
        corner = [([(sgn * 2.92, 0.73), (sgn * 3.38, 0.62)], 0.15)]
        eye = sgn * 1.42
        cross = [([(eye - 0.34, 0.72), (eye + 0.34, 0.95)], 0.17), ([(eye - 0.34, 0.95), (eye + 0.34, 0.72)], 0.17)]
        drips = [([(sgn * y, t), (sgn * (y + 0.02), t - d)], 0.08, 0.4) for y, t, d in ((1.95, 0.46, 0.13), (1.62, 0.76, 0.17))]
        spray(s, f'Grin{sgn}', [(arc, 0.22, 0.85)] + ticks + corner + cross + drips, 'dark', seed=7 + sgn, flecks=2)
    # Scars: what the last few of them left, scraped to the metal from the lip up.
    scars = [(-3.9, 0.52, 0.3), (-3.55, 0.36, 0.2), (-1.9, 0.30, 0.25), (1.75, 0.34, -0.2), (3.75, 0.44, -0.3), (4.6, 0.60, -0.2),
             (0.95, 0.26, 0.1)]
    spray(s, 'Scars', [([(y, 0.08), (y + lean * 0.5, top * 0.6), (y + lean, top)], 0.13, 0.25) for y, top, lean in scars],
          'bare', seed=3, lift=0.012)
    # Rolled top edge: the ivory line you see from behind.
    rim = [face(-TIP_Y + 2 * TIP_Y * i / 14, 1.0, -0.08) for i in range(15)]
    F.beams(s, 'TopRim', list(zip(rim, rim[1:])), 0.3, 'paint2', h=0.22)
    # Back of the blade: ribs, a box beam along each cheek, ram brackets.
    for y in (1.25, 3.0, 4.35):
        back = [face(y, t, -0.1) for t, _ in SECTION[1:]]
        outline = [(p.x, p.z) for p in back] + [(back[-1].x - 0.12, back[-1].z), (back[4].x - 0.42, 0.55), (back[4].x - 0.42, -0.35),
                                                (back[0].x - 0.35, back[0].z)]
        F.plate_v(s, f'BackRib{y}', outline, y - 0.07, 0.14, material='dark', bevel=0.02, mirror=True)
    beam = [((lip_x(0) - 1.32, 0.0, 0.2), (lip_x(TIP_Y) - 1.3, sgn * (TIP_Y - 0.1), 0.55)) for sgn in (1, -1)]
    F.beams(s, 'BackBeam', beam, 0.42, 'dark', h=0.5)
    # Main rams: tower heads to the top of the blade. The whole ram travels; the towers rock with it.
    ram(s, 'MainRam', (2.24, 2.2, 2.62), (5.85, 2.75, 1.35), 0.58, 0.38, barrel='paint2')
    F.box(s, 'RamBracket', (5.82, 2.75, 1.3), (0.55, 0.62, 0.5), material='dark', bevel=0.04, mirror=True)
    # Inner sleeves of the two push arms, and the cheek ram rods.
    F.beams(s, 'PushSleeve', [((4.0, 1.75, -0.35), (6.95, 2.05, -0.25))], 0.34, 'bare', bevel=0.02, mirror=True)
    F.cylinder(s, 'CheekRod', (3.9, 3.0, 0.1), (5.75, 4.3, 0.5), 0.13, material='bare', segments=14, mirror=True)
    # Width markers on the tips: the nav lights are out where the truck ends.
    tip = face(TIP_Y, 1.0, -0.25)
    F.light(s, 'NavPort', (tip.x, TIP_Y - 0.1, tip.z + 0.05), 'glow_red', size=0.2)
    F.light(s, 'NavStarboard', (tip.x, -TIP_Y + 0.1, tip.z + 0.05), 'glow_green', size=0.2)
    s.detail = 2
    F.box(s, 'Bumper', (6.8, 0.0, 0.95), (0.3, 1.5, 0.5), material='dark', bevel=0.04, rot=(0, -0.12, 0))
    s.detail = 0
    s.hook_part('HOOK_ARMOR_BUMPER', bpy.data.objects['Bumper'])
    return s.objects[first:]


def build_towers(s):
    """The two ram towers on the pods: A-frames that rock back when the blade is hit."""
    first = len(s.objects)
    side = [(1.45, 1.0), (3.05, 1.0), (2.6, 2.75), (2.38, 2.98), (2.08, 2.98), (1.86, 2.75)]
    for y in (PY - 0.62, PY + 0.40):
        F.plate_v(s, f'TowerCheek{y}', side, y, 0.2, material='gunmetal', bevel=0.04, mirror=True)
    F.cylinder(s, 'TowerPin', (2.24, PY - 0.72, 2.62), (2.24, PY + 0.70, 2.62), 0.17, material='gunmetal', segments=16, mirror=True)
    F.box(s, 'TowerWeb', (1.82, PY - 0.01, 1.72), (0.16, 0.9, 1.15), material='gunmetal', bevel=0.02, rot=(0, 0.23, 0), mirror=True)
    return s.objects[first:]


def build_truck(s):
    # --- frame and cab -----------------------------------------------------------------------------
    F.box(s, 'Frame', (-1.7, 0.0, -0.1), (9.6, 1.35, 1.0), material='dark', bevel=0.05)
    F.box(s, 'SpineShell', (-0.9, 0.0, 0.62), (6.4, 1.05, 0.55), material='paint', bevel=0.12)
    cab = [(1.95, -0.75), (5.55, -0.75), (5.95, -0.35), (5.95, 0.42), (5.6, 0.82), (4.75, 0.98), (4.05, 1.62), (2.25, 1.72),
           (1.95, 1.4)]
    F.plate_v(s, 'Cab', cab, -1.28, 2.56, material='paint', bevel=0.13)
    F.panel(s, 'Cab', (3.05, 0.0), (1.05, 1.7), 'paint.primer', inset=0.04, depth=0.03)
    F.box(s, 'Windshield', (4.42, 0.0, 1.33), (0.78, 2.0, 0.08), material='glass', bevel=0.02, rot=(0, 0.74, 0))
    F.box(s, 'SideGlass', (3.25, 1.29, 1.1), (1.2, 0.06, 0.46), material='glass', bevel=0.01, mirror=True)
    # Welded bars over the glass, and the visor somebody cut from a road sign.
    F.beams(s, 'GlassBars', [((4.03, y, 1.72), (4.80, y, 1.03)) for y in (-0.72, -0.24, 0.24, 0.72)], 0.09, 'gunmetal', h=0.1)
    F.box(s, 'Visor', (4.12, 0.0, 1.76), (0.62, 2.3, 0.07), material='gunmetal', bevel=0.02, rot=(0, 0.12, 0))
    # Hood: a black well with a blower standing out of it.
    F.box(s, 'HoodWell', (5.25, 0.0, 0.93), (0.72, 1.5, 0.12), material='dark', bevel=0.02, rot=(0, 0.2, 0))
    F.box(s, 'Blower', (5.2, 0.0, 1.14), (0.62, 0.9, 0.42), material='bare.heat', bevel=0.05, taper=0.85)
    F.box(s, 'BlowerMouth', (5.44, 0.0, 1.2), (0.2, 0.68, 0.2), material='dark', bevel=0.0)
    # Mule ears, laid back.
    for y in (0.98, -0.98):
        F.box(s, f'Ear{y}', (2.5, y, 2.08), (0.44, 0.14, 1.15), material='paint', bevel=0.03, taper=0.35,
              rot=(0.0, -0.75, 0.0))
    # Push arms: outer sleeves out of the pods, trussed to the frame; cheek ram barrels.
    F.beams(s, 'PushArm', [((2.6, 1.6, -0.4), (5.2, 1.87, -0.31))], 0.52, 'gunmetal', bevel=0.03, mirror=True)
    F.truss(s, 'Yoke', (3.3, 2.75, -0.35), (5.5, 1.9, -0.3), 0.42, 3, 'gunmetal', mirror=True)
    F.cylinder(s, 'CheekRam', (3.3, 2.58, 0.0), (4.75, 3.6, 0.28), 0.25, material='gunmetal', segments=18, mirror=True,
               cap_material='dark')

    # --- saddle pods ---------------------------------------------------------------------------------
    cx = (POD_X0 + POD_X1) / 2
    F.box(s, 'Pod', (cx, PY, 0.0), (POD_X1 - POD_X0, POD_W, POD_H), material='paint', bevel=0.2, mirror=True)
    # Port: two lids, one off a different truck. Starboard: one long lid with the name on it.
    F.panel(s, 'Pod', (-1.92, PY), (1.95, 1.4), 'paint2', inset=0.05, depth=0.05)
    F.panel(s, 'Pod', (0.42, PY), (1.95, 1.4), 'paint.primer', inset=0.05, depth=0.05)
    F.panel(s, 'Pod_M', (-0.75, -PY), (4.4, 1.4), 'paint2', inset=0.05, depth=0.05)
    # End bays are black wells with the works showing.
    for tag, x0, x1 in (('Aft', POD_X0 + 0.25, RIBS[0] - 0.2), ('Fwd', RIBS[2] + 0.25, POD_X1 - 0.25)):
        xm, sx = (x0 + x1) / 2, x1 - x0
        F.box(s, f'Well{tag}', (xm, PY, POD_H / 2), (sx, 1.35, 0.08), material='dark', bevel=0.0, mirror=True)
        F.beams(s, f'WellBars{tag}', [((x0 + sx * k, PY - 0.72, 1.07), (x0 + sx * k, PY + 0.72, 1.07)) for k in (0.18, 0.5, 0.82)],
                0.13, 'gunmetal', h=0.12, mirror=True)
    # Outboard walls: slab side armour over a black gap, one slab gone.
    yw = PY + POD_W / 2
    F.box(s, 'WallWell', (cx, yw, 0.0), (7.2, 0.06, 1.3), material='dark', bevel=0.0, mirror=True)
    for sgn in (1, -1):
        for i, (a, b) in enumerate(((-4.75, -3.2), (-3.0, -0.85), (-0.65, 1.5), (1.7, 3.25))):
            if (sgn, i) == (-1, 2):
                F.beams(s, 'GapStruts', [((a, -yw - 0.03, -0.5), (b, -yw - 0.03, 0.5)), ((a, -yw - 0.03, 0.5), (b, -yw - 0.03, -0.5))],
                        0.14, 'gunmetal')
                continue
            fin = 'paint.primer' if (sgn, i) == (1, 1) else 'paint'
            F.box(s, f'Side{sgn}{i}', ((a + b) / 2, sgn * (yw + 0.12), 0.0), (b - a, 0.2, 1.5), material=fin, bevel=0.07)
    # Dogs over the slab seams. They also keep the flank's outline in the far tiers.
    for x in (-3.05, -0.6, 1.6):
        F.box(s, 'Dog', (x, yw + 0.13, 0.42), (0.56, 0.24, 0.3), material='gunmetal', bevel=0.0, mirror=True)
    # Straps over the frame: the pods hang on it.
    for i, x in enumerate(RIBS):
        F.box(s, f'Strap{i}', (x, 0.0, 1.06), (0.36, 2 * PY - 1.2, 0.2), material='gunmetal', bevel=0.03)
        F.box(s, f'Yoke{i}', (x, 0.0, -0.2), (0.5, 2 * PY - 0.6, 0.7), material='gunmetal', bevel=0.03)
    # Tower feet and the buffers they rock back into.
    F.box(s, 'TowerFoot', (2.2, PY, 1.06), (2.2, 1.35, 0.22), material='dark', bevel=0.03, mirror=True)
    ram(s, 'Buffer', (0.35, PY, 1.25), (1.85, PY, 2.1), 0.5, 0.27, rod='bare.heat')

    # --- the stern: a second face ----------------------------------------------------------------------
    F.box(s, 'EngineBlock', (-5.95, 0.0, 0.1), (2.1, 2.5, 2.0), material='dark', bevel=0.08)
    F.nozzle(s, 'MainNozzle', (-8.18, 0.0, -0.12), 0.98, 1.7, material='bare.heat', segments=36, bell=1.22)
    F.ring(s, 'MainShroud', (-7.25, 0.0, -0.12), 1.18, 0.12, material='gunmetal', segments=32, sides=8)
    s.hook('HOOK_DRIVE_CORE', (-8.2, 0.0, -0.12))
    F.nozzle(s, 'PodNozzle', (-6.15, PY, 0.42), 0.55, 1.15, material='bare.heat', mirror=True, bell=1.28)
    # Brows over the two upper bells, inner ends down: it scowls at whatever is behind it.
    F.box(s, 'Brow', (-5.8, PY - 0.05, 1.42), (1.7, 2.4, 0.38), material='paint2', bevel=0.08, rot=(0.36, 0.0, 0.0),
          mirror=True, mirror_flip=True)
    # Shell cheeks either side of the bell, a tail bar, and the clevis the haul drags from.
    F.box(s, 'EngineCheek', (-6.2, 1.36, 0.0), (1.9, 0.24, 1.7), material='paint', bevel=0.08, mirror=True, rot_z=0.0)
    F.box(s, 'TailBar', (-6.75, 0.0, -1.12), (0.42, 5.9, 0.34), material='bare.heat', bevel=0.06)
    F.beams(s, 'TailBarArms', [((-6.75, 2.3, -1.1), (-4.8, 2.3, -0.7))], 0.3, 'gunmetal', mirror=True)
    s.detail = 1
    F.box(s, 'TailLamp', (-6.98, 2.62, -1.12), (0.06, 0.34, 0.16), material='glow_amber.beacon', bevel=0.0, mirror=True)
    s.detail = 0

    # --- one gun on the roof, over the blade --------------------------------------------------------
    F.cylinder(s, 'TurretRing', (3.05, 0.0, 1.66), (3.05, 0.0, 1.9), 0.55, material='gunmetal', segments=24)
    F.box(s, 'TurretHead', (3.15, 0.0, 2.08), (1.15, 0.62, 0.44), material='gunmetal', bevel=0.06, taper=0.85)
    F.cylinder(s, 'Gun', (3.6, 0.0, 2.1), (6.5, 0.0, 2.1), 0.1, material='gunmetal', segments=14)
    F.cylinder(s, 'GunJacket', (3.7, 0.0, 2.1), (5.3, 0.0, 2.1), 0.17, material='gunmetal', segments=14)

    s.detail = 2     # LOD0 only: each is a draw of its own
    F.antenna(s, 'Mast', (2.2, -1.12, 1.55), 1.5, tip=None)
    F.sensor_dome(s, 'Dome', (2.35, 0.62, 1.72), 0.24, lens=None)
    s.detail = 1
    # Two lamps on the visor. One works.
    F.cylinder(s, 'LampCan', (4.05, 0.82, 1.98), (4.32, 0.82, 1.98), 0.17, material='gunmetal', segments=16, mirror=True,
               cap_material='dark')
    F.cylinder(s, 'Lamp', (4.30, 0.82, 1.98), (4.36, 0.82, 1.98), 0.12, material='glow_amber.beacon', segments=14, bevel=0.0)
    stencil.stamp(s, 'NamePlate', [('RIGHT OF', 0.55, 0.16), ('WAY', 0.55, 0.16)], (-1.45, -PY), 'Pod_M', finish='dark',
                  line_gap=0.12, angle=math.pi)
    s.detail = 0

    parts = {o.name: o for o in s.objects}
    s.hook_part('HOOK_SECONDARY_TURRET', *(parts[n] for n in ('TurretRing', 'TurretHead', 'Gun', 'GunJacket')))
    s.hook_part('HOOK_SECONDARY_MAST', parts['Mast_Mast'], parts['Mast_Foot'])
    s.hook_part('HOOK_SENSOR_DOME', parts['Dome'])


# Clip, length, and its keys: (seconds, blade travel in metres, yaw toward port in radians).
BLADE_CLIPS = (
    # Out for exactly as long as the charge can throw (`armS` in src/data/ships.js).
    ('blade_arm', 0.65, ((0.0, 0.0, 0.0), (0.07, 0.24, 0.0), (0.55, 0.20, 0.0), (0.65, 0.0, 0.0))),
    ('blade_hit', 0.22, ((0.0, 0.0, 0.0), (0.034, -0.35, 0.0), (0.17, 0.05, 0.0), (0.22, 0.0, 0.0))),
    ('blade_hit_port', 0.22, ((0.0, 0.0, 0.0), (0.034, -0.17, 0.035), (0.17, 0.03, -0.006), (0.22, 0.0, 0.0))),
    ('blade_hit_starboard', 0.22, ((0.0, 0.0, 0.0), (0.034, -0.17, -0.035), (0.17, 0.03, 0.006), (0.22, 0.0, 0.0))),
    # Too heavy: both rams run out of stroke, hang there, and creep back.
    ('blade_stopped', 0.7, ((0.0, 0.0, 0.0), (0.05, -0.6, 0.0), (0.2, -0.55, 0.0), (0.55, -0.06, 0.0), (0.7, 0.0, 0.0))),
)
BLADE_EVENTS = {
    'ship:dash': 'blade_arm', 'blade:struck': 'blade_hit', 'blade:struckPort': 'blade_hit_port',
    'blade:struckStarboard': 'blade_hit_starboard', 'blade:stopped': 'blade_stopped',
}
TOWER_RISE = 1.62      # tower pivot to ram pin


def build():
    F.reset_scene()
    s = F.Ship(SHIP_ID, COLORS)
    s.lod_ratios = {1: 0.373, 2: 0.163}     # inside the tiers this hull already shipped
    build_truck(s)
    towers = build_towers(s)
    blade = build_blade(s)
    # The published sockets. The muzzle rose to the barrel's end above the blade; the drive and trails follow the bell.
    s.socket('SOCKET_Weapon_Front', (7.63, 0.0, 2.1))
    s.socket('SOCKET_Mining_Front', (7.53, 0.0, 1.9))
    s.socket('SOCKET_Camera_Focus', (1.247, 0.0, 0.612))
    s.socket('SOCKET_Tether_Massline', (-3.598, 0.0, 1.137))
    s.socket('SOCKET_Trail_Main', (-8.22, 0.0, -0.12))
    s.socket('SOCKET_Trail_Port', (-8.22, 0.8656, -0.12))
    s.socket('SOCKET_Trail_Starboard', (-8.22, -0.8656, -0.12))
    s.socket('SOCKET_Utility_Dorsal', (-0.045, 0.0, 1.2))
    s.socket('SOCKET_Cargo_Ventral', (-0.045, 0.0, -1.0))
    s.socket('SOCKET_RCS_Port', (-0.045, 2.0776, 0.612))
    s.socket('SOCKET_RCS_Starboard', (-0.045, -2.0776, 0.612))

    bank = s.ani38_bank = ANI_38.build(s, list(s.objects), source_asset_id=E.fleet_spec(SHIP_ID)['asset_id'])
    s.motion_group('mule_blade', (7.0, 0.0, 0.0), blade, parent='hull_core')
    s.motion_group('mule_towers', (2.24, 0.0, 1.0), towers, parent='hull_core')
    for name, length, keys in BLADE_CLIPS:
        clip = bank.clip(name, length)
        for t, travel, yaw in keys:
            clip.key('mule_blade', t, loc=(7.0 + travel, 0.0, 0.0), rot=(0.0, 0.0, yaw))
            clip.key('mule_towers', t, loc=(2.24, 0.0, 1.0), rot=(0.0, travel / TOWER_RISE, 0.0))
    bank.events.update(BLADE_EVENTS)
    return s


if __name__ == '__main__':
    ship = build().finish()
    live = '--live' in sys.argv
    written = E.export_ship(ship, E.fleet_spec(SHIP_ID), preview=not live)
    if live:
        ANI_38.bake_ship_banks(ship, written, bank_key=E.fleet_spec(SHIP_ID)['file'].replace('_', '-'))
