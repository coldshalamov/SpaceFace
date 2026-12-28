"""Massline freight gate. Blender Y-Z ring, +X through the clear bore.

Four transfer stations carry the bridge, generator and two landing decks. Eight
smaller compensators tension the split shell. A pair of bus rails in the open
trench feeds each travelling emitter. The glass galleries sit behind armoured
overhangs, out of the line of discharge.
"""
import json
import math
import os
import sys

import bmesh
from mathutils import Matrix, Vector

FORGE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, FORGE)
import forge as F  # noqa: E402

SHIP_ID = 'place_gate_jump_ring'
COLORS = {
    'paint': '#827b6a',       # faded bone enamel
    'paint2': '#283542',      # blue-steel ribs, also takes the Helios plate finish
    'stripe': '#15354d',      # deep marine blue
    'hazard': '#bb531d',      # oxide orange
    'gunmetal': '#626972',
    'dark': '#161a21',
    'glow_cyan': '#52c7d7',
    'glow_warm': '#ffd7a1',
}
N_SEG = 12
R_OUT, HX = 40.4, 6.0  # reference shell dimensions for the original marker lamps


def polar(r, a, x=0.0):
    return (x, r * math.cos(a), r * math.sin(a))


def boxes(s, name, items, material, bevel=0.0):
    """Local helper: many boxes in one part. items: (center, size[, (rx, ry, rz)])."""
    bm = bmesh.new()
    for it in items:
        c, sz = it[0], it[1]
        r = it[2] if len(it) > 2 else (0.0, 0.0, 0.0)
        rot = Matrix.Rotation(r[2], 4, 'Z') @ Matrix.Rotation(r[1], 4, 'Y') @ Matrix.Rotation(r[0], 4, 'X')
        m = Matrix.Translation(c) @ rot @ Matrix.Diagonal((sz[0], sz[1], sz[2], 1.0))
        bmesh.ops.create_cube(bm, size=1.0, matrix=m)
    return s.add(F._new_object(name, bm, s.slots([material]), bevel=bevel, smooth_angle=30.0))


def section(x, y, w, h, cut=0):
    """Cross section of a rolled section or a folded plate, with cut corners."""
    l, r = x - w / 2, x + w / 2
    b, t = y - h / 2, y + h / 2
    if not cut:
        return [(l, b), (r, b), (r, t), (l, t)]
    return [(l + cut, b), (r - cut, b), (r, b + cut), (r, t - cut),
            (r - cut, t), (l + cut, t), (l, t - cut), (l, b + cut)]


class Press:
    """Sweep a sheet along a bend or between two welds. All lengths in metres.

    Local x follows the jump axis, y is radius, z follows the circumference.
    A half turn mirrors a complete assembly without mirroring its normals.
    """
    def __init__(self):
        self.batches = {}

    def mesh(self, material, detail):
        key = (material, detail)
        if key not in self.batches:
            self.batches[key] = bmesh.new()
        return self.batches[key]

    def sweep(self, material, rings, detail):
        mesh = self.mesh(material, detail)
        prev = None
        for ring in rings:
            row = [mesh.verts.new(v) for v in ring]
            if prev is None:
                mesh.faces.new(row[::-1])
            else:
                for i in range(len(row)):
                    mesh.faces.new((prev[i-1], prev[i], row[i], row[i-1]))
            prev = row
        mesh.faces.new(prev)

    def arc(self, material, profile, half_span, steps=4, offset=0, detail=0):
        a0 = self.a + offset - half_span
        self.sweep(material, ([polar(r, a0 + 2 * half_span * k / steps, x) for x, r in profile]
                              for k in range(steps + 1)), detail)

    def part(self, material, xyz, size, cut=0, axis='Z', tilt=0, detail=0):
        # Chamfers lie in the plane normal to the extrusion.
        w, h, d = size
        if axis == 'X':
            w, h, d = h, d, w
        elif axis == 'Y':
            w, h, d = d, w, h
        profile = section(0, 0, w, h, cut)
        turn = Matrix.Rotation(self.a, 3, 'X')
        center = turn @ Vector(xyz)
        if tilt:
            turn = turn @ Matrix.Rotation(tilt, 3, axis)
        def ring(z):
            points = [(x, y, z) if axis == 'Z' else (z, x, y) if axis == 'X' else (y, z, x)
                      for x, y in profile]
            return [center + turn @ Vector(p) for p in points]
        self.sweep(material, (ring(-d/2), ring(d/2)), detail)

    def mark(self, material, xyz, w, h, side, axis='X', shear=0, detail=1):
        # Flush markings, lamp lenses and windows have no invisible backs.
        mesh = self.mesh(material, detail)
        turn = Matrix.Rotation(self.a, 3, 'X')
        q = []
        for u, v in section(0, 0, w, h):
            offset = (0, u, v + u * shear) if axis == 'X' else (u + v * shear, 0, -v)
            q.append(mesh.verts.new(turn @ (Vector(xyz) + Vector(offset))))
        mesh.faces.new(q if side > 0 else q[::-1])

    def finish(self, s):
        for (mat, tier), bm in self.batches.items():
            s.detail = tier
            s.add(F._new_object(f'Forging_{mat}_{tier}', bm, s.slots([mat]), bevel=0, smooth_angle=18))
        s.detail = 0


