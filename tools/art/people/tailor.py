"""Blender pattern cutter, indexed bake and inspection bench. Metres, belt origin."""
import bpy as b, sys, json, math
from math import sin,cos,tau
from mathutils import Vector
from pathlib import Path
import numpy as np
job=Path('.devshots/opening-0101/build/p8-rack/people').resolve()
out=Path('assets/opening/people').resolve()
b.ops.wm.read_factory_settings(use_empty=True)
scene=b.context.scene
def vertex(x,y,z,u,v):
    verts.append((x,-z,y))
    uv.append((u,v))
    return len(verts)-1
def face(*f):
    faces.append(f)
    tags.append((joint,tile))
def band(t,x,z,rows,n=None,fold=0,arc=math.pi):
    global tile
    tile=t
    n=n or sides
    base=len(verts)
    for j,(y,w,d,*offset) in enumerate(rows):
        for i in range(n+1):
            a=(2*i/n-1)*arc
            ripple=fold*sin(j*2.8+a*2)*sin(math.pi*j/(len(rows)-1))
            k=vertex(x+sin(a)*(w+ripple*.56),y+ripple,z+cos(a)*(d+ripple)+(offset or [0])[0],i/n,j/(len(rows)-1))
            if i and j:face(k-n-2,k-n-1,k,k-1)
    if arc==math.pi:
        face(*reversed(range(base,base+n)))
        face(*range(k-n,k))
def cuff(t,x,z,y,w,d,h):
    band(t,x,z,[(y-h/2,w,d),(y+h/2,w,d)])
def sleeve(t,x,z,y,h,w,d):
    rows=[]
    steps=14 if near else 4 if mid else 1
    for j in range(steps+1):
        f=j/steps
        q=(.74+.26*sin(math.pi*f)**.48 if not far else .96)+(.07*sin(2.56*j) if near else 0)
        rows.append((y+h*f,w*q,d*q,.013*sin(f*3)))
    band(t,x,z,rows,fold=.018 if near and R>=2 else .004)
def number(z,y,sign):
    global tile
    for i in range(3):
        tile=16+i
        a=(i-1)*.049
        f=[vertex(sign*(a+u*.043),y+v*.082,z,u+.5,v+.5) for u,v in [(-.5,-.5),(.5,-.5),(.5,.5),(-.5,.5)]]
        face(*f)
def hardware():
    global joint,tile
    start=len(verts)
    for line in (job/f'rig{R}.obj').read_text().splitlines():
        k,*v=line.split()
        if k=='o':
            name,joint=v[0].split('_',1)
            tile=int(name.split('m')[1])
        if k=='v':
            x,z,y=map(float,v)
            vertex(x,y,-z,.5+x*2.1,.5+y*.53)
        if k=='f':
            ids=[start+int(a.split('/')[0])-1 for a in v]
            for i in ids:
                x,z,y=verts[i]
                if tile==15:uv[i]=(.5+(x+.136)*12,.5+(y-.337)*12)
                else:uv[i]=(.5+1.24*x+.16*z,.5+.44*y-.13*z)
                assert all(0<=value<=1 for value in uv[i]),(joint,uv[i])
            face(*ids)

