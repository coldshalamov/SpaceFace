"""Render check.mjs output through the same camera and materials. Invoke via Blender -P lineup.py --"""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent))
from tailor import np, b, job, mat, scene, cam, lamp
scene.render.resolution_x=1100
scene.render.resolution_y=256
scene.cycles.samples=3
cam.location=(0,-7.0,0)
for name in ['front','middle','rear']:
    with (job/(name+'.bin')).open('rb') as f:
        count,n=map(int,np.fromfile(f,'<u4',2))
        ix=np.fromfile(f,'<u4',count)
        pos=np.fromfile(f,'<f4',n*3).reshape(-1,3)
        normals=np.fromfile(f,'<f4',n*3).reshape(-1,3)
        uv=np.fromfile(f,'<f4',n*2).reshape(-1,2)
    mesh=b.data.meshes.new(name)
    mesh.from_pydata([(x,-z,y) for x,y,z in pos],[],ix.reshape(-1,3).tolist())
    mesh.update()
    for face in mesh.polygons:face.use_smooth=True
    mesh.normals_split_custom_set_from_vertices([(x,-z,y) for x,y,z in normals])
    mesh.uv_layers.new().data.foreach_set('uv',uv[ix].flatten())
    mesh.materials.append(mat)
    obj=b.data.objects.new(name,mesh)
    scene.collection.objects.link(obj)
    lamp.location=(-2,-6,4)
    lamp.data.energy=1800
    lamp.data.size=2 if name=='middle' else .4
    lamp.data.color=(1,.5,.17) if name=='middle' else (1,.89,.75)
    scene.render.filepath=str(job/'rounds'/(name+'.jpg'))
    b.ops.render.render(write_still=True)
    b.data.meshes.remove(mesh)
