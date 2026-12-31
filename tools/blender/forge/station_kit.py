"""Shared canonical-shell builder for the fourteen faction station kits (row 512).

One kit = one authored garnish set in canonical "station envelope" space. The runtime
(stationOverlayFileForEntity + the envelope-fit group in partsLibrary) stretches this
canonical shell per-axis onto whichever of the seven station archetypes the entity
resolved — so a refinery reads Drift orange in Ceres and Vael nacre in the Veil without
authoring seven bodies per faction.

Canonical shell contract:
  - authored plane (x,y): dressing orbits SHELL_R (~52 m). Every kit's garnish reaches the
    shell so the measured bounds ARE the intended dressing envelope.
  - authored z (height): the band runs Z0..Z1, signature crowns may reach ~44.
  - The runtime maps measured bounds -> station authored bounds x STATION_KIT_FIT_MARGIN,
    so garnish authored at the shell lands just proud of each archetype's silhouette.

Do not author hub-specific seating here — the three authored Helios overlays keep their
own frame (hub_overlay_kit). Kits must never carry collision (fleet spec: no_collision).
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import forge as F  # noqa: E402

import bmesh  # noqa: E402

SHELL_R = 52.0          # canonical dressing radius in the station plane
Z0, Z1 = -8.0, 34.0     # canonical dressing band (authored z = height)
TOP_Z = 42.0            # signature crowns may reach here


def polar(r, a_deg, z=0.0):
    a = math.radians(a_deg)
    return (r * math.cos(a), r * math.sin(a), z)


def near(a_deg, ref, tol):
    return abs(((a_deg - ref + 180.0) % 360.0) - 180.0) < tol


def ring_wall(ship, name, r_out, z0, z1, depth, material, segs=48, skip=None, bevel=0.04):
    """Segmented annular band centred on the canonical axis (hub_overlay_kit.ring_wall,
    without the Helios frame offset). skip(a_deg) culls facets."""
    # Keep course dimensions for the reduced, continuous wall at distance.
    if hasattr(ship, 'courses'):
        ship.courses[name] = (r_out, z0, z1, depth, material, skip)
    bm = bmesh.new()
    rin = r_out - depth
    for i in range(segs):
        a0 = 360.0 * i / segs
        a1 = 360.0 * (i + 1.0) / segs
        if skip and skip(0.5 * (a0 + a1)):
            continue
        va = bm.verts.new(polar(r_out, a0, z0))
        vb = bm.verts.new(polar(r_out, a1, z0))
        vc = bm.verts.new(polar(r_out, a1, z1))
        vd = bm.verts.new(polar(r_out, a0, z1))
        ve = bm.verts.new(polar(rin, a0, z0))
        vf = bm.verts.new(polar(rin, a1, z0))
        vg = bm.verts.new(polar(rin, a1, z1))
        vh = bm.verts.new(polar(rin, a0, z1))
        bm.faces.new((va, vb, vc, vd))
        bm.faces.new((vf, ve, vh, vg))
        bm.faces.new((vd, vc, vg, vh))
        bm.faces.new((ve, vf, vb, va))
        bm.faces.new((va, vd, vh, ve))
        bm.faces.new((vb, vf, vg, vc))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return ship.add(F._new_object(name, bm, ship.slots([material]), bevel=bevel, smooth_angle=30.0))


def tangent_box(a_deg, r, z, w_rad, w_tan, h):
    """Spec row for boxes(): a slab centred at polar(r,a), rot_z-aligned (x = radial)."""
    x, y, _ = polar(r, a_deg)
    return ((x, y, z), (w_rad, w_tan, h), math.radians(a_deg))


def lamp_ring(ship, name, material, r=SHELL_R + 1.2, z=None, count=14, size=0.55, skip=None):
    """Running lights on the shell ring — the faction's colour at night."""
    z = Z0 + 2.0 if z is None else z
    for i in range(count):
        a = 360.0 * i / count
        if skip and skip(a):
            continue
        F.light(ship, f'{name}{i}', polar(r, a, z), material, size=size)


