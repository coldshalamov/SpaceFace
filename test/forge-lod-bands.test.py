"""Run with ordinary Python. Exercise Forge's pre-collapse selection without Blender."""
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
import runpy


with patch.dict('sys.modules', bpy=SimpleNamespace(), bmesh=SimpleNamespace(), mathutils=SimpleNamespace(Vector=None)):
    export = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'tools/blender/forge/forge_export.py'))


class Groups(dict):
    def new(self, name):
        assert name == 'ForgeLodKeep' and name not in self
        self[name] = SimpleNamespace(add=self.add)
        return self[name]

    def add(self, vertices, weight, mode):
        assert weight == 1 and mode == 'REPLACE'
        self.setdefault('kept', set()).update(vertices)


def select(finishes, slots, existing=()):
    # A strip of quads. Quad i shares vertices 2i and 2i+1 with its predecessor.
    materials = [dict(forgeKey=key, forgeFinish=key.split('.')[0]) for key in finishes]
    polygons = [SimpleNamespace(material_index=slot, vertices=range(2*i, 2*i+4))
                for i, slot in enumerate(slots)]
    mesh = SimpleNamespace(materials=materials, polygons=polygons)
    groups = Groups()
    if existing:
        groups.new('ForgeLodKeep').add(existing, 1, 'REPLACE')
    export['_keep_band_boundaries']([SimpleNamespace(data=mesh, vertex_groups=groups)])
    return groups.get('kept', set())


assert export['MATERIAL_NAMES']['hazard'] == 'Material_Warning'
assert select(['paint.graphite', 'hazard', 'paint2'], [0, 0, 1, 1, 0, 2], [0]) == {0, 4, 5, 8, 9}
assert select(['paint', 'stripe.ochre', 'glow_amber'], [0, 0, 1, 2, 0]) == {4, 5, 6, 7, 8, 9}
assert select(['hazard'], [0, 0]) == set()
assert select(['paint', 'paint2'], [0, 1]) == set()
assert select(['glow_cyan', 'dark'], [0, 1, 0]) == set()
