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
joint='whole'
def mark(key):
    global joint
    joint=key
def add(m,cmd):
    parts.append(f'p{len(parts)}m{m}_{joint} = {cmd}')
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
    mark('whole')

def shards():
    # Hairline gaps open up in the window as the retaining frame tears free.
    perimeter=[(-2.75,-2.15),(-.7,-2.15),(.27,-2.15),(2.75,-2.15),(2.75,1.14),
               (2.75,2.15),(.62,2.15),(-1.16,2.15),(-2.75,2.15),(-2.75,.73)]
    for i,(a,b) in enumerate(zip(perimeter,perimeter[1:]+perimeter[:1])):
        p=[(-.23,2.51),(a[0],a[1]+2.65),(b[0],b[1]+2.65)]
        poly(1,p,.25+.04*math.sin(i),.027)
    cast('shards')

def curl(x,y,z,width):
    path=[(0,0),(.02,.18),(.11,.34),(.26,.415),(.41,.39),(.52,.274),
          (.45,.239),(.36,.317),(.26,.33),(.161,.269),(.09,.147),(.08,0)]
    points=[(-z-d,y+h) for d,h in path]
    add(1,f'extrude2d({points},{x-width/2},{x+width/2},plane="yz") | bevel(all,.008)')

def cell(v=0,far=False,design=1):
    b=0 if far else .035
    # Basalt reveal, gallery cantilevers and recessed frame
    for s in [-1,1]:
        mark('west' if s<0 else 'east')
        poly(4,[(s*x,y) for x,y in [(2.75,-.3),(6.3,-.3),(6.3,6.7),(3.59,6.7),(2.75,4.8)]],-.41,1.18)
        mark('frame')
        plate(0,s*2.99,2.65,.4,.48,4.92,.81,b)
        poly(0,[(s*x,y) for x,y in [(4.98,0),(5.52,0),(5.78,4.7),(5.98,6.1),(5.06,5.9)]],.64,.91,b)
        tube(0,.14,(s*5.45,-1.6,.6),(s*5.45,-.22,3.96),n=4)
        if design!=0:
            poly(0 if design==1 else 6,[(s*x,y) for x,y in [(2.65,4.84),(3.37,3.58),(3.68,5.83),(1.36,5.83)]],.93,.41,b)
    mark('east')
    poly(4,[(-4,4.85),(4,4.85),(4,6.7),(2.6,6.7),(2.1,6.44),(.72,6.63),(-1,6.23),(-3.21,6.61),(-4,6.7)],-.32,1)
    mark('west')
    plate(4,0,6.29,-.48,12.6,.82,.42)
    if not far:
        for i,a in enumerate([-6.25,-5.73,-3.81,-1.72,-.98,1.42,2.2,4.81]):
            w=min(6.27-a,1.58+.72*math.cos(i*3.5))
            poly(4,[(a,6.69),(a+w*.22,5.67),(a+w*.78,5.1+.27*(i%3)),(a+w,6.29)],.14+.32*math.sin(i+v),.58)
    mark('frame')
    plate(0,0,.08,.16,6,.84,.94,b)
    plate(0,0,5.18,.54,10.4,.76,.87,b)
    mark('grating')
    if far:plate(0,0,-.23,2.06,12.6,.34,4.19)
    else:
        for z in [.13,1.52,3.12,4.05]:plate(0,0,-.21,z,12.6,.29,.16,.02)
        for i in range(17):plate(0,0,-.064,.23+i*.23,12.6,.032,.035)
    plate([6,0,2][v],0,-.13,4.16,12.6,.32,.16,b)
    mark('door')
    plate([0,6,1][v],4.12,2.25,.45,1.9,4.48,.44,b,.16)
    plate(3,4.1,2.6,.72,1.33,.48,.12)
    mark('frame')
    plate([0,1,6][v],-4.1,2.43,.43,1.84,4.86,.59,b)
    for i in [-2,-1,0,1,2]:
        plate(1,i*.98,2.65,.58,.095,4.4,.12,b*.45)
    mark('rail')
    for y in ([1.13] if far else [.54,1.13]):
        pin(1,0,y,4.08,.067,12.6,4 if far else 10,'x')
    for i in [-2,-1,0,1,2]:
        plate(0,i*2.52,.52,4.08,.11,1.31,.12,b*.4)
    mark('pipe')
    pin(6,0,5.73,1.42,.19,12.6,5 if far else 12,'x')
    if design==2:
        for i in range(6): plate(2,-5+i*2,5.9,1.18,.24,1.28,1.52)
    mark('frame')
    # Washing draped over a line. Different lengths and folds by shift.
    x=[-1.65,1.42,-.82][v]
    y=[2.16,1.46,3.71][v]
    tube(3,.03,(-5.45,3.96,1.2),(x,y,1.83),(5.45,4.17,1.2),n=4)
    for j in range(v+1):
        a=x+j*.73
        top=y+j*.73*(4.17-y)/(5.45-x)
        poly([5,6,7][(j+v)%3],[(a-.35,top+.04),(a+.34,top+.09),(a+.26,top-1.09+j*.23),(a-.31,top-1.24+j*.2)],1.83-j*.08,.05)
    if far:return
    # Deep return channels fold back into the portal, with one corner peeled open.
    mark('frame')
    for s in [-1,1]:
        a=s*2.99
        plate(1,a,2.65,.862,.61,4.84,.123,.024)
        plate(0,a+s*.216,2.65,.96,.138,4.67,.219,.021)
        for h in [.62,2.4,4.72]:pin(1,a,h,.96,.079,.112,6)
    plate(1,0,5.49,.99,10.11,.146,.23,.031)
    plate(1,0,4.92,.99,9.87,.102,.254,.022)
    for h in [4.93,5.53]:
        poly(1,[(-5.13,h+.09),(-5.77,h+.09),(-5.61,h),(-5.89,h-.127),
                (-5.53,h-.049),(-5.68,h-.24),(-5.35,h-.088),(-5.05,h-.064)],1.09,.083)
    curl(-5.18,5.43,1.08,.31)
    # Folded shutter edge. Leave both the inspection slot and the hinge exposed.
    mark('door')
    for a in [3.28,4.95]:
        plate(1,a,2.25,.69,.119,4.23,.149,.022)
        plate(0,a,2.25,.212,.152,4.26,.138,.021)
    for h in [.21,4.27]:
        plate(1,4.12,h,.69,1.7,.126,.14,.021)
    poly(1,[(4.51,4.31),(4.57,4.72),(4.69,4.52),(4.75,4.82),
            (4.82,4.57),(4.96,4.66),(4.91,4.24)],.695,.108)
    curl(4.3,4.28,.74,.29)
    # Only two digits survive the grinder.
    plate(3,4.09,3.52,.714,1.26,.733,.113,.017,.086)
    for a in [3.61,4.57]:pin(5,a,3.53,.79,.041,.061,6)
    marks=[(4.04,3.5,.065,.47),(4.28,3.5,.073,.47)]
    if v==1:marks.append((3.94,3.74,.26,.058))
    else:marks.extend([(3.82,3.61,.061,.22),(3.94,3.51,.28,.055)])
    marks.append((4.19,3.74,.24,.058) if v==2 else (4.28,3.27,.194,.053))
    for a,h,w,l in marks:plate(8,a,h,.783,w,l,.027)
    for j in range(4):
        brace(1,(4.39,3.63-j*.047),(4.54,3.7-j*.047),.786,.018,.018)
    mark('frame')
    for a in [-5.45,5.45]:
        tube(0,.043,(a,3.68,1),(a,3.96,1.36),(a,4.26,1))
    tube(1,.014,(-3.85,1.22,2),(-3.86,.99,2))
    for drop in [.92,.71]:pin(1,-3.86,drop,2,.026,.061,6,'z')
    for j in range(5):
        a=x-.32+j*.135
        tube(5,.029,(a,y,1.85),(a+.071*math.sin(j),y-.59,1.97),(a-.018,y-1.21+j*.029,1.88),n=4)
    mark('door')
    plate(0,4.1,2.73,.78,1.27,.26,.14,.018)
    for a in [3.56,4.64]:pin(1,a,2.74,.88,.053,.097,6)
    mark('grating')
    plate(0,0,.105,.58,6.34,.23,.28,.025)
    for i in range(46):
        plate(1,i*.273-6.14,-.035,2.07,.074,.07,3.89)
    mark('frame')
    for s in [-1,1]:
        for y in [.41 if s<0 else 4.94]:
            plate(1,0,y,.79,6.41,.18,.23,.025)
        for y in [.36,2.82,4.63]:
            plate(0,s*5.43,y,1.14,.85,.47,.15,.03,.1)
            for j in [-1,1]:pin(1,s*5.43+j*.24,y,1.25,.071,.13,6)
    mark('door')
    for y in [1,3.83]:
        plate(5 if y==1 else 0,4.78,y,.77,.74,.32,.13,.02)
        pin(5,5.01,y,.85,.105,.58,8,'z')
        for j in [-1,1]:pin(1,4.54,y+j*.083,.86,.046,.07,6)
    plate(1,4.1,2.34,.85,1.41,.088,.42,.02)
    tube(1,.055,(3.51,1.29,.65),(3.51,1.4,.89),(3.51,1.99,.89),(3.51,2.1,.65))
    mark('frame')
    for i in range(9):plate(1,-4.1,3.96-i*.18,.79,1.54,.086,.18,.015)
    mark('pipe')
    pin(1,0,5.31,1.36,.085,12.6,8,'x')
    for a in [-5.45,-3.85,2.99,5.45]:
        pin(0,a,5.73,1.42,.252,.32,10,'x')
    tube(6,.114,(-3.85,5.73,1.46),(-3.85,5.7,1.8),(-3.85,5.42,2),(-3.85,1.27,2))
    pin(1,-3.85,1.29,2,.16,.18,10,'z')
    mark('grating')
    pin(7,-3.85,.26,2,.32,.52,14,'z')
    pin(3,-3.85,.52,2,.293,.01,14,'z')
    pin(1,-3.85,.51,2,.332,.017,14,'z')


