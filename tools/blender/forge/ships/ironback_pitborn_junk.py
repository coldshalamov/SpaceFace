"""Row 514 Pitborn junk kit on the yard-tender Ironback — the hull the Pit fields live in
Ashfall, Vesta and Ceres (factionPresence). Packed rust under mismatched weld plates and a
run of string lamps hung off the carapace (02 §13, 05 §4). Variant of ironback.py
(tools/blender/forge/variant.py); plates and lamps are seated on the real Hull/Pronotum
skin so nothing floats."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import forge as F  # noqa: E402
from variant import main, pin_collision  # noqa: E402

SHIP_ID = 'ironback_pitborn_junk'
COLORS = {
    'paint': '#4a2e1e',            # packed-rust carapace (faction #C8501C lifted by the key)
    'paint2': '#7a4426',
    'stripe': '#7a4426',
    'hazard': '#c89828',           # yard hazard-gold stays — the Pit marks its own
    'dark': '#141110',
    'glow_cyan.oxide': '#ffb04a',  # the dorsal seam becomes a run of string lamps
    'glow_amber': '#ffb04a',
}


def extra(ship):
    """Welded scrap: mismatched plates on the Hull and Pronotum shells plus lamp dots along
    the dorsal — accreted, not designed. skin.hit reads the built mesh so the plates ride
    the real carapace curve."""
    ship.socket_chassis = tuple(ship.objects)
    import bpy
    import skin
    bpy.context.view_layer.update()
    mats = ('bare', 'gunmetal', 'paint2', 'dark')
    spots = [('Hull', -6.4, 1.0), ('Hull', -4.6, -1.2), ('Hull', -2.2, 1.3),
             ('Hull', 0.4, -1.1), ('Pronotum', 2.4, 0.9), ('Pronotum', 3.6, -0.7)]
    for i, (part, x, y) in enumerate(spots):
        h = skin.hit(part, x, y)
        if not h:
            continue
        p, n = h
        if n.z < 0.3:
            continue
        F.box(ship, f'ScrapPlate{i}', tuple(p + n * 0.015),
              (0.8 + 0.3 * (i % 3), 0.55 + 0.25 * (i % 2), 0.06),
              material=mats[i % 4], bevel=0.01)
    for i in range(6):
        h = skin.hit('Hull', -7.2 + i * 1.7, 0.15 * ((i % 3) - 1))
        if not h:
            continue
        p, n = h
        if n.z < 0.4:
            continue
        F.light(ship, f'StringLamp{i}', tuple(p + n * 0.06), 'glow_amber', size=0.10)
    # Someone cut down an arena barrier to bridge the failed starboard
    # legs. The old light housings are still wired to the seam.
    for i, x in enumerate((-5.16, -2.74, -.09)):
        F.box(ship, f'Foot{i}', (x, -2.9, .34), (.41, 1.68, .88),
              material='gunmetal', bevel=.04)
    F.sweep(ship, 'Fence', [(-5.68, -2.1, .56), (-5.22, -3.52, .88),
                            (-1.44, -3.84, 1.02), (.76, -3.49, .68), (1.1, -2.13, .27)],
            .41, .56, material='hazard', bevel=.032)
    F.sweep(ship, 'Brace', [(-5.21, -3.51, .96), (-3.68, -2.25, 1.38),
                            (-1.27, -.52, 1.56)], .44, .19, material='bare', bevel=.018)
    for i, (x, y, z, length) in enumerate(((-4.41, -3.59, .94, .76),
                                           (-3.25, -3.68, .98, .32),
                                           (-1.72, -3.81, 1.04, 1.2))):
        F.box(ship, f'LampCase{i}', (x, y, z+.34), (length, .42, .28),
              material='dark', bevel=.026)
        F.box(ship, f'LampFace{i}', (x, y-.1, z+.48), (length-.1, .2, .041),
              material='glow_amber', bevel=0)
    # A single facet catches the edge light on these small fittings.
    for part in ship.objects[len(ship.socket_chassis):]:
        part['forge_bevel_segments'] = 1
    pin_collision(ship, SHIP_ID)


if __name__ == '__main__':
    main('ironback', SHIP_ID, COLORS, extra, lod_ratios={1: 0.342, 2: 0.152})