def catenary(ship, name, a0, a1, z_top, sag, r, material, lamps=5, lamp_size=0.4,
             beam_w=0.18):
    """A sagging cable strung between two azimuths on the shell with lamps along it —
    the junk-yard / frontier string-light vocabulary."""
    pts = []
    for i in range(7):
        t = i / 6.0
        a = a0 + (a1 - a0) * t
        z = z_top - sag * math.sin(math.pi * t)
        pts.append(polar(r, a, z))
    F.sweep(ship, f'{name}Wire', pts, beam_w, beam_w, material='dark', bevel=0.0)
    for i in range(1, lamps + 1):
        t = i / (lamps + 1.0)
        a = a0 + (a1 - a0) * t
        z = z_top - sag * math.sin(math.pi * t) - 0.6
        F.light(ship, f'{name}L{i}', polar(r, a, z), material, size=lamp_size)


def arc_ring_path(r, z, a0, a1, n=16):
    return [polar(r, a0 + (a1 - a0) * i / (n - 1), z) for i in range(n)]


def vertical_arc_path(r, a_deg, z_lo, z_hi, n=16):
    """A great-circle arc in the vertical plane through azimuth a_deg — cage/ribbon arcs."""
    pts = []
    for i in range(n):
        t = i / (n - 1)
        # half circle from bottom pole to top pole through the shell at azimuth a
        th = math.pi * t
        rr = r * math.sin(th)
        z = (z_lo + z_hi) * 0.5 + (z_hi - z_lo) * 0.5 * math.cos(th)
        pts.append(polar(rr, a_deg, z))
    return pts


def bell(ship, name, center, r, h, material='bare', cap='dark'):
    """A foundry bell: tapered cylinder body + crown cap + clapper bead."""
    x, y, z = center
    F.cylinder(ship, f'{name}Body', (x, y, z), (x, y, z - h), r * 0.7, r, material=material,
               segments=20, bevel=0.06)
    F.sphere(ship, f'{name}Cap', (x, y, z), r * 0.45, material=cap, segments=16)
    F.sphere(ship, f'{name}Clap', (x, y, z - h - r * 0.3), r * 0.22, material=cap, segments=12)


def patch_row(ship, name, a0, count, step, r, z0, z1, mats, seed=0):
    """Deterministic mismatched patch plates along the band — Frontier quilt / Pitborn scrap."""
    specs = {m: [] for m in mats}
    for i in range(count):
        a = a0 + i * step
        zf = (i * 37 + seed * 11) % 100 / 100.0
        z = z0 + (z1 - z0) * zf
        w_tan = 2.2 + ((i * 13 + seed * 7) % 5)
        h = 1.6 + ((i * 17 + seed * 3) % 4)
        mat = mats[(i * 7 + seed) % len(mats)]
        specs[mat].append(tangent_box(a, r, z, 0.8, w_tan, h))
    for m, rows in specs.items():
        if rows:
            F.boxes(ship, f'{name}_{m}', rows, m, bevel=0.03)


def _core_radius(z):
    """Core-drum radius at authored z (the three stacked cylinders taper 17 -> 15 -> 9)."""
    if z <= 6.0:
        return 16.0 + (17.0 - 16.0) * max(0.0, (z + 4.0) / 10.0)
    if z <= 18.0:
        return 17.0 + (15.0 - 17.0) * ((z - 6.0) / 12.0)
    return max(9.0, 15.0 + (9.0 - 15.0) * ((z - 18.0) / 9.0))


def face_rows(a_deg, r, z, count, span, w, h, depth):
    """Rows of outward-facing windows on a cylindrical face at azimuth a_deg: (center, size,
    rot_z) specs for boxes(), x = radial depth, y = tangential width."""
    x, y, _ = polar(r, a_deg)
    tx, ty = -math.sin(math.radians(a_deg)), math.cos(math.radians(a_deg))
    rows = []
    for i in range(count):
        off = 0.0 if count == 1 else (i / (count - 1.0) - 0.5) * span
        rows.append(((x + tx * off, y + ty * off, z), (depth, w, h), math.radians(a_deg)))
    return rows


