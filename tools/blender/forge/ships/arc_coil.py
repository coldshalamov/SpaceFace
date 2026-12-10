"""Madame Kiln's riveted, copper-wound forge capacitor. Blender Z is glTF Y."""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import forge as F  # noqa: E402
import forge_export as E  # noqa: E402
from stencil import stamp  # noqa: E402

ASSET_ID = 'arc-coil'
FOOT, TOP = -22.08, 12.0
COLORS = {
    'paint': '#2b3036',
    'deadmetal.recess': '#20252a',
    'bare.copper': '#b4693a',
    'bare': '#777c7c',
    'hazard': '#aa813d',
    'stripe.tag': '#7aaba2',
    'glow_cyan.core_band': '#86ccff',
}


def build():
    F.reset_scene()
    coil = F.Ship(ASSET_ID, COLORS)

    def cylinder(name, bottom, top, radius, material, end_radius=None, bevel=0.0, cap=True):
        part = F.cylinder(coil, name, (0, 0, bottom), (0, 0, top), radius, end_radius,
                          material=material, segments=24, bevel=bevel, cap=cap, uv_scale=0.17)
        part['forge_bevel_segments'] = 1
        return part

    # A short floor shoe and a 30 WU drum above it. Three independent copper turns sit
    # against the barrel, captured between its end plates and four insulated keepers.
    cylinder('FloorShoe', FOOT, -17.9, 24, 'deadmetal.recess', 23, bevel=0.55)
    cylinder('SteelBarrel', -18, 8.8, 18.2, 'paint')
    cylinder('LowerEndPlate', -17.9, -14.5, 22.1, 'paint', bevel=0.36)
    for i, y in enumerate((-11.8, -5.3, 1.2), start=1):
        cylinder(f'CopperTurn{i}', y, y + 4.2, 21.0, 'bare.copper', bevel=0.52)
    cylinder('Lid', 6.2, 9.3, 22.5, 'paint', 21.4, bevel=0.38)

    for i in range(4):
        angle = math.pi / 4 + i * math.pi / 2
        x, y = math.cos(angle), math.sin(angle)
        F.box(coil, f'WindingKeeper{i}', (21.4 * x, 21.4 * y, -4.0), (3.7, 4.0, 24.0),
              material='deadmetal.recess', bevel=0.2, rot_z=angle, uv_scale=0.16)['forge_bevel_segments'] = 1
        F.cylinder(coil, f'LidRivet{i}', (18.5 * x, 18.5 * y, 9.15), (18.5 * x, 18.5 * y, 10.2),
                   1.22, material='bare', segments=6, bevel=0, uv_scale=0.16)

    # The luminous face is the tapered wall of one inset cap course. Its dark centre
    # is a separate steel plug, so no emissive face is buried under the plug.
    cylinder('CoreSocket', 8.7, 11.45, 14.1, 'deadmetal.recess', 13.55)
    cylinder('CoreBand', 11.38, TOP, 13.52, 'glow_cyan.core_band', 10.7, cap=False)
    cylinder('CorePlug', 9.7, TOP - 0.025, 10.7, 'deadmetal.recess')
    glow = coil.mat('glow_cyan.core_band')
    glow.node_tree.nodes.get('Principled BSDF').inputs['Emission Strength'].default_value = 1.0

    # Replaceable enamel warning plate and one chipped inspection mark on the plug.
    plate = F.plate(coil, 'WarningPlate', [(-5.9, -18.4), (5.9, -18.4), (6.4, -17.9),
                    (6.4, -13.9), (5.9, -13.4), (-5.9, -13.4), (-6.4, -13.9), (-6.4, -17.9)],
                    9.23, 0.55, material='hazard', uv_scale=0.16)
    warning = stamp(coil, 'HighVoltageStencil', [('HIGH', 2.65, 0.16)], (1.25, -15.9), plate.name,
                    'deadmetal.recess', specks=0, chip=0, bite=0)
    bolt = F.plate(coil, 'VoltageBolt', [(-4.1, -17.25), (-3.95, -16.1), (-5.25, -16.1),
                   (-3.8, -14.5), (-3.9, -15.6), (-2.65, -15.6)], 9.775, 0.035,
                   material='deadmetal.recess', uv_scale=0.16)
    for marking in (plate, warning, bolt):
        marking.rotation_euler.z = math.pi
    # Scale the cut and paint chips together so the wear holds up at the inspection camera.
    tag = stamp(coil, 'InspectionTag', [('A1', 0.64, 0.10)], (0, 0), 'CorePlug', 'stripe.tag',
                thickness=0.025, specks=3, chip=0.5, bite=0.35, angle=math.pi - 0.14)
    for vertex in tag.data.vertices:
        vertex.co.x *= 8
        vertex.co.y *= 8
    coil.socket('SOCKET_Arc_Core', (0, 0, TOP))
    coil.socket_names = tuple(coil.sockets)
    return coil


def name_core_band(meshes, _level):
    for mesh in meshes:
        if mesh.name == 'LOD0_Lights_Cyan_core_band':
            mesh.name = 'LOD0_coil-core-band'
            mesh.data.name = mesh.name


if __name__ == '__main__':
    E.export_place(build().finish(), {
        'file': ASSET_ID, 'asset_id': ASSET_ID, 'parts_dir': 'hazard-totems',
        'new_place': True, 'lod_levels': (0,), 'no_collision': True,
        'finish_lod_meshes': name_core_band,
    }, preview='--live' not in sys.argv)
