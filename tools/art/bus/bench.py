"""Blender --python tools/art/bus/bench.py -- -2 -1 1 2 3 4 5 0 -3"""
from pathlib import Path
import sys,json,os
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'weigh'))
import press as p
from press import b,cam,lamps,scene,Vector,np
job=Path('.devshots/opening-0101/build/p8-rack/bus').resolve()
out=Path('assets/opening/bus')
scene.cycles.samples=3
scene.cycles.use_denoising=False
scene.render.resolution_x=448
scene.render.resolution_y=252
scene.cycles.max_bounces=1
for lamp,s,power in zip(lamps,[(-6,-12,9),(6,-8,2)],[4500,1540]):
    lamp.location=s
    lamp.rotation_euler=(Vector((0,-4,0))-lamp.location).to_track_quat('-Z','Y').to_euler()
    lamp.data.size=9
    lamp.data.energy=power
for R in sys.argv[sys.argv.index('--')+1:]:
    path=job/(R+'.obj')
    if R in ['5','0','-3'] and os.getenv('SHIP'):
        level={'5':'near','0':'mid','-3':'far'}[R]
        p.chunks={}
        p.read(path,True)
        data={}
        with (out/(level+'.bin')).open('wb') as stream:
            for name,rows in p.chunks.items():
                data[name]=[stream.tell()//32,len(rows)]
                np.asarray(rows,dtype='<f4').tofile(stream)
        (out/(level+'.json')).write_text(json.dumps(data,indent=2)+'\n')
        if R!='5':continue
    obj=p.read(path,False)
    if os.getenv('SHIP'):scene.cycles.use_denoising=True
    for d in ([200,60,10,18,19] if R=='5' else [200,60,10]):
        if d>20:
            scene.render.resolution_x=1280
            scene.render.resolution_y=720
            scene.render.use_border=True
            scene.render.use_crop_to_border=True
            scene.render.border_min_x=.4
            scene.render.border_max_x=.6
            scene.render.border_min_y=.4
            scene.render.border_max_y=.6
        else:
            scene.render.use_border=False
            scene.render.resolution_x=448
            scene.render.resolution_y=252
        if d==19:
            lamps[0].location=(3,14,6)
            lamps[0].rotation_euler=(Vector((0,6,0))-lamps[0].location).to_track_quat('-Z','Y').to_euler()
        if d==18:cam.location=Vector((14,-14,9))
        elif d==19:cam.location=Vector((-10,18,5))
        else:cam.location=Vector((0,-7.96-d,.68))
        cam.rotation_euler=(Vector((0,0,.68))-cam.location).to_track_quat('-Z','Y').to_euler()
        scene.render.filepath=str(job/'rounds'/f'{R}_{d}.jpg')
        b.ops.render.render(write_still=True)
    b.data.meshes.remove(obj.data)