# A collector is the broadest roof seen from flight. Keep the masts inside
# the old shell and the plates above the habitats. Outlines are in metres
# along and across a mast, from the drum centre. Reuse the kit's materials.
# Each schedule lists mast bearings, with an optional replacement panel.
COLLECTORS = {
    # Empty inner fork, wide enough for the reflected sound path.
    'choir': ((30, 150, 270), [(16,-2), (38,-7), (43,-6), (31,0), (43,6), (38,7), (16,2)]),
    # Two broad shutters, barely open. No alignment lights.
    'quiet': ((58, 238), [(13,-1), (23,-9), (45,-12), (37,5), (15,8)]),
    # Long and short teeth lean in the direction of the stolen ram.
    'reach': ((-32, 32, 164), [(15,-2), (24,-6), (47,-7), (30,3), (17,4)]),
    # Leaves feed light to cultivation bays on the same side of the ring.
    'understory': ((-56, -19, 18, 55), [(14,-1), (26,-7), (35,-7), (43,-3), (44,1), (35,6), (27,6), (15,2)]),
    # Heavy collector apron and a raised, paired lifting rail.
    'drift': ((18, 198), [(20,-6), (29,-10), (40,-10), (40,10), (29,10), (20,6)]),
    # Part of the old apron survives on the scrapyard side.
    'pitborn': ((18, 114, 206), [(18,-4), (24,-9), (39,-10), (37,-3), (30,-1), (33,6), (18,5)]),
    # Paired banks of fins mark the spine of the reading room.
    'archive': ((0, 180), [(21,-13), (31,-13), (35,-10), (35,13), (21,13)]),
    # The three clinical arrays expose their black gaps like a shipping code.
    'fulfillment': ((30, 150, 270), [(16,-6), (42,-6), (42,6), (16,6)]),
    'concord': ((0, 90, 180, 270), [(19,-4), (32,-7), (39,-5), (39,5), (32,7), (19,4)]),
    # The two halves of a misregistered seal.
    'helix': ((10, 190), [(16,-2), (27,-6), (39,-4), (39,4), (34,15), (27,20), (25,9), (19,4)]),
    'meridian': ((30, 150, 270), [(25,-9), (34,-14), (38,0), (34,14), (25,9)]),
    'vael': ((12, 84, 156, 228, 300), [(15,-1), (32,-4), (45,4), (27,3)]),
    'verge': ((30, 150, 270), [(23,-2), (36,-17), (32,-2), (36,17), (23,2)]),
    # Unequal sections of salvaged freight roofing, including one short arm.
    'frontier': ((26, 83, 183, 282), [(22,-5), (36,-5), (36,5), (22,5)]),
}


