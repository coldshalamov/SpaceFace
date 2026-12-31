"""Row 514 Fulfillment hospital-white barcode kit: the re-router hauler Mule in bone
livery with stamp-red seals and a printed barcode band across each saddle pod — a
requisition form that happens to fly (02 §11). Same hull as mule_freight.py
(tools/blender/forge/variant.py); the pod face is authored flat so the barcode stripes
sit proud but seated."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import forge as F  # noqa: E402
from variant import main, pin_collision  # noqa: E402

SHIP_ID = 'mule_fulfillment_hauler'
COLORS = {
    'paint': '#787668',            # bone white authored a step under target (#F0F0E8 lifted)
    'paint2': '#8f8d80',
    'stripe': '#9a9688',
    'hazard': '#a03828',           # the stamp-red of a stamped form, not warning yellow
    'dark': '#16171a',
    'glow_cyan.cream': '#e8ddc0',  # warm-white reading lamps
}


def extra(ship):
    """The barcode: thin dark stripes printed up each pod's outboard face and across its
    lid — the same marks a requisition crate would carry. Pod wall is authored flat at
    y=±(PY+POD_W/2) so the stripes sit 0.02 proud and cannot float."""
    ship.socket_chassis = tuple(ship.objects)
    import mule_freight as mule
    py, w = mule.PY, mule.POD_W
    x0, x1 = mule.POD_X0 + 0.35, mule.POD_X1 - 0.35
    h = mule.POD_H
    yo = py + w / 2 + 0.02
    # a deterministic code: widths/gaps vary but every barcode reads identical
    bars = []
    x = x0
    i = 0
    while x < x1:
        bw = (0.05, 0.12, 0.03, 0.18, 0.07)[i % 5]
        gap = (0.10, 0.16, 0.07, 0.12, 0.20)[i % 5]
        bars.append(((x + bw / 2, yo, 0.02), (bw, 0.06, h * 0.72)))
        x += bw + gap
        i += 1
    for sgn in (1, -1):
        F.boxes(ship, f'Barcode{sgn}',
                [((bx, sgn * by, bz), bs) for (bx, by, bz), bs in bars], 'dark', bevel=0)
    # one stamped seal plate over the code, off the bars
    for sgn in (1, -1):
        F.box(ship, f'Seal{sgn}', (x0 + 0.55, sgn * yo, 0.62), (0.5, 0.07, 0.34),
              material='hazard', bevel=0.02)
    # Two medical lock combs grip the lids. Only the centre band seals
    # the entire load, so the pods still read as distinct containers.
    for i, x in enumerate(mule.RIBS):
        F.box(ship, f'Latch{i}', (x, py+.38, 1.06), (.73, 1.65, .42),
              material='paint2', mirror=True, bevel=.06)
        F.box(ship, f'Index{i}', (x, py+.91, 1.28), (.45, .22, .045),
              material='dark', mirror=True, bevel=0)
    F.box(ship, 'TamperBand', (mule.RIBS[1], 0, 1.34), (.49, 5.78, .15),
          material='hazard', bevel=.025)
    F.box(ship, 'Witness', (mule.RIBS[1], 1.02, 1.42), (.62, .76, .055),
          material='stripe', bevel=.005)
    # A single facet catches the edge light on these small fittings.
    for part in ship.objects[len(ship.socket_chassis):]:
        part['forge_bevel_segments'] = 1
    pin_collision(ship, SHIP_ID)


if __name__ == '__main__':
    main('mule_freight', SHIP_ID, COLORS, extra, lod_ratios={1: 0.344, 2: 0.148})