def split(name):
    if R:cast(name)

def rack(design=1):
    # Shoe on the lower flange. Rail and lamp repeat independently at the ends.
    plate(0,0,5.19,0,8,.72,.23,.024)
    for y,w in [(5.58,1.02),(4.82,.89)]:
        plate(1,0,y,0,8,.16,w,.032)
    for x in [-3.71,-1.82,1.82,3.71]:
        plate(6,x,5.2,0,.126,.63,.81,.02)
    plate(0,0,5.88,-.69,8,.12,.69,.025)
    for j in range(3):
        pin([3,6,3][j],0,6,-.91+.21*j,.083,8,7,'x')
    pin(6,0,5.92,.37,.148,8,9,'x')
    split('rail')
    for s in [-1,1]:
        plate(0,0,5.03,s*.57,2.61,.75,.23,.028,.21)
        for a in [-.79,.79]:
            pin(3,a,5.14,s*.36,.278,.31,10)
            pin(1,a,5.14,s*.72,.206,.12,10)
            pin(2,a,5.14,s*.81,.118,.09,6)
    plate(6,0,4.57,0,2.52,.29,1.37,.044,.12)
    for s in [-1,1]:
        plate(0,0,4.94,s*.704,.92,.36,.068,.016,.074)
        for j in range(6):
            plate(3,j*.121-.31,4.94,s*.735,.073,.23,.021)
        pin(1,s,4.54,0,.154,1.57,10)
        pin(2,s,4.54,0,.099,1.65,6)
    split('rack')
    for s in [-1,1]:
        knee=[1.21,1.92,2.36][design]
        poly(2,[(s*x,y) for x,y in [(.61,4.52),(.76,4.83),(1.22,4.73),(knee+.23,3.22),
             (knee+.21,2.81),(1.43,.79),(1.11,.49),(.66,.49),(.69,.75),(1.04,.96),
             (knee-.27,3.02)]],0,.4,.045)
        for z in [-.235,.235]:
            brace(0,(s*.98,4.46),(s*knee,3.07),z,.18,.09,.016)
        for x,y in [(1,4.54),(knee,3.01)]:
            pin(0,s*x,y,0,.32,.64,16)
            pin(5,s*x,y,0,.241,.74,16)
            pin(3,s*x,y,0,.17,.765,16)
            add(1 if s>0 else 5,f'cyl(.128,.836,segs=6,axis=y) | bevel(all,.009) | move({s*x},0,{y})')
            for j in [-1,1]:
                plate(3,s*x,y,j*.418,.144,.026,.009)
                pin(5,s*x+.087,y+.17,j*.379,.032,.041,6)
        for z in [.225]:
            brace(6,(s*1.68,3.38),(s*1.43,3.75),z,.305,.063,.012)
            for a,h in [(1.63,3.46),(1.47,3.71)]:
                pin(1,s*a,h,z*1.3,.049,.139,6)
        brace(1,(s*(knee-.16),2.86),(s*1.23,1.19),.21,.106,.102,.019)
        brace(3,(s*(knee-.16),2.86),(s*1.49,1.94),.23,.224,.168,.027)
        plate(1,s*.989,.628,0,.51,.19,.51,.028,.071)
        split('jawL' if s<0 else 'jawR')
    tube(3,.088,(.33,4.58,-.31),(.42,4.13,-.46),(.62,3.86,-.87),(1.05,3.58,-1.28),(1.24,3.3,-1.49),(1.28,2.99,-1.59),(1.21,2.6,-1.57),(1,2.16,-1.47),
         (.71,1.72,-1.24),(.38,1.39,-.93),(.23,1.19,-.68),(.17,.97,-.49),(.17,.65,-.49),n=8)
    for y in [.89,1.01]:
        pin(2,.17,y,-.49,.114,.053,10,'z')
    pin(1,.17,.8,-.49,.137,.28,8,'z')
    pin(1,.33,4.392,-.31,.16,.16,10,'z')
    pin(3,.33,4.29,-.31,.118,.1,8,'z')
    split('hose')
    plate(7,4,4.69,0,3.94,.095,.69,.018)
    for s in [-1,1]:
        plate(0,4+s*1.8,4.48,0,.22,.48,.68,.03)
    for x in [2.46,3.21,4,4.79,5.54]:
        tube(1,.032,(x,4.7,-.29),(x,4.31,-.24),(x,4.24,0),(x,4.31,.24),(x,4.7,.29),n=5)
    for z in [-.22,.22]:
        pin(1,4,4.31,z,.026,3.55,6,'x')
        plate(7,4,4.619,z*1.46,3.58,.16,.053,.012)
    if R:
        cast('cage')
        if R>=4:
            pin(7,4,4.5,0,.096,3.43,10,'x')
            cast('tube')

