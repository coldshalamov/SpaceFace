import bpy as b,sys
from pathlib import Path
from mathutils import Vector
b.ops.wm.read_factory_settings(use_empty=True)
scene=b.context.scene
folder=Path('.devshots/opening-0101/build/p8-rack/rounds').resolve()
name,r=sys.argv[-2:]
b.ops.import_scene.gltf(filepath=str(folder/(name+r+'.glb')))
for o in scene.objects:
    if name=='barges' and o.name.startswith('near'):
        o.location.x=(int(o.name[4])-1)*34
    if o.name=='pane' or o.name.startswith('far'):o.hide_render=True
    if o.name=='reach' and r=='4':
        o.rotation_mode='XYZ'
        o.rotation_euler=(0,-.335,0)
    if o.name=='face':
        o.rotation_mode='XYZ'
        o.rotation_euler=(.24 if r=='1' else -.05,0,.18)
    if o.name.startswith('lens'):
        o.active_material=o.active_material.copy()
        bs=o.active_material.node_tree.nodes.get('Principled BSDF')
        bs.inputs['Alpha'].default_value=.39
        scene.cycles.transparent_max_bounces=5
scene.render.engine='CYCLES'
scene.cycles.samples=2
scene.cycles.max_bounces=1
scene.cycles.use_denoising=False
scene.render.resolution_percentage=100
scene.render.resolution_x=720
scene.render.resolution_y=340
scene.render.image_settings.file_format='JPEG'
scene.world=b.data.worlds.new('Sky')
scene.world.color=(.084,.096,.134)
def lamp(kind,pos,power,color):
    b.ops.object.light_add(type=kind,location=pos)
    lamp=b.context.object
    lamp.rotation_euler=(-lamp.location).to_track_quat('-Z','Y').to_euler()
    lamp.data.energy=power
    lamp.data.color=color
lamp('SUN',(3,-7,5),1 if name=='booth' else 6,(1,.71,.47))
if name=='booth':
    lamp('POINT',(-1.19,-1.13,.31),61,(1,.57,.275))
    lamp('POINT',(-.29,-1.45,-.71),27,(.34,.75,.93))
wide=int(r)%2==1
size={'booth':9,'lamps':16,'plate':12,'barges':129}[name]
target=Vector((0,0,0))
offset=Vector((.04,-1,.035))
if name=='barges': offset=Vector((.19,-.89,.52))
if not wide:size*=.52
if name=='barges' and r=='4':target=Vector((0,-31,0));offset=Vector((.28,-1,.28));size=112
if name=='booth' and not wide:target=Vector((-.24,-1,-.08))
b.ops.object.camera_add(location=target+offset*size)
cam=scene.camera=b.context.object
cam.rotation_euler=(-offset).to_track_quat('-Z','Y').to_euler()
cam.data.type='ORTHO'
cam.data.ortho_scale=size
scene.render.filepath=str(folder/(name+r+'.jpg'))
b.ops.render.render(write_still=True)
