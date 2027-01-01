"""Bake a metre of patched cloth, fittings and detachable stencils."""
import numpy as np
from PIL import Image,ImageDraw
from pathlib import Path
out=Path('assets/opening/people')
rng=np.random.default_rng(612)
n=256
rgb=np.zeros((1024,1024,3))
orm=rgb.copy()
normal=rgb.copy()
y,x=np.indices((n,n))/n
def noise(a,b):
    return np.asarray(Image.fromarray(rng.standard_normal((a,b)).astype('f')).resize((n,n),Image.Resampling.BICUBIC))

# 0 grey, 1 ochre, 2 chalk, 3 graphite rubber, 4 rim, 5 visor, 6 brass,
# 7 tape, 8-11 patches, 12 canvas, 13 tread, 14 number field, 15 gauge.
colors=['918a7c','b68b51','d6cdb5','342f2d','827769','342921','be904d','d8be85',
        'b33820','d16b21','9b2938','eaaa2c','766557','3d3530','484038','dfcfa4']
for i,color in enumerate(colors):
    c=np.array(list(bytes.fromhex(color)))
    cell=np.s_[i//4*n:i//4*n+n,i%4*n:i%4*n+n]
    wool=i in (0,1,2,8,9,10,11,12)
    metal=i in (4,6)
    grit=noise(256,256)
    blot=noise(6,6)*.52+noise(22,23)*.25+noise(59,68)*.14
    seam=np.minimum(abs(np.sin((x*3+y*4)*np.pi)),abs(np.sin((x*3-y*4)*np.pi)))
    quilt=np.exp(-seam**2*55) if wool else 0
    height=.017*grit+.16*blot
    if wool:
        height+=.064*np.sin(381*x)*np.sin(381*y)-quilt*.64
    if i==13:height+=.7*np.sin(49*y-7*abs(x-.5))
    scars=Image.new('L',(n,n))
    draw=ImageDraw.Draw(scars)
    for _ in range(52 if i==5 else 126):
        a,b=rng.integers(0,n,2)
        draw.line((a,b,a+rng.integers(-19,19),b+rng.integers(-5,6)),int(rng.integers(60,210)))
    wear=np.asarray(scars)/255
    height-=wear*.46
    base=(.93+.24*blot+.055*grit-.26*quilt)[...,None]*c
    if i==5:
        base*=.47
        base+=np.exp(-((y-.29-.13*(x-.5)**2)/.067)**2)[...,None]*[105,78,47]
    if not wool:base+=wear[...,None]*112
    if i>=14:
        art=Image.fromarray(base.clip(0,255).astype('uint8'))
        d=ImageDraw.Draw(art)
        if i==14:
            paths=['abcdef','bc','abdeg','abcdg','bcfg','acdfg','acdefg','abc','abcdefg','abcdfg']
            for j,code in enumerate(paths):
                a,b=64*(j%4)+12,84*(j//4)+9
                for ch,(u,v,r,s) in zip('abcdefg',[(0,0,38,0),(38,0,38,32),(38,32,38,64),(38,64,0,64),(0,64,0,32),(0,32,0,0),(0,32,38,32)]):
                    if ch in code:d.line((a+u,b+v,a+r,b+s),fill=(248,222,166),width=9)
        else:
            for a in np.linspace(-2.3,2.3,22):
                d.line([(128+r*np.sin(a),128-r*np.cos(a)) for r in (74,103)],fill=(42,26,12),width=5)
            d.line((128,128,192,77),fill=(124,24,11),width=12)
        base=np.asarray(art)*(.97+.07*grit[...,None])
    rgb[cell]=base
    dy,dx=np.gradient(height)
    v=np.stack((-dx*5,dy*5,np.ones_like(dx)),2)
    normal[cell]=127.5+127.5*v/np.linalg.norm(v,axis=2,keepdims=True)
    orm[cell]=np.stack([233-60*quilt+14*blot,(43 if i==5 else 128 if metal else 209)+24*blot-35*wear,
                       np.full_like(x,218 if metal else 109 if i==5 else 3)],2)
for name,a in [('suit',rgb),('relief',normal),('orm',orm)]:
    im=Image.fromarray(a.clip(0,255).astype('uint8'))
    if name!='suit':im=im.resize((192,192),Image.Resampling.LANCZOS)
    im.save(out/(name+'.webp'),lossless=name!='suit',quality=92)
