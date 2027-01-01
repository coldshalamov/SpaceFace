"""python tools/art/weigh/cast.py -2 -1 1    then 2, 3, 4, and finally 0 5."""
from pathlib import Path
import os, subprocess, sys
import draw,forms

job=Path('.devshots/opening-0101/build/p8-rack/scale')
(job/'rounds').mkdir(parents=True,exist_ok=True)
blender=os.environ.get('BLENDER',r'C:\Program Files\Blender Foundation\Blender 5.1\blender.exe')
for stage in sys.argv[1:]:
    for key in ['beam','load','clock','pan','office','bar']:
        if not hasattr(draw,key):continue
        forms.parts.clear()
        getattr(draw,key)(int(stage))
        if stage in ('0','5'):draw.finish(key,int(stage))
        obj=job/(key+stage+'.obj')
        res=subprocess.run(['sculta','eval','--scene','-o',str(obj),'-'],
                           input='\n'.join(forms.parts),text=True,capture_output=True)
        print(obj.stem,res.returncode,flush=True)
        if res.returncode:raise ValueError(res.stderr[:650]+res.stdout[-300:])
if not os.environ.get('CAST_ONLY'):
    subprocess.run([blender,'-b','-t','2','--factory-startup','--python-exit-code','1',
                    '-P',str(Path(__file__).with_name('press.py')),'--',*sys.argv[1:]],check=True)