def crossing(design=2):
    spans=[(-21.3125,19.375),(0,23.25),(21.3125,19.375)]
    def length(x):
        mark('length'+str(0 if x<-11.625 else 2 if x>11.625 else 1))
    # Draw along X on the bench. Rotate -90 Y on site.
    for s in [-1,1]:
        z=s*.94
        for x,w in spans:
            length(x)
            for y in [-1.3,1.3]:
                plate(0,x,y,z,w,.38,.24,.042)
                for side in [-1,1]:plate(1,x,y+side*.18,z,w,.083,.44,.014)
        for j in range(16):
            x=j*3.875-31
            length(x+1.93)
            rise=1 if j%2 else -1
            if design==0:rise=1
            brace(7,(x,-rise*1.26),(x+3.875,rise*1.26),z,.239,.22,.028)
            if design==1:brace(0,(x,rise*1.26),(x+3.875,-rise*1.26),z,.16,.15)
            if design==2 and j%2==0:plate(6,x,0,z,.22,2.54,.26,.02)
        for index,x in enumerate([-24,0,24]):
            mark('strap'+str(index))
            plate(0,x,19.47,z,.42,36.5,.26,.04)
            for h in [3.26,8,19,30]:
                plate(6,x,h,z,.77,.69,.43,.025,.13)
                pin(1,x,h,z,.232,.54,10)
                pin(0,x,h,z,.127,.61,6)
            length(x)
            for y in [-1.3,1.3]:
                plate(0,x,y,z,2.28,.62,.39,.028,.19)
                for j in [-.91,-.66,.66,.91]:pin(1,x+j,y,z+s*.243,.093,.129,8)
            for a in [-1,1]:
                brace(6,(x+a*2.16,1.34),(x,3.25),z,.25,.207,.022)
            plate(6,x,1.48,z,1.12,1.24,.43,.04,.31)
            for a in [-.31,.31]:
                for h in [1.29,1.62]:pin(1,x+a,h,z+s*.253,.093,.125,6)
    for x,w in spans:
        length(x)
        plate(0,x,-1.12,0,w,.146,2.1,.028)
        for y in [-.48,.03]:pin(1,x,y,1.21,.057,w,6,'x')
    for i in range(25):
        x=(i-12)*2.56
        length(x)
        plate(7,x,-.56,1.21,.078,1.39,.09)
    mark('ladder')
    for x in [-2.2,-1.56]:pin(1,x,1,1.47,.061,5.1,6,'z')
    for i in range(16):pin(2,-1.88,-1.32+i*.305,1.47,.041,.73,6,'x')
    for y in [-1.14,1.24]:
        for x in [-2.2,-1.56]:plate(0,x,y,1.2,.12,.114,.62)
    for x in [-2.2,-1.56]:tube(1,.056,(x,3.47,1.47),(x,3.77,1.4),(x,3.82,1.16),(x,3.57,.94),(x,1.38,.94))
    split('crossing')
    plate(6,2.71,-.97,1.84,4.61,.46,2.82,.05,.21)
    plate(2,2.71,-.26,1.97,4.23,1.09,2.19,.046,.27)
    plate(3,2.71,.86,1.9,4.04,1.36,2.11,.047,.21)
    plate(7,2.71,1.59,1.99,4.51,.29,2.64,.041,.12)
    for x in [1.94,3.17]:brace(1,(x,.19),(x+.14,1.56),3.11,.101,.19,.015)
    for x in [1.08,4.4]:
        for y in [-.89,1.58]:pin(1,x,y,3.32,.087,.122,8)
    tube(3,.066,(.84,-.39,3.1),(.33,-.59,3.12),(-.13,-.47,2.77),(-.24,.33,2.11),(-.18,1.32,1))
    plate(0,1.83,-.21,3.09,1.13,.67,.14,.029,.094)
    plate(7,1.83,-.21,3.18,.96,.52,.066,.019)
    for x in [1,4.27]:
        tube(0,.14,(x,-1.62,.89),(x,-1.62,1.38),(x,-1.1,3.01),n=6)
        plate(0,x,.43,3.13,.17,2.1,.18,.028)
    for y in [.28,1.37]:plate(7,2.71,y,3.08,4.42,.145,.23,.022)
    for i in range(7):plate(0,3.47,-.16-i*.084,3.09,1.44,.041,.14)
    split('cabin')

