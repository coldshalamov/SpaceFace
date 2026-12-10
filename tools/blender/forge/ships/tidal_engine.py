"""Tidal Engine — the Lagrange Crucible boss hull.

Five-word idea: "clockwork gravity ring, open core."

Plan read at the 60-degree chase camera: a thick toroidal Foundry-steel ring with a genuinely
open hole, four braced spokes carrying cyan running lights, and a small hazard-banded core drum
suspended in the centre as the thrown-mass target. The ring's lit trim is the pull tell (job 23
wires the behaviour; this file only seats the emissive geometry).

Three values: worn steel paint, pale steel panels, near-black machinery. Identity colour is cyan
light carried on the inner and outer ring lips; a safety-amber hazard belt rides the outer
equator. Everything is attached: spokes bridge hub to ring, the core is hung on the spoke cross.
"""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import forge as F  # noqa: E402
import forge_export as E  # noqa: E402

SHIP_ID = 'tidal_engine'
COLORS = {
    'paint': '#3f4750',      # worn Foundry steel, key-lit to a mid grey
    'paint2': '#5b636d',     # paler panel steel
    'stripe': '#7a5a24',     # amber identity trim
    'hazard': '#b4862a',     # safety amber belt
    'dark': '#161a1f',       # near-black machinery / recesses
    'gunmetal': '#4a5058',
    'glow_cyan': '#5fe8ff',  # steady spoke running lights
    'glow_cyan.pull': '#3b9cad',  # distinct emissive channel for the pull tell
    'glow_amber': '#ffae2a',
    'glow_warm': '#ffc27a',
    'glow_drive': '#7fd8ff',
}

R = 24.0         # torus centreline radius
TUBE = 8.5       # torus tube radius (thick ring; outer 32.5, open bore 15.5)
SPOKE_ANGLES = (0.0, math.pi * 0.5, math.pi, math.pi * 1.5)


def torus_lip(s, name, radius, tube, material, sides=6, segments=72):
    F.ring(s, name, (0.0, 0.0, 0.0), radius, tube, axis=(0, 0, 1), material=material,
           segments=segments, sides=sides)


def hazard_belt(s):
    """Segmented safety-amber belt around the outer equator — boxes seated on the torus flank."""
    specs = []
    n = 24
    for i in range(n):
        a = 2 * math.pi * i / n
        if i % 2 == 1:
            continue
        rr = R + TUBE - 0.35
        specs.append(((rr * math.cos(a), rr * math.sin(a), 0.0), (2.4, 4.6, 1.0), a))
    F.boxes(s, 'HazardBelt', specs, material='hazard')
    specs_dark = []
    for i in range(n):
        a = 2 * math.pi * i / n
        if i % 2 == 0:
            continue
        rr = R + TUBE - 0.35
        specs_dark.append(((rr * math.cos(a), rr * math.sin(a), 0.0), (2.4, 4.6, 1.0), a))
    F.boxes(s, 'HazardBeltDark', specs_dark, material='dark')
    # Striped hazard collar on the inner top slope, ring-facing so it reads from the chase camera.
    band_lit, band_dark = [], []
    m = 28
    rr = R - TUBE + 2.35
    z = 5.38
    for i in range(m):
        a = 2 * math.pi * i / m
        c = (rr * math.cos(a), rr * math.sin(a), z)
        (band_lit if i % 2 == 0 else band_dark).append((c, (1.9, 2.5, 0.55), a))
    F.boxes(s, 'BoreHazard', band_lit, material='hazard')
    F.boxes(s, 'BoreHazardDark', band_dark, material='dark')


def ring_tread(s):
    """Raised tread blocks across the crest: manufactured plates, not noise."""
    specs = []
    n = 20
    for i in range(n):
        a = 2 * math.pi * i / n
        specs.append(((R * math.cos(a), R * math.sin(a), TUBE - 0.05), (3.8, 2.0, 0.7), a))
    F.boxes(s, 'Tread', specs, material='paint2')
    seams = []
    for i in range(n):
        a = 2 * math.pi * (i + 0.5) / n
        seams.append(((R * math.cos(a), R * math.sin(a), TUBE - 0.12), (3.6, 0.5, 0.45), a))
    F.boxes(s, 'TreadSeam', seams, material='dark')


