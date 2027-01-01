"""Blender headless sodium bench and triangle packer. Sculta Z-up to Three Y-up."""
import bpy as b, sys, math
import numpy as np
from mathutils import Vector
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent))
from fractures import pack
tmp,name,stage=sys.argv[-3:]
out=Path('assets/opening/cabinet').resolve()
job=Path('.devshots/opening-0101/build/p8-rack/rounds').resolve()
b.ops.wm.read_factory_settings(use_empty=True)
scene=b.context.scene
def read(path):
    verts,faces,tiles,keys=[],[],[],[]
    for line in path.read_text().splitlines():
        k,*v=line.split()
        if k=='o':
            roll,key=v[0].split('_',1)
            tile=int(roll.split('m')[-1])
        if k=='v':verts.append(tuple(map(float,v)))
        if k=='f':
            faces.append([int(a.split('/')[0])-1 for a in v])
            tiles.append(tile)
            keys.append(key)
    mesh=b.data.meshes.new(path.stem)
    mesh.from_pydata(verts,[],faces)
    mesh.update()
    uv=mesh.uv_layers.new()
    coords=mesh.uv_layers.new(name='local')
    uv=mesh.uv_layers[0]
    scale=.25 if name in ('cell','gate','crossing') else .5
    for f,t in zip(mesh.polygons,tiles):
        # Along the long edge, across the roll. Preserve hand-polished lips.
        p=[mesh.vertices[i].co for i in f.vertices]
        u=Vector((0,0,1)).cross(f.normal)
        if u.length<.1:u=Vector((1,0,0)).cross(f.normal)
        u.normalize()
        v=f.normal.cross(u)
        xs=[a.dot(u) for a in p]
        ys=[a.dot(v) for a in p]
        lo,bot=min(xs),min(ys)
        if name!='meter' and t in (0,2,6,7) and f.area<.018 and len(p)==4:t=1
        f.material_index=t
        for j,x,y in zip(f.loop_indices,xs,ys):
            s=(x-lo)*scale+(lo*.73)%1
            r=(y-bot)*scale*2+(bot*.37)%1
            coords.data[j].uv=(s,r)
            uv.data[j].uv=(128*t+1+s,r)
    print(path.stem,len(mesh.loop_triangles),flush=True)
    if int(stage)>=4:
        chunks={}
        for f in mesh.loop_triangles:
            a,c,d=f.normal
            group=keys[f.polygon_index]
            if 'Far' in path.stem and c>.999:continue
            if 'cellFar' in path.stem:
                # Distant cells are viewed only from the shaft. Keep depth on the
                # gallery and rock cheeks. Drop hidden caps on small fittings.
                if c>-.99 and not (group=='grating' and abs(d)>.99):continue
            data=chunks.setdefault(group,[])
            for i in f.loops:
                x,y,z=mesh.vertices[mesh.loops[i].vertex_index].co
                if name=='drawer':
                    data.append((y,z,x,c,d,a,*uv.data[i].uv))
                else:
                    data.append((x,z,-y,a,d,-c,*uv.data[i].uv))
        pack(out,path.stem,chunks)
    return mesh
if '--pack' in sys.argv:
    for path in Path(tmp).glob('*.obj'):read(path)
    sys.exit(0)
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
for path in Path(tmp).glob('*.obj'):
    mesh=read(path)
    if path.stem in ('drawerFar','shards','meterFar','scrap'):continue
    if path.stem.startswith('cell') and path.stem!=name:continue
    o=b.data.objects.new(path.stem,mesh)
    scene.collection.objects.link(o)
    for m in trims:mesh.materials.append(m)
    if name=='gate':
        o.location.x=1.04
        left=o.copy()
        left.location.x=-1.04
        left.scale.x=-1
        scene.collection.objects.link(left)
compare='--compare' in sys.argv
if name=='cell' and not compare and '--tear' not in sys.argv:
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
scene.cycles.samples=12 if compare else 3
scene.cycles.max_bounces=1
scene.cycles.use_denoising=not compare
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
    'meter':(.62,(0,-.086,0),(.27,-1,.17),.52),
    'torn':(2,(0,0,0),(.23,-1,-.21),2),
    'gate':(67,(0,0,0),(.23,-1,-.21),46)
}[name]
if '--tear' in sys.argv:
    scene.cycles.use_denoising=False
    scene.cycles.samples=9
    center=(4.25,-.78,4.13)
    direction=(-.23,-1,.21)
    dist=4
    span=5
if compare:
    scene.world.node_tree.nodes.get('Background').inputs[0].default_value=(0,0,0,1)
    dist=2 if name=='rack' else 8
    if name=='rack':center=(1.61,0,3.14)
    span=dist
    scene.render.resolution_x=640
    scene.render.resolution_y=360
    steel=list(scene.objects)
    b.ops.import_scene.gltf(filepath=str(Path('assets/ships/parts/places/place_mining_drone.glb').resolve()))
    drone=[obj for obj in scene.objects if obj not in steel]
    for obj in drone:
        if obj.parent is None:obj.location+=Vector(center)-Vector((2,0,.6))
        obj.hide_render=True
for x,y,z,power,color in [(-.23,-.52,.46,19,(1,.48,.16)),(.48,-.3,.02,5,(1,.79,.58))]:
    if compare and x>0:continue
    b.ops.object.light_add(type='AREA',location=Vector(center)+Vector((x,y,z))*span)
    lamp=b.context.object
    lamp.rotation_euler=(Vector(center)-lamp.location).to_track_quat('-Z','Y').to_euler()
    lamp.data.energy=power*span**2
    lamp.data.shape='RECTANGLE'
    lamp.data.size=span*.92
    lamp.data.size_y=.23
    lamp.data.color=color
for suffix,k in ([('metal',1),('drone',1)] if compare else [('',1),('near',.5)]):
    if '--tear' in sys.argv and k==1:continue
    if suffix=='drone':
        for obj in steel:obj.hide_render=True
        for obj in drone:obj.hide_render=obj.type=='MESH' and not obj.name.startswith('LOD0_')
    cam.location=Vector(center)+Vector(direction).normalized()*dist*k
    cam.rotation_euler=(-Vector(direction)).to_track_quat('-Z','Y').to_euler()
    scene.render.filepath=str(job/(name+stage+suffix+'.jpg'))
    b.ops.render.render(write_still=True)