def drawer(design=1):
    mark('box')
    for s in [-1,1]:
        plate(0,0,s*2.96,-.08,8.2,1.08,2.72,.067,.29)
        plate(0,3.66*s,0,0,.88,5.92,2.59,.063,.35)
        plate(6,0,s*2.54,1.31,6.91,.31,.29,.036,.127)
        for y in [-2.41,2.41]:
            poly(7,[(s*x,y+math.copysign(1,y)*h) for x,h in
                [(2.53,.82),(3.91,.82),(3.91,-.78),(3.34,-.78),(2.53,.24)]],1.43,.32,.046)
        plate(3,s*3.13,0,.86,.27,4.94,.17,.026)
        pin(1,s*3.19,0,1.14,.093,4.67,10,'z')
    mark('door')
    # Separate castings leave the light path open through the shutter.
    plate(7,0,1.52,.64,6.19,1.83,.67,.046,.19)
    plate(0,0,-.99,.64,6.19,2.76,.67,.046,.21)
    for s in [-1,1]:
        plate(0,s*2.51,.5,.73,1.32,.38,.52,.033)
        for y in [1.66,-1.17]:
            plate(6,s*3.53,y,1.32,.62,1.72,.23,.029,.18)
            pin(1,s*3.54,y,1.5,.168,1.31,10,'z')
        if design==0:
            for j in range(4):plate(7,s*(.41+j*.72),-1,1.1,.39,2.45,.23,.03,.15)
        elif design==1:
            brace(7,(s*.63,-2.29),(s*2.69,.29),1.13,.38,.36,.044)
        else:
            for j in range(4):plate(6,s*1.54,-.17-j*.59,1.12,2.97,.27,.27,.035,.095)
    plate(3,0,1.56,1.03,2.81,1.26,.18,.028,.21)
    plate(1,0,1.56,1.14,2.57,1.06,.082,.019,.127)
    for s in [-1,1]:
        plate(0,0,1.56+s*.551,1.184,2.58,.095,.164,.017)
        for y in [1.21,1.91]:
            pin(0,1.09*s,y,1.194,.066,.052,8)
            pin(1,1.09*s,y,1.23,.036,.038,6)
        for y in [-2.52,2.52]:
            for a in [3.5,3.73]:
                for h in [-.21,.21]:pin(1,s*a,y+h,1.646,.074,.144,6)
        plate(1,0,.5+s*.155,1.018,3.74,.086,.17,.018)
        plate(3,1.87*s,.5,1.035,.15,.42,.19,.023)
        for y in [-1.66,1.66]:
            for h in [-.54,.54]:
                pin(0,s*3.54,y+h,1.5,.215,.21,12,'z')
    plate(1,-1.76,-2.49,1.52,1.12,.26,.28,.041,.083)
    for j in range(8):
        brace(1,(-1.71,-2.36),(-2.19+j*.094,-2.16+.14*math.sin(j*.33)),.989,.021,.021)
    mark('door')
    for s in [-1,1]:
        brace(1,(s*.61,-2.15),(s*2.52,.22),1.32,.094,.061,.018)
        for j in [0,1,5]:
            pin(0,s*(.73+j*.329),-2+j*.411,1.36,.103,.116,6)
        plate(0,s*2.02,1.47,1.02,.91,.96,.14,.037,.193)
        if s<0:
            plate(6,-2.02,1.49,1.109,.83,.76,.084,.017,.12)
            for a in [-2.32,-1.72]:
                for y in [1.26,1.73]:pin(1,a,y,1.17,.054,.064,6)
            continue
        for j in range(5):
            plate(1,s*2.02,1.19+j*.136,1.11,.69,.058,.114,.012)
    mark('tray')
    mark('door')
    # First fives, then a pair of crowded tens. A bent wire pilot lives on the lip.
    for k in range(6):
        x=-1.23+k*.34+(.14 if k>=2 else 0)
        for j in range(4):
            brace(1,(x+j*.058,-.82),(x+j*.058+.022,-.59+.025*math.sin(j+k)),.984,.017,.021)
        brace(1,(x-.02,-.64),(x+.223,-.797),.992,.018,.025)
    tube(5,.023,(1.31,.41,1.09),(1.31,.29,1.19),(1.26,.18,1.26),(1.34,.098,1.26),(1.44,.16,1.26),(1.42,.25,1.26),(1.36,.276,1.26))
    tube(5,.022,(1.14,-.39,1.28),(1.33,-.21,1.23),(1.34,.097,1.26))
    tube(5,.022,(1.31,-.19,1.24),(1.48,-.41,1.28))
    tube(5,.021,(1.04,.14,1.28),(1.3,-.02,1.25),(1.54,.14,1.21))
    mark('tray')
    for j in range(3):
        strand=[]
        for i in range(25):
            a=i*.78+j*2*math.pi/3
            strand.append((-1.63+i*.006+.078*math.cos(a),-2.74-i*.054,1.91+i*.004+.078*math.sin(a)))
        tube(1,.023,*strand,n=5)
    mark('door')
    for i in range(14):
        x=-.73+i*.095
        y=-.18-.087*math.cos(i*.37)
        brace(1,(x,y),(x+.12+math.sin(i)*.085,y+.079),.982,.015,.016)
    mark('tray')
    for i in range(4):
        pin(1,-1.6,-4.22+i*.068,2.03,.222,.037,12,'z')
    pin(0,-1.6,-4.11,2.03,.211,.29,10,'z')
    mark('tray')
    plate(0,0,-2.23,.08,5.99,.23,2.24,.029)
    tube(5,.083,(-1.76,-2.33,.88),(-1.76,-2.33,1.56),(-1.68,-2.43,1.82),
         (-1.63,-2.77,1.91),(-1.49,-3.75,1.97),(-1.53,-4.66,2.09),
         (-1.68,-4.88,2.16),(-1.86,-4.79,2.14),(-1.87,-4.56,2.11),(-1.71,-4.13,2.03),n=9)

