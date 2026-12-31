"""Drift Miners Collective barge: dark copper plate with bright copper bands, an umber bin and copper strip lights.
Same hull as helios_cradle.py (tools/blender/forge/variant.py)."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import forge as F
from variant import main, pin_collision  # noqa: E402

SHIP_ID = 'helios_cradle_dmc'
COLORS = {'paint': '#4b2511', 'paint2': '#20130a', 'stripe': '#e0883a', 'hazard': '#e0883a',
          'glow_amber': '#ff5a14'}  # copper-red, lit: cabin ring + arm lines (and the work lamps)


def extra(ship):
    # Quarry steps open toward the bucket. The wear lip is replaceable
    # independently of the heavy casting, like the jaw of a rock breaker.
    ship.socket_chassis = tuple(ship.objects)
    for i, x in enumerate((-3.2, 1.2)):
        F.plate(ship, f'Apron{i}', [(x-1.33, 3.54), (x+1.32, 3.54), (x+1.32, 4.37),
                                    (x+.94, 4.37), (x+.94, 4.95), (x+.52, 4.95),
                                    (x+.52, 5.41), (x-1.33, 5.41)],
                1.1, 1.18, material='paint2', top_material='paint', mirror=True,
                chamfer=.12, bevel=.034)
        F.box(ship, f'Lip{i}', (x-.43, 5.19, 2.28), (1.74, .36, .15),
              material='stripe', mirror=True, bevel=.02)
        ship.detail = 1
        F.box(ship, f'Slide{i}', (x-.49, 4.0, 2.34), (.51, 1.4, .19),
              material='bare', mirror=True, bevel=.018)
        ship.detail = 0
    # A single facet catches the edge light on these small fittings.
    for part in ship.objects[len(ship.socket_chassis):]:
        part['forge_bevel_segments'] = 1
    pin_collision(ship, SHIP_ID)


if __name__ == '__main__':
    main('helios_cradle', SHIP_ID, COLORS, extra)