def collectors(ship, accent, metal):
    family = ship.id[len('var_station_kit_'):-len('_v01')]
    bearings, outline = COLLECTORS[family]
    braces = []
    for i, a in enumerate(bearings):
        angle = math.radians(a)
        c, s = math.cos(angle), math.sin(angle)

        def local(x, y, z):
            return x*c-y*s, x*s+y*c, z

        braces.append((local(4.5, 0, 26), local(29, 0, 31.1)))
        skin, cut = accent, outline
        if family == 'frontier' and i in (1, 2):
            cut = [(21,-4), (31,-4), (33,4), (21,4)]
            skin = 'paint' if i == 1 else 'paint2'
        if family == 'quiet' and i == 1:
            skin = 'paint2'
        if family == 'pitborn' and i == 2:
            # Bare portal where the outer apron has already been sold.
            # A mismatched hinge and one long offset diagonal brace it.
            braces.extend((local(x, y, 31.4), local(u, v, 31.4)) for x,y,u,v in (
                (17,-4,39,-10), (17,4,37,7), (39,-10,37,7),
                (21,-5,37,7), (17,-4,17,4), (26,-6.5,26,5.4)))
            F.box(ship, 'ApronHinge', local(38,-2,31.9), (2.8,7,1.4),
                  material=accent, rot_z=angle+.12, bevel=0)
            continue
        F.plate(ship, f'Collector{i}', [local(x, y, 0)[:2] for x, y in cut],
                30.9, .86, material=skin, side_material=metal, bevel=0)
        if family == 'quiet' and i == 0:
            # The shutter folds over the dead side of the receiver. Its
            # unlit reverse catches the sun along a single sweeping crease.
            flap = [(14,5), (37,2), (45,-12), (42,3), (31,12), (17,9)]
            roof = F.plate(ship, 'ReceiverShroud', [local(x,y,0)[:2] for x,y in flap],
                           31.83, .58, material='paint', side_material=metal, bevel=0)
            for vertex in roof.data.vertices:
                vertex.co.z += .18 * (-s*vertex.co.x + c*vertex.co.y + 12)
        if family in ('fulfillment', 'archive', 'drift'):
            offsets = {'fulfillment': (-3.5, -1.5, 2.8), 'archive': (-8, -4, 0, 4, 8),
                       'drift': (-5, 5)}[family]
            lo, hi = min(x for x, _ in cut), max(x for x, _ in cut)
            for j, y in enumerate(offsets):
                width = 1.9 if family == 'fulfillment' and j == 2 else 1.05
                F.box(ship, f'Rail{i}_{j}', local((lo+hi)/2, y, 31.92), (hi-lo, width, .55),
                      material='dark' if family == 'fulfillment' else metal, rot_z=angle, bevel=0)
        else:
            # Split or swept tips leave space around the ends of the bus bar.
            tip = {'reach': 30, 'choir': 30, 'verge': 31, 'frontier': 30}.get(family, 34)
            braces.append((local(26, 0, 31.84), local(tip, 0, 31.84)))
    F.beams(ship, 'CollectorFrames', braces, 1.05, material=metal)


