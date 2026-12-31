"""Iron Maw: a furnace barge that eats.

Plan read at the 60 degree chase camera: a broad blunt-shouldered hull about 1.3:1 long to wide,
widest at the shoulders just behind the jaw. The front third is the jaw: two heavy mandibles
(MOTION_MANDIBLE_L / MOTION_MANDIBLE_R) form the bow's left and right edges, and between them,
sunk into the deck, is an open-topped throat (MAW_THROAT). Closed, the mandible tips nearly meet and
the bow reads as a shut jaw, a dark seam between two armoured lips. The aft two thirds is a stepped
forge and engine block with three big drive nozzles; a low command blister sits to port and stays
below the mandibles so it never hides the throat from the camera.

Three values: bone-grey plate on mandible tops and shoulders (paint), gunmetal secondary (paint2),
soot-black machinery around the throat lip and in the engine block (dark). Identity colour: furnace
amber, carried in lit trim along the mandible edges and across the shoulders.

Authored at runtime scale one: the entity radius is 28, the bow edge is x = +28 and the throat floor
centre (SOCKET_Maw_Throat) sits inside the fight's mouth band, x 4..28. +X nose, +Y port, +Z up.

The live file is the CLOSED jaw with the throat DARK (the Adventure fight wears exactly this). The
runtime (src/render/ironMawFirebox.js) swings the mandibles 24 degrees and lights the throat.
`--open` writes a separate preview file with the jaw at 24 degrees and the throat hot, for looking only;
it never goes live (the collider is built from the closed pose).
Build: blender -b --python tools/blender/forge/ships/iron_maw.py -- [--live | --open]
"""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import forge as F  # noqa: E402
import forge_export as E  # noqa: E402
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'animations'))
import motion_bank  # noqa: E402
from variant import pin_collision  # noqa: E402

SHIP_ID = 'iron_maw'
OPEN = '--open' in sys.argv
LIVE = '--live' in sys.argv
if OPEN and LIVE:
    raise SystemExit('iron_maw: --open is a preview pose and can never go live')
OPEN_DEG = 24.0 if OPEN else 0.0

# The throat's own finish: lit furnace metal. Registered here so the kit stays untouched. Dark
# iron at rest (emission 0 on the authored material); the runtime drives it to white-orange.
F.FINISHES['glow_throat'] = dict(role='signal', rough=0.55, metal=0.0, tex=None, emit=3.0)
E.MATERIAL_NAMES['glow_throat'] = 'Material_Emissive_Throat'
E.MESH_NAMES['glow_throat'] = 'MAW_THROAT'

COLORS = {
    'paint': '#918878',     # worn bone-grey plate (light)
    'paint2': '#505359',    # gunmetal (mid)
    'stripe': '#763829',    # amber-brown livery
    'dark': '#1a1b1d',      # soot-black machinery (dark)
    'gunmetal': '#43474b',
    'glow_trim': '#c8701c',   # furnace amber identity trim
    'glow_amber': '#d98a2c',
    'glow_throat': '#e8661c' if OPEN else '#2a1208',
    'glow_warm': '#c9a05c',
    'glow_drive': '#ff8a3a',
}

HINGE_X, HINGE_Y = 9.5, 17.0   # mandible root pivot, near the shoulder


def rot(p, side, deg=OPEN_DEG):
    """World point of an authored (closed-pose) mandible point after the open swing (preview only)."""
    if not deg:
        return p
    a = math.radians(deg) * side
    c, s = math.cos(a), math.sin(a)
    dx, dy = p[0] - HINGE_X, p[1] - side * HINGE_Y
    return (HINGE_X + dx * c - dy * s, side * HINGE_Y + dx * s + dy * c) + tuple(p[2:])


