"""Forge export: contract GLBs for forged hulls.

Two runtime layouts exist (see assets/ships/AGENTS.md):
  player  three files <file>.glb / <file>_lod1.glb / <file>_lod2.glb, each `<ROOT>_LOD{n}_ROOT` with
          LOD0_* mesh names (the file decides the tier)
  npc     one file holding LOD0_* / LOD1_* / LOD2_* meshes under one root

Every LOD carries the same sockets, a COLLISION_HULL, a drive-core hook, glTF scene extras
`spacefaceAsset` identity, and materials named Material_* with forge extras.
"""
import json
import math
import os
import struct

import bmesh
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
PREVIEW_DIR = os.path.join(ROOT, 'assets', 'ships', 'forge', 'preview')
WHOLESHIP_DIR = os.path.join(ROOT, 'assets', 'ships', 'parts', 'wholeships')

# finish -> exported material name. Names keep the fleet's Material_* vocabulary so manifests,
# routing tests and name-based fallbacks all read them; extras carry the authoritative role.
MATERIAL_NAMES = {
    'paint': 'Material_Hull', 'paint2': 'Material_Armor', 'deadmetal': 'Material_Hull',
    'stripe': 'Material_Accent',
    'gunmetal': 'Material_Mechanical', 'dark': 'Material_MechanicalDark', 'bare': 'Material_BrushedMetal',
    'ceramic': 'Material_Ceramic', 'hazard': 'Material_Warning', 'glass': 'Material_Canopy',
    'glow_drive': 'Material_Thruster', 'glow_cyan': 'Material_Emissive_Cyan', 'glow_red': 'Material_Emissive_NavRed',
    'glow_green': 'Material_Emissive_NavGreen', 'glow_warm': 'Material_Emissive_Warm',
    'glow_amber': 'Material_Emissive_Amber', 'glow_trim': 'Material_Emissive_Trim', 'stone': 'Material_Stone',
}
MESH_NAMES = {
    'paint': 'Hull', 'paint2': 'Armor', 'stripe': 'Livery', 'gunmetal': 'Mechanical', 'dark': 'MechanicalDark',
    'bare': 'BrushedMetal', 'ceramic': 'Ceramic', 'hazard': 'Warning', 'glass': 'CANOPY', 'stone': 'Stone',
    'glow_drive': 'HOOK_DRIVE_CORE', 'glow_cyan': 'Lights_Cyan', 'glow_red': 'HOOK_NAV_PORT',
    'glow_green': 'HOOK_NAV_STARBOARD', 'glow_warm': 'Lights_Warm', 'glow_amber': 'Beacon_Amber',
    'glow_trim': 'Lights_Trim',
}
LOD_RATIOS = {1: 0.40, 2: 0.18}

SOCKET_ROLES = {
    'SOCKET_Weapon_Front': ('weapon', (1, 0, 0)), 'SOCKET_Mining_Front': ('mining', (1, 0, 0)),
    'SOCKET_Weapon_Port': ('weapon', (1, 0, 0)), 'SOCKET_Weapon_Starboard': ('weapon', (1, 0, 0)),
    'SOCKET_Engine_Main': ('engine', (-1, 0, 0)), 'SOCKET_Engine_Port': ('engine', (-1, 0, 0)),
    'SOCKET_Engine_Starboard': ('engine', (-1, 0, 0)),
    'SOCKET_Trail_Main': ('vfx', (-1, 0, 0)),
    'SOCKET_Trail_Port': ('vfx', (-1, 0, 0)), 'SOCKET_Trail_Starboard': ('vfx', (-1, 0, 0)),
    'SOCKET_Utility_Dorsal': ('utility', (0, 1, 0)), 'SOCKET_Cargo_Ventral': ('cargo', (0, -1, 0)),
    'SOCKET_Camera_Focus': ('camera', (1, 0, 0)), 'SOCKET_RCS_Port': ('vfx', (0, 0, -1)),
    'SOCKET_RCS_Starboard': ('vfx', (0, 0, 1)), 'SOCKET_Tether_Massline': ('attachment', (-1, 0, 0)),
}


def _select_only(objs):
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def _duplicate(objs):
    out = []
    for o in objs:
        d = o.copy()
        d.data = o.data.copy()
        bpy.context.scene.collection.objects.link(d)
        out.append(d)
    return out


