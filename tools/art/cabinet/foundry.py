"""Run from repo root with python tools/art/cabinet/foundry.py cell 4."""
from pathlib import Path
import subprocess, sys, tempfile, os, math
job = Path('.devshots/opening-0101/build/p8-rack/rounds')
job.mkdir(parents=True,exist_ok=True)
out = Path('assets/opening/cabinet')
blender = os.environ.get('BLENDER',r'C:\Program Files\Blender Foundation\Blender 5.1\blender.exe')
family, stage = sys.argv[1:3]
R = int(stage)
parts = []
def add(m,cmd):
    parts.append(f'p{len(parts)}m{m} = {cmd}')
def bevel(b):
    return f' | bevel(all,{b})' if b else ''
def plate(m,x,y,z,w,h,d,b=0,c=0):
    if c:
        a,l=w/2,h/2
        poly(m,[(x+i,y+j) for i,j in [(-a+c,-l),(a-c,-l),(a,-l+c),(a,l-c),
             (a-c,l),(-a+c,l),(-a,l-c),(-a,-l+c)]],z,d,b)
    else:
        add(m,f'box({w},{d},{h}){bevel(b)} | move({x},{-z},{y})')
def poly(m,p,z,d,b=0):
    add(m,f'extrude2d({p},{-z-d/2},{-z+d/2},plane="xz"){bevel(b)}')
def pin(m,x,y,z,r,d,n=8,axis='y'):
    add(m,f'cyl({r},{d},segs={n},axis={axis}) | move({x},{-z},{y})')
def tube(m,r,*p,n=6):
    add(m,f'tube({[(x,-z,y) for x,y,z in p]},r={r},segs={n})')
def brace(m,a,b,z,w,d,lip=0):
    x,y=a
    dx,dy=b[0]-x,b[1]-y
    l=math.hypot(dx,dy)
    u,v=-dy*w/(2*l),dx*w/(2*l)
    poly(m,[(x+u,y+v),(x-u,y-v),(x+dx-u,y+dy-v),(x+dx+u,y+dy+v)],z,d,lip)

def cast(name,compare=False):
    path=tmp/(name+'.obj')
    cmd=['sculta','eval','--scene','-o',str(path)]
    if compare:
        cmd+=['--render',str(tmp/(name+'.png')),'--view','iso','--size','384']
    run=subprocess.run(cmd+['-'],input='\n'.join(parts),text=True,capture_output=True)
    if run.returncode:
        raise ValueError(run.stderr[:1200]+run.stdout[-300:])
    parts.clear()