def suit():
    global joint
    joint='hips'
    band(0,0,0,[(-.172,.164,.112),(-.06,.204,.145),(.038,.17,.13)] if not far else [(-.15,.18,.125),(.04,.19,.13)])
    if not far:cuff(3,0,0,0,.208,.161,.079)
    joint='chest'
    if far:band(0,0,0,[(0,.18,.13),(.48,.254,.156)])
    else:
        rows=[(-.02,.17,.125),(.09,.176,.129),(.26,.209,.154),(.427,.242,.149),(.504,.185,.122)]
        if near:rows[1:2]=[(.036,.18,.14),(.058,.203,.15),(.086,.174,.134),(.109,.19,.147),(.134,.183,.128),(.163,.195,.145)]
        band(0,0,0,rows,fold=.011 if R>=2 else 0)
        cuff(3,0,0,.508,.159,.141,.082)
        cuff(4,0,0,.544,.161,.144,.025)
        number(.164,.306,1)
        number(-.308 if near else -.29,.356,-1)
        if R>=5:
            for x in [-.207,.207]:
                band(0,x,0,[(.346,.072,.1),(.449,.097,.121),(.495,.062,.082)],8)
    if near:hardware()
    else:
        joint='chest'
        cuff(4,0,-.194,.299,.193,.091,.413)
    joint='head'
    size={-2:1.29,-1:.89}.get(R,1)
    rows=[(.542,.105,.112),(.603,.141,.148),(.746,.153,.163),(.816,.132,.14),(.861,.079,.081),(.875,.037,.036)]
    band(2,0,.008,[(y,w*size,d*size) for y,w,d in (rows if near else rows[::2] if mid else [rows[0],rows[3],rows[5]])],20 if near else 8 if mid else 5)
    if not far:
        for t,k in [(3,.012),(5,0)]:
            band(t,0,.029 if t==5 else .02,[(.623-k,.138*size,.15*size),(.724,.155*size,.17*size),(.785+k,.15*size,.153*size)],14 if near else 6,arc=1.19+k*6)
    if far and R>=5:
        band(5,0,.041,[(.625,.151,.173),(.773,.154,.167)],4,arc=1.15)
    if near and R>=3:
        for y in [.572,.594]:cuff(3,0,.018,y,.142,.15,.012)
    for s,side in [(1,'L'),(-1,'R')]:
        x=s*.276
        joint='arm'+side
        sleeve(0,x,0,.078,.413,.092,.102)
        if far and s>0 and R>=5:
            # Paint the upper sleeve in the existing distant silhouette.
            for i in range(len(tags)-sides-2,len(tags)):tags[i]=(joint,8)
        if not far:
            cuff(8 if s>0 else 1,x,.007,.367,.101,.106,.091)
            cuff(3,x,0,.124,.087,.098,.044)
        joint='fore'+side
        sleeve(1,x,.016,-.127,.291,.082,.091)
        if near:
            cuff(3,x,.026,-.082,.08,.09,.051)
            if s>0:
                for i in range(2):cuff(7,x,.032,-.013+.035*i,.086,.095,.032)
        joint='hand'+side
        band(3,x,.047,[(-.206,.047,.052),(-.158,.066,.067),(-.086,.053,.052)] if not far else [(-.226,.047,.049),(-.099,.062,.055)],8 if near else 5 if mid else 3)
        x=s*.112
        joint='leg'+side
        sleeve(0,x,0,-.507,.426,.108,.121)
        joint='shin'+side
        sleeve(0,x,0,-.842,.412,.093,.11)
        if not far:
            cuff(3,x,.008,-.464,.106,.12,.088)
            band(12,x,.077,[(-.535,.066,.036),(-.466,.094,.071),(-.392,.072,.049)],8 if near else 5)
        joint='foot'+side
        rows=[(-.924,.099,.18,.063),(-.859,.101,.177,.059),(-.803,.092,.132,.036),(-.726,.084,.113)]
        band(3,x,0,rows if not far else [rows[0],rows[2]])
        if near:
            cuff(13,x,.063,-.913,.103,.183,.044)
            cuff(4,x,.01,-.751,.09,.118,.029)
            if R>=4:
                for j in range(4):cuff(13,x,-.065+j*.081,-.933,.085,.018,.014)
    joint='stick'
    cuff(4,.279,.144,-.57,.018,.018,.721)
    joint='stump'
    band(1,.276,.014,[(.006,.019,.024),(.083,.077,.083),(.142,.08,.087)])
    if not far:cuff(7,.276,.017,.038,.051,.058,.029)
    joint='roll'
    cuff(12,.218,-.224,.279,.089,.089,.502)
    if not far:
        for y in [.132,.421]:cuff(3,.218,-.224,y,.094,.094,.037)
    for s,side in [(1,'L'),(-1,'R')]:
        joint='rolled'+side
        cuff(2,s*.276,.018,-.049,.096,.113,.107)
    joint='sock'
    cuff(7,.112,0,-.845,.064,.094,.143)

