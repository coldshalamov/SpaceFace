"""SCN overlay for the Helios trade hub: the tally wheel.

Idea: "a clock that counts freight". The Concord does not guard Helios, it meters it. A toothed rim
in worn bronze plate is bolted round the market ring's shoulder, a pawl rides its teeth, and four
oxide-red crane arms stand off the diagonals, each with its berth number on the head and a box on the
hook. The twin booms at -X are the counting gate every freighter passes through.
Three values: dark bronze plate, oxide arms, graphite machinery. The Concord's blue is one thin rail and
the running lights; an amber lamp stands at every fourth tooth.
The overlay hangs on the hub's frame (hub_overlay_kit): ring wall r 54, roofs at z ~28.2, mouth at +X
kept open. The arms stand over the hub's mooring arms, inside the plan the pilots already steer round.
"""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import forge as F  # noqa: E402
import hub_overlay_kit as K  # noqa: E402
import stencil  # noqa: E402

SHIP_ID = 'var_station_trade_hub_scn_overlay_v01'
COLORS = {
    'paint': '#3a2f22',            # worn bronze plate: the wheel, a dark mass against the giant
    'paint.tooth': '#4d3a22',      # a shade up, so the teeth still cut the edge
    'paint2': '#55241a',           # oxide red: everything that lifts
    'paint.graphite': '#23272c',
    'paint.box': '#2b5552',        # hung freight
    'paint.box2': '#7a6a4c',
    'stripe': '#1b3f73',           # Concord blue #3A78FF, authored dark: one rail
    'hazard': '#a8861c',
    'dark': '#15181c',
    'paint2.stencil': '#d1cbb8',
    'glow_cyan.scn': '#6fd6ff',
    'glow_warm': '#ffc27a',
    'glow_amber': '#ffa63a',
    'glow_red': '#ff3a2a',
    'glow_green': '#3dff7a',
}

DIAGONALS = (45.0, 135.0, 225.0, 315.0)
MASTS = (100.0, 260.0)
TEETH = 44


def build_rim(s):
    """The toothed rim: a drum over the ring wall, a flat gear face on the roof line, teeth, rivets."""
    mouth = lambda a: K.in_mouth(a, 4.0)  # noqa: E731
    K.ring_wall(s, 'RimDrum', 55.4, K.RING_Z0 + 0.5, 29.2, 1.2, 'paint.graphite', segs=88, bevel=0.0, skip=mouth)
    K.ring_wall(s, 'RimFace', 54.9, 28.4, 30.4, 6.2, 'paint', segs=88, bevel=0.0, skip=mouth)
    K.ring_wall(s, 'RimRail', 49.4, 30.4, 31.0, 0.8, 'stripe', segs=88, bevel=0.0, skip=mouth)
    K.ring_wall(s, 'RimFoot', 56.0, K.RING_Z0 + 0.4, K.RING_Z0 + 1.6, 1.0, 'paint', segs=88, bevel=0.0, skip=mouth)
    teeth, roots, lamps, rivets, joints = [], [], [], [], []
    for i in range(TEETH):
        a = 360.0 * (i + 0.5) / TEETH
        if K.in_mouth(a, 6.0):
            continue
        if not any(K.near(a, d, 3.0) for d in DIAGONALS):
            teeth.append(K.tangent_box(a, 56.2, 27.6, 3.0, 4.0, 5.2))
        roots.append(K.tangent_box(a, 55.5, 22.6, 0.9, 1.4, 5.4))
        if i % 4 == 1:
            lamps.append(K.tangent_box(a, 53.0, 30.6, 0.8, 1.5, 0.5))
        joints.append(K.tangent_box(a + 180.0 / TEETH, 51.9, 30.42, 5.6, 0.26, 0.12))
        for r in (50.4, 54.2):
            rivets.append(K.tangent_box(a + 2.4, r, 30.5, 0.42, 0.42, 0.24))
            rivets.append(K.tangent_box(a - 2.4, r, 30.5, 0.42, 0.42, 0.24))
    F.boxes(s, 'RimTeeth', teeth, 'paint.tooth', bevel=0.22)
    F.boxes(s, 'RimRibs', roots, 'dark')
    s.detail = 1
    F.boxes(s, 'RimLamps', lamps, 'glow_amber')
    F.boxes(s, 'RimJoints', joints, 'dark')
    F.boxes(s, 'RimRivets', rivets, 'paint.graphite')
    # patched plates: the wheel has been running a long time
    F.boxes(s, 'RimPatch', [K.tangent_box(a, 51.8, 30.5, 4.6, w, 0.22) for a, w in
                            ((31, 5.0), (72, 7.4), (118, 4.4), (163, 6.6), (208, 5.4), (246, 7.8), (291, 4.8), (334, 6.0))],
            'paint.tooth', bevel=0.04)
    s.detail = 0


