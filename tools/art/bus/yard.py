"""Teague. Local +Z nose. Stage -2,-1,1 studies, 2..5 detailing, 0 mid and -3 far."""
import sys,subprocess,os
from pathlib import Path
from math import sin,cos,tau
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'weigh'))
import forms
from forms import plate,pin,brace,poly,add,tube,mark
from draw import oval,cut,ring
job=Path('.devshots/opening-0101/build/p8-rack/bus')
(job/'rounds').mkdir(exist_ok=True,parents=True)

def face(R):
    far=R==-3
    close=R>=2
    def smile(x):return -1.25+(.0 if R==-2 else -.027 if R==-1 else .046)*x*x
    def seam(x):
        for a,b in zip(edges,edges[1:]):
            if a<=x<=b:return smile(a)+(smile(b)-smile(a))*(x-a)/(b-a)
    # Heat-punched banks. Plate tangent changes at each scarf.
    edges=[-5.5,-3.75,-1.69,1.69,3.75,5.5]
    for s in [-1,1]:
        mark('upper' if s>0 else 'lower')
        for a,b in zip(edges,edges[1:]):
            m=(a+b)/2
            h=1.69 if s>0 else 1.03
            shape=[(a,smile(a)+s*.057),(b,smile(b)+s*.057),
                   (b,smile(b)+s*h),(a,smile(a)+s*h)]
            holes=[]
            if close:
                for i in range(-20,21):
                    x=i*.26
                    if a<x<b:holes.append(oval(x,seam(x)+s*.285,.088,.102,8))
            # Local tangent in depth using a shear in the packer.
            if holes:cut(0 if s>0 else 6,shape,holes,7.77,.5)
            else:poly(0 if s>0 else 6,shape,7.77,.5)
            brace(0 if s>0 else 1,shape[2],shape[3],7.96,.266,.59,.03 if close else 0)
            if not far:
                brace(1,shape[2],shape[3],8.19,.093,.22)
                if R>=3:
                    for x in (a+.128,b-.128):
                        pin(5,x,smile(x)+s*(h-.31),8.068,.079,.149,6)
                    if s>0:
                        for x in [m-.46,m,m+.46]:
                            plate(2 if a>2 else 0,x,smile(x)+1.56,8.04,.26,.58,.37,.027,.084)
    if not far:
        for i in range(-20,21):
            mark(f'stitch{i+20:02}')
            x=i*.26
            y=seam(x)
            metal=6 if i<-13 else 1 if i>10 else 5 if i%4 else 0
            if close:
                tube(metal,.055,(x,y-.28,7.43),(x,y-.28,8.09),(x+.025,y-.205,8.201),
                     (x-.025,y+.205,8.201),(x,y+.28,8.09),(x,y+.28,7.43),n=6)
                pin(1 if i>6 else 0,x,y+.094*sin(i*7),8.201,.078,.16,6,'z')
                if R>=4:
                    for j in [-1,1]:
                        pin(metal,x,y+.094*sin(i*7)+j*.059,8.201,.085,.022,6,'z')
            else:brace(metal,(x-.041,y-.33),(x+.041,y+.33),8.08,.117,.21)
    mark('keel')
    for s,r in [(-1,1.31),(1,.91)]:
        x=s*3.54
        y=2.1 if s<0 else 1.98
        z=5.97
        brace(0,(s*2.15,-.1),(x,y),4.77,1,2.04,.03 if close else 0)
        mark('port' if s<0 else 'starboard')
        pin(6 if s<0 else 0,x,y,z-.46,r,1.55,12 if not close else 24)
        ring(5,x,y,z+.37,r,r*.79,.35,10 if far else 24,.032 if close else 0)
        if not far:
            for d in [-1,1]:
                h=r*.88
                tube(1,.044,(x+d*r*.38,y-h,z+.37),(x+d*r*.38,y-h*.86,z+.69),
                     (x+d*r*.38,y+h*.86,z+.69),(x+d*r*.38,y+h,z+.37))
            if R>=3:
                ring(1,x,y,z+.72,r*.86,r*.79,.092)
                for j in range(10):
                    t=j*tau/10
                    pin(3,x+r*.9*sin(t),y+r*.9*cos(t),z+.573,.059,.12,6)
        mark('portBulb' if s<0 else 'starboardBulb')
        pin(8,x,y,z+.446,r*.805,.117,12 if not close else 24)
        mark('keel')