def drum(p, i):
    """Field winding, two opposing pressure shells, one occupied gallery."""
    repair = i in (1, 6, 10)
    working = -1 if i in (2, 3, 5, 6, 9) else 1
    # The black pressure vessel is exposed between the two massive shoulders.
    p.arc('dark', section(0, 36.55, 10.94, 7.26, .74), .203)
    for d in (-1, 1):
        # The hollow in the outer shoulder is the shadowed crew passage. The
        # chamfered return lip shields its occupants from the next coil.
        finish = 'hazard' if repair and d == working else 'stripe' if i in (3, 8) else 'paint'
        profile = [(1.45, 33.25), (2.35, 32.6), (4.98, 32.6), (6.21, 33.83),
                   (6.21, 35.43), (5.79, 35.93), (5.79, 39.02), (4.42, 40.39),
                   (4.42, 40.92), (4.04, 41.3), (1.98, 41.3), (1.45, 40.73)]
        p.arc(finish, [(x*d, r) for x, r in profile[::d]], .17)
        p.arc('paint2', section(d*3.61, 32.7, 3.24, 1.1, .32), .15)
        # Recessed discharge pipe and exposed supply cables in the crown trench.
        p.arc('gunmetal', section(d*.67, 40.59, 1.08, 1.18, .30), .202)
        p.arc('gunmetal', section(d*6.03, 37.49, .95, 3.49, .44), .162)
        p.arc('dark', section(d*6.48, 37.7, .32, 2.2), .154)
        p.arc('dark', section(d*6.22, 34.6, .19, .86), .155)
        p.arc('glow_cyan', section(d*6.34, 34.56, .11, .18), .078, 2, -.044*d)
        p.arc('dark', section(d*3.02, 41.32, 1.36, .15), .134)
        # Staggered gaskets keep the raised panels from reading as one belt.
        for z in (-1, 1):
            a = z*.145
            p.arc('gunmetal', section(d*3.24, 41.31, 3.54, .50, .17), .008, 1, a, 1)
        # The outer window panes are deliberately short, with shutters closed on
        # the sections immediately beside the power block.
        am = p.a
        for k in range(11):
            if (k + i + d) % 7 in (0, 4) or (i in (8, 9) and k < 6):
                continue
            p.a = am + (k-5)*.022
            p.mark('glow_warm', (d*3.02, 41.425, 0), .32, .54, 1, 'Y', detail=0)
        p.a = am
        # Alternating sealed bus cabinets and an open bank of angled louvers.
        p.part('paint2', (d*6.69, 37.53, working*2.57), (.66, 3.25, 5.29), .48, 'X')
        p.part(finish, (d*7.03, 37.53, working*2.57), (.24, 2.73, 4.78), .42, 'X')
        p.mark('stripe' if finish != 'stripe' else 'paint', (d*7.17, 37.53, working*3.62),
               2.72, .59, d, shear=.23)
        p.mark('dark', (d*7.17, 37.14, working*1.56), 1.24, 1.31, d)
        p.mark('glow_amber', (d*7.19, 37.2, working*1.56), .18, .74, d)
        if i in (1, 2, 8, 9):
            # Heavily loaded bridge/generator pairs have a diagonal web in
            # place of the cooling vanes. The feet bite into the duct wall.
            for z in (-1, 1):
                p.part('gunmetal', (d*6.76, 37.49, -working*2.8 + z*1.12),
                       (.74, 3.78, .42), axis='X', tilt=-z*.66)
        else:
            for k in range(6):
                p.part('gunmetal', (d*6.64, 37.62, -working*(.7 + .76*k)),
                       (.74, 1.95, .19), axis='Y', tilt=d*.47, detail=1)
        # Angular outriggers seen down the throat, with pistons to either
        # side of the travelling white tip. Leave the indexing path open.
        p.part('dark', (d*3.57, 32.21, 0), (2.09, .78, 7.1), .78, 'Y')
        p.part('gunmetal', (d*3.53, 31.88, 0), (.66, .79, 6.8), .19)
        for z in (-1, 1):
            p.part('hazard' if z == working else 'paint2', (d*3.51, 31.77, z*2.78),
                   (1.62, 1.27, 1.32), .39)
            p.part('gunmetal', (d*2.54, 30.88, z*.63), (.62, 3.89, .44),
                   axis='Z', tilt=-d*.72, detail=1)
            p.mark('dark', (d*3.51, 31.105, z*2.78), .88, .55, -1, 'Y')
        p.part('glow_cyan', (d*1.42, 30.60, 0), (.23, 2.30, .39), axis='Z', tilt=-d*.17)
    p.part('gunmetal', (0, 32.47, 0), (5.2, 1.66, 4.4), .75, 'Y')
    if i in (1, 2, 8, 9):
        for d in (-1, 1):
            p.part('gunmetal', (0, 41.49, d*2.6), (4.07, .78, .61), .19)
        return
    p.part('paint2', (0, 41.1, working*2.8), (3.64, .93, 2.95), .48, 'Y')
    p.part('hazard' if repair else 'gunmetal', (0, 41.52, working*2.8), (2.90, .41, 2.06), .25, 'Y')
    for z in (-1, 1):
        p.mark('dark', (0, 41.74, working*2.8 + .49*z), 1.98, .31, 1, 'Y')