def strip_poly(pts, width):
    """Polygon of a flat strip of `width` following polyline pts (mitred), CCW."""
    left, right = [], []
    n = len(pts)
    for i, p in enumerate(pts):
        a = pts[max(i - 1, 0)]
        b = pts[min(i + 1, n - 1)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        d = math.hypot(dx, dy) or 1.0
        nx, ny = -dy / d, dx / d
        left.append((p[0] + nx * width / 2, p[1] + ny * width / 2))
        right.append((p[0] - nx * width / 2, p[1] - ny * width / 2))
    return left + list(reversed(right))


def mandible(s, side, label):
    """One jaw: armoured body, inner teeth, lit edge trim, tip lamp. All in one motion group."""
    start = len(s.objects)
    sd = side
    # Plan outline of the +Y mandible, CCW (tip, outer edge aft, root, inner edge forward).
    outline = [(28.2, 1.1), (28.2, 5.4), (25.6, 11.0), (19.6, 17.0), (11.5, 21.0), (4.0, 21.9),
               (4.0, 12.6), (12.0, 10.4), (20.0, 5.9), (25.6, 2.3)]
    pts = [rot((x, sd * y), sd) for x, y in outline]
    if sd < 0:
        pts = list(reversed(pts))
    body = F.plate(s, f'Mandible{label}', pts, z0=-4.0, thickness=10.6, material='paint', chamfer=1.7,
                   chamfer_bottom=0.6, side_material='paint2', bevel=0.12)
    # Dark armoured lip along the inner edge: the jaw's cutting face, soot-black.
    inner = [(25.6, 2.3), (20.0, 5.9), (12.0, 10.4)]
    ip = [rot((x, sd * (y - 0.0)), sd) for x, y in inner]
    lip_poly = strip_poly(ip, 1.5)
    if sd < 0:
        lip_poly = list(reversed(lip_poly))
    F.plate(s, f'MandibleLip{label}', lip_poly, z0=-3.6, thickness=9.5, material='dark', chamfer=0.2,
            bevel=0.08)
    # Square unmachined stocks under the cutting inserts.
    for i, (tx, ty, ang) in enumerate(((23.6, 3.4, -0.55), (18.2, 6.9, -0.52), (13.0, 9.6, -0.5))):
        c = rot((tx, sd * ty, 0.0), sd)
        F.box(s, f'MandibleTooth{label}{i}', (c[0], c[1], -0.6), (3.6, 1.7, 7.2), material='dark', bevel=0,
              taper=0.82, rot_z=(ang * sd) + math.radians(OPEN_DEG) * sd)
    # Replaceable shears bolted over the black crushing shoes. The port
    # bank lost its middle point. Keep the broken stump in the socket.
    for i, (x, y, reach) in enumerate(((23.5, 3.8, 2.65), (18.5, 6.8, 3.7), (13.7, 9.5, 3.6))):
        broken = i == 1 and side > 0
        reach = 1.95 if broken else reach
        edge = [(x+1.7, y+.5), (x+.7, y+2.1), (x-2.4, y+2.45), (x-1.6, y+.5),
                (x-.75, y-reach+.36), (x+(.7 if broken else -.22), y-reach)]
        cheek = [rot((a, sd*b), sd) for a, b in edge]
        F.plate(s, f'Shear{label}{i}', cheek if sd > 0 else cheek[::-1], 1.6, 4.7,
                material='paint2' if broken else 'paint', side_material='dark', chamfer=.19, bevel=0)
    # Lit amber trim along the outer edge: a thin strip on the top face, set in from the edge.
    edge = [(27.0, 6.0), (24.2, 11.2), (18.6, 16.2), (11.2, 19.6)]
    ep = [rot((x, sd * y), sd) for x, y in edge]
    ep_poly = strip_poly(ep, 0.8)
    if sd < 0:
        ep_poly = list(reversed(ep_poly))
    F.plate(s, f'MandibleTrim{label}', ep_poly, z0=6.2, thickness=0.14, material='glow_trim', bevel=0.0)
    # Armour crown: a raised bone plate on the mandible spine, so the top is not one slab.
    crown = [(24.6, 4.0), (23.4, 7.6), (19.0, 12.2), (13.0, 15.4), (9.0, 14.8), (11.0, 10.4), (18.0, 7.2)]
    cp = [rot((x, sd * y), sd) for x, y in crown]
    if sd < 0:
        cp = list(reversed(cp))
    F.plate(s, f'MandibleCrown{label}', cp, z0=6.4, thickness=0.9, material='dark', chamfer=0.35, bevel=0.06)
    # Hinge barrel at the root: a dark drum with a gunmetal cap and an amber collar.
    F.cylinder(s, f'MandibleHinge{label}', (HINGE_X, sd * HINGE_Y, 4.0), (HINGE_X, sd * HINGE_Y, 7.8), 2.9, 2.6,
               material='dark', segments=28, cap_material='paint2', bevel=0.08)
    F.cylinder(s, f'MandibleHingeCollar{label}', (HINGE_X, sd * HINGE_Y, 6.9), (HINGE_X, sd * HINGE_Y, 7.4), 3.05,
               material='glow_trim', segments=28, cap=False, bevel=0.0)
    # Socket head and worn drive slot on the hinge. Turn with the casting.
    F.cylinder(s, f'HingeNut{label}', (HINGE_X, sd * HINGE_Y, 7.65), (HINGE_X, sd * HINGE_Y, 8.24),
               1.82, 1.57, material='dark', cap_material='paint', segments=6, bevel=0)
    F.box(s, f'HingeSlot{label}', (HINGE_X, sd * HINGE_Y, 8.24), (2.14, .46, .12),
          material='dark', bevel=0, rot_z=sd * (.44 + math.radians(OPEN_DEG)))
    # Heavy dark tip cap: the jaw's closing edge.
    tc = rot((26.2, sd * 3.3, 1.0), sd)
    F.box(s, f'MandibleTipCap{label}', (tc[0], tc[1], 1.0), (4.4, 3.8, 9.4), material='dark', bevel=0.3,
          rot_z=(-0.45 * sd) + math.radians(OPEN_DEG) * sd)
    # Armour ribs across the crown: bone plates between gunmetal courses.
    for i, (rx, ry) in enumerate(((21.0, 7.2), (16.2, 11.4), (12.2, 14.2))):
        rc = rot((rx, sd * ry, 0.0), sd)
        F.box(s, f'MandibleRib{label}{i}', (rc[0], rc[1], 7.2), (1.9, 5.45, 0.7), material='paint2' if sd > 0 and i == 1 else 'paint', bevel=0.09,
              rot_z=(0.62 * sd) + math.radians(OPEN_DEG) * sd)
    # Tip running lamp, amber.
    t = rot((27.2, sd * 3.6, 6.5), sd)
    F.light(s, f'MandibleTip{label}', t, 'glow_amber', size=0.7)
    parts = s.objects[start:]
    s.motion_group('mandible_' + label.lower(), (HINGE_X, sd * HINGE_Y, 0.0), parts)
    return body


def build():
    F.reset_scene()
    s = F.Ship(SHIP_ID, COLORS)
    pin_collision(s, SHIP_ID)  # The shears swing inside the original closed-jaw envelope.

    # --- main hull: blunt shoulders, widest just behind the jaw --------------------------------
    F.loft(s, 'Hull', [
        dict(x=-24.0, w=14.0, ht=4.4, hb=4.0, zc=0.5, n=3.4),
        dict(x=-22.4, w=17.6, ht=5.2, hb=4.8, zc=0.5, n=3.5),
        dict(x=-10.0, w=20.2, ht=5.5, hb=5.1, zc=0.5, n=3.6),
        dict(x=4.0, w=21.6, ht=5.6, hb=5.2, zc=0.4, n=3.6),
        dict(x=9.2, w=21.8, ht=5.6, hb=5.2, zc=0.4, n=3.6),
    ], material='paint2', belly='dark', back_material='dark', front_material='dark', count=56, bevel=0.14)
    # Bone shoulder plates, one each side, riding the hull's forward corners.
    for side in (1, -1):
        outline = [(2.4, side * 8.0), (2.4, side * 21.2), (0.0, side * 21.3), (-4.0, side * 18.6),
                   (-4.0, side * 9.0)]
        if side < 0:
            outline = list(reversed(outline))
        F.plate(s, 'ShoulderPlate' + ('P' if side > 0 else 'S'), outline, z0=5.3, thickness=1.0,
                material='paint', chamfer=0.4, side_material='paint2', bevel=0.1)
    # Identity trim across the shoulders (amber, lit) and a second course aft.
    F.band(s, 'Hull', (-1.5, 0, 0), (1, 0, 0), 0.9, 'glow_trim', facing=(0, 0, 1), min_facing=0.3)
    F.band(s, 'Hull', (-18.0, 0, 0), (1, 0, 0), 0.7, 'stripe', facing=(0, 0, 1), min_facing=0.3)
    # Boot-top: dark rub strake down each flank.
    for side in (1, -1):
        F.band(s, 'Hull', (0, 0, -1.4), (0, 0, 1), 0.9, 'dark', facing=(0, side, 0), min_facing=0.6)

    # --- the throat: sunk into the deck between the jaws ----------------------------------------
    F.plate(s, 'ThroatFloor', [(8.4, -13.0), (27.2, -9.0), (27.2, 9.0), (8.4, 13.0)], z0=-4.8,
            thickness=1.2, material='glow_throat', bevel=0.0)
    F.box(s, 'ThroatBackWall', (9.0, 0.0, 0.4), (0.5, 26.0, 9.2), material='glow_throat', bevel=0.0)
    # Grate bars across the floor and up the back wall: the furnace glow reads as slots, never a flat sheet.
    for i, x in enumerate((11.5, 15.0, 18.5, 22.0, 25.5)):
        F.box(s, f'ThroatGrate{i}', (x, 0.0, -3.3), (1.1, 25.0, 0.6), material='dark', bevel=0.1)
    for i, y in enumerate((-9.0, -4.5, 0.0, 4.5, 9.0)):
        F.box(s, f'ThroatRib{i}', (9.35, y, 0.4), (0.4, 1.0, 9.0), material='dark', bevel=0)
    # Soot-black lip frame around the throat mouth: the hull's own geometry, lit by the throat.
    F.box(s, 'ThroatTongue', (28.6, 0.0, -3.2), (2.4, 11.0, 3.0), material='dark', bevel=0.2)
    F.box(s, 'ThroatSillAft', (8.0, 0.0, 5.7), (2.2, 26.0, 1.0), material='dark', bevel=0.2)
    for side in (1, -1):
        F.box(s, 'ThroatCheek' + str(side), (8.0, side * 13.6, 0.8), (3.0, 2.6, 10.6), material='dark', bevel=0.2)

    # --- jaw ------------------------------------------------------------------------------------
    mandible(s, 1, 'L')
    mandible(s, -1, 'R')

    # --- aft two thirds: stepped forge and engine block ------------------------------------------
    forge1 = [(-3.4, 12.0), (-5.0, 14.6), (-21.0, 14.6), (-22.2, 12.0), (-22.2, -12.0), (-21.0, -14.6),
              (-5.0, -14.6), (-3.4, -12.0)]
    # CCW check: front-left, then aft along +Y, across the stern, forward along -Y.
    F.plate(s, 'ForgeBlock1', forge1, z0=5.2, thickness=2.2, material='paint2', chamfer=0.7,
            side_material='paint', bevel=0.1)
    F.band(s, 'ForgeBlock1', (-12.0, 0, 0), (1, 0, 0), 0.5, 'glow_trim', facing=(0, 0, 1), min_facing=0.3)
    forge2 = [(-8.0, 8.4), (-9.4, 10.2), (-19.0, 10.2), (-20.2, 8.4), (-20.2, -8.4), (-19.0, -10.2),
              (-9.4, -10.2), (-8.0, -8.4)]
    F.plate(s, 'ForgeBlock2', forge2, z0=7.2, thickness=2.4, material='dark', chamfer=0.6,
            side_material='paint2', bevel=0.1)
    # Furnace stacks on the upper block: soot-black cylinders with a lit amber collar and hot cap.
    for i, (x, y) in enumerate(((-11.0, -5.0), (-15.0, 0.0), (-11.0, 5.0))):
        F.cylinder(s, f'Stack{i}', (x, y, 9.4), (x, y, 12.2), 2.0, 1.7, material='dark', segments=20,
                   cap_material='glow_amber', bevel=0.05)
        F.cylinder(s, f'StackCollar{i}', (x, y, 10.2), (x, y, 10.7), 2.12, material='glow_trim', segments=20,
                   cap=False, bevel=0.0)
        # Keep the hot slits open. One spark arrestor has shed a bar.
        for k in ([-1] if i == 2 else [-1, 1]):
            F.box(s, f'Arrestor{i}_{k}', (x, y + .54 * k, 12.22), (3.55, .42, .29),
                  material='gunmetal', bevel=0)
    # Side furnace vents: lit slits on the flanks of the lower block, set into dark wells.
    for side in (1, -1):
        F.vent(s, 'FlankVent' + str(side), (-13.0, side * 14.7, 6.3), (9.0, 0.5, 1.5), frame='gunmetal',
               slats=6, axis='x')
    # Two banks of angled fire doors. Two replaced in red primer, one
    # at the other end locked shut with a broad crosspiece.
    for side in (1, -1):
        for i in range(3):
            y = (3.4 + i * 3.0) * side
            F.box(s, f'FireDoor{side}_{i}', (3.9, y, 6.05), (5.45, 2.52, .72),
                  material='dark', bevel=0, taper=.93, rot_z=side * .34)
            F.box(s, f'Shoe{side}_{i}', (4.26, y + side * .14, 6.52), (3.8, 1.43, .56),
                  material='stripe' if side > 0 and i < 2 else 'gunmetal', bevel=0,
                  taper=.73, rot_z=side * .34)
    F.box(s, 'DoorLock', (4.28, -8.08, 6.9), (1.0, 6.3, .53), material='paint',
          bevel=.07, rot_z=-.14)
    # Low command blister on the port shoulder, clear of the upper block.
    # At the original height the deck swallowed the glass and every window.
    F.box(s, 'BridgeBase', (-18.35, 12.0, 7.46), (6.4, 4.2, 1.2), material='dark', bevel=0.25, taper=0.9)
    F.canopy(s, 'BridgeBlister', x0=-21.0, x1=-16.0, w=1.6, h=1.4, z=7.94, y=12.0, frame=True)
    F.windows(s, 'BridgeLights', -20.4, -17.6, 13.63, 8.09, 3, size=(0.5, 0.3), normal='z')

    # --- drive: three big nozzles on a dark block --------------------------------------------------
    F.box(s, 'DriveBlock', (-25.2, 0.0, 0.5), (2.8, 30.0, 8.6), material='dark', bevel=0.25)
    for i, y in enumerate((-9.0, 0.0, 9.0)):
        F.nozzle(s, f'Drive{i}', (-27.0, y, 0.5), 4.0, 3.2, material='gunmetal', bell=1.18, segments=40)
    s.hook('HOOK_DRIVE_CORE', (-27.5, 0.0, 0.5))

    # --- fine detail ------------------------------------------------------------------------------
    s.detail = 1
    for side in (1, -1):
        F.rcs(s, 'RCSFwd' + str(side), (4.0, side * 21.8, 0.6), size=1.4)
        F.rcs(s, 'RCSAft' + str(side), (-20.0, side * 17.4, 0.6), size=1.4)
        F.windows(s, 'FlankPorts' + str(side), 2.0, -9.0, side * 21.45, 2.4, 9, size=(0.7, 0.4))
    F.vent(s, 'DeckVentA', (-4.8, -8.0, 7.4), (3.6, 4.0, 0.5), frame='gunmetal', slats=5, axis='y')
    F.vent(s, 'DeckVentB', (-4.8, 8.0, 7.4), (3.6, 4.0, 0.5), frame='gunmetal', slats=5, axis='y')
    F.antenna(s, 'Whip', (-16.0, -11.0, 7.4), 4.0, tip='glow_red')
    s.detail = 0

    # --- lights --------------------------------------------------------------------------------------
    F.light(s, 'NavPort', (-22.0, 15.2, 6.5), 'glow_red', size=0.7)
    F.light(s, 'NavStarboard', (-22.0, -15.2, 6.5), 'glow_green', size=0.7)
    F.light(s, 'Beacon', (-14.0, 0.0, 12.6), 'glow_amber', size=0.8)

    # --- sockets -----------------------------------------------------------------------------------
    s.socket('SOCKET_Maw_Throat', (18.0, 0.0, -3.4), (1, 0, 0))
    s.socket('SOCKET_Engine_Main', (-27.6, 0.0, 0.5), (-1, 0, 0))
    s.socket('SOCKET_Engine_Port', (-27.6, 9.0, 0.5), (-1, 0, 0))
    s.socket('SOCKET_Engine_Starboard', (-27.6, -9.0, 0.5), (-1, 0, 0))
    s.socket('SOCKET_Trail_Main', (-28.8, 0.0, 0.5), (-1, 0, 0))
    s.socket('SOCKET_Trail_Port', (-28.8, 9.0, 0.5), (-1, 0, 0))
    s.socket('SOCKET_Trail_Starboard', (-28.8, -9.0, 0.5), (-1, 0, 0))
    s.socket('SOCKET_Camera_Focus', (4.0, 0.0, 2.0))
    s.socket('SOCKET_Weapon_Front', (27.0, 0.0, 1.0))
    s.socket_names = list(s.sockets) + [n for n in ('SOCKET_Utility_Dorsal', 'SOCKET_Cargo_Ventral',
                                                    'SOCKET_Tether_Massline', 'SOCKET_RCS_Port',
                                                    'SOCKET_RCS_Starboard', 'SOCKET_Mining_Front')]
    return s


if __name__ == '__main__':
    ship = build()
    ship.finish()
    # The throat is dark iron at rest: its authored emission is zero unless this is the open preview.
    if not OPEN:
        for mat in ship._mats.values():
            if mat.get('forgeKey') == 'glow_throat' and mat.use_nodes:
                for node in mat.node_tree.nodes:
                    if node.type == 'BSDF_PRINCIPLED':
                        node.inputs['Emission Strength'].default_value = 0.0
    # The whole-hull census reads this truthful texture declaration (the shared Forge panel tiles).
    for material in ship._mats.values():
        if material.use_nodes and any(n.type == 'TEX_IMAGE' and n.image for n in material.node_tree.nodes):
            material['textureRoleMode'] = 'forge-shared'
    spec = dict(E.fleet_spec(SHIP_ID))
    if OPEN:
        spec['file'] = 'iron_maw_open'
        spec['asset_id'] = spec['asset_id'] + '_OPEN'
        spec['npc_root'] = spec['npc_root'] + '_OPEN'
    written = E.export_ship(ship, spec, preview=not LIVE)
    if LIVE:
        # An inert rest bank, like the Swarm specialists': the package compiler requires a bank for MOTION_ nodes.
        # The jaw is driven at runtime by src/render/ironMawFirebox.js, never by a baked clip.
        bank = motion_bank.MotionBank(ship, 'iron_maw', spec['asset_id'])
        clip = bank.clip('maw_rest_contract', 1 / 60)
        for group in ship.motion_groups:
            clip.key(group['id'], 0, rot=(0, 0, 0)).key(group['id'], 1 / 60, rot=(0, 0, 0))
        bank.bake([path for path, _tris in written],
                  out_path=os.path.join(motion_bank.MOTIONS_DIR, 'iron-maw.motion.json'))
    print('IRON_MAW', 'open' if OPEN else 'closed', [(os.path.basename(p), t) for p, t in written])