def cell(v=0,far=False,design=1):
    b=0 if far else .035
    # Basalt reveal, gallery cantilevers and recessed frame
    for s in [-1,1]:
        poly(4,[(s*x,y) for x,y in [(2.75,-.3),(6.3,-.3),(6.3,6.7),(3.59,6.7),(2.75,4.8)]],-.41,1.18)
        plate(0,s*2.99,2.65,.4,.48,4.92,.81,b)
        poly(0,[(s*x,y) for x,y in [(4.98,0),(5.52,0),(5.78,4.7),(5.98,6.1),(5.06,5.9)]],.64,.91,b)
        tube(0,.14,(s*5.45,-1.6,.6),(s*5.45,-.22,3.96),n=4)
        if design!=0:
            poly(6 if design==1 else 0,[(s*x,y) for x,y in [(2.65,4.84),(3.37,3.58),(3.68,5.83),(1.36,5.83)]],.93,.41,b)
    poly(4,[(-4,4.85),(4,4.85),(4,6.7),(2.6,6.7),(2.1,6.44),(.72,6.63),(-1,6.23),(-3.21,6.61),(-4,6.7)],-.32,1)
    plate(4,0,6.29,-.48,12.6,.82,.42)
    if not far:
        for i,a in enumerate([-6.25,-5.73,-3.81,-1.72,-.98,1.42,2.2,4.81]):
            w=min(6.27-a,1.58+.72*math.cos(i*3.5))
            poly(4,[(a,6.69),(a+w*.22,5.67),(a+w*.78,5.1+.27*(i%3)),(a+w,6.29)],.14+.32*math.sin(i+v),.58)
    plate(0,0,.08,.16,6,.84,.94,b)
    plate(7,0,5.18,.54,10.4,.76,.87,b)
    if far:plate(0,0,-.23,2.06,12.6,.34,4.19)
    else:
        for z in [.13,1.52,3.12,4.05]:plate(0,0,-.21,z,12.6,.29,.16,.02)
        for i in range(17):plate(0,0,-.064,.23+i*.23,12.6,.032,.035)
    plate(6,0,-.13,4.16,12.6,.32,.16,b)
    plate(7,4.12,2.25,.45,1.9,4.48,.44,b,.16)
    plate(3,4.1,2.6,.72,1.33,.48,.12)
    plate(0,-4.1,2.43,.43,1.84,4.86,.59,b)
    for i in [-2,-1,0,1,2]:
        plate(1,i*.98,2.65,.58,.095,4.4,.12,b*.45)
    for y in ([1.13] if far else [.54,1.13]):
        pin(1,0,y,4.08,.067,12.6,4 if far else 10,'x')
    for i in [-2,-1,0,1,2]:
        plate(0,i*2.52,.52,4.08,.11,1.31,.12,b*.4)
    pin(6,0,5.73,1.42,.19,12.6,5 if far else 12,'x')
    if design==2:
        for i in range(6): plate(2,-5+i*2,5.9,1.18,.24,1.28,1.52)
    # Washing draped over a line. Different lengths and folds by shift.
    x=[-1.65,1.42,-.82][v]
    y=[2.16,1.46,3.71][v]
    tube(3,.03,(-5.45,3.96,1.2),(x,y,1.83),(5.45,4.17,1.2),n=4)
    for j in range(v+1):
        a=x+j*.73
        top=y+j*.73*(4.17-y)/(5.45-x)
        poly([5,6,7][(j+v)%3],[(a-.35,top+.04),(a+.34,top+.09),(a+.26,top-1.09+j*.23),(a-.31,top-1.24+j*.2)],1.83-j*.08,.05)
    if far:return
    for a in [-5.45,5.45]:
        tube(0,.043,(a,3.68,1),(a,3.96,1.36),(a,4.26,1))
    tube(1,.014,(-3.85,1.22,2),(-3.86,.99,2))
    for drop in [.92,.71]:pin(1,-3.86,drop,2,.026,.061,6,'z')
    for j in range(5):
        a=x-.32+j*.135
        tube(5,.029,(a,y,1.85),(a+.071*math.sin(j),y-.59,1.97),(a-.018,y-1.21+j*.029,1.88),n=4)
    plate(0,4.1,2.73,.78,1.27,.26,.14,.018)
    for a in [3.56,4.64]:pin(1,a,2.74,.88,.053,.097,6)
    plate(0,0,.105,.58,6.34,.23,.28,.025)
    for i in range(46):
        plate(1,i*.273-6.14,-.035,2.07,.074,.07,3.89)
    for s in [-1,1]:
        for y in [.41 if s<0 else 4.94]:
            plate(1,0,y,.79,6.41,.18,.23,.025)
        for y in [.36,2.82,4.63]:
            plate(0,s*5.43,y,1.14,.85,.47,.15,.03,.1)
            for j in [-1,1]:pin(1,s*5.43+j*.24,y,1.25,.071,.13,6)
    for y in [1,3.83]:
        plate(2 if y==1 else 0,4.78,y,.77,.74,.32,.13,.02)
        pin(1,5.01,y,.85,.105,.58,8,'z')
        for j in [-1,1]:pin(1,4.54,y+j*.083,.86,.046,.07,6)
    plate(1,4.1,2.34,.85,1.41,.088,.42,.02)
    tube(1,.055,(3.51,1.29,.65),(3.51,1.4,.89),(3.51,1.99,.89),(3.51,2.1,.65))
    for i in range(9):plate(1,-4.1,3.96-i*.18,.79,1.54,.086,.18,.015)
    pin(1,0,5.31,1.36,.085,12.6,8,'x')
    for a in [-5.45,-3.85,2.99,5.45]:
        pin(0,a,5.73,1.42,.252,.32,10,'x')
    tube(6,.114,(-3.85,5.73,1.46),(-3.85,5.7,1.8),(-3.85,5.42,2),(-3.85,1.27,2))
    pin(1,-3.85,1.29,2,.16,.18,10,'z')
    pin(7,-3.85,.26,2,.32,.52,14,'z')
    pin(3,-3.85,.52,2,.293,.01,14,'z')
    pin(1,-3.85,.51,2,.332,.017,14,'z')


with tempfile.TemporaryDirectory() as d:
    tmp=Path(d)
    build=globals()[family]
    if R==0:
        from PIL import Image
        sheet=Image.new('RGB',(1152,384))
        for i in range(3):
            build(design=i)
            cast('idea'+str(i),True)
            sheet.paste(Image.open(tmp/f'idea{i}.png'),(384*i,0))
        sheet.save(job/(family+'0.jpg'))
    else:
        build()
        cast(family)
        if R>=4 and family=='cell':
            for v in range(3):
                for far in [False,True]:
                    if not v and not far:continue
                    cell(v,far)
                    cast('cell'+('Far' if far else '')+str(v))
        subprocess.run([blender,'-b','-t','3','--factory-startup','--python-exit-code','1',
            '-P',str(Path(__file__).with_name('proof.py')),'--',str(tmp),family,stage],check=True)

