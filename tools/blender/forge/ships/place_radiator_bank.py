"""Radiator bank (place_radiator_bank) — Forge rebuild.

Idea: "the heat fence". A manifold skid carrying six packs of thin radiator leaves between two
header rails, with a furnace grille burning low in every gap. Nothing covers it: from above the
bank reads as a ladder of fins with embers between them, and that is the view a pilot has. Over the
wreck holds it stands as much as 137 units long, so the rails are in spliced lengths, each pack is
four leaves and not a slab, and the gaps go down to the pipes. It has been kept going for years:
two packs are cold, one wears a patch, and only one stretch of the walkway is left.

The outline and the sockets are what the simulation measures. The end houses, the feet, the lamp
and the handrail therefore stay where they were.
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import forge as F  # noqa: E402
import claim_outpost_kit as K  # noqa: E402

SHIP_ID = 'place_radiator_bank'
COLORS = dict(K.COLORS)


def build():
    F.reset_scene()
    s = F.Ship(SHIP_ID, COLORS)

    # --- manifold skid frame ----------------------------------------------------------------------
    F.box(s, 'Skid', (0, 0, 0.7), (16.5, 1.6, 1.4), material='paint2', bevel=0.08)
    for e in (-1, 1):
        F.box(s, f'Foot{e:+d}', (e * 7.6, 0, 0.4), (1.6, 2.4, 0.8), material='paint.aged',
              bevel=0.05)
    # feed pipes along the skid
    F.cylinder(s, 'FeedA', (-8.2, -0.5, 1.6), (8.2, -0.5, 1.6), 0.3, material='gunmetal',
               segments=10)
    F.cylinder(s, 'FeedB', (-8.2, 0.5, 1.6), (8.2, 0.5, 1.6), 0.22, material='gunmetal',
               segments=8)

    # --- six packs of leaves on risers ---------------------------------------------------------------
    fin_x = [-6.8 + k * 2.72 for k in range(6)]
    cold = (1, 4)
    for k, fx in enumerate(fin_x):
        F.cylinder(s, f'Riser{k}', (fx, 0, 1.4), (fx, 0, 2.2), 0.35, material='gunmetal',
                   segments=10)
        # a shoe and a head hold the four leaves apart
        F.box(s, f'Shoe{k}', (fx, 0, 2.15), (1.62, 1.5, 0.3), material='paint2', bevel=0.0)
        leaves = [fx - 0.66 + n * 0.44 for n in range(4)]
        F.boxes(s, f'Leaves{k}', [((x, 0, 4.7), (0.13, 1.5, 4.9)) for x in leaves],
                material='paint2')
        # worn pale along the top, where boots and hooks have been
        F.boxes(s, f'LeafCaps{k}', [((x, 0, 7.2), (0.19, 1.42, 0.14)) for x in leaves],
                material='paint.aged')
        F.boxes(s, f'PackBands{k}', [((fx, e * 0.78, z), (1.56, 0.08, 0.2))
                                     for e in (-1, 1) for z in (3.3, 5.9)], material='paint.aged')
        # the hot pass: one thin line between the middle leaves, on the packs that still run
        if k not in cold:
            F.box(s, f'FinEdge{k}', (fx, 0, 6.95), (0.1, 1.2, 0.12), material='glow_amber',
                  bevel=0.0)
    # a plate riveted over a pack that leaked
    F.box(s, 'Patch', (fin_x[4] + 0.1, -0.86, 4.5), (1.3, 0.08, 1.9), material='paint.aged',
          bevel=0.02, rot=(0, 0.06, 0))

    # --- furnace grilles in the five gaps: embers behind slats, low enough to look down on ----------
    for k in range(5):
        gx = (fin_x[k] + fin_x[k + 1]) / 2
        F.box(s, f'CoreBack{k}', (gx, 0.12, 3.9), (0.96, 0.5, 3.4), material='paint2', bevel=0.0)
        F.box(s, f'Core{k}', (gx, -0.18, 3.9), (0.6, 0.12, 2.9), material='glow_amber', bevel=0.0)
        F.box(s, f'CoreTop{k}', (gx, 0.1, 5.66), (0.62, 0.34, 0.12), material='glow_amber', bevel=0.0)
        F.boxes(s, f'Slats{k}', [((gx, -0.31, 2.5 + n * 0.62), (0.96, 0.1, 0.13)) for n in range(5)],
                material='paint2')

    # --- two header rails in lengths, with a collar over every joint -------------------------------
    for e in (-1, 1):
        F.box(s, f'Header{e:+d}', (0, e * 0.76, 7.5), (15.6, 0.3, 0.42), material='paint.aged',
              bevel=0.04)
        F.boxes(s, f'Collars{e:+d}', [((x, e * 0.76, 7.52), (0.5, 0.38, 0.5))
                                      for x in (-5.44, -2.72, 0, 2.72, 5.44)], material='paint2')
    F.beams(s, 'HeaderTies', [((x, -0.7, 7.5), (x, 0.7, 7.5)) for x in (-5.44, 0, 5.44)], 0.2,
            material='gunmetal')
    F.beams(s, 'HeaderBraces', [((-2.72, -0.66, 7.42), (-0.3, 0.66, 7.42)),
                                ((2.72, -0.66, 7.42), (5.1, 0.66, 7.42))], 0.12, material='gunmetal')

    # --- end houses widening the plan at both ends ---------------------------------------------------
    for k, ex in enumerate((-8.0, 8.0)):
        F.box(s, f'EndHouse{k}', (ex, 0, 3.0), (1.8, 1.9, 4.2), material='paint2',
              bevel=0.12, taper=0.9)
        # a worn hatch let into the lid
        F.panel(s, f'EndHouse{k}', (ex, 0), (0.76, 1.0), 'paint.aged', depth=0.02)
        F.box(s, f'EndBand{k}', (ex, 0, 4.7), (1.92, 0.6, 0.24), material='hazard',
              bevel=0.0)
        F.light(s, f'EndLamp{k}', (ex, -1.0, 5.4), 'glow_amber', size=0.35)

    # --- what is left of the service walkway: one grated stretch, one plate sprung at its edge ---------
    F.boxes(s, 'Grating', [((-7.1 + n * 0.3, 0, 7.66), (0.12, 1.3, 0.1)) for n in range(6)],
            material='gunmetal')
    F.box(s, 'WalkPlate', (1.36, 0.02, 7.74), (1.9, 1.3, 0.07), material='paint2', bevel=0.01,
          rot=(0.07, 0.05, 0.03))
    for k in range(5):
        F.cylinder(s, f'Rail{k}', (-7.0 + k * 3.5, 0.55, 7.7), (-7.0 + k * 3.5, 0.55, 8.6),
                   0.07, material='paint2', segments=6)
    F.cylinder(s, 'RailTop', (-7.2, 0.55, 8.6), (7.2, 0.55, 8.6), 0.07, material='hazard',
               segments=6)
    F.beacon(s, 'SkidStrobe', (-8.0, 0, 5.6), finish='glow_red', size=0.35)
    return s


if __name__ == '__main__':
    import forge_export as E
    ship = build().finish()
    E.export_ship(ship, E.fleet_spec(SHIP_ID), preview='--live' not in sys.argv)
