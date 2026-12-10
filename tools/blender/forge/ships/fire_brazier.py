"""Foundry cast firing bowl on a welded cradle. Flames are added by the game."""
import math
import os
import sys

import bmesh

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import forge as F  # noqa: E402
import forge_export as E  # noqa: E402

ASSET_ID = 'fire-brazier'
FOOT, TOP = -22.08, 12.0
COLORS = {
    'paint': '#2b3036',
    'paint2': '#464442',
    'deadmetal.liner': '#241e1c',
    'bare': '#756862',
    'hazard': '#aa813d',
    'glow_amber.rim': '#ff7a1a',
}


def cast_bowl(brazier):
    # Revolve the casting section from underside to throat. Each strip takes the finish
    # of the point it starts at. A steel land separates the hot liner from the outer edge.
    section = (
        (5.0, -8.8, 'paint'), (10.6, -8.8, 'paint'), (14.7, -4.4, 'paint'),
        (19.8, 2.4, 'paint2'), (22.9, 7.9, 'paint'), (23.6, 10.7, 'bare'),
        (22.8, TOP, 'bare'), (20.9, TOP, 'glow_amber.rim'),
        (19.45, 11.15, 'deadmetal.liner'), (16.2, 5.0, 'deadmetal.liner'),
        (11.7, 0.0, 'deadmetal.liner'), (7.4, -0.9, 'deadmetal.liner'),
    )
    segments = 32
    bm = bmesh.new()
    angles = [math.tau * i / segments for i in range(segments)]
    rows = [[bm.verts.new((0.90 * r * math.cos(a), r * math.sin(a), z)) for a in angles]
            for r, z, _ in section]
    finishes = list(dict.fromkeys(material for _, _, material in section))
    bm.faces.new(list(reversed(rows[0])))
    for lower, upper, (_, _, material) in zip(rows, rows[1:], section):
        for i in range(segments):
            j = (i + 1) % segments
            face = bm.faces.new((lower[i], lower[j], upper[j], upper[i]))
            face.material_index = finishes.index(material)
    bm.faces.new(rows[-1]).material_index = finishes.index('deadmetal.liner')
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    brazier.add(F._new_object('CastBowl', bm, brazier.slots(finishes),
                              bevel=0, uv_scale=0.21, smooth_angle=28))


def build():
    F.reset_scene()
    brazier = F.Ship(ASSET_ID, COLORS)
    cast_bowl(brazier)
    liner = brazier.mat('deadmetal.liner')
    liner.node_tree.nodes.get('Normal Map').inputs['Strength'].default_value = 0.40

    # Cast ears give the otherwise round mouth a clear shape from a steep camera angle.
    for side in (-1, 1):
        ear = F.box(brazier, f'HandlingEar{side:+d}', (side * 21.3, 0, 8.45), (5.4, 7.4, 4.7),
                    material='paint2', bevel=0.65, uv_scale=0.20)
        ear['forge_bevel_segments'] = 1

    # The bowl seats on a bolted saddle. Four raked, flanged legs carry it into two
    # rolled channel skids whose broad feet read from the top-down chase camera.
    saddle = F.cylinder(brazier, 'Saddle', (0, 0, -13.8), (0, 0, -8.2), 11.8, 12.1,
                        segments=16, material='paint2', bevel=0.3, uv_scale=0.16)
    saddle['forge_bevel_segments'] = 1
    legs = []
    for y in (-10.3, 10.3):
        skid = F.box(brazier, f'ChannelSkid{y:+g}', (0, y, FOOT + 1.5), (41.5, 5.1, 3.0),
                     material='paint', bevel=0.4, uv_scale=0.18)
        skid['forge_bevel_segments'] = 1
        for x in (-1, 1):
            legs.append(((x * 16.4, y, -19.8), (x * 8.6, y * 0.61, -10.3)))
            F.box(brazier, f'SkidEnd{x}{y:+g}', (x * 18.6, y, -18.95), (2.25, 4.5, 0.8),
                  material='hazard', bevel=0, uv_scale=0.18)
            F.cylinder(brazier, f'SkidBolt{x}{y:+g}', (x * 15.9, y, -19.25), (x * 15.9, y, -18.15),
                       0.88, segments=6, material='bare', bevel=0, uv_scale=0.18)
    F.beams(brazier, 'WeldedStruts', legs, 3.9, material='paint', uv_scale=0.18)
    for i in range(3):
        angle = math.tau * i / 3
        # Blender Y flips on export. These match the live fan's +Z angular order.
        brazier.socket(f'SOCKET_Flame_{i + 1:02}', (6.2 * math.cos(angle), -6.2 * math.sin(angle), TOP))
    brazier.socket_names = tuple(brazier.sockets)
    glow = brazier.mat('glow_amber.rim')
    glow.node_tree.nodes.get('Principled BSDF').inputs['Emission Strength'].default_value = 1.45
    return brazier


def name_rim(meshes, _level):
    for mesh in meshes:
        if mesh.name == 'LOD0_Beacon_Amber_rim':
            mesh.name = 'LOD0_brazier-emissive-rim'
            mesh.data.name = mesh.name


if __name__ == '__main__':
    E.export_place(build().finish(), {
        'file': ASSET_ID, 'asset_id': ASSET_ID, 'parts_dir': 'hazard-totems',
        'new_place': True, 'lod_levels': (0,), 'no_collision': True,
        'finish_lod_meshes': name_rim,
    }, preview='--live' not in sys.argv)