def ship_bounds(ship, *, objects=None):
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for o in ship.objects if objects is None else objects:
        for v in o.data.vertices:
            w = o.matrix_world @ v.co
            lo = Vector((min(lo.x, w.x), min(lo.y, w.y), min(lo.z, w.z)))
            hi = Vector((max(hi.x, w.x), max(hi.y, w.y), max(hi.z, w.z)))
    return lo, hi


def default_sockets(ship):
    """Sockets from bounds, overridden by any the ship file declared. Blender coords, +Y = port."""
    # An operator fairing can extend beyond the original chassis. Derive
    # sockets from its finished parent meshes, including the bevel pass.
    lo, hi = ship_bounds(ship, objects=getattr(ship, 'socket_chassis', None))
    cz = (lo.z + hi.z) * 0.5
    nose, tail = hi.x, lo.x
    width = hi.y
    drive = ship.hooks.get('HOOK_DRIVE_CORE', (tail, 0.0, cz))
    s = {
        'SOCKET_Weapon_Front': (nose - 0.4, 0.0, cz), 'SOCKET_Mining_Front': (nose - 0.5, 0.0, cz - 0.15),
        'SOCKET_Engine_Main': (drive[0] + 0.2, 0.0, drive[2]), 'SOCKET_Trail_Main': (tail - 0.1, 0.0, drive[2]),
        'SOCKET_Trail_Port': (tail - 0.1, width * 0.25, drive[2]), 'SOCKET_Trail_Starboard': (tail - 0.1, -width * 0.25, drive[2]),
        'SOCKET_Utility_Dorsal': ((nose + tail) * 0.5, 0.0, hi.z - 0.05), 'SOCKET_Cargo_Ventral': ((nose + tail) * 0.5, 0.0, lo.z + 0.05),
        'SOCKET_Camera_Focus': ((nose + tail) * 0.5 + (nose - tail) * 0.08, 0.0, cz), 'SOCKET_RCS_Port': ((nose + tail) * 0.5, width * 0.6, cz),
        'SOCKET_RCS_Starboard': ((nose + tail) * 0.5, -width * 0.6, cz), 'SOCKET_Tether_Massline': (tail + (nose - tail) * 0.28, 0.0, hi.z * 0.5),
    }
    for name, (pos, _fwd) in ship.sockets.items():
        s[name] = pos
    return s


def _gltf_dir(blender_dir):
    x, y, z = blender_dir
    return [x, z, -y]


def _root_empty(name, extras):
    e = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(e)
    for k, v in extras.items():
        e[k] = v
    return e


def _collision_hull(ship, prefix_parent, sources=None):
    supplied = getattr(ship, 'collision_mesh', None)
    if supplied is not None:
        ship._validate_export_mesh(supplied)
        obj = _copy_export_mesh(supplied, 'COLLISION_HULL')
        obj['collision'] = True
        obj['nonRender'] = True
        obj.hide_render = True
        world = obj.matrix_world.copy()
        obj.parent = prefix_parent
        obj.matrix_world = world
        return obj
    bm = bmesh.new()
    k = float(getattr(ship, 'collision_scale', 1.0))
    for o in (sources or ship.objects):
        for v in o.data.vertices:
            bm.verts.new((o.matrix_world @ v.co) * k)
    res = bmesh.ops.convex_hull(bm, input=bm.verts)
    for v in [g for g in res['geom_interior'] if isinstance(g, bmesh.types.BMVert)]:
        bm.verts.remove(v)
    unused = [v for v in bm.verts if not v.link_faces]
    for v in unused:
        bm.verts.remove(v)
    # keep it light: collapse to at most ~300 faces
    me = bpy.data.meshes.new('COLLISION_HULL')
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new('COLLISION_HULL', me)
    bpy.context.scene.collection.objects.link(obj)
    if len(me.polygons) > 300:
        mod = obj.modifiers.new('d', 'DECIMATE')
        mod.ratio = 300 / len(me.polygons)
        _select_only([obj])
        bpy.ops.object.modifier_apply(modifier='d')
    obj['collision'] = True
    obj['nonRender'] = True
    obj.hide_render = True
    obj.parent = prefix_parent
    return obj


def _copy_export_mesh(source, name):
    obj = source.copy()
    obj.data = source.data.copy()
    obj.name = name
    obj.data.name = name
    bpy.context.scene.collection.objects.link(obj)
    obj.hide_set(False)
    return obj


