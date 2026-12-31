"""Concord pursuit Hornet with paired forward rangefinders."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import forge as F
from variant import main, pin_collision

SHIP_ID = 'hornet_scn_interdictor'
COLORS = {'paint': '#22407a', 'paint2': '#1a1f2b', 'stripe': '#b9c6dc', 'hazard': '#b9c6dc',
          'glow_cyan.jacket': '#5aa8ff'}  # Concord blue, lit: the wing leading edges

def intercept(s):
    # The patrol's long baseline is immediately inboard of the two
    # articulated gun pods. Leave clear air between the probes and nose.
    F.plate(s, 'RangeShoe', [(-2.91, 2.38), (-.34, 2.38), (1.91, 2.71),
                             (2.24, 2.99), (2.24, 3.24), (-2.35, 3.24)],
            .045, .31, material='paint2', mirror=True, chamfer=.065, bevel=.015)
    F.plate(s, 'RangeHood', [(-1.96, 2.56), (.61, 2.56), (2.15, 2.89),
                             (2.15, 3.18), (-1.67, 3.18), (-2.16, 2.88)],
            .314, .19, material='stripe', mirror=True, chamfer=.045, bevel=.015)
    F.box(s, 'Shutter', (1.65, 3, .502), (.38, .28, .034),
          material='dark', mirror=True, bevel=0)
    F.box(s, 'RangeGlass', (2.239, 3.1, .207), (.043, .18, .115),
          material='glow_cyan.jacket', mirror=True, bevel=0)
    pin_collision(s, SHIP_ID)


if __name__ == '__main__':
    main('hornet', SHIP_ID, COLORS, extra=intercept)
