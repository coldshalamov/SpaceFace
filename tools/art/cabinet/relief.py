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

# Mill scale, rubbed, yellow, oiled hose, basalt, brass, red lead, enamel
for i,base in enumerate([(74,72,69),(123,123,119),(219,141,26),(24,22,20),
                         (52,49,44),(202,145,60),(171,53,18),(166,158,133)]):
    fine = noise(w,h)
    grain = noise(380,220)
    cloud = noise(12,7)*.55 + noise(45,24)*.28 + grain*.15 + fine*.1
    run = noise(230,6)
    brush = noise(8,640)
    paint = i in (2,6,7)
    steel = i not in (3,4)
    # Water getting under paint at the roll. Exposed land on the rim.
    rim = sat((cloud + grain*.17 + fine*.05 - .72)*13)
    pit = sat((-cloud-.62)*2 + grain*.45 + run*.22)
    oxide = sat(pit*.83 + rim*.16 + grain*.1) if steel else 0
    rub = rim if paint else x*0
    height = .14*grain + .06*fine + .32*cloud
    if i == 4:
        height += 17*np.abs(noise(18,11)+.25*noise(42,23)) + 2*grain
    if steel:
        marks = Image.new('L',(w,h))
        pen = ImageDraw.Draw(marks)
        for _ in range(360):
            a,b = rng.integers([w,h])
            pen.line((a,b,a+rng.integers(8,240),b+rng.integers(-11,12)),int(rng.integers(30,230)),int(rng.integers(1,4)))
        scar = np.asarray(marks)/255
        rub = sat(rub+scar)
        height += brush*.09 - scar*1.45 - oxide*.68 - rim*paint*1.6
    ao = .97 - .26*pit
    # Pressed lap and rivet cups. The streak starts under each head.
    if i == 7:
        a = (x+128)%256-128
        b = np.minimum(y,h-y)-78
        r = np.hypot(a,b)+grain
        ring = sat((25-r)*.5)-sat((19-r)*.5)
        stud = sat((16-r)*.3)
        height += 7*stud - 3*ring - 4*sat(1-abs(b+37)/6)
        ao -= .44*ring
        oxide = sat(oxide+sat(1-abs(a+run*3)/19)*sat((y-83)/18)*sat(1-y/710+cloud*.28))
        rub = sat(rub+stud*.55)
    rgb = np.array(base)[None,None,:]*(1+.071*cloud+.049*fine)[:,:,None]
    rough = [.49,.245,.81,.28,.89,.31,.77,.68][i] + cloud*(.52 if i==3 else .11) + fine*.04
    metal = sat(.86-oxide*.65) if steel else x*0
    if steel:
        if paint: metal *= rim
        rgb += (np.array([99,49,24])-rgb)*oxide[:,:,None]*.85
        rgb += (np.array([103,101,97])-rgb)*rub[:,:,None]*.77
        metal = sat(metal+rub)
        rough += .37*oxide-.51*rub
    dy,dx = np.gradient(height)
    n = np.stack([-dx,dy,np.ones_like(x)],2)
    n = n/np.linalg.norm(n,axis=2,keepdims=True)
    for dst,data in zip(maps,[rgb*ao[:,:,None]**.45,127.5*(1+n),255*np.stack([ao,np.clip(rough,.18,.95),metal],2)]):
        tile = Image.fromarray(np.clip(data,0,255).astype('uint8')).resize((1024,512),Image.Resampling.LANCZOS)
        dst.paste(tile,(i%2*1024,i//2*512))
for name,im in zip(['mill','relief','orm'],maps):
    im.save(out/(name+'.webp'),quality=94,method=2,lossless=name!='mill')


# Tangent X/Y and roughness modulation. One repeat is 25 cm.
import math
d=rng.normal(0,.067,(256,256))
for _ in range(95):
    a,b=rng.integers(256,size=2)
    length=rng.integers(7,98)
    for j in range(length):
        d[(a+j//8)%256,(b+j)%256]-=.24*math.sin(math.pi*j/length)
dy,dx=np.gradient(d)
detail=np.stack([.5-dx,.5+dy,.5+d],2)
Image.fromarray((sat(detail)*255).astype('uint8')).save(out/'scale.webp',lossless=True)