def _lod_meshes(ship, level, prefix):
    lod_ratio = getattr(ship, 'lod_ratios', LOD_RATIOS).get(level)
    objs = [o for o in ship.objects if not (level >= 2 and o.get('forge_detail', 0) >= 1)]
    objs = [o for o in objs if not (level >= 1 and o.get('forge_detail', 0) >= 2)]
    # Hooked parts (damage roles: HOOK_SECONDARY_*, HOOK_SENSOR_*, HOOK_ARMOR_*) stay separate
    # meshes so the runtime can bind, shed or flicker them. Motion-group parts weld per
    # (group, hook) under a MOTION_<rig> pivot instead — the damage name is preserved so the
    # runtime still sheds/flickers them while the pivot carries the authored transform.
    hooked = {}
    moving = {}
    for o in objs:
        if o.get('forge_motion'):
            moving.setdefault((o['forge_motion'], o.get('forge_hook') or ''), []).append(o)
        elif o.get('forge_hook'):
            hooked.setdefault(o['forge_hook'], []).append(o)
    objs = [o for o in objs if not o.get('forge_hook') and not o.get('forge_motion')]
    named = []
    for hook, parts in hooked.items():
        named += _join_named(parts, level, f'{prefix}_{hook}', lod_ratio)
    for (rig, hook), parts in moving.items():
        pivot = ship.motion_pivots.get(rig)
        motion_prefix = f'{prefix}_MOTION_{rig.upper()}_{hook}' if hook else f'{prefix}_MOTION_{rig.upper()}'
        for p in _join_named(parts, level, motion_prefix, lod_ratio):
            if pivot is not None:
                world = p.matrix_world.copy()
                p.parent = pivot
                p.matrix_world = world
            named.append(p)
    result = named + _join_named(objs, level, prefix, lod_ratio)
    finishes = getattr(ship, 'lod_normal_finishes', ())
    if level > 0 and finishes:
        for ob in result:
            if ob.name not in {prefix + '_' + finish for finish in finishes}:
                continue
            _select_only([ob])
            bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35), keep_sharp_edges=True)
            weighted = ob.modifiers.new('AuthoredLodWeightedNormal', 'WEIGHTED_NORMAL')
            weighted.keep_sharp = True
            weighted.weight = 50
            bpy.ops.object.modifier_apply(modifier=weighted.name)
            if ob.name == prefix + '_Hull':
                mesh = ob.data
                normals = [tuple(normal.vector) for normal in mesh.corner_normals]
                for face in mesh.polygons:
                    if face.normal.z > .999:
                        for index in face.loop_indices:
                            normals[index] = tuple(face.normal)
                mesh.normals_split_custom_set(normals)
    for (tier, name), supplied in getattr(ship, 'lod_mesh_overrides', {}).items():
        if tier != level:
            continue
        ship._validate_export_mesh(supplied)
        matches = [obj for obj in result if obj.name == name]
        if len(matches) != 1:
            raise ValueError(f'{ship.id}: LOD {level} override must match exactly one mesh: {name}')
        old = matches[0]
        if old.parent is not None:
            raise ValueError(f'{ship.id}: LOD overrides cannot replace moving meshes: {name}')
        if tuple(old.data.materials) != tuple(supplied.data.materials):
            raise ValueError(f'{ship.id}: LOD override must retain semantic material slots: {name}')
        index = result.index(old)
        # Nested IDPropertyGroup values reference the old object; detach them before deleting it.
        extras = old.id_properties_ensure().to_dict()
        bpy.data.objects.remove(old, do_unlink=True)
        replacement = _copy_export_mesh(supplied, name)
        for key in list(replacement.keys()):
            del replacement[key]
        for key, value in extras.items():
            replacement[key] = value
        result[index] = replacement
    return result


def _mount_motion_pivots(ship, root):
    """Re-mount top-level motion pivots under this export's root, preserving world transforms.

    Pivot empties are persistent (the authoring rig lives in ship.motion_pivots across LOD
    passes), so each level's file re-mounts them under its own root; nested groups keep their
    registered pivot parents. Returns every pivot for export selection.
    """
    pivots = []
    for group in getattr(ship, 'motion_groups', []) or []:
        pivot = ship.motion_pivots.get(group['id'])
        if pivot is None:
            continue
        if group['parent'] is None:
            world = pivot.matrix_world.copy()
            pivot.parent = root
            pivot.matrix_world = world
        pivots.append(pivot)
    return pivots