def build(R):
    forms.parts.clear()
    face(R)
    if R in (-3,0,5):finish(R)
    path=job/(str(R)+'.obj')
    proc=subprocess.run(['sculta','eval','--scene','-o',str(path),'-'],input='\n'.join(forms.parts),capture_output=True,text=True)
    if proc.returncode:raise ValueError(proc.stderr[:600])
    lines=[]
    for line in path.read_text().splitlines():
        if line.startswith('o '):key=line.split('_')[-1]
        if line.startswith('v ') and (key in ('upper','lower') or key.startswith('stitch')):
            x,y,z=map(float,line.split()[1:])
            # Bend together so holes, stitches and flanges stay registered.
            line=f'v {min(5.5,max(-5.5,x))} {y+.049*x*x:.6f} {z}'
        lines.append(line)
    path.write_text('\n'.join(lines)+'\n')
    print(R,sum(len(l.split())-3 for l in lines if l.startswith('f ')),flush=True)


def body(R):
    far=R==-3
    close=R>=2
    b=.033 if close else 0
    mark('keel')
    plate(0,0,-.03,-.52,7.3,4.89,13.12,b,1.29)
    plate(6,0,-.43,4.86,8,3.42,3.66,b,.86)
    plate(1,0,-.26,-6.12,7.56,4.14,2.14,b,.94)
    for s in [-1,1]:
        brace(1,(s*1.43,-.41),(s*3.31,-1.55),6.33,.74,2.34,b)
        if not far:
            plate(6,s*3.44,.28,.81,1.21,3.63,6.56,b,.53)
            for i in range(4):
                plate([0,1,6,2][(i+s)%4],s*3.42,-1.61,3.8-2.52*i,1.64,1.13,2.43,b,.34)
        mark('tankL' if s<0 else 'tankR')
        x=s*3.69
        pin(3,x,1,-2.01,1.22,7.94,16 if close else 8)
        if not far:
            for i in range(5):
                z=-5.76+i*1.87
                ring(0 if i!=2 else 6,x,1,z,1.33,1.17,.23,16 if close else 8,b)
                if close:
                    plate(1,x+s*1.29,1,z,.135,.56,.36,.026)
                    for h in [-.15,.15]:pin(0,x+1.39*s,1+h,z,.068,.19,6,'x')
            if close:
                for i in range(10):
                    for d in [1,-1]:
                        tube(1,.033,*[(x+s*1.253*cos(t*.42),1+1.253*sin(t*.42),-5.36+i*.745+d*t*.128)
                                       for t in range(-3,4)],n=4)
        mark('skirtL' if s<0 else 'skirtR')
        if far:plate(3,s*4,-1.28,-.73,.97,1.49,10.6)
        else:
            for i in range(8):
                z=4.05-i*1.34
                add(3,f'extrude2d({oval(0,0,.77,.88,12)},-.28,.28,holes={[oval(0,0,.43,.49,12)]},plane="yz") | move({s*4.43},{-z},{-1.21+.11*sin(i)})')
                if close:
                    plate(0,s*4.4,-.52,z,.82,.27,.38,.024)
                    pin(1,s*4.81,-.51,z,.097,.13,6,'x')
        mark('keel')
        pin(3,s*2.72,-.48,-6.94,.99,1.8,12)
        if not far:
            for z,r,m in [(-6.42,1.2,0),(-7.16,1.12,6),(-7.86,1,3),(-7.93,.72,1)]:
                ring(m,s*2.72,-.48,z,r,r-.17,.23,16)
            for i in range(4):
                plate(3,s*2.64,1.06+i*.161,-7.27,1.38,.078,.14)
    mark('cab')
    plate(2,0,2.55,2.43,4.67,1.14,4.86,b,.42)
    plate(0,0,5.16,2.38,5.38,.42,5.71,b,.19)
    plate(3,0,4.07,.23,4.26,2.24,.28,b)
    for s in [-1,1]:
        brace(0,(2.04*s,2.86),(2.32*s,5.07),4.58,.24,.46,b)
        if not far:
            plate(0,2.14*s,4.03,.62,.22,2.17,1.32,b)
            plate(1,s*2.13,3.15,2.48,.33,.29,4.76,b)
            for j in range(3):plate(6,s*1.37,2.51+j*.15,4.92,1.19,.061,.164)
    plate(1,0,3.08,4.87,4.86,.21,.67,b)
    mark('door')
    plate(6,-2.33,2.49,2.51,.19,1.53,2.43,b)
    if not far:
        for z in [1.33,3.68]:
            plate(6,-2.32,4.07,z,.19,2.15,.13,b)
            pin(5,-2.47,2.69,z,.096,1.05,8,'z')
        plate(5,-2.49,2.8,3.28,.139,.12,.43)
    mark('cab')
    if not far:
        # A partition behind the seat. Strung beads, old photographs and the radio.
        plate(6,0,3.89,1.89,3.99,1.94,.11)
        plate(3,.54,3.48,3.34,1.55,1.03,1,b,.18)
        for j in range(6):
            x=-1.77+j*.161
            pin(5,x,4.02,3.64,.027,1.99,5,'z')
            if close:
                for i in range(8):
                    pin([6,5,1,3][(i+j)%4],x,3.33+i*.211+.031*sin(j),3.64,.069,.123,5,'z')
        plate(0,-1.19,3.41,4.37,.67,.5,.43,b,.075)
        tube(3,.021,(-1.45,3.6,4.32),(-1.69,4.29,4.25))
        if close:
            for x in [-1.37,-1.2,-1.03]:pin(1,x,3.39,4.61,.066,.092,8)
            for i in range(3):
                x=-.81+i*.51
                plate(8,x,4.51,1.991,.434,.59,.042)
                plate(3,x,4.54,2.024,.384,.48,.026)
                pin(5,x,4.59,2.066,.098,.037,8)
                plate(0,x,4.36,2.066,.26,.136,.048,0,.051)
            ring(1,1.59,4.38,3.26,.46,.407,.19)
            for i in range(3):
                t=i*tau/3
                brace(0,(1.59,4.38),(1.59+.32*cos(t),4.38+.32*sin(t)),3.28,.155,.11)
            pin(5,1.59,4.38,3.39,.096,.16)
            tube(3,.016,(.22,5.01,4.52),(.22,4.74,4.52))
            for y,w in [(4.61,.107),(4.49,.135),(4.37,.174)]:
                poly(2,[(.22-w,y),(.22+w,y),(.22,y+.21)],4.54,.042)
        # A rolled sleeve and one heavy forearm over the sill.
        tube(7,.239,(1.19,3.76,3.52),(1.59,3.48,4.35),(1.53,3.37,4.7),n=9)
        tube(5,.165,(1.53,3.37,4.67),(1.35,3.36,5.08),(.59,3.32,5.18),n=9)
        plate(5,.46,3.32,5.21,.42,.227,.30,b,.077)
        if close:
            for i in range(4):
                tube(5,.039,(.31+i*.079,3.32,5.26),(.31+i*.079,3.23,5.39),(.31+i*.079,3.13,5.41))
            pin(3,.74,3.33,5.17,.176,.14,9,'x')
    mark('arm')
    brace(1,(-1.68,5.11),(-3.02,5.87),2.51,.24,.39,b)
    pin(0,-3.02,5.87,2.51,.311,.58)
    mark('search')
    pin(2,-3.02,5.87,3.19,.61,1.29,12)
    if not far:ring(0,-3.02,5.87,3.8,.68,.52,.4,16)
    mark('light')
    pin(8,-3.02,5.87,3.942,.51,.19,12)
    if far:return
    mark('keel')
    # Mended ladder beside the fuel bag
    for z in [2.64,3.48]:
        tube(1,.063,(3.74,-1.93,z),(4.48,-1.84,z),(4.48,2.26,z),(2.1,2.91,z))
    for i in range(8):
        if i==4:tube(5,.041,(4.48,.57,2.63),(4.56,.39,3.04),(4.48,.57,3.48))
        else:pin(1,4.48,-1.43+i*.5,3.06,.069,.94,6)
    mark('drum')
    pin(0,0,.36,-7.42,.72,3.31,12,'x')
    for s in [-1,1]:pin(6,s*1.49,.36,-7.42,.981,.243,12,'x')
    if close:
        for i in range(12):
            add(1,f'extrude2d({oval(0,0,.818,.818,14)},-.068,.068,holes={[oval(0,0,.716,.716,14)]},plane="yz") | move({-1.22+i*.218},7.42,.36)')
    mark('hook')
    tube(5,.144,(0,.14,-8.12),(0,-1.22,-8.31),(.26,-1.63,-8.29),(.76,-1.62,-8.28),(.91,-1.15,-8.26),n=8)
    mark('keel')
    plate(1,0,1.8,-7.32,5.29,.13,.48)
    for i in range(6):
        x=-2.15+i*.84
        pin(2 if i%3 else 6,x,1.96,-7.37,.28,.31,8,'z')
        pin(0,x,1.84,-7.42,.356,.088,8,'z')

