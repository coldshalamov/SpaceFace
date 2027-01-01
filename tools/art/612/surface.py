"""Bake a metre of rolled sheet. R cavity, G roughness, B exposed substrate."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
import numpy as np
out=Path('assets/opening/612')
out.mkdir(parents=True,exist_ok=True)
rng=np.random.default_rng(612)
N=1024
def field(size):
    return np.asarray(Image.fromarray(rng.random((size,size),dtype=np.float32)).resize((N,N),Image.Resampling.BICUBIC))
def data(x):
    return np.uint8(np.clip(x,0,1)*255)
def save(name,*channels):
    Image.fromarray(np.stack([data(q) for q in channels],axis=2)).resize((512,512),Image.Resampling.LANCZOS).save(out/(name+'.webp'),lossless=True)
stain=.48*field(7)+.25*field(28)+.19*field(93)+.08*field(469)
lines=Image.new('L',(N,N))
brush=ImageDraw.Draw(lines)
for i in range(63):
    x,y=rng.integers(84,940,2)
    for j in range(rng.integers(2,11)):
        v=y+rng.normal()*4
        brush.line((x,v,x+rng.normal()*64,v+rng.normal()*5),int(rng.integers(40,252)),int(rng.integers(1,4)))
cuts=np.asarray(lines.filter(ImageFilter.GaussianBlur(.65)))/255
chip=np.clip((stain+.085*field(222)-.717)*14+cuts,0,1)
pit=np.clip((.343-stain)*9,0,1)
relief=.23*field(86)+.093*field(318)+.055*field(834)-.62*chip-.53*pit
dy,dx=np.gradient(relief)
save('hammer',.5-dx,.5+dy,np.sqrt(np.maximum(0,1-4*(dx*dx+dy*dy)))*.5+.5)
save('mill',.77+.29*stain-.45*pit,.47+.34*stain+.18*pit-.43*chip,chip)
save('oxide',.84+.18*stain-.24*pit,.75+.29*stain-.46*pit,.72+.326*stain-.55*pit)
