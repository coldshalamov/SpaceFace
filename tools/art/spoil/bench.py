import bpy as b,sys
from pathlib import Path
from mathutils import Vector
b.ops.wm.read_factory_settings(use_empty=True)
scene=b.context.scene
folder=Path('.devshots/opening-0101/build/p8-rack/rounds').resolve()
stage=sys.argv[-1]
if stage in ('seam','split'):
    b.ops.import_scene.gltf(filepath=str(Path('assets/opening/spoil/seam.glb').resolve()))
    camdir=Vector((-14,-24,41)).normalized()
    rot=(-camdir).to_track_quat('-Z','Y')
    if stage=='split':
        for obj in scene.objects:
            x,y,z=obj['direction']
            obj.location+=Vector((x,-z,y))*5
            i=int(obj.name[-1])
            obj.rotation_mode='YZX'
            obj.rotation_euler=((i-1)*.39,-(.5 if i==1 else -.3),(1.5-i)*.28)
else:
    b.ops.import_scene.gltf(filepath=str(folder/('spoil'+stage+'.glb')))
    camdir=Vector((.35,-1,.42))
    rot=(-camdir).to_track_quat('-Z','Y')
    for j,obj in enumerate(scene.objects):
        if obj.name.startswith('far'):
            obj.hide_render=True
            continue
        i=j if j<10 else j-10
        obj.location=rot@Vector(((i%5-2)*3.6+(1.7 if i>=10 else 0),3.2-3.1*(i//5),0))
scene.render.engine='CYCLES'
scene.cycles.samples=3
scene.cycles.max_bounces=1
scene.cycles.use_denoising=False
scene.render.resolution_percentage=100
scene.render.resolution_x=1000
scene.render.resolution_y=556
scene.render.image_settings.file_format='JPEG'
scene.world=b.data.worlds.new('Sky')
scene.world.color=(.039,.048,.064)
b.ops.object.light_add(type='SUN',location=(4,-6,8))
lamp=b.context.object
lamp.rotation_euler=(-lamp.location).to_track_quat('-Z','Y').to_euler()
lamp.data.energy=6
lamp.data.color=(1,.77,.54)
b.ops.object.camera_add(location=camdir*19)
cam=scene.camera=b.context.object
cam.rotation_euler=rot.to_euler()
cam.data.type='ORTHO'
cam.data.ortho_scale=42 if stage=='split' else 29 if stage=='seam' else 18
scene.render.filepath=str(folder/('spoil'+stage+'.jpg'))
b.ops.render.render(write_still=True)