def markings():
    glyphs={
        'R':'0014243322242000','I':'1014','G':'2404030000202212','H':'0004 0222 2024',
        'T':'0424 1410','O':'0004242000','F':'000424 0222','W':'0400112024',
        'A':'001420 0121','Y':'041224 1210','C':'24040020','M':'0004122420','P':'0004242202',
        'N':'00042024','D':'00041423211000','K':'0004 240220','S':'240402222000',
    }
    glyphs['R']='0004242202 1220'
    glyphs['G']='240400202212'
    def stencil(word,m,start,scale,roof):
        for i,c in enumerate(word):
            for path in glyphs.get(c,'').split():
                pts=[]
                for j in range(0,len(path),2):
                    u=start+(3.51*i+int(path[j]))*scale
                    v=scale*int(path[j+1])
                    pts.append((u,5.38,3.21-v) if roof else (u,.55+v,6.741 if m==8 else 6.719))
                for a,b in zip(pts,pts[1:]):
                    tube(m,.259*scale,a,b,n=4)
    stencil('RIGHT OF WAY',8,-2.47,.121,True)
    stencil('DOCKS',1,-1.32,.172,False)
    stencil('COMPANY',8,-1.63,.14,False)

def finish(R):
    body(R)
    if R!=5:return
    mark('cab')
    markings()
    mark('keel')
    for s in [-1,1]:
        for i in range(10):
            pin(1,s*(1.75+i*.19),-.19,6.77,.047,.18,6)
        for z in [-4.81,-3.33,-1.6]:
            plate(1,s*1.39,2.49,z,1.94,.23,1.11,.026,.1)
            for i in range(6):
                plate(3,s*1.39,2.62,z-.41+i*.163,1.65,.077,.097,.021)
        for i in range(9):
            t=i*tau/9
            pin(5,s*2.72+.87*sin(t),-.48+.87*cos(t),-8.066,.074,.147,6)
        tube(6,.099,(s*1.96,2.34,-6.84),(s*1.96,2.86,-6.63),(s*1.96,2.88,.33))
        for z in [-5.57,-3,-1.08]:
            plate(0,1.96*s,2.66,z,.37,.75,.15,.031)
        # Vary straps along the repaired shoulder
        for j in range(4):
            z=3.77-j*2.44
            for h in [.16,.37]:
                pin(1,4.061*s,h,z,.077,.21,6,'x')
    for i in range(10):
        x=-4.76+i*1.058
        mark('lower')
        plate(1,x,-2.23+.046*x*x,8.122,.64,.205,.29,.023,.056)
        for d in [-1,1]:pin(0,x+d*.221,-2.209+.046*x*x,8.268,.051,.091,6)
    # Heavy wave of anchor chain over the drum
    mark('drum')
    for i in range(9):
        x=-1.16+i*.27
        cut(1,oval(x,.41,.225,.153,12),[oval(x,.41,.144,.079,12)],-8.29+.05*(i%2),.097)
if __name__=='__main__':
    for arg in sys.argv[1:]:build(int(arg))