def build_pawl(s, a=8.0 + 15.0):
    """The escapement pawl beside the mouth: an anchor on a pivot, one jaw in the teeth."""
    F.cylinder(s, 'PawlPivot', K.polar(46.0, a, 28.0), K.polar(46.0, a, 33.4), 2.6, 2.3, material='paint2', segments=24)
    F.box(s, 'PawlArm', K.polar(51.0, a, 32.6), (11.0, 3.0, 1.5), material='paint2', rot_z=math.radians(a), bevel=0.2)
    for e in (-1, 1):
        F.box(s, f'PawlJaw{e:+d}', K.polar(56.0, a + e * 4.4, 31.4), (2.2, 2.4, 3.4), material='paint2',
              rot_z=math.radians(a + e * 4.4), bevel=0.2)
        F.box(s, f'PawlHorn{e:+d}', K.polar(55.4, a + e * 2.4, 32.6), (2.4, 4.6, 1.4), material='paint2',
              rot_z=math.radians(a + e * 2.4), bevel=0.15)
    F.light(s, 'PawlLamp', K.polar(46.0, a, 33.8), 'glow_cyan.scn', size=1.2)


def build_arm(s, k, a):
    """One berth: a lattice jib off the rim, a numbered head, a cross-beam crane and a box on the hook."""
    rz = math.radians(a)
    F.box(s, f'Arm{k}Heel', K.polar(53.0, a, 32.2), (7.0, 10.5, 3.6), material='paint2', rot_z=rz, bevel=0.3)
    F.boxes(s, f'Arm{k}HeelStripe', [K.tangent_box(a, 53.0, 34.05, 1.1, 10.6, 0.14)], 'hazard')
    for e in (-1, 1):
        F.truss(s, f'Arm{k}Chord{e:+d}', K.polar(54.0, a + e * 3.6, 31.4), K.polar(70.0, a + e * 2.8, 31.0), 2.0, 5,
                material='paint2', chord=0.42, web=0.24)
        # struts down onto the hub's own mooring arm: the load goes somewhere
        F.beams(s, f'Arm{k}Strut{e:+d}', [(K.polar(66.0, a + e * 2.6, 30.2), K.polar(58.0, a + e * 2.0, 16.4))], 0.8,
                material='paint.graphite')
    F.boxes(s, f'Arm{k}Ties', [K.tangent_box(a, r, 31.2, 0.6, 7.0, 0.6) for r in (58.0, 62.0, 66.0)], 'paint.graphite')
    F.box(s, f'Arm{k}Head', K.polar(70.4, a, 32.0), (6.4, 10.0, 2.6), material='paint2', rot_z=rz, bevel=0.25)
    F.box(s, f'Arm{k}Plate', K.polar(70.4, a, 33.4), (5.6, 5.6, 0.3), material='paint.graphite', bevel=0.05)
    cx, cy, _ = K.polar(70.4, a)
    stencil.stamp(s, f'Arm{k}Number', [(str(k + 1), 4.6, 0.1)], (cx, cy), f'Arm{k}Plate', finish='paint2.stencil',
                  thickness=0.08, angle=math.pi)
    # the crane: a beam across the jib, a trolley, two falls and the box
    F.box(s, f'Arm{k}Beam', K.polar(62.0, a, 34.0), (2.0, 16.0, 1.6), material='paint', rot_z=rz, bevel=0.15)
    side = 1 if k % 2 else -1
    hook = a + side * 5.4
    F.box(s, f'Arm{k}Trolley', K.polar(62.0, hook, 35.2), (3.2, 2.8, 1.2), material='paint.graphite', rot_z=rz, bevel=0.1)
    F.beams(s, f'Arm{k}Falls', [(K.polar(62.0 + d, hook, 34.6), K.polar(62.0 + d, hook, 27.0)) for d in (-1.2, 1.2)], 0.2,
            material='dark')
    F.box(s, f'Arm{k}Load', K.polar(62.0, hook, 25.4), (8.2, 3.4, 3.4), material='paint.box' if k % 2 else 'paint.box2',
          rot_z=rz, bevel=0.1)
    s.detail = 1
    F.boxes(s, f'Arm{k}LoadRibs', [K.tangent_box(hook, 62.0 + d, 25.4, 0.3, 3.6, 3.6) for d in (-3.9, -2.0, 0.0, 2.0, 3.9)],
            'paint.graphite')
    s.detail = 0
    for e in (-1, 1):
        F.light(s, f'Arm{k}Lamp{e:+d}', K.polar(73.2, a + e * 3.3, 33.6), 'glow_amber', size=0.8)
    F.light(s, f'Arm{k}Strobe', K.polar(72.6, a, 33.9), 'glow_cyan.scn', size=0.7)