def lip_lights(s):
    """Running lights: thin cyan boxes along the inner and outer lips, beacons at the cardinals."""
    lit = []
    n = 32
    for i in range(n):
        a = 2 * math.pi * i / n
        rr = R + TUBE - 0.2
        lit.append(((rr * math.cos(a), rr * math.sin(a), 0.4), (0.5, 1.7, 0.4), a))
    F.boxes(s, 'OuterLipLight', lit, material='glow_cyan')
    # Put the pull tell on the upper shoulder so the ring is visible from chase view.
    # This finish stays separate from the steady lights through export and packaging.
    pull_lights = []
    rr = R - 4.5
    for i in range(n):
        a = 2 * math.pi * i / n
        pull_lights.append(((rr * math.cos(a), rr * math.sin(a), 7.18), (0.55, 2.75, 0.36), a))
    F.boxes(s, 'PullRingLight', pull_lights, material='glow_cyan.pull')
    for i, a in enumerate(SPOKE_ANGLES):
        rr = R
        F.beacon(s, f'Beacon{i}', (rr * math.cos(a), rr * math.sin(a), TUBE + 0.35), 'glow_amber', size=0.55)


def spokes(s):
    """Four square-section braced spokes from the hub to the ring's inner wall, each lit on top."""
    for i, a in enumerate(SPOKE_ANGLES):
        ca, sa = math.cos(a), math.sin(a)
        r0, r1 = 4.8, R - TUBE + 2.2
        p0 = (r0 * ca, r0 * sa, 0.0)
        p1 = (r1 * ca, r1 * sa, 0.0)
        F.truss(s, f'Spoke{i}', p0, p1, 4.6, 6, material='gunmetal', chord=0.85)
        # box girder seated over the lattice so the spoke reads as structure, not a hairline
        mid = ((r0 + r1) * 0.5 * ca, (r0 + r1) * 0.5 * sa, 0.9)
        length = r1 - r0
        F.box(s, f'SpokeGirder{i}', mid, (length, 1.9, 1.1), material='paint', rot_z=a)
        F.box(s, f'SpokeLight{i}', (mid[0], mid[1], 1.55), (length * 0.92, 0.55, 0.25),
              material='glow_cyan', rot_z=a)
        # amber lamp where the spoke meets the ring and at mid-span
        F.beacon(s, f'SpokeBeaconMid{i}', ((r0 + r1) * 0.5 * ca, (r0 + r1) * 0.5 * sa, 1.7),
                 'glow_amber', size=0.5)
        F.box(s, f'SpokeCollar{i}', (r1 * ca, r1 * sa, 0.2), (1.8, 4.2, 1.3), material='hazard', rot_z=a)


def inner_cage(s):
    """Thin inner cage ring and vertical struts around the open bore."""
    F.ring(s, 'CageLower', (0.0, 0.0, -1.2), 11.5, 1.4, axis=(0, 0, 1), material='gunmetal', segments=48, sides=6)
    F.ring(s, 'CageUpper', (0.0, 0.0, 2.6), 11.5, 1.4, axis=(0, 0, 1), material='gunmetal', segments=48, sides=6)
    struts = []
    n = 8
    for i in range(n):
        a = 2 * math.pi * i / n
        struts.append(((11.5 * math.cos(a), 11.5 * math.sin(a), 0.7), (0.7, 0.7, 4.0), a))
    F.boxes(s, 'CageStrut', struts, material='dark')
    for i in range(4):
        a = math.pi * 0.25 + i * math.pi * 0.5
        F.beacon(s, f'CageBeacon{i}', (11.5 * math.cos(a), 11.5 * math.sin(a), 3.4),
                 'glow_amber', size=0.4)