def _band_kind(finish):
    base = str(finish).split('.')[0]
    if base.startswith('glow'):
        return 'glow'
    return base if base in ('hazard', 'stripe') else None


def _keep_band_boundaries(objs):
    """Keep lit trim, warning bands and livery stripes thin through the LOD collapse.

    ``band()`` cuts a finish into an ordinary part. Collapse removes the short edges across
    such a line first and the surviving faces can spread across the hull or stack. The vertices
    on both edges of the line join the ForgeLodKeep group (the recipe's own group when it made
    one), so the collapse eats the surrounding faces first. A part whose main finish is a glow
    (window rows, lamps, drive cores) has no such boundary and keeps its whole LOD budget.
    """
    for obj in objs:
        mesh = obj.data
        if not mesh.polygons:
            continue
        kinds = []
        for mat in mesh.materials:
            finish = mat.get('forgeKey', mat.get('forgeFinish', 'part')) if mat else 'part'
            kinds.append(_band_kind(finish))
        if len(set(kinds)) < 2:
            continue
        counts = {}
        for poly in mesh.polygons:
            counts[poly.material_index] = counts.get(poly.material_index, 0) + 1
        if kinds[max(counts, key=counts.get)] == 'glow':
            continue
        # Adjacent warning and glow faces must retain their common seam too.
        first_kind = {}
        boundary = set()
        for poly in mesh.polygons:
            kind = kinds[poly.material_index]
            for vertex in poly.vertices:
                if first_kind.setdefault(vertex, kind) != kind:
                    boundary.add(vertex)
        if not boundary:
            continue
        group = obj.vertex_groups.get('ForgeLodKeep') or obj.vertex_groups.new(name='ForgeLodKeep')
        group.add(sorted(boundary), 1.0, 'REPLACE')


_LOD_MIN_DOT = 'forge_lod_min_dot'


def _carry_lod_smoothing(objs):
    # Join retains only the active object's properties. Carry each disconnected
    # part's own finish angle (armor, tubing, domes, rock) on its duplicate faces.
    for obj in objs:
        mesh = obj.data
        limit = math.cos(math.radians(float(obj.get('forge_smooth', 35.0))))
        layer = mesh.attributes.new(_LOD_MIN_DOT, 'FLOAT', 'FACE')
        layer.data.foreach_set('value', [limit] * len(mesh.polygons))


def _refit_lod_normals(body, original_vertices):
    mesh = body.data
    limits = mesh.attributes.get(_LOD_MIN_DOT)
    if not mesh.polygons or len(mesh.vertices) == original_vertices:
        if limits is not None:
            mesh.attributes.remove(limits)
        return
    if limits is None:
        raise RuntimeError(f'{body.name}: collapse lost Forge smoothing angles')

    # Collapsing a bevel creates new corners without their old sharp flags.
    # Keep all surviving sharp edges and flat faces. Join never welds parts,
    # so both faces of a shared edge have the same authored angular limit.
    first = [-1] * len(mesh.edges)
    creases = []
    for face in mesh.polygons:
        normal = face.normal
        limit = limits.data[face.index].value
        for corner in face.loop_indices:
            edge = mesh.loops[corner].edge_index
            neighbor = first[edge]
            if neighbor < 0:
                first[edge] = face.index
            elif normal.dot(mesh.polygons[neighbor].normal) < limit:
                creases.append(edge)
    mesh.attributes.remove(limits)
    for edge in creases:
        mesh.edges[edge].use_edge_sharp = True

    # The old split normals described different corner fans. Refit before
    # material separation so a paint boundary doesn't introduce a crease.
    # glTF computes MikkTSpace tangents from the final UVs and normals.
    mesh.free_tangents()
    if mesh.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    weighted = body.modifiers.new('ForgeLodWeightedNormal', 'WEIGHTED_NORMAL')
    weighted.keep_sharp = True
    weighted.mode = 'FACE_AREA_WITH_ANGLE'  # discount sliver triangles on curved walls
    weighted.weight = 50
    bpy.ops.object.modifier_apply(modifier=weighted.name)