def pack(level):
    global near,mid,far,sides,verts,uv,faces,tags
    near,mid,far=level==0,level==1,level==2
    sides=[12,6,4][level]
    verts,uv,faces,tags=[],[],[],[]
    suit()
    mesh=b.data.meshes.new('worker')
    mesh.from_pydata(verts,[],faces)
    mesh.update()
    coords=mesh.uv_layers.new()
    for f,(key,t) in zip(mesh.polygons,tags):
        f.use_smooth=len(f.vertices)<=4 and t in (0,1,2,3,5,7,8,12)
        for i in f.loop_indices:
            u,v=uv[mesh.loops[i].vertex_index]
            if t>=16:
                j=[6,1,2][t-16]
                u=(j%4+u)/4
                v=1-(j//4+1-v)*84/256
                t0=14
            else:t0=t
            coords.data[i].uv=((t0%4+.025+.95*u)/4,(3-t0//4+.025+.95*v)/4)
    groups={}
    for tri in mesh.loop_triangles:
        name,t=tags[tri.polygon_index]
        data=groups.setdefault(name,[])
        for i in tri.loops:
            j=mesh.loops[i].vertex_index
            x,z,y=verts[j]
            nx,nz,ny=mesh.corner_normals[i].vector
            data.append((x,y,-z,nx,ny,-nz,*uv[j],t))
    layout={}
    rows=[]
    indices=[]
    for name,data in groups.items():
        first=len(indices)
        lookup={}
        for row in data:
            if row not in lookup:
                lookup[row]=len(rows)
                rows.append(row)
            indices.append(lookup[row])
        layout[name]=[first,len(indices)-first]
    print('CUT',R,level,len(indices)//3,len(rows),flush=True)
    if R>=5:
        with (out/f'shift{level}.bin').open('wb') as f:
            head=json.dumps([len(rows),layout]).encode()
            head+=b' '*(-len(head)%4)
            f.write(len(head).to_bytes(4,'little')+head)
            np.asarray(rows,'<f4').tofile(f)
            np.asarray(indices,'<u2').tofile(f)
    return mesh

mat=b.data.materials.new('Shift')
mat.use_nodes=True
nodes=mat.node_tree.nodes
link=mat.node_tree.links.new
shader=nodes.get('Principled BSDF')
def tex(key):
    node=nodes.new('ShaderNodeTexImage')
    node.image=b.data.images.load(str(out/(key+'.webp')))
    if key!='suit':node.image.colorspace_settings.name='Non-Color'
    return node.outputs[0]
link(tex('suit'),shader.inputs['Base Color'])
normal=nodes.new('ShaderNodeNormalMap')
link(tex('relief'),normal.inputs[1])
link(normal.outputs[0],shader.inputs['Normal'])
split=nodes.new('ShaderNodeSeparateColor')
link(tex('orm'),split.inputs[0])
link(split.outputs[1],shader.inputs['Roughness'])
link(split.outputs[2],shader.inputs['Metallic'])
scene.world=b.data.worlds.new('Breach')
scene.world.use_nodes=True
scene.world.node_tree.nodes.get('Background').inputs[0].default_value=(.027,.022,.019,1)
scene.render.engine='CYCLES'
scene.cycles.samples=4
scene.cycles.max_bounces=1
scene.cycles.use_denoising=True
scene.render.resolution_percentage=100
scene.render.image_settings.file_format='JPEG'
scene.render.image_settings.quality=94
b.ops.object.camera_add()
cam=scene.camera=b.context.object
cam.rotation_euler=(math.pi/2,0,0)
cam.data.angle=math.radians(76)
b.ops.object.light_add(type='AREA',location=(-1.9,-2.2,2.6))
lamp=b.context.object
lamp.rotation_euler=(-lamp.location).to_track_quat('-Z','Y').to_euler()
b.ops.object.light_add(type='AREA',location=(1,1,1.4))
edge=b.context.object
edge.rotation_euler=(-edge.location).to_track_quat('-Z','Y').to_euler()
edge.data.energy=46
for arg in sys.argv[sys.argv.index('--')+1:]:
    R=int(arg)
    if R>=5:
        pack(2)
        pack(1)
    mesh=pack(0)
    if '--skip' in sys.argv or __import__('os').getenv('PACK_ONLY'):continue
    import bmesh
    bm=bmesh.new()
    bm.from_mesh(mesh)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm,geom=[f for f,(key,t) in zip(bm.faces,tags) if key in ('stick','roll','stump','sock','rolledL','rolledR')],context='FACES')
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat)
    for i,(x,angle) in enumerate([(-.5,.36),(.5,3.8)]):
        obj=b.data.objects.new('worker',mesh)
        scene.collection.objects.link(obj)
        obj.location.x=x
        obj.rotation_euler.z=angle
    for sun in [False,True]:
        lamp.data.color=(1,.89,.75) if sun else (1,.49,.17)
        lamp.data.size=.13 if sun else 2.1
        lamp.data.energy=485 if sun else 335
        # Crop to the centre of a 1280 wide shot.
        for d in ([38,19,4,2] if R>=4 else [4,2]):
            cam.location=(0,-d,0)
            scene.render.resolution_x=scene.render.resolution_y=1280 if d>4 else 640
            scene.render.use_border=scene.render.use_crop_to_border=True
            half=1.13/(1.56*d)
            scene.render.border_min_x=scene.render.border_min_y=.5-half
            scene.render.border_max_x=scene.render.border_max_y=.5+half
            scene.render.filepath=str(job/'rounds'/f"{R}-{'sun' if sun else 'tube'}-{d}.jpg")
            b.ops.render.render(write_still=True)
    b.data.meshes.remove(mesh)
