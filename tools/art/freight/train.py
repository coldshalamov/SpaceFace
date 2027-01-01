"""python tools/art/freight/train.py -2 -1 1 2 3 4 Mid Far"""
from pathlib import Path
import sys,subprocess,math
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'weigh'))
from forms import plate as box,poly,pin,tube,brace,parts,add,mark,bevel
from draw import ring,cut,oval
job=Path('.devshots/opening-0101/build/p8-rack/freight')
def side(m,x,p,d,b=0):
    add(m,f'extrude2d({[(-z,y) for z,y in p]},{x-d/2},{x+d/2},plane="yz")'+bevel(b))

def running():
    box(3,0,-.92,0,7.34,1.04,21.6,B,.38)
    for s in [-1,1]:
        box(0,3.64*s,-.69,0,.65,.93,21.8,B)
        box(1,0,-1.12,11.41*s,.89,.43,1.18,B)
        if not far:
            box(3,0,-1.12,10.82*s,2.42,.75,.53,B)
            box(1,0,-1.12,11.78*s,1.3,.72,.44,B,.16)
            for h in [-1.13,-.26]:box(0,3.7*s,h,0,.69,.135,21.8,B)
        for z in [-8.84,-6.55,6.55,8.84]:
            pin(1,s*3,-1.92,z,.52,.59,6 if far else 10 if not fine else 16,'x')
            if far:continue
            pin(3,3.3*s,-1.92,z,.45,.22,8,'x')
            pin(0,3.58*s,-1.92,z,.265,.68,8,'x')
            if fine:
                pin(1,3.93*s,-1.92,z,.17,.14,6,'x')
                pin(3,0,-1.92,z,.15,5.4,8,'x') if s==1 else None
                for d in [-1,1]:
                    side(10,3.1*s,[(z+.47*d,-1.58),(z+.69*d,-1.48),(z+.75*d,-2.18),(z+.51*d,-2.15),(z+.57*d,-1.92)],.36)
        if far:continue
        for j in [-7.695,7.695]:
            box(0,s*3.49,-1.42,j,.57,.46,3.31,B)
            for i in range(4 if fine else 1):
                l=1.39-.19*i
                y=-1.32-.103*i
                side(3,3.82*s,[(j-l,y),(j,y-.234),(j+l,y),(j+l,y-.089),(j,y-.338),(j-l,y-.089)],.28)
            box(0,s*3.82,-1.66,j,.43,.83,.274,B)
            if fine:
                for i in [-1,1]:
                    box(0,s*3.76,-1.46,j+1.16*i,.38,.84,.21,.028)
                    pin(1,s*3.94,-1.36,j+1.16*i,.112,.16,6,'x')
        if fine:
            for i in range(12):pin(3,3.98*s,-.68,-10+i*1.8,.092,.112,6,'x')

