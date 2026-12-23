"""The two halves of a ship that was struck too hard: the forged hull itself, sheared where it is built.

A half is never modelled apart from its ship. The ship's own build() runs, every part goes to the bow, to
the stern or through the saw at CUT_X, and the wound is dressed the same way on every hull: a ragged edge
still white-hot, a scorched collar behind it, and the ends of the frame sticking out. Both halves are torn
along the same line, so they fit.

A half file says which ship, where the saw goes and which parts it must not cut through:
    halves.main('dart_frag_bow', 'ashline_dart', cut_x=-1.4, parts={'Guard': 'aft'}, frame=[(y, z), ...])
`parts` maps the start of a part's name (the longest match wins) to 'bow', 'aft' or 'cut' (the default).
"""
import importlib
import math
import os
import random
import sys

import bmesh

HERE = os.path.dirname(os.path.abspath(__file__))
for d in (HERE, os.path.join(HERE, 'ships'), os.path.join(HERE, 'animations')):
    sys.path.insert(0, d)
import forge as F  # noqa: E402

HOT = 'glow_amber.cut'
TORN = 'paint2.torn'
COLORS = {HOT: '#ffe2b0', TORN: '#4a3226'}
HOT_M, TORN_M = 0.34, 0.5     # how far the heat and the scorch run back from the edge, metres
RAG_M, RAG_STEP = 0.42, 0.3   # how ragged the tear is, and how often it turns
SMALL_M = 0.9                 # a straddling part shorter than this goes whole to the side it is mostly on


def _side(name, parts):
    best = ''
    for key in parts:
        if name.startswith(key) and len(key) > len(best):
            best = key
    return parts.get(best, 'cut')


def _rag(y, z):
    """The tear line. A function of the place on the section, so both halves share it."""
    r = random.Random(f'{round(y / RAG_STEP)}:{round(z / RAG_STEP)}')
    return (r.random() - 0.5) * 2 * RAG_M


def _slot(ship, obj, finish):
    mat = ship.mat(finish)
    for i, m in enumerate(obj.data.materials):
        if m == mat:
            return i
    obj.data.materials.append(mat)
    return len(obj.data.materials) - 1


def _saw(ship, obj, cut_x, keep):
    """Keep one side of `obj` (keep=+1 bow, -1 stern), cap it and dress the wound."""
    hot, torn = _slot(ship, obj, HOT), _slot(ship, obj, TORN)
    lit = {i for i, m in enumerate(obj.data.materials)
           if m and str(m.get('forgeFinish', '')).startswith(('glow', 'glass'))}
    mw = obj.matrix_world.copy()
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.transform(mw)

    def bisect(x, drop=False):
        geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
        return bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-4, plane_co=(x, 0, 0), plane_no=(-keep, 0, 0),
                                      clear_outer=drop)['geom_cut']
    for back in (HOT_M + TORN_M, HOT_M):
        bisect(cut_x + keep * back)
    rim = [e for e in bisect(cut_x, True) if isinstance(e, bmesh.types.BMEdge)]
    for f in bm.faces:
        if f.material_index in lit:
            continue
        back = (f.calc_center_median().x - cut_x) * keep
        if back < HOT_M:
            f.material_index = hot
        elif back < HOT_M + TORN_M:
            f.material_index = torn
    if rim:
        for e in [e for e in rim if e.calc_length() > RAG_STEP]:
            bmesh.ops.subdivide_edges(bm, edges=[e], cuts=min(24, int(e.calc_length() / RAG_STEP)))
        rim = [e for e in bm.edges if all(abs(v.co.x - cut_x) < 1e-3 for v in e.verts)]
        cap = bmesh.ops.triangle_fill(bm, use_beauty=True, edges=rim)['geom']
        for f in cap:
            if isinstance(f, bmesh.types.BMFace):
                f.material_index = hot
        for v in {v for e in rim for v in e.verts}:
            v.co.x += _rag(v.co.y, v.co.z)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.transform(mw.inverted())
    bm.to_mesh(obj.data)
    empty = not bm.faces
    bm.free()
    obj['forge_bevel'] = 0.0
    return not empty


def build_half(half_id, base_name, cut_x, parts=None, frame=(), colors=None):
    keep = 1 if half_id.endswith('_bow') else -1
    base = importlib.import_module(base_name)
    ship = base.build()
    ship.id = half_id
    ship.colors.update({**COLORS, **(colors or {})})
    kept = []
    for obj in list(ship.objects):
        xs = [(obj.matrix_world @ v.co).x for v in obj.data.vertices]
        lo, hi = min(xs), max(xs)
        side = _side(obj.name, parts or {})
        world = obj.matrix_world.copy()
        obj.parent = None       # a dead half drives nothing: its parts leave their pivots
        obj.matrix_world = world
        if side == 'cut' and (lo >= cut_x or hi <= cut_x or hi - lo < SMALL_M):
            side = 'bow' if (lo + hi) / 2 > cut_x else 'aft'
        if side == 'cut':
            F.finish_object(obj)
            stays = _saw(ship, obj, cut_x, keep)
        else:
            stays = (side == 'bow') == (keep > 0)
        if stays:
            for key in ('forge_motion', 'forge_hook'):
                if key in obj:
                    del obj[key]
            kept.append(obj)
        else:
            F.bpy.data.objects.remove(obj, do_unlink=True)
    ship.objects[:] = kept
    ship.motion_groups, ship.motion_pivots, ship.hooks = [], {}, {}
    for i, (y, z) in enumerate(frame):
        r = random.Random(f'{base_name}:{i}:{keep}')
        x = cut_x + keep * 0.6
        tip = (cut_x - keep * (0.35 + 0.75 * r.random()), y + 0.3 * (r.random() - 0.5), z + 0.35 * (r.random() - 0.5))
        elbow = tuple(x_ + (t - x_) * 0.62 for x_, t in zip((x, y, z), tip))
        F.cylinder(ship, f'Frame{i}', (x, y, z), elbow, 0.09, material='dark', segments=8)
        F.cylinder(ship, f'FrameTip{i}', elbow, tip, 0.09, 0.05, material=HOT, segments=8)
    return ship


def main(half_id, base_name, **cut):
    import forge_export as E
    ship = build_half(half_id, base_name, **cut).finish()
    E.export_ship(ship, E.fleet_spec(half_id), preview='--live' not in sys.argv)