def compensator(p, i):
    """A serviceable tension joint. The two jaws close over the drum ends."""
    primary = i % 3 == 0
    side = 1 if i in (0, 1, 4, 6, 7, 9, 11) else -1
    ro = 42.95 if primary else 42.18
    width = 7.52 if primary else 7.22
    paint = 'hazard' if primary else 'paint2'
    p.arc('dark', section(0, (32+ro)/2, 2*width-.4, ro-32, 1.48), .101, 4)
    # Pressure yoke. A notch running across the heel contains the cooler.
    for sign in (-1, 1):
        off = sign*.068
        p.arc(paint, section(0, (31.74+ro)/2, 2*width, ro-31.74, 1.52), .022, 2, off)
        p.arc('gunmetal', section(0, 36.61, 13.56, 9.84, 1.23), .011, 1, sign*.105)
        if primary:
            # Shielded coils visible only in the gaps between the clamps.
            p.arc('glow_cyan', section(0, 36.66, 13.38, 9.77, 1.16), .005, 1, sign*.118)
        # The jaw's end face has a round trunnion set in a deep two-step socket.
        x = sign*width
        p.part('paint2', (x, 37.41, 0), (.94, 6.29, 4.81), .96, 'X')
        p.part('dark', (x + sign*.48, 37.41, 0), (.31, 4.24, 4.24), 1.22, 'X')
        sealed = i in (2, 4, 8, 10)
        if sealed:
            p.part('stripe', (x + sign*.72, 37.41, 0), (.39, 3.85, 3.85), .83, 'X')
            for k in range(3):
                p.mark('hazard', (x + sign*.94, 37.41, .8*(k-1)), 2.09, .46, sign, shear=.46)
        else:
            p.part('gunmetal', (x + sign*.69, 37.41, 0), (.57, 3.65, 3.65), 1.07, 'X')
            p.part('hazard' if primary else 'stripe', (x + sign, 37.41, 0),
                   (.24, 2.94, 2.94), .85, 'X')
            p.part('dark', (x + sign*1.14, 37.41, 0), (.13, 1.83, 1.83), .53, 'X', detail=1)
            p.part('gunmetal', (x + sign*1.24, 37.41, 0), (.32, 1.31, 1.31), .37, 'X', detail=1)
            for z in (-1, 1):
                p.mark('paint', (x + sign*1.14, 37.41, z*1.25), .16, .39, sign)
        for z in (-1, 1):
            # Compression links run from the bearing pedestal onto the next drum.
            p.part('gunmetal', (sign*6.60, 34.05, 3.39*z), (1.06, 3.08, .76),
                   axis='X', tilt=-z*.92)
        p.mark('glow_amber', (x + sign*.48, 39.97, 0), .28, 1.37, sign, detail=0)
        # Inboard flange bolts and two exposed full-bore heat lines.
        p.part('gunmetal', (0, 31.77, .79*sign), (11.76, .98, .98), .28, 'X')
        p.part('paint2', (sign*4.98, 31.36, 0), (1.33, 1.41, 3.3), .34, 'Y')
        p.mark('paint', (sign*4.98, 30.635, 0), .25, 1.86, -1, 'Y')
    if i not in (0, 6):
        p.part('hazard' if i in (2, 7, 10) else 'stripe', (side*1.93, 31.49, 0),
               (3.74, 1.92, 3.56), .61, 'Y')
        p.part('dark', (side*1.93, 30.56, 0), (2.94, .32, 2.75), .42, 'Y')
        for k in range(3):
            p.mark('glow_cyan' if primary else 'gunmetal',
                   (side*1.93, 30.365, (k - 1)*.63), 1.9, .21, -1, 'Y')
    if primary:
        return  # generator, bridge or pad sits on this saddle
    # Louvres under a high rim, and a worn access ladder on only the live side.
    p.part('dark', (0, ro, 0), (9.83, .52, 3.68), .6, 'Y')
    for k in range(11):
        p.part('gunmetal', (k*.81-4.05, ro+.36, 0), (.21, .74, 2.86),
               axis='Z', tilt=side*.44, detail=1)
    for d in (-1, 1):
        p.part('gunmetal', (d*6.70, 42.04, 0), (1.17, .66, .83), detail=1)
        p.part('hazard' if side == d else 'paint2', (d*5.52, ro-.2, 0),
               (2.34, 1.68, 4.69), .44, 'Y')
        p.mark('dark', (d*5.52, ro+.655, 0), 1.5, 3.44, 1, 'Y')
        if side == d:
            for k in range(4):
                p.mark('hazard', (d*5.52, ro+.67, k*.75-1.1), 1.14, .29, 1, 'Y', shear=.34)
        else:
            p.mark('glow_warm', (d*5.52, ro+.67, side*1.16), 1.05, .27, 1, 'Y')