def tractor():
    box(0,0,1.57,-3.64,6.82,3.84,13.87,B,.76)
    box(6,0,1.15,6.7,7.68,2.95,7.62,B,.42)
    cab=4 if R==-2 else 7.52
    box(0,0,3.95,cab,5.9 if R!=-1 else 7.64,2.83,5.28,B,.53)
    box(3,0,4.12,cab+2.63,5.58,1.86,.14,B,.24)
    box(0,0,5.48,cab,7.39,.38,6.11,B,.17)
    for s in [-1,1]:
        x=s*2
        pin(3,x,1.3,10.49,1.14,.43,N)
        if not far:ring(0,x,1.3,10.68,1.09,.805,.295,N,B)
        if s<0:
            pin(7,x,1.3,10.75,.79,.16,N)
        else:
            box(0,x,1.3,10.795,1.81,1.71,.17,B,.24)
        if far:continue
        box(3,s*2.95,4.14,8.6,.136,1.63,2.43,B)
        box(0,s*3.37,2.21,6.51,1.102,4.91,1.72,B)
        box(3,s*3.926,3.95,6.51,.126,1.38,1.28)
        box(1,s*3.98,2.66,6.91,.123,.103,.49)
        brace(0,(s*.56,3.12),(s*.81,5.12),10.32,.156,.19,B)
        box(3,s*3.19,3.41,-1.68,.79,2.53,1.76,B,.18)
        pin(3,s*3.17,4.72,-1.68,.454,1.65,N,'z')
        pin(0,s*3.17,5.39,-1.68,.55,.24,N,'z')
        for i in range(4):
            box(3,s*3.423,1.64,-8.78+2.8*i,.22,2.57,2.56)
            if fine:
                for j in range(8):box(0,s*3.58,.59+j*.305,-8.78+2.8*i,.22,.108,2.37)
        if R>=3:
            for i in range(4):
                box(0,s*3.62,.137+i*.46,6.48,.81,.106,1.44,.024)
            for z in [5.68,7.38]:
                tube(1,.054,(3.91*s,3,z),(3.969*s,2.91,z),(3.97*s,2.57,z),(3.97*s,.2,z))
            for i in range(14):
                a=5.96+i*.083
                tube(1,.014,(s*3.925,2.01,a),(s*3.925,2.24+.034*math.sin(i),a+.02),n=4)
                if i%5==4:tube(1,.014,(3.925*s,2.24,a-.35),(3.925*s,2.035,a+.03),n=4)
            for j in range(14):
                t=j*math.tau/14
                pin(1,2*s+.96*math.cos(t),1.3+.96*math.sin(t),10.835,.061,.09,6)
        if R>=4:
            tube(3,.081,(3.29*s,.34,-10.14),(3.78*s,.41,-9.86),(3.78*s,.41,3.08),(3.76*s,1.11,3.56),(3.55*s,1.11,5))
            for i in range(6):
                pin(0,3.78*s,.41,-9.3+i*2.29,.121,.169,8)
            for j in range(2):
                brace(1,(.99+j*.04,.88+j*.36),(2.87,1.82+j*.29),10.89,.054,.035)
    # Bent pilot rails anchored behind the buffer.
    if far:
        box(0,0,-.84,10.86,6.87,1.64,.39)
        return
    for i in range(-6,7):
        x=i*.535
        dip=.33*math.exp(-((i-2)/1.6)**2)
        tube(0,.121,(x,.136,10.57),(x,-.52,10.87),(x+.18*dip,-1.79+dip,11.44-.07*abs(x)-dip),n=4 if not fine else 7)
    if far:return
    tube(0,.176,(-3.66,-1.82,11.16),(0,-1.75,11.48),(1.22,-1.41,11.18),(3.66,-1.79,11.22))
    for i,m in enumerate([1,6,0]):
        box(m,0,.99+i*.036,10.54+i*.069,1.88-i*.21,.91-i*.171,.098,0,.08)
    if R>=3:
        for z in [-1,1]:
            tube(0,.046,(-2+z*.36,.56,10.77),(-2+z*.36,.76,10.893),(-2+z*.36,1.92,10.893),(-2+z*.36,2.13,10.77))
        for i in range(24):
            for d in [-1,1]:pin(1,2+d*.884,.59+i*.062,10.89,.035+.011*math.sin(i),.064,6)
        for i in range(3):brace(7,(-.44+i*.32,.94),(-.25+i*.32,1.24),10.742,.094,.041)
        for s in [-1,1]:
            for i in range(3):brace(7,(s*(.74+i*.051),.82),(s*(.79+i*.051),1.22),10.605,.025,.032)
            for i in range(4):brace(1,(s*(.22+i*.113),.688),(s*(.31+i*.113),.847),10.663,.044,.038)
        for s in [-1,1]:
            brace(0,(s*2.5,3.31),(s*1.9,4.54),10.41,.06,.071)
            brace(1,(s*2.35,4.06),(s*1.47,4.91),10.44,.045,.063)