def _join_named(objs, level, prefix, lod_ratio=None):
    if not objs:
        return []
    dups = _duplicate(objs)
    if level > 0:
        _keep_band_boundaries(dups)
        _carry_lod_smoothing(dups)
    _select_only(dups)
    bpy.ops.object.join()
    body = bpy.context.view_layer.objects.active
    if level > 0:
        original_vertices = len(body.data.vertices)
        mod = body.modifiers.new('ForgeLod', 'DECIMATE')
        mod.decimate_type = 'COLLAPSE'
        mod.ratio = LOD_RATIOS[level] if lod_ratio is None else lod_ratio
        mod.use_collapse_triangulate = True
        if body.vertex_groups.get('ForgeLodKeep'):
            # Preserve selected livery boundaries by collapsing nearby unmarked faces first.
            mod.vertex_group = 'ForgeLodKeep'
            mod.invert_vertex_group = True
            mod.vertex_group_factor = 64.0
        bpy.ops.object.modifier_apply(modifier='ForgeLod')
        _refit_lod_normals(body, original_vertices)
    _select_only([body])
    bpy.ops.mesh.separate(type='MATERIAL')
    parts = list(bpy.context.selected_objects)
    named = []
    for p in parts:
        mat = p.data.materials[0] if p.data.materials else None
        # drop unused material slots so each primitive carries exactly one material
        used = {poly.material_index for poly in p.data.polygons}
        if not p.data.polygons:
            bpy.data.objects.remove(p)
            continue
        finish = mat.get('forgeKey', mat.get('forgeFinish', 'part')) if mat else 'part'
        if len(used) == 1:
            keep = p.data.materials[list(used)[0]]
            p.data.materials.clear()
            p.data.materials.append(keep)
            finish = keep.get('forgeKey', keep.get('forgeFinish', finish))
        label = MESH_NAMES.get(finish.split('.')[0], finish.split('.')[0])
        if '.' in finish:
            label = f"{label}_{finish.split('.', 1)[1]}"
        name = f'{prefix}_{label}'
        if 'HOOK_' in prefix and label.startswith('HOOK_'):
            name = f'{prefix}_{finish.replace(".", "_")}'
        for key in [k for k in p.keys() if k.startswith('forge_')]:
            del p[key]
        p.name = name
        p.data.name = name
        if finish.split('.')[0] == 'glow_drive':
            # origin at the cores' centroid so the runtime pulse scales in place
            _select_only([p])
            bpy.ops.object.origin_set(type='ORIGIN_GEOMETRY', center='MEDIAN')
            p['spaceface'] = {'drive': 'core'}
        named.append(p)
    return named


def _rename_materials(ship):
    for finish, mat in ship._mats.items():
        base = finish.split('.')[0]
        mat.name = MATERIAL_NAMES.get(base, f'Material_{base}')
        if finish != base:
            mat.name = f'{MATERIAL_NAMES.get(base, base)}_{finish.split(".", 1)[1]}'


def _add_sockets(ship, parent):
    only = getattr(ship, 'socket_names', None)
    for name, pos in default_sockets(ship).items():
        if only and name not in only:
            continue
        role, fwd = SOCKET_ROLES.get(name, ('attachment', (1, 0, 0)))
        e = bpy.data.objects.new(name, None)
        bpy.context.scene.collection.objects.link(e)
        e.location = pos
        e['socket'] = True
        e['spaceface'] = {'socket': True, 'role': role, 'forward': list(fwd)}
        e.parent = parent


def _export(objs, path):
    _select_only(objs)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_extras=True, export_apply=True,
        export_yup=True, export_tangents=True, export_normals=True, export_texcoords=True,
        export_materials='EXPORT', export_animations=False, export_image_format='AUTO',
    )


def patch_glb_json(path, mutate):
    with open(path, 'rb') as f:
        data = f.read()
    magic, version, _length = struct.unpack_from('<III', data, 0)
    assert magic == 0x46546C67, 'not a GLB'
    jlen, jtype = struct.unpack_from('<II', data, 12)
    doc = json.loads(data[20:20 + jlen].decode('utf-8'))
    rest = data[20 + jlen:]
    mutate(doc)
    raw = json.dumps(doc, separators=(',', ':')).encode('utf-8')
    raw += b' ' * ((4 - len(raw) % 4) % 4)
    out = struct.pack('<III', magic, version, 12 + 8 + len(raw) + len(rest)) + struct.pack('<II', len(raw), jtype) + raw + rest
    with open(path, 'wb') as f:
        f.write(out)
    return doc


