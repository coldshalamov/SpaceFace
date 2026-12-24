"""Ascendant Choir Zealot. A folding porcelain shield around a single exposed heart."""
import math
import os
import sys
import bmesh

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, 'animations'))
import forge as F
import forge_export as E
import ANI_38

SHIP_ID = 'ashline_choir_bell'
COLORS = {
    'paint': '#58194f', 'paint2': '#1c1126', 'bare': '#d1acc2',
    'stripe': '#c9b9a5', 'hazard': '#bd704b', 'glow_drive': '#ff9ee8',
    'glow_cyan.sodium': '#ff28a6',
}
PINK = 'glow_cyan.sodium'


def crescent(s, name, start, end, steps, profile):
    """Sweep one closed section over a double-curved shield. The horns taper in all three axes.
    Each profile vertex names the finish on the strip leading to the next vertex.
    """
    bm = bmesh.new()
    finishes = list(dict.fromkeys(m for _, _, m in profile))
    rows = []
    for i in range(steps + 1):
        u = start + (end - start) * i / steps
        a = math.radians(102 * u)
        # A broad dome at the boss shrinks to a hooked, almost knife-thin tip.
        breadth = 3.75 - 1.72 * u**2 - 1.8 * u**6
        crown = 1 - .56 * u**2
        row = []
        for d, h, _ in profile:
            r = 5.45 - d * breadth
            row.append(bm.verts.new((-.14 + r * math.cos(a), .93 * r * math.sin(a),
                                     h * crown - .24 * u**2)))
        if rows:
            prev = rows[-1]
            for j, (_, _, mat) in enumerate(profile):
                k = (j + 1) % len(row)
                face = bm.faces.new((prev[j], prev[k], row[k], row[j]))
                face.material_index = finishes.index(mat)
        rows.append(row)
    bm.faces.new(rows[0])
    bm.faces.new(rows[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    s.add(F._new_object(name, bm, s.slots(finishes), bevel=.012, smooth_angle=30))


def shield(s):
    # The light sits in a dark trench between the ivory striker and the lacquer.
    crescent(s, 'Bell', -1, 1, 72, [
        (0, -.09, 'stripe'), (0, .18, 'stripe'), (.047, .4, 'stripe'),
        (.093, .46, 'paint2'), (.102, .31, PINK), (.168, .35, 'paint2'),
        (.177, .53, 'gunmetal'), (.39, .73, 'paint2'), (.8, .74, 'paint2'),
        (.99, .37, 'bare'), (1, .1, 'gunmetal'), (.91, -.44, 'paint2'),
        (.43, -.64, 'paint'), (.08, -.36, 'stripe')])
    # Each leaf rises out of the backing, exposing a second, scalloped trailing rim.
    for side in (-1, 1):
        for i, (lo, hi) in enumerate(((0, .305), (.318, .568), (.582, .801), (.815, .984))):
            lip = 1.07 if i % 2 else 1.01
            crescent(s, 'Votive', side * lo, side * hi, 11, [
                (.18, .42, 'paint'), (.192, .65, 'paint'), (.31, .88, 'paint'),
                (.53, 1.02, 'paint'), (.70, 1.03, 'paint'), (.82, .93, 'stripe'),
                (.87, .88, 'paint'), (lip, .57, 'bare'), (lip, .42, 'paint2'),
                (.88, .31, 'paint2')])
            if i < 3:
                # Metal splines span the shell joints, with an inlaid strip of pink.
                crescent(s, 'Hinge', side * (hi - .016), side * (hi + .028), 3, [
                    (.26, .65, 'hazard'), (.29, .9, 'hazard'), (.49, 1.075, 'paint2'),
                    (.72, 1.1, 'bare'), (.92, .86, 'gunmetal'), (.94, .38, 'paint2')])
                crescent(s, 'Reed', side * (hi - .003), side * (hi + .015), 2, [
                    (.48, 1.04, PINK), (.5, 1.105, PINK), (.705, 1.13, 'paint2'),
                    (.72, 1.05, 'paint2')])
        F.light(s, 'NavPort' if side > 0 else 'NavStarboard', (-.95, side * 4.92, -.05),
                'glow_red' if side > 0 else 'glow_green', size=.105)


def build():
    F.reset_scene()
    s = F.Ship(SHIP_ID, COLORS)
    shield(s)
    # Narrow suspended pilot capsule and a single belled drive, with daylight on both sides.
    F.loft(s, 'Capsule', [dict(x=x, w=w, ht=h, hb=h*.91, zc=.02, n=2.7)
                           for x, w, h in [(-4.6, .59, .58), (-3.65, .76, .71),
                                           (-3.39, .77, .73), (-2.55, .64, .67),
                                           (-1.23, .85, .82), (-.32, .94, .9),
                                           (1.69, .75, .84), (2.84, .83, .73)]],
           material='paint', belly='paint2', bands={0: 'gunmetal', 1: 'stripe', 2: 'paint2'})
    F.canopy(s, 'Canopy', -2.17, .55, .52, .49, .72, peak=.54)
    F.cylinder(s, 'DriveCollar', (-4.92, 0, .02), (-4.32, 0, .02), .73, .8, material='paint2')
    F.nozzle(s, 'Nozzle', (-6.19, 0, .02), .75, 1.45, segments=40)
    F.ring(s, 'HeatSeam', (-4.94, 0, .02), .71, .083, material='glow_drive')
    F.ring(s, 'NozzleLip', (-6.08, 0, .02), .91, .06, material='bare')
    s.hook('HOOK_DRIVE_CORE', (-6.14, 0, .02))
    F.plate(s, 'FlyingButtress', [(-2.2, .39), (.71, .49), (2.49, 1.18),
                                  (1.56, 2.84), (.82, 2.37), (-.42, 1.25)],
            -.3, .71, material='paint2', side_material='gunmetal', chamfer=.18, mirror=True)
    for side in (-1, 1):
        F.sweep(s, 'ArcBrace', [(-2.22, .56*side, .16), (-.36, 1.01*side, .42),
                               (1.15, 2.05*side, .6), (1.79, 2.39*side, .69)],
                .29, .3, material='stripe')
    # An iris buried in the central shield boss. The clockwork teeth shade the luminous recess.
    for name, z, height, r, mat in [
            ('Seat', .36, .74, 1.14, 'gunmetal'), ('Socket', 1.07, .17, 1.02, 'hazard'),
            ('Dish', 1.19, .11, .94, 'paint2'), ('Iris', 1.27, .08, .69, PINK),
            ('IrisCap', 1.34, .21, .47, 'paint'), ('Eye', 1.54, .08, .23, 'glow_warm')]:
        F.cylinder(s, name, (2.68, 0, z), (2.68, 0, z + height), r, material=mat, segments=40)
    s.detail = 1
    for i in range(12):
        a = i * math.pi / 6
        F.box(s, 'Tick', (2.68+.8*math.cos(a), .8*math.sin(a), 1.32),
              (.25 if i % 3 else .43, .1, .11), rot=(0, 0, a+.21), material='stripe')
    F.vent(s, 'Radiator', (-2.96, 0, .71), (.68, .55, .11))
    F.light(s, 'Beacon', (-2.37, 0, .72), 'glow_amber', size=.1)
    s.detail = 0
    F.cylinder(s, 'GunBarrel', (1.08, 1.32, -.35), (5.35, 1.32, -.35), .135,
               material='gunmetal', mirror=True, cap_material='dark', segments=16)
    F.cylinder(s, 'GunBrace', (4.54, 1.32, -.31), (5.06, 1.32, -.31), .23,
               material='paint2', mirror=True, segments=16)
    s.ani38_bank = ANI_38.build(s, list(s.objects), source_asset_id=E.fleet_spec(SHIP_ID)['asset_id'])
    return s


if __name__ == '__main__':
    ship = build().finish()
    live = '--live' in sys.argv
    written = E.export_ship(ship, E.fleet_spec(SHIP_ID), preview=not live)
    if live:
        ANI_38.bake_ship_banks(ship, written, bank_key='ashline-choir-bell')
