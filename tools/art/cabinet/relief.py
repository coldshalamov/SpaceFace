"""Bake eight castings from double resolution relief. Python with Pillow, numpy."""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

out = Path('assets/opening/cabinet')
rng = np.random.default_rng(613)
w,h = 2048,1024
maps = [Image.new('RGB',(w,h)) for _ in range(3)]
y,x = np.mgrid[0:h,0:w].astype('f')
u,v = x/w, y/h
edge = np.minimum.reduce([u*2,v,1-v,(1-u)*2])
def noise(a,b):
    return np.asarray(Image.fromarray(rng.standard_normal((b,a)).astype('f')).resize((w,h),Image.Resampling.BICUBIC))
def sat(t):
    return np.clip(t,0,1)

# Mill scale, rubbed, yellow, rubber, basalt, linen, red lead, enamel
for i,base in enumerate([(99,93,85),(172,167,153),(211,141,40),(44,39,36),
                         (52,49,44),(210,187,146),(148,56,30),(139,138,113)]):
    fine = noise(w,h)
    grain = noise(380,220)
    cloud = noise(12,7)*.55 + noise(45,24)*.28 + grain*.15 + fine*.1
    run = noise(230,6)
    brush = noise(8,640)
    paint = i in (2,6,7)
    steel = i not in (3,4,5)
    # Water getting under paint at the roll. Exposed land on the rim.
    rim = sat((.034-edge)*68 + cloud + grain*.55)
    pit = sat((-cloud-.62)*2 + grain*.45 + run*.22)
    oxide = sat(pit + rim*.42 + run*.15) if steel else 0
    rub = sat((.022-edge)*94 + brush*.26 + grain*.23) if steel else 0
    height = .14*grain + .06*fine + .32*cloud
    if i == 4:
        height += 17*np.abs(noise(18,11)+.25*noise(42,23)) + 2*grain
    if i == 5:
        height += 3*noise(22,3) + .3*np.sin(x*.7)*np.sin(y*.7)
    if steel:
        marks = Image.new('L',(w,h))
        pen = ImageDraw.Draw(marks)
        for _ in range(360):
            a,b = rng.integers([w,h])
            pen.line((a,b,a+rng.integers(8,240),b+rng.integers(-11,12)),int(rng.integers(30,230)),int(rng.integers(1,4)))
        scar = np.asarray(marks)/255
        rub = sat(rub+scar)
        height += brush*.09 - scar*1.45 - oxide*.68 - rim*paint*1.6
    ao = .97 - .32*sat((.042-edge)*36) - .16*pit
    # Pressed lap and rivet cups. The streak starts under each head.
    if i in (0,6,7):
        a = (x+128)%256-128
        b = np.minimum(y,h-y)-78
        r = np.hypot(a,b)+grain
        ring = sat((25-r)*.5)-sat((19-r)*.5)
        stud = sat((16-r)*.3)
        height += 7*stud - 3*ring - 4*sat(1-abs(b+37)/6)
        ao -= .44*ring
        oxide = sat(oxide+sat(1-abs(a+run*3)/19)*sat((y-83)/18)*sat(1-y/710+cloud*.28))
        rub = sat(rub+stud*.55)
    rgb = np.array(base)[None,None,:]*(1+.17*cloud+.035*fine[:,:,None].reshape(h,w)+.036*run)[:,:,None]
    rough = (.36 if i==1 else .62 if steel else .84) + cloud*.13 + fine*.055
    metal = sat(.86-oxide*.65) if steel else x*0
    if steel:
        if paint: metal *= rim
        rgb += (np.array([99,49,24])-rgb)*oxide[:,:,None]*.85
        rgb += (np.array([195,186,169])-rgb)*rub[:,:,None]*.77
        metal = sat(metal+rub)
        rough += .23*oxide-.34*rub
    dy,dx = np.gradient(height)
    n = np.stack([-dx,dy,np.ones_like(x)],2)
    n = n/np.linalg.norm(n,axis=2,keepdims=True)
    for dst,data in zip(maps,[rgb*ao[:,:,None]**.45,127.5*(1+n),255*np.stack([ao,rough,metal],2)]):
        tile = Image.fromarray(np.clip(data,0,255).astype('uint8')).resize((1024,512),Image.Resampling.LANCZOS)
        dst.paste(tile,(i%2*1024,i//2*512))
for name,im in zip(['mill','relief','orm'],maps):
    im.save(out/(name+'.webp'),quality=94,method=5,lossless=name!='mill')