def _stamp(path, identity, lod_label):
    def mutate(doc):
        factor_only = sorted(m['name'] for m in doc.get('materials', [])
                             if (m.get('extras') or {}).get('forgeFinish', '').startswith(('glass', 'glow', 'stone')))
        # opaque paint is single-sided; the forge builds closed volumes
        for m in doc.get('materials', []):
            if not (m.get('extras') or {}).get('forgeFinish', '').startswith('glass'):
                m.pop('doubleSided', None)
        meta = {
            'contractVersion': 2, 'slot': 'hull', 'category': 'wholeships',
            'forward': '+X', 'up': '+Y', 'starboard': '+Z', 'unit': 'metre',
            'normalConvention': 'OpenGL', 'ormChannels': 'R=AO,G=Roughness,B=Metallic',
            'textureCompression': 'PNG-source', 'factorOnlyMaterials': factor_only,
            'lod': lod_label,
            **identity,
            # forge truth last: a copied live identity must never mask these
            'textureCompression': 'PNG-source', 'factorOnlyMaterials': factor_only,
            'spacefaceRemasterGeometry': True, 'surfaceGeometryRemaster': 'forge-v1',
            'identitySource': 'tools/blender/forge', 'integratedHardpoints': True,
        }
        scene = doc['scenes'][doc.get('scene', 0)]
        scene.setdefault('extras', {})['spacefaceAsset'] = meta
        doc.setdefault('asset', {}).setdefault('extras', {})['spacefaceAsset'] = meta
        # The release publisher requires the canonical-root node contract too
        # (build-place-release-assets.mjs): stamp the scene's root nodes.
        for i in scene.get('nodes', []):
            doc['nodes'][i].setdefault('extras', {})['spacefaceAsset'] = meta
    return patch_glb_json(path, mutate)


def _clear_export_objects(objs):
    names = []
    for o in objs:
        try:
            names.append(o.name)
        except ReferenceError:
            pass
    for name in dict.fromkeys(names):
        obj = bpy.data.objects.get(name)
        if obj is not None:
            bpy.data.objects.remove(obj, do_unlink=True)


PARTS_DIR = os.path.join(ROOT, 'assets', 'ships', 'parts')
PLACE_DIR = os.path.join(PARTS_DIR, 'places')


def _read_glb_json(path, strict=False):
    with open(path, 'rb') as f:
        data = f.read()
    if strict:
        if len(data) < 20:
            raise ValueError('contract_source is not a complete GLB')
        magic, version, length, jlen, chunk = struct.unpack_from('<5I', data, 0)
        if magic != 0x46546C67 or version != 2 or length != len(data):
            raise ValueError('contract_source has an invalid GLB header')
        if chunk != 0x4E4F534A or jlen % 4 or 20 + jlen > len(data):
            raise ValueError('contract_source has an invalid JSON chunk')
    jlen = struct.unpack_from('<I', data, 12)[0]
    return json.loads(data[20:20 + jlen].decode('utf-8'))


def live_place_contract(file, parts_dir=None, strict=False):
    """Sockets (world transform + extras), root name and identity of the live place GLB, so a forged
    place drops into the exact gameplay contract the old one held."""
    from mathutils import Matrix, Quaternion
    doc = _read_glb_json(os.path.join(parts_dir or PLACE_DIR, f'{file}.glb'), strict=strict)
    nodes = doc.get('nodes', [])
    parent = {}
    for i, n in enumerate(nodes):
        for c in n.get('children', []):
            parent[c] = i

    def local(n):
        t = Matrix.Translation(n.get('translation', [0, 0, 0]))
        q = n.get('rotation', [0, 0, 0, 1])
        r = Quaternion((q[3], q[0], q[1], q[2])).to_matrix().to_4x4()
        sc = n.get('scale', [1, 1, 1])
        sm = Matrix.Diagonal((sc[0], sc[1], sc[2], 1.0))
        return Matrix(n['matrix']).transposed() if 'matrix' in n else t @ r @ sm

    def world(i):
        m = local(nodes[i])
        while i in parent:
            i = parent[i]
            m = local(nodes[i]) @ m
        return m
    conv = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))  # glTF -> Blender
    sockets = []
    for i, n in enumerate(nodes):
        # Some live places carry lowercase socket_* nodes (e.g. the breakaway fork's
        # socket_mouth/socket_seat) — match case-insensitively so the contract survives.
        # LANDMARK_ marker empties are the same contract class (e.g. LANDMARK_MineralSeam,
        # LANDMARK_ProspectorTags) — carry them too. HOOK_/MOUNT_ empties are NOT carried:
        # the loader requires hook nodes to resolve to renderable geometry (a live
        # HOOK_Emissive empty would fail validation on the forged file).
        name = str(n.get('name', '')).upper()
        is_marker = 'mesh' not in n and name.startswith(('SOCKET_', 'LANDMARK_'))
        if is_marker:
            sockets.append((n['name'], conv @ world(i) @ conv.inverted(), n.get('extras', {})))
    scene = doc['scenes'][doc.get('scene', 0)]
    roots = [nodes[i]['name'] for i in scene['nodes'] if 'ROOT' in str(nodes[i].get('name', '')).upper()]
    # Some live places root the scene at a plainly-named node (place_asteroid_seamed,
    # place_asteroid_graffiti) that render-package pilots look up by name — keep it.
    if not roots and len(scene['nodes']) == 1:
        roots = [nodes[scene['nodes'][0]]['name']]
    meta = (scene.get('extras') or {}).get('spacefaceAsset') or (doc.get('asset', {}).get('extras') or {}).get('spacefaceAsset') or {}
    return {'sockets': sockets, 'root': roots[0] if roots else None, 'meta': meta}


