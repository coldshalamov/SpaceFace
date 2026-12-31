"""Row 514 Pitborn junk-and-string-light kit: the yard Mule rebuilt in rust and primer,
its saddle pods patched with mismatched welded plates and hung with a run of work lamps —
the Pit hangs lights on everything it owns (02 §13, 05 §4). Same hull as mule_freight.py
(tools/blender/forge/variant.py); plates sit on the flat authored pod lids so nothing
floats."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import forge as F  # noqa: E402
from variant import main, pin_collision  # noqa: E402

SHIP_ID = 'mule_pitborn_junk'
COLORS = {
    'paint': '#4a2e1e',            # packed-rust hull (faction #C8501C lifted by the key)
    'paint2': '#7a4426',
    'stripe': '#c89828',           # yard hazard-gold stays — the Pit marks its own
    'hazard': '#c8501c',
    'dark': '#141110',
    'glow_cyan.cream': '#ffb04a',  # the dorsal line turns into a string of work lamps
}


def extra(ship):
    """Welded scrap: mismatched plates on each flat pod lid plus a run of lamp dots along
    the outboard top edge — accreted, not designed."""
    ship.socket_chassis = tuple(ship.objects)
    import mule_freight as mule
    py, w, h = mule.PY, mule.POD_W, mule.POD_H
    zlid = h / 2 + 0.035
    # patch plates — odd sizes, mixed finishes, only on the flat lid so nothing floats
    mats = ('bare', 'gunmetal', 'paint2', 'hazard')
    plates = []
    for i in range(6):
        x = mule.POD_X0 + 0.7 + i * 1.45
        yoff = (-0.35, 0.28, -0.1, 0.42, -0.42, 0.12)[i]
        plates.append(((x, py + yoff, zlid),
                       (0.9 + 0.25 * (i % 3), 0.6 + 0.2 * (i % 2), 0.07), i * 0.53))
    for sgn in (1, -1):
        for i, ((px, py_, pz), ps, rot) in enumerate(plates):
            F.box(ship, f'ScrapPlate{sgn}_{i}', (px, sgn * py_, pz), ps, rot_z=rot,
                  material=mats[i % len(mats)], bevel=0.01)
        # string lights along the outboard lid edge
        for i in range(5):
            F.light(ship, f'StringLamp{sgn}_{i}',
                    (mule.POD_X0 + 0.55 + i * 1.8, sgn * (py + w / 2 - 0.1), zlid + 0.05),
                    'glow_amber', size=0.11)
    # A discarded crowd barrier made into a runners' sidecar. The slot
    # at the nose and the unpaired brace expose where the posts were cut.
    F.plate(ship, 'BentFence', [(-4.13, -2.87), (-4.28, -3.78), (-3.55, -4.11),
                               (.86, -4.04), (2.12, -3.58), (1.44, -3.56),
                               (.66, -3.74), (-3.33, -3.79), (-3.62, -2.87)],
            .16, .47, material='hazard', side_material='dark', bevel=.03)
    F.sweep(ship, 'Bypass', [(-3.5, -3.97, .48), (-2.95, -3.24, 1.23),
                             (-1.69, -2.16, 1.11)], .38, .24, material='bare', bevel=.024)
    F.box(ship, 'Stay', (.71, -3.48, .35), (.36, 1.12, .49),
          material='gunmetal', bevel=.03)
    F.box(ship, 'CutEnd', (1.71, -3.62, .48), (.73, .31, .38),
          material='paint2', bevel=.024)
    # A single facet catches the edge light on these small fittings.
    for part in ship.objects[len(ship.socket_chassis):]:
        part['forge_bevel_segments'] = 1
    pin_collision(ship, SHIP_ID)


if __name__ == '__main__':
    main('mule_freight', SHIP_ID, COLORS, extra, lod_ratios={1: 0.344, 2: 0.148})
