"""Headless inspection with Cabinet maps, split by rigid pivot before packing."""
import bpy as b
import numpy as np
from mathutils import Vector
from pathlib import Path
import sys,json,math,os
sys.path.insert(0,str(Path(__file__).parent))
from uv import cabinet_uv

out=Path('assets/opening/cabinet').resolve()
target=out.parent/'weigh'
job=Path('.devshots/opening-0101/build/p8-rack/scale').resolve()
b.ops.wm.read_factory_settings(use_empty=True)
scene=b.context.scene
name='rack'
mat=b.data.materials.new('Foundry')
mat.use_nodes=True
nodes=mat.node_tree.nodes
link=mat.node_tree.links.new
shader=nodes.get('Principled BSDF')
local=nodes.new('ShaderNodeUVMap')
local.uv_map='local'
def transform(op,source,value):
    node=nodes.new('ShaderNodeVectorMath')
    node.operation=op
    link(source,node.inputs[0])
    node.inputs[1].default_value=value
    return node.outputs[0]
wrapped=transform('FRACTION',local.outputs[0],(0,0,0))
offset=transform('ADD',transform('MULTIPLY',wrapped,(.49,.245,1)),(.005,.0025,0))
offset.node.name='trim'
def tex(s):
    node=nodes.new('ShaderNodeTexImage')
    link(offset,node.inputs[0])
    node.image=b.data.images.load(str(out/(s+'.webp')))
    if s!='mill':node.image.colorspace_settings.name='Non-Color'
    return node.outputs[0]
