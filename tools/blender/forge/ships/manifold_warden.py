"""Manifold Warden — three heat stacks on a frosted pressure block."""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import forge as F  # noqa: E402
import forge_export as E  # noqa: E402

SHIP_ID = 'manifold_warden'
COLORS = {
    'paint': '#45576a',
    'paint2': '#647c8b',
    'ceramic.frost': '#a1b9c1',
    'dark': '#182530',
    'gunmetal': '#344553',
    'hazard': '#9a6b29',
    'glow_amber': '#ffb34c',
    'glow_drive': '#99daff',
}
STACK_X = (-18, 0, 18)


def clipped_box(x, y, length, width, cut):
    a, b = length / 2, width / 2
    return [(x + u, y + v) for u, v in (
        (-a + cut, -b), (a - cut, -b), (a, -b + cut), (a, b - cut),
        (a - cut, b), (-a + cut, b), (-a, b - cut), (-a, -b + cut),
    )]


def heat_stack(ship, x):
    center = (x, 0)
    F.plate(ship, 'PressureFlange', clipped_box(x, 0, 15.2, 17.4, 2.4), 0.7, 2.0,
            material='gunmetal', chamfer=0.55, side_material='dark')
    F.annulus(ship, 'RaisedHeatStack', center, 4.2, 6.5, 2.3, 5.6, material='paint2',
              side_material='gunmetal', segments=32, bevel=0.17)
    F.annulus(ship, 'RecessedLip', center, 4.0, 6.6, 7.75, 0.55, material='dark',
              segments=32, bevel=0.12)
    F.annulus(ship, 'AmberCollectionRing', center, 4.72, 5.55, 8.22, 0.16, material='glow_amber',
              segments=32, bevel=0.04)
    F.boxes(ship, 'VentGrille', [
        ((x, y, 6.65), (length, 0.58, 0.78))
        for y, length in ((-2.6, 5.7), (-1.3, 7.7), (0, 8.15), (1.3, 7.7), (2.6, 5.7))
    ], material='gunmetal', bevel=0.09)

    ship.detail = 1
    F.boxes(ship, 'StackBraces', [
        ((x + 6.26 * math.cos(a), 6.26 * math.sin(a), 4.63), (0.95, 1.0, 4.35), a)
        for a in (i * math.tau / 8 for i in range(8))
    ], material='dark', bevel=0.1)
    F.boxes(ship, 'FlangeLocks', [
        ((x + u, v, 2.83), (1.2, 1.7, 0.4))
        for u in (-5.8, 5.8) for v in (-6.65, 6.65)
    ], material='hazard', bevel=0.08)
    ship.detail = 0


def build():
    F.reset_scene()
    ship = F.Ship(SHIP_ID, COLORS)
    for finish in ('paint', 'paint2', 'dark', 'gunmetal', 'hazard'):
        material = ship.mat(finish)
        material['spacefaceTextureRole'] = material['spacefaceMaterialRole']

    F.plate(ship, 'PressureBlock', clipped_box(0, 0, 67.2, 25.8, 4.7), -5.7, 6.8,
            material='paint', chamfer=1.6, chamfer_bottom=1.1, side_material='gunmetal')
    F.plate(ship, 'LowerKeel', clipped_box(-1, 0, 56, 19, 3.2), -7.15, 2.1,
            material='dark', chamfer=0.55)
    F.plate(ship, 'ArmoredBow', clipped_box(27.9, 0, 7.4, 18.5, 2.2), 0.6, 1.6,
            material='paint2', chamfer=0.48)
    F.plate(ship, 'PumpHousing', clipped_box(-27.8, 0, 7.6, 20.4, 2.1), 0.55, 2.2,
            material='gunmetal', chamfer=0.55)

    for side in (-1, 1):
        y = side * 10.1
        F.plate(ship, 'PipeTrench', clipped_box(0, y, 49.5, 4.2, 1.15), 0.75, 0.65,
                material='dark', chamfer=0.15)
        F.cylinder(ship, 'CoolantHeader', (-25, y, 1.48), (25, y, 1.48),
                   0.65, 0.65, material='gunmetal', segments=12)
        for x in (-23.8, -12.1, 5.9, 17.8):
            # Frost gathers on the outboard armor shoulders and leaves the hot throats bare.
            F.plate(ship, 'ColdSidePlate', clipped_box(x, side * 11.25, 6.3, 3.0, 0.65),
                    0.5, 0.9, material='paint2', chamfer=0.2)
            F.plate(ship, 'PlateFrost', [
                (x + u, side * (11.25 + v)) for u, v in (
                    (-2.65, 0), (-1.35, -0.73), (-0.25, -0.28), (1.5, -0.77),
                    (2.55, 0.23), (1.92, 1.16), (-2.1, 1.06),
                )[::side]
            ], 1.385, 0.12, material='ceramic.frost', chamfer=0.045)
        F.nozzle(ship, 'PumpExhaust', (-30.4, side * 5.4, -2.8), 2.1, 2.8,
                 material='gunmetal', glow='glow_drive', segments=16)

    for x in STACK_X:
        heat_stack(ship, x)

    # The clamps carry the shoulder line between the frost plates. Keep them
    # on both distant hulls and spend fewer triangles on their bevels.
    ship.lod_ratios = {1: 0.22, 2: 0.115}
    F.boxes(ship, 'HeaderClamps', [
        ((x, side * 10.1, 1.55), (0.6, 2.1, 1.46))
        for x in range(-24, 25, 4) for side in (-1, 1)
    ], material='paint2', bevel=0.12)
    F.light(ship, 'PortNav', (29.6, 8, 2.12), 'glow_red', size=0.35)
    F.light(ship, 'StarboardNav', (29.6, -8, 2.12), 'glow_green', size=0.35)
    ship.hook('HOOK_DRIVE_CORE', (-31, 0, -2.8))
    return ship


if __name__ == '__main__':
    E.export_ship(build().finish(), E.fleet_spec(SHIP_ID), preview='--live' not in sys.argv)
