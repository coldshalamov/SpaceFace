"""Madame Kiln's induction crucible: a refractory pot inside a caged copper coil, crowned with a
toothed ring. The game lights the coil, the crown's dial and the melt (src/render/vfx/hazardFireVfx.js
reads the turn heights and the dial radius from src/data/hazardTotems.js). Blender Z is glTF Y."""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import forge as F  # noqa: E402
import forge_export as E  # noqa: E402
from stencil import stamp  # noqa: E402

ASSET_ID = 'induction-crucible'
FOOT, TOP = -22.08, 12.0
CROWN = 10.2                       # crown ring underside; its top face is TOP
TURNS = (-12.6, -6.9, -1.2, 4.5)   # coil turn centres (INDUCTION_CRUCIBLE.look.coilTurnY)
TURN_R, TURN_TUBE = 19.5, 1.45
CAGE_R = 22.6
COLORS = {
    'paint': '#2b3036',
    'paint2': '#464442',
    'deadmetal.recess': '#20252a',
    'deadmetal.liner': '#241e1c',
    'bare.copper': '#b4693a',
    'bare': '#777c7c',
    'hazard': '#aa813d',
    'glow_amber.lip': '#ff6a1c',
}


def build():
    F.reset_scene()
    c = F.Ship(ASSET_ID, COLORS)

    def cylinder(name, bottom, top, radius, material, end_radius=None, segments=24, cap=True):
        part = F.cylinder(c, name, (0, 0, bottom), (0, 0, top), radius, end_radius,
                          material=material, segments=segments, bevel=0, cap=cap, uv_scale=0.17)
        return part

    # Floor shoe and the cage's lower ring: the machine stands on the deck like the Arc Coil.
    cylinder('FloorShoe', FOOT, -19.6, 23.2, 'deadmetal.recess', 22.6)
    F.annulus(c, 'CageFootRing', (0, 0), 16.0, 23.0, -19.6, 1.6, material='paint',
              side_material='paint2', segments=24, bevel=0)

    # The refractory pot, open at the top. Its floor is the melt the game lights.
    cylinder('CruciblePot', -19.6, 9.2, 15.4, 'deadmetal.liner', 16.6)
    F.annulus(c, 'MouthCollar', (0, 0), 13.8, 17.0, 9.2, 1.8, material='bare',
              side_material='deadmetal.liner', segments=24, bevel=0)
    # The neon lip: one thin luminous course round the inside of the mouth.
    cylinder('NeonLip', 9.7, 11.0, 13.74, 'glow_amber.lip', cap=False)
    lip = c.mat('glow_amber.lip')
    lip.node_tree.nodes.get('Principled BSDF').inputs['Emission Strength'].default_value = 1.2

    # The induction coil: four heavy copper turns held off the pot by insulated keepers.
    for i, z in enumerate(TURNS, start=1):
        F.ring(c, f'CoilTurn{i}', (0, 0, z), TURN_R, TURN_TUBE, axis=(0, 0, 1),
               material='bare.copper', segments=20, sides=6, uv_scale=0.17)
    keepers = [math.pi / 4 + i * math.pi / 2 for i in range(4)]
    F.boxes(c, 'CoilKeepers', [((17.6 * math.cos(a), 17.6 * math.sin(a), -5.0), (2.6, 3.0, 23.0), a)
                               for a in keepers], material='deadmetal.recess', uv_scale=0.16)

    # The cage: eight flat bars from the foot ring to the crown, standing clear of the coil.
    bars = []
    for i in range(8):
        a = math.pi / 8 + i * math.tau / 8
        bars.append(((CAGE_R * math.cos(a), CAGE_R * math.sin(a), (-18.0 + CROWN) / 2),
                     (1.7, 2.6, CROWN + 18.0), a))
    F.boxes(c, 'CageBars', bars, material='paint', uv_scale=0.16)

    # The crown: a dark ring with steel gear teeth round its edge. From the chase camera this is
    # the outline: a toothed wheel with a glowing mouth in its middle.
    F.annulus(c, 'CrownRing', (0, 0), 17.4, 22.5, CROWN, TOP - CROWN, material='paint',
              side_material='paint2', segments=24, bevel=0)
    teeth = []
    for i in range(24):
        a = i * math.tau / 24
        teeth.append(((23.2 * math.cos(a), 23.2 * math.sin(a), CROWN + (TOP - CROWN) / 2),
                      (1.6, 2.3, TOP - CROWN), a))
    F.boxes(c, 'CrownTeeth', teeth, material='bare', uv_scale=0.16)

    # One enamel warning plate on the foot ring, south face, and its stencil.
    plate = F.plate(c, 'WarningPlate', [(-5.2, -22.4), (5.2, -22.4), (5.6, -22.0), (5.6, -18.6),
                    (-5.6, -18.6), (-5.6, -22.0)], -18.0, 0.5, material='hazard', uv_scale=0.16)
    warning = stamp(c, 'HeatStencil', [('SLAG', 2.2, 0.16)], (0.0, -20.4), plate.name,
                    'deadmetal.recess', specks=0, chip=0, bite=0)
    for marking in (plate, warning):
        marking.rotation_euler.z = math.pi

    c.socket('SOCKET_Crucible_Mouth', (0, 0, 9.6))
    c.socket_names = tuple(c.sockets)
    return c


def name_lip(meshes, _level):
    for mesh in meshes:
        if mesh.name == 'LOD0_Beacon_Amber_lip':
            mesh.name = 'LOD0_crucible-neon-lip'
            mesh.data.name = mesh.name


if __name__ == '__main__':
    E.export_place(build().finish(), {
        'file': ASSET_ID, 'asset_id': ASSET_ID, 'parts_dir': 'hazard-totems',
        'new_place': True, 'lod_levels': (0,), 'no_collision': True,
        'finish_lod_meshes': name_lip,
    }, preview='--live' not in sys.argv)
