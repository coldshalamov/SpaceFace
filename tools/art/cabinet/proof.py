"""Blender headless sodium bench and triangle packer. Sculta Z-up to Three Y-up."""
import bpy as b, sys, math
import numpy as np
from mathutils import Vector
from pathlib import Path
tmp,name,stage=sys.argv[-3:]
out=Path('assets/opening/cabinet').resolve()
job=Path('.devshots/opening-0101/build/p8-rack/rounds').resolve()
b.ops.wm.read_factory_settings(use_empty=True)
scene=b.context.scene
def read(path):
    verts,faces,tiles=[],[],[]
    for line in path.read_text().splitlines():
        k,*v=line.split()
        if k=='o':tile=int(v[0].split('m')[-1])
        if k=='v':verts.append(tuple(map(float,v)))
        if k=='f':
            faces.append([int(a.split('/')[0])-1 for a in v])
            tiles.append(tile)
    mesh=b.data.meshes.new(path.stem)
    mesh.from_pydata(verts,[],faces)
    mesh.update()
    uv=mesh.uv_layers.new()
    for f,t in zip(mesh.polygons,tiles):
        # Along the long edge, across the roll. Preserve hand-polished lips.
        p=[mesh.vertices[i].co for i in f.vertices]
        u=max((a-c for a,c in zip(p,p[1:]+p[:1])),key=lambda a:a.length).normalized()
        v=f.normal.cross(u)
        xs=[a.dot(u) for a in p]
        ys=[a.dot(v) for a in p]
        lo,bot=min(xs),min(ys)
        for j,x,y in zip(f.loop_indices,xs,ys):
            uv.data[j].uv=((t%2+.01+.98*(x-lo)/max(.001,max(xs)-lo))/2,
                          1-(t//2+.99-.98*(y-bot)/max(.001,max(ys)-bot))/4)
    print(path.stem,len(mesh.loop_triangles),flush=True)
    if int(stage)>=4:
        data=[]
        for f in mesh.loop_triangles:
            a,c,d=f.normal
            if 'Far' in path.stem and c>.999:continue
            for i in f.loops:
                x,y,z=mesh.vertices[mesh.loops[i].vertex_index].co
                if name=='drawer':
                    data.append((y,z,x,c,d,a,*uv.data[i].uv))
                else:
                    data.append((x,z,-y,a,d,-c,*uv.data[i].uv))
        np.array(data,dtype='<f4').tofile(out/(path.stem+'.bin'))
    return mesh
mat=b.data.materials.new('Foundry')
mat.use_nodes=True
nodes=mat.node_tree.nodes
link=mat.node_tree.links.new
shader=nodes.get('Principled BSDF')
def tex(s):
    node=nodes.new('ShaderNodeTexImage')
    node.image=b.data.images.load(str(out/(s+'.webp')))
    if s!='mill':node.image.colorspace_settings.name='Non-Color'
    return node.outputs[0]
link(tex('mill'),shader.inputs['Base Color'])
normal=nodes.new('ShaderNodeNormalMap')
link(tex('relief'),normal.inputs['Color'])
link(normal.outputs[0],shader.inputs['Normal'])
split=nodes.new('ShaderNodeSeparateColor')
link(tex('orm'),split.inputs[0])
link(split.outputs[1],shader.inputs['Roughness'])
link(split.outputs[2],shader.inputs['Metallic'])
for path in Path(tmp).glob('*.obj'):
    mesh=read(path)
    if path.stem=='drawerFar':continue
    if path.stem.startswith('cell') and path.stem!=name:continue
    o=b.data.objects.new(path.stem,mesh)
    scene.collection.objects.link(o)
    mesh.materials.append(mat)
if name=='cell':
    b.ops.mesh.primitive_cube_add(location=(0,-.24,2.65),scale=(2.75,.01,2.15))
    glass=b.data.materials.new('window proxy')
    glass.use_nodes=True
    s=glass.node_tree.nodes.get('Principled BSDF')
    s.inputs['Emission Color'].default_value=(1,.43,.12,1)
    s.inputs['Emission Strength'].default_value=.84
    b.context.object.data.materials.append(glass)
scene.world=b.data.worlds.new('Shaft')
scene.world.use_nodes=True
scene.world.node_tree.nodes.get('Background').inputs[0].default_value=(.013,.009,.007,1)
scene.render.engine='CYCLES'
scene.cycles.samples=2
scene.cycles.max_bounces=1
scene.cycles.use_denoising=True
scene.render.resolution_percentage=100
scene.render.resolution_x=512
scene.render.resolution_y=288
scene.render.image_settings.file_format='JPEG'
scene.render.image_settings.quality=93
b.ops.object.camera_add()
cam=scene.camera=b.context.object
cam.data.angle=math.radians(96 if name=='drawer' else 86 if name=='rack' else 77)
dist,center,direction,span={
    'cell':(15,(0,-1,2.45),(.33,-1,.15),12),
    'rack':(6,(.38,0,2.94),(.34,-1,-.21),8),
    'crossing':(22,(0,0,0),(.42,-1,-.24),60),
    'drawer':(8,(0,0,-.65),(.73,-1,.18),8),
    'gate':(67,(0,0,0),(.23,-1,-.21),46)
}[name]
for x,y,z,power,color in [(-.23,-.35,.52,14,(1,.48,.16)),(.48,-.3,.02,5,(1,.79,.58))]:
    b.ops.object.light_add(type='AREA',location=Vector(center)+Vector((x,y,z))*span)
    lamp=b.context.object
    lamp.rotation_euler=(Vector(center)-lamp.location).to_track_quat('-Z','Y').to_euler()
    lamp.data.energy=power*span**2
    lamp.data.shape='RECTANGLE'
    lamp.data.size=span*.92
    lamp.data.size_y=.23
    lamp.data.color=color
for suffix,k in [('',1),('near',.5)]:
    cam.location=Vector(center)+Vector(direction).normalized()*dist*k
    cam.rotation_euler=(-Vector(direction)).to_track_quat('-Z','Y').to_euler()
    scene.render.filepath=str(job/(name+stage+suffix+'.jpg'))
    b.ops.render.render(write_still=True)

