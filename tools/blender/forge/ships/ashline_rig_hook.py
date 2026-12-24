"""Ashline Rig Hook — the Tether Raider's purpose-built harpoon hull."""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..'))
sys.path.insert(0, HERE)
import forge as F  # noqa: E402
import forge_export as E  # noqa: E402
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'animations'))
import ANI_38  # noqa: E402
from ashline_rig import build_engine, build_frame  # noqa: E402

SHIP_ID = 'ashline_rig_hook'
COLORS = {
    'paint': '#4a1d1b',
    'paint2': '#161719',
    'stripe': '#b8433f',
    'hazard': '#d99a1e',
    'bare': '#868c93',
    'glow_drive': '#ff9a4a',
    'glow_cyan.sodium': '#ff8a2a',
}


def build():
    F.reset_scene()
    s = F.Ship(SHIP_ID, COLORS)
    build_frame(s)
    build_engine(s)

    # A cable spool across the truss: steel wraps between two oxide flanges, so it never reads as a barrel.
    F.cylinder(s, 'Spool', (0.2, -1.5, 0.95), (0.2, 1.5, 0.95), 0.86, material='dark', segments=24)
    for i in range(9):
        y = -1.28 + i * 0.32
        F.cylinder(s, f'Wrap{i}', (0.2, y - 0.12, 0.95), (0.2, y + 0.12, 0.95), 1.0,
                   material='bare' if i % 2 else 'gunmetal', segments=28)
    F.cylinder(s, 'SpoolFlange', (0.2, 1.5, 0.95), (0.2, 1.78, 0.95), 1.42, material='paint', mirror=True, segments=32)
    F.cylinder(s, 'SpoolRim', (0.2, 1.56, 0.95), (0.2, 1.72, 0.95), 1.5, material='hazard', mirror=True, segments=32)
    F.box(s, 'SpoolCheek', (0.2, 1.95, 0.5), (1.5, 0.22, 1.1), material='paint2', mirror=True)

    # Oxide plates and a cab low on the spine: whose ship it is.
    F.box(s, 'PlateA', (-3.0, 0.0, 0.56), (1.9, 2.3, 0.1), material='paint', rot_z=0.04, bevel=0.03)
    F.band(s, 'PlateA', (-3.0, 0, 0), (1, 0, 0), 0.24, 'stripe', facing=(0, 0, 1))
    F.canopy(s, 'Cab', x0=-2.1, x1=-0.4, w=0.6, h=0.5, z=0.6, peak=0.6)

    # One long gun down the middle, and the harpoon in it: a blade as wide as the truss with swept barbs.
    F.box(s, 'BarrelMount', (1.9, 0, 0.7), (1.2, 0.9, 0.6), 'gunmetal')
    F.cylinder(s, 'HarpoonBarrel', (1.2, 0, 1.0), (6.2, 0, 1.0), 0.34, material='gunmetal', segments=20)
    for x in (3.0, 4.4, 5.8):
        F.cylinder(s, f'BarrelRing{x:.1f}', (x, 0, 1.0), (x + 0.3, 0, 1.0), 0.46, material='hazard', segments=20)
    F.cylinder(s, 'HarpoonShaft', (6.2, 0, 1.0), (7.6, 0, 1.0), 0.17, material='bare', segments=14)
    F.plate(s, 'HarpoonBlade', [(7.3, -0.3), (8.0, -0.85), (10.2, 0.0), (8.0, 0.85), (7.3, 0.3)], z0=0.88, thickness=0.26,
            material='bare', chamfer=0.1, chamfer_bottom=0.08)
    F.plate(s, 'HarpoonBarb', [(7.9, 0.5), (8.3, 0.75), (6.5, 1.75), (6.25, 1.5), (7.2, 0.95)], z0=0.9, thickness=0.22,
            material='stripe', chamfer=0.06, mirror=True)
    F.light(s, 'HookTip', (8.3, 0, 1.17), 'glow_amber', size=0.2)
    F.light(s, 'SpoolLamp', (0.2, 1.84, 0.95), 'glow_amber', size=0.24, mirror=True)
    F.light(s, 'NavPort', (4.9, 1.42, 0.5), 'glow_red', size=0.15)
    F.light(s, 'NavStarboard', (4.9, -1.42, 0.5), 'glow_green', size=0.15)

    s.ani38_bank = ANI_38.build(s, list(s.objects), source_asset_id=E.fleet_spec(SHIP_ID)['asset_id'])
    return s


if __name__ == '__main__':
    ship = build().finish()
    live = '--live' in sys.argv
    written = E.export_ship(ship, E.fleet_spec(SHIP_ID), preview=not live)
    if live:
        ANI_38.bake_ship_banks(ship, written, bank_key=E.fleet_spec(SHIP_ID)['file'].replace('_', '-'))
