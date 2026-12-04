"""Blender headless: one prop's far LOD, before and after, at the Foundry gameplay camera.

  blender -b --python scripts/engine/foundry-lod-still.py -- <before.glb> <after.glb> <fitWu> <out.png> [beforeLod afterLod]  (LOD prefixes, default LOD2_ LOD2_)

Camera = src/render/camera.js defaults: 60 deg tilt, 50 deg vertical FOV, 144 WU framing at 1280x720
(5 px/WU). Only LOD2 bodies are shown (what the Foundry's bay props draw). Lighting is a plain sun, so
this judges geometry and silhouette, not the hall's baked light. Import the SOURCE glb (Blender cannot
read meshopt release files).
"""
import bpy, sys, math, mathutils

before, after, fit, out = sys.argv[sys.argv.index('--') + 1:][:4]
fit = float(fit)
rest = sys.argv[sys.argv.index('--') + 1:][4:]
before_lod, after_lod = (rest + ['LOD2_', 'LOD2_'])[:2] if rest else ('LOD2_', 'LOD2_')
bpy.ops.wm.read_factory_settings(use_empty=True)

def bring(path, x, lod='LOD2_'):
    bpy.ops.import_scene.gltf(filepath=path)
    objs = [o for o in bpy.context.selected_objects]
    keep = [o for o in objs if o.type == 'MESH' and o.name.startswith(lod)]
    big = [o for o in objs if o.type == 'MESH' and o.name.startswith('LOD0_')]
    pts = [o.matrix_world @ mathutils.Vector(c) for o in big for c in o.bound_box]
    size = max(max(p[i] for p in pts) - min(p[i] for p in pts) for i in range(3))
    s = fit / size
    root = bpy.data.objects.new('grp', None); bpy.context.scene.collection.objects.link(root)
    for o in objs:
        if o not in keep:
            if o.type == 'MESH': bpy.data.objects.remove(o)
        else: o.parent = root
    root.scale = (s, s, s); root.location = (x, 0, 0)
    return root

# Two renders from the identical pose (off-axis placement would show different faces): <out>-before.png, <out>-after.png.
roots = {'before': bring(before, 0, before_lod), 'after': bring(after, 0, after_lod)}
scn = bpy.context.scene
scn.render.resolution_x, scn.render.resolution_y = 1280, 720
scn.render.engine = 'BLENDER_WORKBENCH'
scn.display.shading.light = 'STUDIO'; scn.display.shading.color_type = 'TEXTURE'
scn.display.shading.show_cavity = False
scn.world = bpy.data.worlds.new('w'); scn.world.color = (0.02, 0.02, 0.025)
scn.view_settings.view_transform = 'Standard'
# dark floor
bpy.ops.mesh.primitive_plane_add(size=2000, location=(0, 0, -0.01))
D = 144 / (2 * math.tan(math.radians(25)))
cam = bpy.data.cameras.new('c'); cam.angle_y = math.radians(50); cam.sensor_fit = 'VERTICAL'; cam.clip_end = 5000
co = bpy.data.objects.new('c', cam); scn.collection.objects.link(co)
tilt = math.radians(60)
co.location = (0, D * math.cos(tilt), D * math.sin(tilt) + fit * 0.2)
d = mathutils.Vector((0, 0, fit * 0.2)) - co.location
co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
scn.camera = co
for name, root in roots.items():
    for k, other in roots.items():
        for child in other.children: child.hide_render = (k != name)  # hide_render is not inherited
    scn.render.filepath = out.replace('.png', '-%s.png' % name)
    bpy.ops.render.render(write_still=True)