def oreTub():
    for s in [-1,1]:
        box(0,0,1.82,10.16*s,7.48,4.28,.54,B,.23)
        lip=4.43 if R==-2 else 2.85 if R==-1 else 3.68
        for j in [-1,1]:
            side(6,3.31*s,[(.08*j,-.29),(10*j,-.29),(10*j,lip),(.51*j,lip),(.11*j,2.33),(.235*j,1.94),(.08*j,1.68),(.18*j,1.02)],.42,B if not far else 0)
        box(0,s*3.46,lip,0,.69,.34,20.78,B)
        if far:continue
        for z in [-9.56,-6.48,-3.3,3.3,6.48,9.56]:
            box(0,s*3.58,1.76,z,.45,4.14,.37,B)
            if fine:
                for y in [.31,1.1,2.39,3.33]:pin(1,s*3.826,y,z,.087,.136,6,'x')
        if R>=3:
            for i in range(17):
                z=-3.15+i*.394
                y=1.84+.066*z*z
                if i%2:
                    pin(3,3.82*s,y,z,.083,.53,6)
                else:
                    add(0,f'extrude2d({oval(0,0,.316,.19,10)},-.07,.07,plane="yz",holes={[oval(0,0,.196,.092,10)]}) | move({3.81*s},{-z},{y})')
            for z in [-3.29,3.29]:pin(1,s*3.84,2.53,z,.214,.36,8,'x')
        else:box(3,3.74*s,2.21,0,.22,.23,6.72)
        if R>=4:
            for j in [-1,1]:
                tube(0,.064,(3.56*s,.05,j*.11),(3.56*s,1.64,j*.13),(3.56*s,1.93,j*.26),
                     (3.56*s,2.34,j*.129),(3.56*s,3.64,j*.52))
                for i in range(4):
                    z=j*(.73+i*.49)
                    side(0,s*3.56,[(z,3.61),(z+.32,3.61),(z+.31,3.24),(z,3.02)],.18,.026)
                    pin(1,s*3.67,3.44,z+.17,.068,.094,6,'x')
            for z in [-8.26,-5.17,5.17,8.26]:
                side(0,s*3.56,[(z-.84,-.1),(z+.85,-.1),(z+.63,.39),(z-.72,.21)],.217,.024)
    box(4,0,1.54,0,5.99,3.61,19.94)
    for i in range(4 if far else 18 if not fine else 42):
        x=(i%3-1)*1.72 if not far else 0
        z=(i//3 if not far else i)*(1.32 if fine else 3.23 if not far else 4.66)-8.3
        a=1.37 if not far else 3.1
        b=1.5 if fine else 2.1
        n=6 if fine else 4
        rock=[(a*math.cos(j*math.tau/n)*(.93+.16*math.cos(i+j*4)),b*math.sin(j*math.tau/n)) for j in range(n)]
        top=[(u*.52+.36*math.cos(i),v*.56) for u,v in rock]
        add(4,f'loft({[(-1.28,rock),(.74+.47*math.sin(i*3.7),top)]}) | rot({12*math.sin(i)},{17*math.cos(i*2)},0) | move({x},{-z},{3.84+.334*math.cos(i*7)})')

def hookCar():
    for s in [-1,1]:
        box(0,0,2.58,10.16*s,7.46,5.63,.35,B,.45)
        box(0,3.38*s,5.09,0,.47,.58,20.41,B)
        for z in range(-9,10,6 if far else 3):
            box(0,3.54*s,2.34,z,.33,5.35,.23,B)
            if fine:
                box(6,s*3.55,.18,z,.51,.88,.45,B)
                for y in [.24,4.87]:pin(1,3.82*s,y,z,.087,.18,6,'x')
        if far:continue
        for y in [.93,1.63,3.88]:box(0,3.65*s,y,0,.18,.151,20.19)
        box(6,s*2.22,4.89,0,.35,.58,20.4,B)
        for i in range(20):
            z=-9.36+i*.98
            x=2.22*s
            y=3.49+.132*math.sin(i)
            if fine:
                tube(0,.068,(x,4.79,z),(x,y,z),(x,y-.26,z+.126),(x,y-.251,z+.39),(x,y-.034,z+.51),n=6)
                if R>=3:pin(1,x,4.49,z,.126,.241,6,'z')
            else:tube(0,.081,(x,4.61,z),(x,y,z),(x,y+.09,z+.41),n=4)
    if R==-1:
        for z in [-8,-3,3,8]:box(0,0,5.48,z,7.9,.27,.53)
    else:box(0,0,5.48,0,7.9,.27,21.17,B)
    if R==-2:
        for s in [-1,1]:box(0,3.5*s,1.06,0,.21,2.81,20)
    if R>=4:
        for s in [-1,1]:
            for z in [-9.13,9.13]:
                side(0,s*3.61,[(z-1,5.09),(z+.88,5.09),(z,3.78)],.33,.031)
            for z in [-7.45,-4.39,-1.53,1.53,4.39,7.45]:
                box(3,s*3.67,-.12,z,.344,.195,2.68,.028)
                for j in [-1,1]:pin(1,s*3.88,-.12,z+j,.067,.118,6,'x')
    if far:return
    if R>=3:
        for z in range(-9,10,3):box(3,0,5.068,z,7.15,.164,.312)
        for s in [-1,1]:
            for i in range(20):box(3,s*3.53,2.76,-9.63+i,.064,2.21,.061)
    box(2,2.22,3.09,.74,.32,.53,.54,0,.09)
    if fine:
        box(6,2.22,3.31,.74,.39,.19,.63)
        for i in range(4):pin(2,2.22,2.69,.534+i*.129,.074,.39-.047*abs(i-1),6,'z')
        tube(2,.088,(2.22,3.14,.91),(2.31,2.92,1.24))

def seamTank():
    n=10 if far else 20 if not fine else 32
    pin(0,0,2.65,0,3.02,18.82,n)
    for s in [-1,1]:
        for i in range(2 if far else 4):
            pin(0,0,2.65,s*(9.44+i*.28),2.97-.14*i*i,.46,n)
        if far:continue
        for j in [3.2,8.41]:
            z=j*s
            ring(3,0,2.65,z,3.168,2.99,.42,n,B)
            box(0,0,.431,z,6.68,1.35,.79,B,.28)
        tube(3,.113,(s*3.21,.24,-9.67),(s*3.27,.58,-9.32),(s*3.27,.58,9.55))
        if fine:
            for i in range(12):
                y=1.2+.187*i
                x=math.sqrt(3.02**2-(y-2.65)**2)
                tube(3,.028,(s*x,y,.05),(s*(x+.02),y,-.37-.194*math.cos(i)))
            for z in [-.24,-.12,.14,.25]:tube(1,.029,(s*2.91,1.62,z),(s*3.22,2.27,z),(s*3.2,3.21,z),(s*2.88,3.82,z))
            for i in range(6):pin(0,3.26*s,.58,-8+i*3,.146,.153)
            pin(1,0,2.65,s*10.58,.64,.31,16)
            pin(3,0,2.65,s*10.76,.48,.14,12)
    if R==-1:box(0,0,5.49,0,3.8,.47,16)
    if R==-2:
        for z in [-6,-3,0,3,6]:ring(6,0,2.65,z,3.31,3,.52,n)
    if R>=4:
        for z in [-5.8,5.8]:
            pin(0,0,5.64,z,.906,.32,16,'z')
            pin(3,0,5.83,z,.783,.118,16,'z')
            for i in range(8):
                t=i*math.tau/8
                pin(1,.62*math.sin(t),5.91,z+.62*math.cos(t),.084,.14,6,'z')
        # Salt-darkened rag tail and wet runs under the wire, down the curved wall.
        side(7,3.18,[(-.34,2.93),(-.91,2.64),(-.81,2.37),(-1.14,1.88),(-.91,1.57),(-.69,1.82),(-.63,1.59),(-.47,1.87),(-.58,2.24),(-.23,2.51)],.092)
        for j in range(3):
            z=.12+j*.186
            y=.56+j*.28
            def wet(h):return math.sqrt(3.02**2-(h-2.65)**2)+.046
            tube(3,.068,(wet(2.36),2.36,z),(wet(1.95),1.95,z+.044),(wet(1.45),1.45,z),(wet(y),y,z-.047),n=5)
            add(1,f'loft({[(0,oval(0,0,.055,.05,5)),(.108,oval(0,0,.095,.087,5)),(.24,oval(0,0,.034,.032,5))]}) | move({wet(y)},{.047-z},{y-.228})')
        for i in range(7):
            y=1.41+.128*i
            x=math.sqrt(3.02**2-(y-2.65)**2)
            tube(3,.037,(x,y,.24),(x+.094,y+.196,.31),(3.084,2.57,.3))
    ring(6,0,2.65,0,3.121,2.99,.18,n)
    if far:return
    box(7,3.084,2.51,0,.221,.863,.71,B,.091)
    if R>=3:
        for z in [-.31,-.09,.11,.31]:
            tube(3,.038,(3,1.92,z),(3.27,2.14,z+.074),(3.27,2.93,z),(3,3.37,z))
        for i in range(12):box(3,-3.27,.19+.44*i,6.1,.126,.113,1.34)
        for z in [5.39,6.81]:box(0,-3.27,2.79,z,.16,5.61,.15)
        for i in range(13):
            a=i*.237
            pin(0,3.12*math.cos(a),2.65+3.12*math.sin(a),0,.082,.37,6)

def cast(family,names,stage):
    global job,R,fine,far,B,N
    job=job.parent/family
    job.mkdir(exist_ok=True,parents=True)
    R={'Mid':0,'Far':-3}.get(stage)
    if R is None:R=int(stage)
    fine=R>=2
    far=R==-3
    B=.032 if R>=3 else 0
    N=8 if far else 12 if not fine else 24
    for model in names:
        parts.clear()
        if family=='freight':running()
        model()
        path=job/(model.__name__+stage+'.obj')
        res=subprocess.run(['sculta','eval','--scene','-o',str(path),'-'],input='\n'.join(parts),text=True,capture_output=True)
        if res.returncode:raise ValueError(model.__name__+stage+res.stderr[:520])
    subprocess.run(['node','tools/art/freight/mill.mjs',family,stage,*[m.__name__ for m in names]],check=True)

if __name__=='__main__':
    for arg in sys.argv[1:]:cast('freight',[tractor,oreTub,hookCar,seamTank],arg)