def core(s):
    """Central hazard-banded drum hung on the spoke cross: the thrown-mass target."""
    F.cylinder(s, 'CoreDrum', (0.0, 0.0, -4.2), (0.0, 0.0, 4.2), 5.2, 4.8, material='gunmetal',
               segments=40, cap_material='dark', bevel=0.12)
    F.ring(s, 'CoreHazard', (0.0, 0.0, 0.0), 5.05, 0.7, axis=(0, 0, 1), material='hazard', segments=40, sides=6)
    F.cylinder(s, 'CoreSeat', (0.0, 0.0, 4.0), (0.0, 0.0, 4.8), 4.4, 3.9, material='dark',
               segments=36, cap_material='dark', bevel=0.0)
    # lit ring + small hub reads as a contained machine rather than one solid lamp
    F.ring(s, 'CoreLip', (0.0, 0.0, 4.55), 3.55, 0.55, axis=(0, 0, 1), material='glow_cyan',
           segments=40, sides=6)
    F.cylinder(s, 'CoreHub', (0.0, 0.0, 4.3), (0.0, 0.0, 5.0), 1.55, 1.2, material='gunmetal',
               segments=20, cap_material='glow_drive', bevel=0.0)
    F.cylinder(s, 'CoreSpindle', (0.0, 0.0, -4.2), (0.0, 0.0, -5.4), 1.6, 0.9, material='dark',
               segments=16, bevel=0.0)
    F.beacon(s, 'CoreBeacon', (0.0, 0.0, 5.05), 'glow_amber', size=0.5)


def rib_greebles(s):
    s.detail = 1
    ribs = []
    n = 12
    for i in range(n):
        a = 2 * math.pi * i / n
        rr = R + TUBE * 0.55
        ribs.append(((rr * math.cos(a), rr * math.sin(a), -TUBE + 1.6), (3.2, 1.2, 1.6), a))
    F.boxes(s, 'Rib', ribs, material='dark')
    # vents seated in the ring's inner wall
    for i, a in enumerate((0.4, 1.9, 3.6, 5.0)):
        rr = R - TUBE + 0.1
        F.vent(s, f'CoreVent{i}', (rr * math.cos(a), rr * math.sin(a), 0.0), (1.4, 2.6, 0.5),
               axis='y', frame='dark')
    s.detail = 0


def build():
    F.reset_scene()
    s = F.Ship(SHIP_ID, COLORS)
    # The parts and census tools also read the explicit texture-role contract.
    for finish in ('paint', 'paint2', 'hazard', 'dark', 'gunmetal'):
        material = s.mat(finish)
        material['spacefaceTextureRole'] = material['spacefaceMaterialRole']

    # main thick torus ring
    torus_lip(s, 'RingOuter', R, TUBE, 'paint', sides=14, segments=80)
    # pale-steel flange hoops on the inner and outer rims; the striped hazard collar sits inboard.
    F.ring(s, 'OuterFlange', (0.0, 0.0, 0.0), R + TUBE - 0.55, 1.3, axis=(0, 0, 1),
           material='paint2', segments=80, sides=8)
    F.ring(s, 'InnerFlange', (0.0, 0.0, 0.0), R - TUBE + 0.55, 1.3, axis=(0, 0, 1),
           material='paint2', segments=80, sides=8)

    hazard_belt(s)
    ring_tread(s)
    lip_lights(s)
    spokes(s)
    inner_cage(s)
    core(s)
    rib_greebles(s)

    # navigation extremes and a dorsal utility mast are not needed on a ring; keep the drive hook
    # at the bore so trails and aftermath read from the centre.
    s.hook('HOOK_DRIVE_CORE', (0.0, 0.0, 0.0))
    F.light(s, 'NavPort', (R - 1.0, 1.2, TUBE + 0.2), 'glow_red', size=0.4)
    F.light(s, 'NavStarboard', (R - 1.0, -1.2, TUBE + 0.2), 'glow_green', size=0.4)
    return s


if __name__ == '__main__':
    ship = build().finish()
    live = '--live' in sys.argv
    written = E.export_ship(ship, E.fleet_spec(SHIP_ID), preview=not live)
    for path, tris in written:
        print(f'[forge] wrote {path} tris={tris}')