link(tex('mill'),shader.inputs['Base Color'])
normal=nodes.new('ShaderNodeNormalMap')
normal.uv_map='local'
micro=nodes.new('ShaderNodeTexImage')
micro.image=b.data.images.load(str(out/'scale.webp'))
micro.image.colorspace_settings.name='Non-Color'
k=8 if name=='rack' or name=='drawer' else 16
link(transform('MULTIPLY',local.outputs[0],(k,k/2,1)),micro.inputs[0])
delta=transform('SUBTRACT',micro.outputs[0],(.5,.5,.5))
combine=nodes.new('ShaderNodeVectorMath')
combine.operation='ADD'
link(tex('relief'),combine.inputs[0])
link(transform('MULTIPLY',delta,(.5,.5,0)),combine.inputs[1])
link(combine.outputs[0],normal.inputs['Color'])
link(normal.outputs[0],shader.inputs['Normal'])
split=nodes.new('ShaderNodeSeparateColor')
link(tex('orm'),split.inputs[0])
rough=nodes.new('ShaderNodeMath')
rough.operation='ADD'
extra=nodes.new('ShaderNodeSeparateXYZ')
link(delta,extra.inputs[0])
link(split.outputs[1],rough.inputs[0])
link(extra.outputs[2],rough.inputs[1])
link(rough.outputs[0],shader.inputs['Roughness'])
link(split.outputs[2],shader.inputs['Metallic'])
trims=[]
for i in range(10):
    if i>=8:
        m=b.data.materials.new('enamel')
        m.use_nodes=True
        s=m.node_tree.nodes.get('Principled BSDF')
        c=.91 if i==8 else .008
        s.inputs['Base Color'].default_value=(c,c*.89,c*.72,1)
        s.inputs['Roughness'].default_value=.71
        trims.append(m)
        continue
    m=mat.copy()
    m.node_tree.nodes['trim'].inputs[1].default_value=(.005+.5*(i%2),.7525-.25*(i//2),0)
    trims.append(m)

scene.world=b.data.worlds.new('House')
scene.world.use_nodes=True
scene.world.node_tree.nodes.get('Background').inputs[0].default_value=(.025,.019,.016,1)
scene.render.engine='CYCLES'
scene.cycles.samples=3
scene.render.use_persistent_data=True
scene.cycles.max_bounces=1
scene.cycles.use_denoising=True
scene.render.resolution_percentage=100
scene.render.image_settings.file_format='JPEG'
scene.render.image_settings.quality=93
b.ops.object.camera_add()
cam=scene.camera=b.context.object
cam.data.angle=math.radians(74)
lamps=[]
for color in [(1,.52,.22),(1,.85,.68)]:
    b.ops.object.light_add(type='AREA')
    lamp=b.context.object
    lamp.data.color=color
    lamp.data.shape='RECTANGLE'
    lamps.append(lamp)

def read(path,pack):
    vs,fs,tiles,keys=[],[],[],[]
    for line in path.read_text().splitlines():
        k,*v=line.split()
        if k=='o':
            roll,key=v[0].split('_',1)
            tile=int(roll.split('m')[-1])
        if k=='v':
            p=Vector(tuple(map(float,v)))
            if key=='fan' and not pack:p+=Vector((3.5,.4,3.7))
            vs.append(p)
        if k=='f':
            fs.append([int(a.split('/')[0])-1 for a in v])
            tiles.append(tile)
            keys.append(key)
    mesh=b.data.meshes.new(path.stem)
    mesh.from_pydata(vs,[],fs)
    mesh.update()
    uv=cabinet_uv(mesh,tiles,.23 if path.stem.startswith('pan') else .5)
    adj=[[] for _ in vs]
    for f in mesh.polygons:
        for i in f.vertices:adj[i].append((f.normal.copy(),f.area))
    ns=[]
    for f,t,key in zip(mesh.polygons,tiles,keys):
        f.material_index=t
        f.use_smooth=True
        f.hide=key=='glass'
        for i in f.vertices:
            n=sum((v*area**.6 for v,area in adj[i] if f.normal.dot(v)>.54),Vector())
            ns.append(n.normalized())
    if pack:
        for tri in mesh.loop_triangles:
            if tri.area<=0:continue
            data=chunks.setdefault(keys[tri.polygon_index],[])
            for i in tri.loops:
                x,y,z=vs[mesh.loops[i].vertex_index]
                a,c,d=ns[i]
                data.append((x,z,-y,a,d,-c,*uv.data[i].uv))
        print('CAST',path.stem,len(mesh.loop_triangles),flush=True)
        b.data.meshes.remove(mesh)
        return
    coords=mesh.uv_layers.new(name='local')
    for f,t in zip(mesh.polygons,tiles):
        for i in f.loop_indices:
            u,v=mesh.uv_layers[0].data[i].uv
            coords.data[i].uv=(u-128*t-1,v)
    mesh.normals_split_custom_set(ns)
    obj=b.data.objects.new(path.stem,mesh)
    scene.collection.objects.link(obj)
    for m in trims:mesh.materials.append(m)
    if 'glass' in keys:
        clear=b.data.materials.new('glass')
        clear.use_nodes=True
        s=clear.node_tree.nodes.get('Principled BSDF')
        s.inputs['Alpha'].default_value=.028
        mesh.materials.append(clear)
        for f,key in zip(mesh.polygons,keys):
            if key=='glass':f.material_index=len(trims)
    return obj

def render(key,R,dist,center,direction):
    obj=read(job/(key+R+'.obj'),False)
    if key=='office':
        b.ops.mesh.primitive_plane_add(size=1.92,location=(0,.86,.94),rotation=(math.pi/2,0,0))
        clerk=b.context.object
        mat=b.data.materials.new('Ledger')
        mat.use_nodes=True
        tex=mat.node_tree.nodes.new('ShaderNodeTexImage')
        tex.image=b.data.images.load(str(target/'ledger.webp'))
        for loop in clerk.data.uv_layers[0].data:loop.uv.x/=3
        s=mat.node_tree.nodes.get('Principled BSDF')
        mat.node_tree.links.new(tex.outputs[0],s.inputs['Emission Color'])
        s.inputs['Base Color'].default_value=(0,0,0,1)
        s.inputs['Emission Strength'].default_value=1.4
        s.inputs['Specular IOR Level'].default_value=0
        clerk.data.materials.append(mat)
    center=Vector(center)
    direction=Vector(direction).normalized()
    for lamp,(x,y,z,power) in zip(lamps,[(-.23,-.52,.46,32),(.48,-.3,.02,6)]):
        lamp.location=center+Vector((x,y,z))*dist
        lamp.rotation_euler=(center-lamp.location).to_track_quat('-Z','Y').to_euler()
        lamp.data.energy=power*dist**2*(.23 if key=='clock' else .82)
        lamp.data.size=dist*.92
        lamp.data.size_y=.23
    scene.render.resolution_x,scene.render.resolution_y=(480,270) if R=='5' else (352,198)
    for suffix,k in [('play',1),('close',.5)]:
        if k<1 and int(R)<1:continue
        aim=center
        if key=='pan' and k<1:aim=Vector((0,0,0))
        if key=='load' and k<1:aim=Vector((0,0,-4.12))
        cam.location=aim+direction*dist*k
        cam.rotation_euler=(-direction).to_track_quat('-Z','Y').to_euler()
        scene.render.filepath=str(job/'rounds'/(key+R+suffix+'.jpg'))
        b.ops.render.render(write_still=True)
    if key=='office':b.data.meshes.remove(clerk.data)
    if key=='pan' and R=='5':
        aim=Vector((-5,-3.48,-.8))
        cam.location=aim+Vector((-1,-1.8,-2.1))
        cam.rotation_euler=(aim-cam.location).to_track_quat('-Z','Y').to_euler()
        lamps[1].location=cam.location
        lamps[1].data.energy=360
        lamps[1].data.size=1.5
        lamps[1].rotation_euler=cam.rotation_euler
        scene.render.filepath=str(job/'rounds'/'underside.jpg')
        b.ops.render.render(write_still=True)
    b.data.meshes.remove(obj.data)

views={
 'beam':(21,(4,0,0),(.21,-1,-.34)),
 'load':(16,(0,0,-5.78),(-.37,-1,-.14)),
 'clock':(12,(0,0,0),(.24,-1,-.26)),
 'pan':(15,(0,0,2),(-.33,-1,.59)),
 'office':(10,(0,0,1.71),(.39,-1,-.09)),
 'bar':(16,(0,0,2),(.24,-1,.15))}
for R in (sys.argv[sys.argv.index('--')+1:] if __name__=='__main__' else []):
    if R in ('0','5'):
        chunks={}
        for key in views:read(job/(key+R+'.obj'),True)
        stem='near' if R=='5' else 'far'
        index={}
        with (target/(stem+'.bin')).open('wb') as file:
            for name,rows in chunks.items():
                index[name]=[file.tell()//32,len(rows)]
                np.asarray(rows,dtype='<f4').tofile(file)
        (target/(stem+'.json')).write_text(json.dumps(index,indent=2)+'\n')
    if R!='0' and not os.getenv('PACK_ONLY'):
        for key,view in views.items():
            if os.getenv('ONLY',key)==key:render(key,R,*view)