def interior(ship, accent, lamp, hull='paint', hull2='paint2', metal='gunmetal', dark='dark',
             habit=6, spokes=6, dock_arms=2):
    """Fill the canonical shell with a believable station body.

    The faction ring stays the identity/docking structure; this builds the thing it wraps: a
    stacked core drum, a ring of habitat modules on radial struts, spokes tying the habitats to
    the shell ring, low docking arms, solar/antenna work on the crown, and lit window rows.
    Authored in canonical station-envelope space (x/y orbit SHELL_R, z is height), so the
    existing envelope fit lands it inside every archetype. Signature faction clusters are added
    by each kit after this call.
    """
    ship.window_finish = lamp
    prev = ship.detail
    ship.detail = 0
    # --- stacked core drum: the habitable heart of the station -------------------------------
    F.cylinder(ship, 'CoreBase', (0.0, 0.0, -4.0), (0.0, 0.0, 6.0), 16.0, 17.0,
               material=hull2, segments=32, cap_material=hull2, bevel=0.12)
    F.cylinder(ship, 'CoreMid', (0.0, 0.0, 6.0), (0.0, 0.0, 18.0), 17.0, 15.0,
               material=hull, segments=32, cap_material=hull, bevel=0.12)
    F.cylinder(ship, 'CoreUpper', (0.0, 0.0, 18.0), (0.0, 0.0, 27.0), 15.0, 9.0,
               material=hull2, segments=32, cap_material=hull2, bevel=0.12)
    for name, r, z in (('CoreCollarBase', 17.05, 6.0), ('CoreCollarMid', 15.05, 18.0),
                       ('CoreCollarTop', 9.15, 27.0)):
        F.ring(ship, name, (0.0, 0.0, z), r, 0.55, axis=(0, 0, 1), material=metal,
               segments=32, sides=6)
    F.ring(ship, 'CoreAccent', (0.0, 0.0, 12.0), 17.1, 0.9, axis=(0, 0, 1),
           material=accent, segments=32, sides=6)
    hatches = [tangent_box(i * 45.0, 16.95, 0.5, 0.7, 3.6, 5.6) for i in range(8)]
    F.boxes(ship, 'CoreHatch', hatches, metal, bevel=0.04)

    # --- habitat ring: modules on radial struts, half a shell out ----------------------------
    mods, uppers, roof, struts, hab_lights = [], [], [], [], []
    for i in range(habit):
        a = 360.0 * i / habit + 18.0
        rz = math.radians(a)
        x, y, _ = polar(29.0, a)
        mods.append(((x, y, 11.0), (9.0, 12.0, 10.0), rz))
        uppers.append(((x, y, 19.5), (6.4, 8.4, 5.0), rz))
        roof.append(((x, y, 22.2), (7.0, 9.0, 0.6), rz))
        struts.append((polar(14.5, a, 11.0), polar(24.0, a, 11.0)))
        struts.append((polar(24.0, a, 20.0), polar(14.5, a, 20.0)))
        struts.append((polar(33.6, a, 16.0), polar(50.4, a, 16.0)))
        hab_lights.append(polar(33.7, a, 21.6))
    F.boxes(ship, 'HabModule', mods, hull, bevel=0.12)
    F.boxes(ship, 'HabUpper', uppers, hull2, bevel=0.1)
    F.boxes(ship, 'HabRoof', roof, accent, bevel=0.03)
    F.beams(ship, 'HabStruts', struts, 1.5, material=metal)

    # --- spokes at the gaps: the ring is held off the body, not floating --------------------
    spoke_segs = []
    for i in range(spokes):
        a = 360.0 * i / spokes + 48.0
        spoke_segs.append((polar(16.0, a, 24.0), polar(50.6, a, 24.0)))
        spoke_segs.append((polar(16.0, a, 3.0), polar(50.6, a, 3.0)))
    F.beams(ship, 'RingSpokes', spoke_segs, 0.9, material=metal)

    # --- low docking arms reaching out to the ring ------------------------------------------
    for i in range(dock_arms):
        a = 360.0 * i / dock_arms
        rz = math.radians(a)
        F.box(ship, f'DockArm{i}', polar(32.5, a, -2.0), (35.0, 3.2, 2.6), material=hull2,
              rot_z=rz, bevel=0.1)
        F.box(ship, f'DockCollar{i}', polar(48.0, a, -2.0), (2.6, 5.6, 4.6), material=metal,
              rot_z=rz, bevel=0.08)
        F.box(ship, f'DockLip{i}', polar(49.6, a, -2.0), (0.8, 4.6, 3.6), material=accent,
              rot_z=rz, bevel=0.03)
        F.box(ship, f'DockRoot{i}', polar(16.0, a, -2.0), (3.0, 4.2, 4.0), material=metal,
              rot_z=rz, bevel=0.06)

    # --- solar wings and the survey mast on the crown ---------------------------------------
    collectors(ship, accent, metal)
    F.cylinder(ship, 'InteriorMast', (0.0, 0.0, 26.0), (0.0, 0.0, 32.0), 1.1, 0.6,
               material=metal, segments=12)
    F.dish(ship, 'InteriorDish', (0.0, 0.0, 32.0), 3.0, 0.9, axis=(0.3, 0.2, 1.0),
           material=metal, face=dark, feed=lamp, segments=20)

    # --- lit window rows: the interior reads inhabited, not solid ----------------------------
    ship.detail = 1
    windows = []
    for z in (-1.0, 4.0, 10.0, 16.0, 22.0):
        r = _core_radius(z) + 0.08
        for i in range(18):
            a = i * 20.0 + z * 2.0
            windows.append(tangent_box(a, r, z, 0.14, 1.5, 0.7))
    F.boxes(ship, 'CoreWindows', windows, lamp, bevel=0.0)
    hab_windows = []
    for i in range(habit):
        a = 360.0 * i / habit + 18.0
        for z in (8.2, 11.4, 14.6):
            hab_windows += face_rows(a, 33.55, z, 5, 7.6, 1.2, 0.75, 0.16)
        hab_windows += face_rows(a, 26.0, 19.5, 2, 4.0, 1.0, 0.7, 0.16)
    F.boxes(ship, 'HabWindows', hab_windows, lamp, bevel=0.0)
    for i, p in enumerate(hab_lights):
        F.light(ship, f'HabLamp{i}', p, accent, size=0.45)
    for i in range(spokes):
        a = 360.0 * i / spokes + 48.0
        F.light(ship, f'SpokeLamp{i}', polar(49.4, a, 24.8), accent, size=0.4)
    ship.detail = 0
    ship.detail = prev


