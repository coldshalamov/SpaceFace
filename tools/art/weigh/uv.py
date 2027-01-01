"""Cabinet tangent UVs for Sculta OBJ meshes. Rows are (x, z, -y, nx, nz, -ny, u, v)."""
from mathutils import Vector

def cabinet_uv(mesh, tiles, scale=.5):
    uv = mesh.uv_layers.get('uv') or mesh.uv_layers.new(name='uv')
    if isinstance(tiles, int):
        tiles = [tiles] * len(mesh.polygons)
    for f, t in zip(mesh.polygons, tiles):
        p = [mesh.vertices[i].co for i in f.vertices]
        u = Vector((0, 0, 1)).cross(f.normal)
        if u.length < .1:
            u = Vector((1, 0, 0)).cross(f.normal)
        u.normalize()
        v = f.normal.cross(u)
        xs = [a.dot(u) for a in p]
        ys = [a.dot(v) for a in p]
        lo, bot = min(xs), min(ys)
        for j, x, y in zip(f.loop_indices, xs, ys):
            s = (x - lo) * scale + (lo * .73) % 1
            r = (y - bot) * scale * 2 + (bot * .37) % 1
            uv.data[j].uv = (128 * t + 1 + s, r)
    return uv