def service_decks(p):
    """Bridge on outriggers, an armoured cable ladder, flightside pad markings."""
    p.a = math.pi / 2
    p.part('stripe', (0, 47.66, 0), (17.32, .74, 13.17), 2.61, 'Y')
    p.part('dark', (0, 51.53, 0), (15.52, .45, 11.89), 2.35, 'Y')
    p.part('paint2', (0, 51.78, 0), (14.42, .33, 10.22), 1.94, 'Y')
    for d in (-1, 1):
        for z in (-1, 1):
            p.part('gunmetal', (d*7.32, 44.77, 3.86*z), (1.49, 5.55, 1.32),
                   axis='Z', tilt=-d*.18)
            p.part('hazard', (d*7.70, 46.06, 3.86*z), (1.63, .82, 1.56))
            p.part('gunmetal', (d*7.62, 44.8, z*1.80), (.76, 6.49, .51),
                   axis='X', tilt=z*.65)
        p.part('stripe', (d*5.16, 52.02, .56), (2.04, .76, 5.87), .51, 'Y')
        for k in range(5):
            p.mark('dark', (d*5.16, 52.425, -.79+k*.8), 1.43, .43, 1, 'Y')
        # Recesses carry a broken landing square; markers and crane centres
        # stay at the flight plane. At the crown local z points starboard.
        for sx in (-1, 1):
            for z in (-1, 1):
                p.mark('hazard', (-3 + sx*2.36, 1.011, d*45 + z*1.61), .24, 1.78, 1, 'Y')
                p.mark('hazard', (-3 + sx*1.43, 1.011, d*45 + z*2.36), 1.52, .24, 1, 'Y')


