# blender --background --factory-startup --python-exit-code 1 --python test/forge-lod-normals.test.py
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools/blender/forge'))
import bpy
import forge as F
import forge_export as E


F.reset_scene()
ship = F.Ship('lod_normal_test', {'paint': '#666666'})
F.box(ship, 'housing', (0, 0, 0), (6, 3, 2), material='paint', bevel=0.12)
F.cylinder(ship, 'shaft', (0, 0, 1), (0, 0, 4), 0.8, segments=24, bevel=0.08)
ship.finish()

# Known 45-degree folds in the same material, held out of the collapse like
# livery edges. Start with stale normals that all point straight up.
for x, angle, sharp in [(10, 30, False), (20, 65, False), (30, 65, True)]:
    mesh = bpy.data.meshes.new('fold')
    c = 0.5 ** 0.5
    mesh.from_pydata([(x, 0, 0), (x + 1, 0, 0), (x, 1, 0), (x, -c, c)],
                     [], [(0, 1, 2), (1, 0, 3)])
    mesh.shade_smooth()
    mesh.materials.append(ship.mat('paint'))
    obj = bpy.data.objects.new('fold', mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj['forge_smooth'] = angle
    F.box_project_uvs(obj)
    mesh.normals_split_custom_set([(0, 0, 1)] * 6)
    if sharp:
        next(e for e in mesh.edges if set(e.vertices) == {0, 1}).use_edge_sharp = True
    obj.vertex_groups.new(name='ForgeLodKeep').add([0, 1, 2, 3], 1.0, 'REPLACE')
    ship.add(obj)


def fold_dots(mesh, x):
    return [face.normal.dot(mesh.corner_normals[i].vector)
            for face in mesh.polygons for i in face.loop_indices
            if tuple(mesh.vertices[mesh.loops[i].vertex_index].co) == (x, 0, 0)]


near, far = [E._join_named(ship.objects, level, f'LOD{level}') for level in (0, 1)]
assert sum(len(o.data.vertices) for o in far) < sum(len(o.data.vertices) for o in near)
assert {o.data.materials[0] for o in near} == {o.data.materials[0] for o in far}
for obj in ship.objects + near + far:
    assert E._LOD_MIN_DOT not in obj.data.attributes
for obj in far:
    mesh = obj.data
    assert mesh.uv_layers.active and mesh.has_custom_normals
    mesh.calc_tangents()
    for loop in mesh.loops:
        assert abs(loop.tangent.dot(mesh.corner_normals[loop.index].vector)) < 1e-4
    mesh.free_tangents()
assert min(fold_dots(next(o.data for o in near if o.name == 'LOD0_Hull'), 10)) < 0.8
hull = next(o.data for o in far if o.name == 'LOD1_Hull')
for x in (10, 30):
    dots = fold_dots(hull, x)
    assert len(dots) == 2 and min(dots) > 0.999, (x, dots)
soft = fold_dots(hull, 20)
assert len(soft) == 2 and all(0.92 < d < 0.93 for d in soft), soft
print('[forge] LOD hard edges, smooth folds, retained creases and tangent basis passed')
