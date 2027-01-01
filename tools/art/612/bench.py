import bpy as b,sys
from pathlib import Path
from mathutils import Vector
b.ops.wm.read_factory_settings(use_empty=True)
scene=b.context.scene
folder=Path('.devshots/opening-0101/build/p8-rack/rounds/612').resolve()
r=sys.argv[-1]
b.ops.import_scene.gltf(filepath=str(folder/('round'+r+'.glb')))
objects=list(scene.objects)
for o in objects:
    if o.name=='Pane':
        o.active_material=o.active_material.copy()
        o.active_material.node_tree.nodes.get('Principled BSDF').inputs['Alpha'].default_value=.14
if r=='4':
    for mat in set(o.active_material for o in objects if o.name!='Pane'):
        tree=mat.node_tree
        bs=tree.nodes.get('Principled BSDF')
        tex=tree.nodes.new('ShaderNodeTexImage')
        tex.image=b.data.images.load(str(Path('assets/opening/612/hammer.webp').resolve()),check_existing=True)
        tex.image.colorspace_settings.name='Non-Color'
        normal=tree.nodes.new('ShaderNodeNormalMap')
        normal.inputs['Strength'].default_value=.54
        tree.links.new(tex.outputs[0],normal.inputs['Color'])
        tree.links.new(normal.outputs[0],bs.inputs['Normal'])
for j,(v,scale,target) in enumerate([((1,.06,.16),1.18,.45),((.72,-.93,.48),.92,.16),((-1,.27,.46),1.13,-.63),((1,.14,.018),1.94,1.09)]):
    rot=Vector(v).to_track_quat('Y','Z').inverted()
    for o in objects:
        m=o.copy()
        scene.collection.objects.link(m)
        m.location=rot@(o.location-Vector((target,0,.14 if j==3 else 0)))*scale+Vector((2.76*(2*(j%2)-1),0,1.69*(1-2*(j//2))))
        m.rotation_mode='QUATERNION'
        m.rotation_quaternion=rot@o.rotation_quaternion
        m.scale*=scale
    for o in objects:o.hide_render=False
for o in objects:o.hide_render=True
scene.render.engine='CYCLES'
scene.cycles.samples=3
scene.cycles.max_bounces=1
scene.cycles.use_denoising=False
scene.render.resolution_percentage=100
scene.render.resolution_x=1040
scene.render.resolution_y=636
scene.render.image_settings.file_format='JPEG'
scene.world=b.data.worlds.new('Sky')
scene.world.color=(.12,.139,.16)
for pos,c,e in [((4,6,7),(1,.73,.49),6),((-6,1,2),(.74,.84,1),2)]:
    b.ops.object.light_add(type='SUN',location=pos)
    lamp=b.context.object
    lamp.rotation_euler=(-lamp.location).to_track_quat('-Z','Y').to_euler()
    lamp.data.energy=e
    lamp.data.color=c
b.ops.object.camera_add(location=(0,24,0))
cam=scene.camera=b.context.object
cam.rotation_euler=Vector((0,-1,0)).to_track_quat('-Z','Y').to_euler()
cam.data.type='ORTHO'
cam.data.ortho_scale=11
scene.render.filepath=str(folder/('view'+r+'.jpg'))
b.ops.render.render(write_still=True)