def build_mast(s, k, a):
    base = K.polar(41.0, a)
    F.box(s, f'Mast{k}Base', (base[0], base[1], 28.5), (3.0, 3.0, 1.7), material='paint2', rot_z=math.radians(a), bevel=0.08)
    F.truss(s, f'Mast{k}', (base[0], base[1], 29.0), (base[0], base[1], 49.5), 1.7, 6, material='gunmetal',
            chord=0.28, web=0.16)
    F.antenna(s, f'Mast{k}Whip', (base[0], base[1], 49.5), 3.6, tip='glow_cyan.scn')


def build_booms(s):
    """The counting gate: twin booms off the freight terminal at -X, joined by a lit lintel."""
    for e in (-1, 1):
        y = e * 22.0
        F.box(s, f'BoomHinge{e:+d}', (-52.0, y, 27.6), (5.0, 4.4, 3.2), material='paint2', bevel=0.15)
        F.truss(s, f'Boom{e:+d}', (-52.0, y, 28.6), (-88.0, y + e * 2.0, 30.0), 2.4, 10, material='paint2',
                chord=0.42, web=0.24)
        F.beams(s, f'BoomStay{e:+d}', [((-68.0, y + e * 1.0, 29.3), (K.TERM_X0 - 0.3, e * 26.0, 19.0))], 1.0,
                material='paint.graphite')
        F.box(s, f'GatePost{e:+d}', (-88.0, y + e * 2.0, 27.2), (1.8, 1.8, 6.4), material='paint.graphite', bevel=0.08)
        F.light(s, f'GateTip{e:+d}', (-88.0, y + e * 2.0, 23.9), 'glow_red' if e > 0 else 'glow_green', size=0.7)
    F.box(s, 'GateLintel', (-88.0, 0.0, 30.8), (2.0, 49.0, 1.6), material='paint', bevel=0.1)
    F.boxes(s, 'GateHazard', [((-88.0, y, 31.68), (2.02, 1.5, 0.1)) for y in range(-22, 23, 4)], 'dark')
    F.boxes(s, 'GateTally', [((-88.0, y, 29.8), (0.8, 1.4, 0.5)) for y in range(-18, 19, 6)], 'glow_cyan.scn')


def build():
    F.reset_scene()
    s = F.Ship(SHIP_ID, COLORS)
    build_rim(s)
    build_pawl(s)
    for k, a in enumerate(DIAGONALS):
        build_arm(s, k, a)
    for k, a in enumerate(MASTS):
        build_mast(s, k, a)
    build_booms(s)
    return s


if __name__ == '__main__':
    import forge_export as E
    ship = build().finish()
    E.export_ship(ship, E.fleet_spec(SHIP_ID), preview='--live' not in sys.argv)