def place_contract(spec, parts_dir, new_place):
    # An explicit donor transfers sockets only, never the donor's identity or root.
    # Used by new compositions which retain an existing place's interaction frame.
    contract_source = spec.get('contract_source')
    if contract_source is not None:
        if not isinstance(contract_source, str) or not contract_source or any(
                ch not in 'abcdefghijklmnopqrstuvwxyz0123456789_' for ch in contract_source):
            raise ValueError('contract_source must be a canonical place file identifier')
        donor = live_place_contract(contract_source, parts_dir, strict=True)
        return {'sockets': donor['sockets'], 'root': None, 'meta': {}}
    else:
        return {'sockets': [], 'root': None, 'meta': {}} if new_place else live_place_contract(
            spec['file'], parts_dir)


def export_place(ship, spec, preview=False):
    # spec['parts_dir'] retargets a place-layout body at another parts/ subdir (e.g. 'pods') so a
    # Forge rebuild can replace a live file in place instead of moving its references.
    parts_dir = os.path.join(PARTS_DIR, spec.get('parts_dir', 'places'))
    out_dir = PREVIEW_DIR if preview else parts_dir
    os.makedirs(out_dir, exist_ok=True)
    # A brand-new place (no live body yet) carries its own sockets (s.socket / s.socket_names).
    new_place = not os.path.exists(os.path.join(parts_dir, f"{spec['file']}.glb")) or spec.get('new_place')
    contract_source = spec.get('contract_source')
    live = place_contract(spec, parts_dir, new_place)
    _rename_materials(ship)
    root = _root_empty(live['root'] or f"SF_{spec['file'].upper()}_ROOT", {})
    meshes_all = []
    # Some consumers instantiate every primitive in the GLB (the shipworks preview mounts
    # the dock interior whole — no LOD selection), so spec['lod_levels'] can pin LOD0-only.
    finish_lod_meshes = spec.get('finish_lod_meshes')
    for level in spec.get('lod_levels', (0, 1, 2)):
        meshes = _lod_meshes(ship, level, f'LOD{level}')
        if finish_lod_meshes is not None:
            finish_lod_meshes(meshes, level)
        for m in meshes:
            if m.parent is None:
                m.parent = root
        meshes_all += meshes
    pivots = _mount_motion_pivots(ship, root)
    # spec['no_collision'] skips the hull — the dock interiors are UI backdrops, never
    # spawned in the world, and the live files carry no collision node.
    if not spec.get('no_collision'):
        _collision_hull(ship, root, [m for m in meshes_all if m.name.startswith('LOD0_')])
    for name, mat, extras in live['sockets']:
        e = bpy.data.objects.new(name, None)
        bpy.context.scene.collection.objects.link(e)
        e.matrix_world = mat
        for k, v in (extras or {}).items():
            e[k] = v
        e.parent = root
    if new_place and contract_source is None:
        _add_sockets(ship, root)
    path = os.path.join(out_dir, f"{spec['file']}.glb")
    _export([root] + list(root.children_recursive), path)
    # Identity only: descriptive fields of the old body (triangle counts, material lists, texture
    # notes) would be false for the forged one.
    keep = ('contractVersion', 'assetId', 'partId', 'liveId', 'category', 'family', 'role',
            'previewMount', 'sourceRole')
    identity = {k: live['meta'][k] for k in keep if k in live['meta']}
    category = spec.get('parts_dir', 'places')
    if new_place or contract_source is not None:
        identity.update({'contractVersion': 2, 'liveId': spec['file'], 'category': category})
    identity.update({'assetId': spec['asset_id'], 'partId': spec.get('part_id', spec['file']),
                     'slot': spec.get('slot', 'place'),
                     'category': category,
                     'forge': {'version': 1, 'ship': ship.id}})
    _stamp(path, identity, 'lod0')
    tris = sum(sum(len(p.vertices) - 2 for p in m.data.polygons) for m in meshes_all if m.name.startswith('LOD0_'))
    print(f'[forge] {path} place lod0 tris={tris} sockets={len(live["sockets"]) or "own"}')
    return [(path, tris)]