def adjacent():
    for s in [-1,1]:
        plate(0,0,s*2.97,-.08,8.2,1.06,2.72)
        plate(0,3.66*s,0,0,.88,5.92,2.59)
        plate(6,0,s*2.54,1.31,6.91,.31,.29)
        brace(7,(s*.63,-2.29),(s*2.69,.29),1.13,.38,.36)
        for y in [-1.66,1.66]:
            plate(6,s*3.53,y,1.32,.62,1.72,.23)
            pin(1,s*3.54,y,1.5,.17,1.31,5,'z')
    plate(0,0,0,.64,6.5,5,.67)
    plate(3,0,.5,.99,3.68,.23,.12)
    plate(1,0,1.56,1.14,2.57,1.06,.082)
    plate(5,2.03,1.47,1.075,.52,.287,.246)
    plate(9,2.03,1.47,1.21,.37,.108,.053)

def gate(design=2):
    for i in range(6):
        y=-22+(i+.5)*44/6
        mark('plate'+str(i))
        plate(0,13.75,y,-.19,27.5,44/6,1.17,.064)
        seam=[10,18,14][i%3]
        for a,b in [(1,seam),(seam,27.44)]:
            plate(6 if i==0 else 0,(a+b)/2,y,.58,b-a-.081,7.23,.68,.071,.36)
        for x in [1,24.41]:
            plate(0,x,y,1.53,2,44/6,3.91,.14)
            plate(1,x,y,3.53,1.66,44/6,.38,.068)
        if i in (1,4):
            plate(6,5.47,y,.96,5.41,2.26,.21,.061,.44)
            for a in [3.56,7.39]:
                for s in [-1,1]:pin(1,a,y+s*.71,1.124,.167,.23,6)
        plate(6,1.47,y,3.74,.47,6.37,.23,.045)
        for k in [-1,1]:pin(5,1.47,y+k*2.69,3.94,.16,.19,6)
    for k,y in enumerate([-16,0,16]):
        mark(['knee0','plate3','knee1'][k])
        for s in [-1,1]:
            if design==0:
                brace(6,(2,y),(25,y+s*5.01),1.74,1.16,2.18,.11)
            if design==1:
                plate(7,13.5,y+s*3.2,1.74,25,1.54,2.36,.18)
            if design==2:
                poly(0,[(2,y+s*.34),(24,y+s*.34),(24,y+s*5.29),(17,y+s*2.41),(6,y+s*1.72),(2,y+s*1.72)],1.95,2.43,.145)
            brace(6,(3,y+s*.53),(23,y+s*.53),3.22,.29,.3,.042)
            for x in [3,4,18.31,20.09,21.87]:
                pin(1,x,y+s*1.08,3.28,.236,.39,8)
        if y:
            direction=-1 if y>0 else 1
            brace(0,(3,y+direction*1.14),(23,y+direction*12.94),1.44,1.29,1.02,.097)
            brace(1,(4,y+direction*1.73),(22,y+direction*12.35),1.98,.32,.23,.05)
        plate(0,22.76,y,3.28,2.94,3.11,.48,.087,.52)
        pin(6,22.61,y,3.78,1.06,.64,12)
        pin(1,22.61,y,4.21,.62,.39,8)
        pin(0,26.1,y,2.86,2.57,9.82,16,'z')
        for s in [-1,1]:
            pin(1,26.1,y+s*3.22,2.86,2.92,2.69,16,'z')
            pin(6,26.1,y+s*5,2.86,2.14,1.24,16,'z')
            pin(3,26.1,y+s*1.79,2.86,2.79,.26,16,'z')