# Keep whole structural parts at flight distance. A percentage cut across
# the whole station can collapse a broad, thin solar panel to one triangle
# while spending thousands of triangles on the bevels of the perimeter.
def distant_station(ship):
    import forge_export as E
    family = ship.id[len('var_station_kit_'):-len('_v01')]
    far = F.Ship(ship.id, ship.colors)
    far._mats = ship._mats  # the same semantic surfaces across all three tiers
    # Large signature parts to omit where the near kit uses a dense lattice
    # or soft domes. Keep the mounting rail, bell bodies and cultivated pods.
    omit = {
        'archive': ('ArchiveShelves',),
        'choir': ('ChoirNaveBell', 'ChoirSpireRing'),
        'concord': ('CrownWhip',),
        'drift': ('DriftBuoyBand',),
        'helix': ('HelixRing',),
        'meridian': ('HaloPylon', 'MeridianTicker', 'MeridianPylonRing'),
        'understory': ('UnderstoryDome',),
        'verge': ('VergeTick', 'VergeDish'),
    }.get(family, ())

    def keep(obj):
        name = obj.name
        if obj.get('forge_detail') or name in ship.courses:
            return False
        if name.startswith(('CoreCollar', 'CoreAccent', 'CoreHatch', 'Interior') + omit):
            return False
        if family == 'concord' and 'Dome' in name:
            return False
        return True

    far.objects = E._duplicate([o for o in ship.objects if keep(o)])
    for obj in far.objects:
        obj['forge_bevel'] = 0.0
    # The crown receiver is a single capped dish and lens on the long shot.
    F.cylinder(far, 'FarMast', (0,0,26), (0,0,32), 1.1, .65, segments=8, bevel=0)
    F.cylinder(far, 'FarDish', (0,0,32), (0,0,33), 1.1, 3.0,
               material='gunmetal', cap_material='dark', segments=12, bevel=0)
    F.light(far, 'FarFeed', (0,0,33.4), ship.window_finish, size=.88)
    if family == 'meridian':
        # Replace the six trusses with the member joining each pair of feet.
        from ships.var_station_kit_meridian_v01 import PYLONS
        F.beams(far, 'FarHaloLegs', [(polar(52.5,a,24), polar(56,a,38)) for a in PYLONS],
                1.5, material='gunmetal')
    for name, (r, lo, hi, depth, finish, skip) in ship.courses.items():
        if name.startswith('Scroll') or name in ('ClaimBandNavy', 'ClaimBase', 'AuditBase'):
            continue
        ring_wall(far, 'Far'+name, r, lo, hi, depth, finish, segs=28, skip=skip, bevel=0)
    return far


def fit_distant_station(ship):
    import forge_export as E
    import bpy
    far = distant_station(ship).finish()
    for mesh in E._join_named(far.objects, 0, 'Far'):
        ship.set_lod_mesh_override(2, mesh.name.replace('Far_', 'LOD2_', 1), mesh)
    for obj in far.objects:
        bpy.data.objects.remove(obj, do_unlink=True)


def build_kit(ship_id, colors, dress):
    """The rock_family pattern: shared scene, faction dress function fills the shell."""
    F.reset_scene()
    s = F.Ship(ship_id, colors)
    s.courses = {}
    dress(s)
    fit_distant_station(s)
    return s