def preserve_collision(s):
    # The live hull is a 300-face decimation of the old model. Re-running the
    # convex hull operation on new trim would change its support points.
    path = os.path.join(FORGE, 'source_assets', 'jump-ring', 'collision.json')
    with open(path, encoding='utf-8') as source:
        guide = json.load(source)
    mesh = F.bpy.data.meshes.new('GateGuide')
    mesh.from_pydata(guide['vertices'], [], guide['triangles'])
    s.set_collision_mesh(F.bpy.data.objects.new('GateGuide', mesh))


def build():
    F.reset_scene()
    s = F.Ship(SHIP_ID, COLORS)
    preserve_collision(s)
    step = 2 * math.pi / N_SEG
    glow_tips = []
    p = Press()
    for i in range(N_SEG):
        gc = i * step
        am = gc + step / 2
        p.a = gc
        compensator(p, i)
        p.a = am
        drum(p, i)
        emitter = F.box(s, f'Emitter{i}', polar(30.6, am), (3.2, 2.6, 5.0), material='paint2',
                        rot=(am + math.pi / 2, 0, 0), taper=0.45, bevel=0.1)
        emitter['forge_bevel_segments'] = 1
        # ANI-15: the white tip is its own carriage block riding the prong's inner face —
        # a separate object so the index rig can slide it radially.
        F.box(s, f'EmitTip{i}', polar(28.35, am), (1.5, 1.05, 1.05), material='paint',
              rot=(am + math.pi / 2, 0, 0), taper=0.6, bevel=0.06)
        F.box(s, f'EmitTipGlow{i}', polar(27.72, am), (0.95, 0.72, 0.72), material='glow_cyan',
              rot=(am + math.pi / 2, 0, 0), bevel=0.04)
    service_decks(p)
    p.finish(s)

    # aperture pilots: two long emitters on the platform housings reach in toward the aperture and
    # carry the gate's emissive anchor (SOCKET_Emissive sits on the port one)
    for gc in (0.0, math.pi):
        F.box(s, f'Pilot{gc:.1f}', polar(29.6, gc), (3.6, 3.0, 6.4), material='paint2', rot=(gc + math.pi / 2, 0, 0),
              taper=0.5, bevel=0.1)
        glow_tips.append((polar(26.4, gc), (1.4, 1.0, 1.0), (gc + math.pi / 2, 0.0, 0.0)))
        for sx in (1, -1):
            glow_tips.append((polar(29.4, gc, sx * 1.75), (0.1, 0.6, 4.6), (gc + math.pi / 2, 0.0, 0.0)))
    boxes(s, 'EmitterGlow', glow_tips, 'glow_cyan')

    # --- control tower on the crown ---------------------------------------------------------------
    F.plate(s, 'TowerBase', [(7.5, 5.5), (-7.5, 5.5), (-7.5, -5.5), (7.5, -5.5)], z0=41.0, thickness=7.0,
            material='paint2', chamfer=0.6)
    F.plate(s, 'TowerDeck', [(8.8, 4.0), (6.0, 7.0), (-6.0, 7.0), (-8.8, 4.0), (-8.8, -4.0), (-6.0, -7.0),
                             (6.0, -7.0), (8.8, -4.0)], z0=48.0, thickness=3.6, material='paint', chamfer=0.7,
            top_material='paint')
    F.band(s, 'TowerDeck', (0, 0, 49.6), (0, 0, 1), 1.0, 'glass', min_facing=-1.0)
    F.band(s, 'TowerDeck', (0, 0, 0), (1, 0, 0), 1.2, 'stripe', facing=(0, 0, 1))
    tw = []
    for k in range(9):
        x = -7.0 + 14.0 * (k + 0.5) / 9
        tw += [((x, 7.02, 49.6), (1.0, 0.1, 0.6)), ((x, -7.02, 49.6), (1.0, 0.1, 0.6))]
    for k in range(5):
        y = -3.4 + 6.8 * (k + 0.5) / 5
        tw += [((8.82, y, 49.6), (0.1, 1.0, 0.6)), ((-8.82, y, 49.6), (0.1, 1.0, 0.6))]
    for z in (43.0, 45.0):
        for k in range(6):
            x = -6.0 + 12.0 * (k + 0.5) / 6
            tw += [((x, 5.52, z), (1.0, 0.1, 0.5)), ((x, -5.52, z), (1.0, 0.1, 0.5))]
    boxes(s, 'TowerWindows', tw, 'glow_warm')
    F.box(s, 'TowerRoof', (0, 0, 52.0), (7.0, 5.0, 1.0), material='paint2', bevel=0.15)
    F.dish(s, 'TowerDish', (-3.5, 2.0, 53.0), 1.8, 0.6, axis=(-0.4, 0.3, 0.86), material='paint')
    F.cylinder(s, 'TowerDishPost', (-3.5, 2.0, 52.4), (-3.5, 2.0, 53.2), 0.3, material='gunmetal', segments=10)
    F.cylinder(s, 'TowerMast', (2.5, -1.0, 52.4), (2.5, -1.0, 56.4), 0.25, 0.12, material='gunmetal', segments=8)
    F.light(s, 'TowerMastTip', (2.5, -1.0, 56.5), 'glow_red', size=0.5)
    F.beacon(s, 'Beacon', (0.0, 0.0, 52.5), size=0.8)

    # --- power block under the ring ----------------------------------------------------------------
    F.plate(s, 'PowerBlock', [(7.0, 6.0), (-7.0, 6.0), (-7.0, -6.0), (7.0, -6.0)], z0=-48.0, thickness=7.8,
            material='paint2', chamfer_bottom=0.8, chamfer=0.4)
    for k in range(9):
        y = -5.0 + 10.0 * (k + 0.5) / 9
        F.box(s, f'PowerFin{k}', (0, y, -45.0), (17.0, 0.18, 5.0), material='gunmetal', bevel=0.0)
    F.light(s, 'PowerLamp', (0, 0, -48.4), 'glow_red', size=0.6)
    F.band(s, 'PowerBlock', (0, 0, -47.2), (0, 0, 1), 0.5, 'hazard', min_facing=-1.0)

    # --- service platforms at the flight plane, port and starboard --------------------------------
    for sy in (1, -1):
        yo = sy * 45.0
        outline = [(9.5, 40.0), (9.5, 48.0), (6.5, 50.2), (-6.5, 50.2), (-9.5, 48.0), (-9.5, 40.0)]
        if sy < 0:
            outline = [(x, -y) for (x, y) in reversed(outline)]
        F.plate(s, f'Platform{sy}', outline, z0=-1.4, thickness=2.4, material='paint', chamfer=0.4,
                side_material='paint2')
        F.band(s, f'Platform{sy}', (0, yo + sy * 4.4, 0), (0, 1, 0), 0.6, 'hazard', facing=(0, 0, 1))
        F.panel(s, f'Platform{sy}', (-3.0, yo), (6.0, 6.0), 'paint2', inset=0.15, depth=-0.05)
        # hab module and a small crane on each platform
        F.box(s, f'Hab{sy}', (5.2, yo - sy * 0.5, 2.4), (5.0, 6.5, 3.6), material='paint', bevel=0.25)
        F.band(s, f'Hab{sy}', (5.2, 0, 0), (1, 0, 0), 0.8, 'stripe', inset=0.03, depth=0.04)
        hw = [((5.2 + dx, yo + sy * 2.78, 2.6), (0.8, 0.1, 0.5)) for dx in (-1.6, 0.0, 1.6)]
        hw += [((7.72, yo - sy * 0.5 + dy, 2.6), (0.1, 0.8, 0.5)) for dy in (-2.0, 0.0, 2.0)]
        boxes(s, f'HabWin{sy}', hw, 'glow_warm')
        F.cylinder(s, f'CranePost{sy}', (-7.0, yo + sy * 2.5, 1.0), (-7.0, yo + sy * 2.5, 6.0), 0.45,
                   material='hazard', segments=12)
        F.box(s, f'CraneJib{sy}', (-4.5, yo + sy * 2.5, 6.2), (6.5, 0.6, 0.6), material='hazard', bevel=0.05)
        F.cylinder(s, f'CraneCable{sy}', (-2.0, yo + sy * 2.5, 5.9), (-2.0, yo + sy * 2.5, 2.8), 0.05,
                   material='gunmetal', segments=6)
        F.box(s, f'CraneHook{sy}', (-2.0, yo + sy * 2.5, 2.6), (0.6, 0.6, 0.5), material='gunmetal', bevel=0.02)
        # pad lights
        pads = [((-3.0 + dx, yo + dy, 1.08), (0.35, 0.35, 0.12)) for dx in (-3.2, 3.2) for dy in (-3.2, 3.2)]
        boxes(s, f'PadLights{sy}', pads, 'glow_amber')
        F.light(s, f'Nav{sy}', (0.0, yo + sy * 5.3, 0.3), 'glow_red' if sy > 0 else 'glow_green', size=0.7)
        # platform braces up to the ring body
        for dx in (-7.0, 7.0):
            F.box(s, f'Brace{sy}{dx}', (dx, sy * 41.0, -2.4), (1.2, 4.5, 1.2), material='paint2', bevel=0.08,
                  rot=(sy * 0.5, 0, 0))
        F.work_lamp(s, f'PlatLamp{sy}', (8.6, yo + sy * 4.0, 1.3), aim=(0.4, -sy * 0.4, 0.8), size=0.8)

    s.detail = 1
    # amber marker lamps on the minor coil housings
    for i in (1, 2, 4, 5, 7, 8, 10, 11):
        gc = i * step
        F.light(s, f'CoilLamp{i}', polar(R_OUT + 2.0, gc, HX + 1.0), 'glow_amber', size=0.4)
        F.light(s, f'CoilLampB{i}', polar(R_OUT + 2.0, gc, -HX - 1.0), 'glow_amber', size=0.4)
    s.detail = 0
    return s


if __name__ == '__main__':
    import forge_export as E
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'animations'))
    import ANI_15  # noqa: E402
    import ANI_19  # noqa: E402
    import motion_bank  # noqa: E402
    ship = build().finish()
    _o = {o.name: o for o in ship.objects}
    ship.ani15_bank = ANI_15.build(ship, {
        'tips': [[_o[f'EmitTip{i}'], _o[f'EmitTipGlow{i}']] for i in range(12)],
    }, source_asset_id=E.fleet_spec(SHIP_ID)['asset_id'])
    ANI_19.build(ship, None, source_asset_id=None, bank=ship.ani15_bank)
    live = '--live' in sys.argv
    written = E.export_ship(ship, E.fleet_spec(SHIP_ID), preview=not live)
    if live:
        ship.ani15_bank.bake(
            [p for p, _t in written],
            out_path=os.path.join(motion_bank.MOTIONS_DIR, 'jump-ring.motion.json'))