def torn():
    # Sheared stud with a tongue of bare web still on the collar.
    pin(1,0,0,0,.31,.39,9,'z')
    poly(1,[(-.5,-.14),(.5,-.14),(.48,.5),(.31,.21),(.14,.77),
            (.04,.39),(-.13,.53),(-.18,.25),(-.46,.87)],0,.16,.012)

def meter(design=1):
    plate(5,0,0,-.037,.52,.287,.25,.012,.048)
    for s in [-1,1]:
        plate(7,0,s*.101,.098,.466,.092,.141,.011,.029)
        plate(5,s*.201,0,.105,.059,.244,.133,.008,.02)
        for y in [-.081,.081]:
            pin(1,s*.201,y,.179,.019,.021,10)
            plate(3,s*.201,y,.19,.023,.004,.003)
    if design==0:
        for x in [-.18,-.13,-.08,-.03,.02,.07,.12,.17]:plate(5,x,.156,.01,.02,.05,.22)
    if design==1:
        plate(5,0,.153,.106,.561,.033,.231,.006,.014)
        pin(1,.262,-.055,.021,.053,.085,12,'x')
        tube(3,.012,(.291,-.056,.024),(.357,-.056,.025),(.394,-.105,.025),(.4,-.183,-.01))
    if design==2:
        pin(1,0,.138,.008,.118,.16,16)
    for x in [-.12,-.04,.04,.12]:
        if x==.12:continue
        plate(9,x,0,.11,.079,.128,.085,.004)
    # Stamped enamel register. The units wheel turns by a tenth each click.
    def numeral(x,digit,angle=0):
        bars=['012456','25','02346','02356','1235','01356','013456','025','0123456','012356']
        for k in bars[digit]:
            h=k in '036'
            i=int(k)
            y=.039 if i==0 else -.039 if i==6 else 0 if h else .02 if i<3 else -.02
            a=x+(0 if h else -.019 if i in (1,4) else .019)
            add(8,f'box({.033 if h else .009},.005,{.012 if h else .033}) | move({a},-.155,{y}) | rot({angle},0,0)')
    for j,n in enumerate([3,8,1]):numeral(-.12+.08*j,n)
    for i in range(5):
        pin(5,-.16+i*.08,0,.171,.007,.021,8)
    for i in range(4):
        plate(9,-.12+i*.08,0,.17,.069,.0013,.003)
    tube(1,.003,(-.201,-.079,.19),(-.24,-.118,.206),(-.265,-.183,.182),(-.234,-.203,.18),(-.21,-.129,.17))
    pin(6,-.251,-.189,.187,.024,.019,10)
    for x in [-.129,-.112]:
        plate(1,x,-.097,.174,.007,.037,.019)
    tube(5,.007,(.303,-.058,.018),(.329,-.029,.016),(.336,-.07,.015),(.322,-.082,.015))
    split('meter')
    for j in range(10):
        add(9,f'box(.077,.019,.094) | move(.12,-.143,0) | rot({j*36},0,0)')
        numeral(.12,j,j*36)
    split('units')
    if R>=4:
        plate(5,0,0,0,.52,.287,.246,0,.05)
        plate(3,0,0,.14,.37,.108,.053)
        plate(7,0,.097,.138,.42,.074,.07)
        cast('meterFar')