def export_ship(ship, spec, out_dir=None, preview=False):
    """spec: dict(layout='player'|'npc', file=<basename>, asset_id, part_id, root=<ROOT token>,
    npc_root=<full root node name>)."""
    if spec['layout'] == 'place':
        return export_place(ship, spec, preview=preview)
    out_dir = out_dir or (PREVIEW_DIR if preview else WHOLESHIP_DIR)
    os.makedirs(out_dir, exist_ok=True)
    _rename_materials(ship)
    for o in ship.objects:
        o.hide_set(False)
    written = []
    identity = {'assetId': spec['asset_id'], 'partId': spec.get('part_id', f"wholeship_{spec['file']}"),
                'forge': {'version': 1, 'ship': ship.id}}
    if spec['layout'] == 'player':
        for level in (0, 1, 2):
            root = _root_empty(f"{spec['root']}_LOD{level}_ROOT", {})
            prefix = f'LOD{level}' if spec.get('lod_prefix') == 'per_file' else 'LOD0'
            # Export reads the authored pose: every motion pivot must sit at rest here, which is
            # why ANI bake scripts key frame 0 to the rest pose and exports run at frame 0.
            bpy.context.scene.frame_set(0)
            meshes = _lod_meshes(ship, level, prefix)
            for m in meshes:
                if m.parent is None:
                    m.parent = root
            pivots = _mount_motion_pivots(ship, root)
            if getattr(ship, 'collision_lods', None):
                ship.set_collision_mesh(ship.collision_lods[level])
            coll = _collision_hull(ship, root, meshes)
            _add_sockets(ship, root)
            suffix = '' if level == 0 else f'_lod{level}'
            path = os.path.join(out_dir, f"{spec['file']}{suffix}.glb")
            export_objs = [root] + list(root.children_recursive)
            _export(export_objs, path)
            wiring = spec.get('wiring')
            _stamp(path, {**identity, **({'wiringStatus': wiring[level]} if wiring else {})}, f'lod{level}')
            tris = sum(sum(len(p.vertices) - 2 for p in m.data.polygons) for m in meshes)
            print(f'[forge] {path} lod{level} tris={tris} meshes={len(meshes)}')
            written.append((path, tris))
            # Motion pivots are persistent authoring objects — they re-mount under the next
            # level's root, so they must survive the per-level cleanup.
            _clear_export_objects([o for o in export_objs + [coll] if o not in pivots])
    else:
        root = _root_empty(spec['npc_root'], {})
        all_meshes = []
        for level in (0, 1, 2):
            meshes = _lod_meshes(ship, level, f'LOD{level}')
            for m in meshes:
                if m.parent is None:
                    m.parent = root
            all_meshes += meshes
        _mount_motion_pivots(ship, root)
        _collision_hull(ship, root)
        _add_sockets(ship, root)
        path = os.path.join(out_dir, f"{spec['file']}.glb")
        _export([root] + list(root.children_recursive), path)
        _stamp(path, identity, 'lod0')
        tris = sum(sum(len(p.vertices) - 2 for p in m.data.polygons) for m in all_meshes if m.name.startswith('LOD0_'))
        print(f'[forge] {path} npc lod0 tris={tris}')
        written.append((path, tris))
    return written


def fleet_spec(ship_id):
    with open(os.path.join(HERE, 'fleet.json')) as f:
        return json.load(f)['ships'][ship_id]


def preview_export(ship, spec=None):
    spec = spec or {'layout': 'player', 'file': ship.id, 'asset_id': f'SF_FORGE_{ship.id.upper()}', 'root': ship.id.upper()}
    return export_ship(ship, spec, preview=True)
