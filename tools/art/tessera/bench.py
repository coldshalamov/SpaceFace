"""Headless contact prints, blender -b -t 3 -P tools/art/tessera/bench.py -- lamps 4"""
import bpy as b,sys,math
from pathlib import Path
from mathutils import Vector
name,step=sys.argv[-2:]
job=Path('.devshots/opening-0101/build/p8-rack/rounds').resolve()
job.mkdir(exist_ok=True)
b.ops.wm.read_factory_settings(use_empty=True)
scene=b.context.scene
scene.render.engine='CYCLES'
scene.cycles.samples=2
scene.cycles.max_bounces=1
scene.cycles.use_denoising=False
scene.render.resolution_percentage=100
scene.render.image_settings.file_format='JPEG'
scene.world=b.data.worlds.new('Black')
scene.world.use_nodes=True
scene.world.node_tree.nodes.get('Background').inputs[0].default_value=(.004,.004,.005,1)
def load(path):
    b.ops.import_scene.gltf(filepath=str(Path(path).resolve()))
    return list(b.context.selected_objects)
if name=='lamps':
    for o in load('assets/opening/vug/lamps.glb' if step=='4' else job/('lamps'+step+'.glb')):
        if not o.name.startswith('near'):o.hide_render=True;continue
        i=int(o.name[4])
        if i==1:o.scale*=.34
        o.location=Vector(((i%5-2)*1.33,0,(1-i//5)*2.64))
    span=7.2;target=Vector((0,0,2.69));direction=Vector((.26,-1,.12))
    views=[0]
elif name=='stall':
    load(job/('stall'+step+'.glb'))
    span=22;target=Vector((0,0,1.3));direction=Vector((.16,-1,.51))
    views=[0]
else:
    for o in load(job/('tessera'+step+'.glb')):
        if o.name.startswith(('mid','far')):o.hide_render=True
    span=34;target=Vector((0,0,0));direction=Vector((.22,1,.81))
    views=[0]
b.ops.object.light_add(type='AREA',location=target+Vector((-.31,.53 if name=='tessera' else -.53,.63))*span)
light=b.context.object
light.rotation_euler=(target-light.location).to_track_quat('-Z','Y').to_euler()
light.data.energy=53*span**2
light.data.shape='RECTANGLE';light.data.size=span*.87;light.data.size_y=.25
light.data.color=(1,.64,.33)
b.ops.object.camera_add()
cam=scene.camera=b.context.object
cam.data.type='ORTHO'
scene.render.resolution_x=620
scene.render.resolution_y=480
from mathutils import Matrix
for a in views:
    cam.location=target+Matrix.Rotation(math.radians(a),3,'Z')@direction*span
    cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
    for close in [0,1]:
        cam.data.ortho_scale=span/(1+close)
        if name=='tessera' and close:
            cam.location+=Vector((-1.54,5.7,1.44))
            cam.data.ortho_scale=8
        scene.render.filepath=str(job/f'{name}{step}-{a}-{close}.jpg')
        b.ops.render.render(write_still=True)