def bank(v):
    # Floor, lintel, two reveals and three layers of silhouettes. Only for fixed
    # distant cells looking out into the shaft, never for thrown iron.
    for s in (-1,1):
        mark('frame')
        plate(0 if s<0 else 1,s*4.525,3.28,.24,3.55,6.75,.53)
        plate(0,s*2.87,2.66,.58,.24,4.6,.62)
    plate(0,0,5.75,.42,5.56,1.87,.87)
    plate(0,0,.23,.42,5.56,.54,.87)
    for i in range(-2,3):plate(1,i*.98,2.65,.58,.108,4.38,.115)
    plate([0,6,1][v],4.13,2.32,.63,1.92,4.5,.34)
    plate(3,4.1,2.6,.84,1.31,.52,.12)
    plate(6,0,5.73,1.42,12.6,.34,.28)
    mark('grating')
    plate(0,0,-.21,2.06,12.6,.4,4.19)
    mark('rail')
    plate(1,0,1.14,4.09,12.6,.124,.12)
    for x in [-5.57,0,5.57]:plate(0,x,.52,4.09,.127,1.24,.14)
    x=[-1.65,1.42,-.82][v]
    y=[2.16,1.46,3.71][v]
    for j in range(v+1):
        a=x+j*.73
        poly([1,6,0][(j+v)%3],[(a-.35,y),(a+.34,y+.09),(a+.26,y-1.09+j*.23),(a-.31,y-1.24+j*.2)],1.83-j*.08,.05)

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
        if parts:cast(family)
        if R>=4 and family=='drawer':
            adjacent()
            cast('drawerFar')
        if R>=4 and family=='cell':
            shards()
            cell(0,True)
            cast('scrap')
            for v in range(3):
                for far in [False,True]:
                    if not v and not far:continue
                    if far:bank(v)
                    else:cell(v)
                    cast('cell'+('Far' if far else '')+str(v))
        subprocess.run([blender,'-b','-t','1' if '--tear' in sys.argv else '3','--factory-startup','--python-exit-code','1',
            '-P',str(Path(__file__).with_name('proof.py')),'--',*sys.argv[3:],str(tmp),family,stage],check=True)

