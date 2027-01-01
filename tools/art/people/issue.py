"""Run python tools/art/people/issue.py -2 -1 1 2 3 4 5. Stage 5 writes all tiers."""
from pathlib import Path
import sys,os,subprocess
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'weigh'))
from forms import parts,mark,plate,pin,tube
job=Path('.devshots/opening-0101/build/p8-rack/people')
(job/'rounds').mkdir(exist_ok=True,parents=True)

def fittings(r):
    parts.clear()
    mark('chest')
    b=.007 if r>=3 else 0
    plate(4,0,.302,-.177,.317,.423,.151,b,.042)
    plate(12,0,.307,-.264,.266,.345,.054,b,.029)
    if r>=2:
        for x in [-.105,.105]:
            plate(3,x,.31,-.287,.027,.343,.024)
            tube(12,.017,(x,.18,.144),(x,.459,.123),(x,.514,.015),(x,.438,-.159))
        tube(3,.016,(-.13,.205,-.237),(-.218,.181,-.211),(-.247,.292,-.088),
             (-.228,.413,.043),(-.151,.429,.167),(-.136,.337,.182))
        pin(4,-.136,.337,.174,.047,.063,12)
        pin(15,-.136,.337,.208,.038,.009,12)
        for i in range(3):
            plate(4,0,.202+.026*i,-.302,.146,.012,.017)
    if r>=3:
        tube(6,.003,(-.074,.526,.115),(-.037,.455,.163),(.011,.439,.175),(.086,.52,.11))
        for i in range(3):
            x=-.034+i*.021
            plate(6,x,.436-.012*i,.177+i*.005,.018,.048,.005,0,.004)
            pin(3,x,.451-.012*i,.18+i*.005,.003,.004,6)
        for x in [-.11,.11]:
            for y in [.173,.443]:pin(6,x,y,-.307,.013,.025,6)
    if r>=5:
        plate(12,0,.306,.148,.16,.096,.029,.004,.011)
        plate(12,0,.356,-.297,.185,.102,.019,.003,.009)
        for side,s in [('L',1),('R',-1)]:
            mark('foot'+side)
            for i in range(3):
                y=-.842+.027*i
                tube(12,.006,(-.053+s*.112,y,.195-.022*i),
                     (.112*s,y+.005,.224-.022*i),(.053+s*.112,y,.195-.022*i))
            plate(4,.112*s,-.874,.223,.134,.046,.029,.005,.012)
            mark('shin'+side)
            plate(12,s*.112,-.462,.133,.121,.123,.036,.007,.028)
            for x in [-.037,.037]:
                pin(4,.112*s+x,-.449,.152,.008,.012,6)
            mark('arm'+side)
            plate(12,s*.281,.132,-.08,.104,.108,.025,.004,.019)
            mark('hand'+side)
            plate(12,s*.276,-.159,-.011,.087,.066,.016,.003,.009)
    mark('head')
    plate(3,0,.831,.109,.115,.069,.063,b,.012)
    pin(6,0,.831,.148,.033,.044,12)
    for x in [-.144,.144]:
        pin(3,x,.71,0,.054,.035,12,'x')
        if r>=3:pin(4,x,.71,0,.033,.051,8,'x')
    mark('hips')
    plate(4,0,0,.154,.114,.083,.032,b,.014)
    if r>=2:
        for x in [-.148,.148]:plate(12,x,-.018,.126,.078,.133,.059,b,.012)
        tube(12,.008,(-.168,-.01,.138),(-.232,-.176,.112),(-.214,-.272,.053),
             (-.169,-.26,-.046),(-.169,-.021,-.106))
        tube(6,.007,(.065,.018,.165),(.057,-.058,.169),(.097,-.075,.169),
             (.112,-.012,.165),(.065,.018,.165))
    if r>=3:
        for side in ['L','R']:
            mark('hand'+side)
            k=1 if side=='L' else -1
            for j in range(4):
                x=k*(.247+j*.025)
                tube(3,.014,(x,-.178,.047),(x,-.222+.005*j,.055),(x-.013*k,-.236+.005*j,.071))
            tube(3,.021,(.264*k,-.132,.084),(.223*k,-.168,.097))
    path=job/f'rig{r}.obj'
    res=subprocess.run(['sculta','eval','--scene','-o',str(path),'-'],input='\n'.join(parts),text=True,capture_output=True)
    if res.returncode:raise ValueError(res.stderr[:580])
for arg in sys.argv[1:]:fittings(int(arg))
if not os.getenv('CAST_ONLY'):
    subprocess.run([os.environ.get('BLENDER',r'C:\Program Files\Blender Foundation\Blender 5.1\blender.exe'),
        '-b','-t','2','--factory-startup','--python-exit-code','1','-P',str(Path(__file__).with_name('tailor.py')),'--',*sys.argv[1:]],check=True)
