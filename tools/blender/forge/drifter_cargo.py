"""Starboard payloads. Retain the hoist's full travel behind the lid."""
import forge as F


def salvage(s, y):
    # The broad end is where the shoulders go. The cheap primer shows up
    # through the tarred frame. The smear has a thumb and four broken pulls.
    edge = [(-2.55,-.48), (.43,-1.10), (1.77,-.59), (1.77,.59), (.43,1.0), (-2.55,.48)]
    F.plate(s, 'RecoveryCradle', [(x, y+dy) for x,dy in edge], -.72, 1.61,
            material='dark', chamfer=.045, bevel=.035)
    F.plate(s, 'PineLid', [(x*.95, y+dy*.87) for x,dy in edge], .88, .132,
            material='paint.primer', bevel=.014)
    F.boxes(s, 'FootClasps', [((x,y,1.02),(.11,w,.064)) for x,w in ((-2.13,1.16),(-1.86,1.26))],
            material='gunmetal')
    F.box(s, 'Latch', (-.34,y-.94,.32),(.37,.19,1.2),rot_z=-.20,material='hazard')
    F.box(s, 'LatchTooth', (-.34,y-1.04,.41),(.21,.07,.22),rot_z=-.20,material='gunmetal')
    lamps(s,1.77,y,.4,.42)
    s.detail = 1
    palm = [(-.54,-.17),(-.09,-.32),(.18,-.28),(.27,-.12),(.19,.26),(-.15,.31),(-.42,.16),(-.28,.04),(-.55,.07)]
    F.plate(s, 'Palm', [(x,y+dy) for x,dy in palm], 1.011, .009, material='paint.oxide', bevel=0)
    fingers = [(-.18,.21,.23,.51,.13),(.12,.20,.70,.34,.088),(.16,.065,.89,.09,.10),
               (.15,-.07,.82,-.15,.095),(.09,-.20,.61,-.34,.074)]
    for i,(x,a,u,b,r) in enumerate(fingers):
        F.plate(s, f'Drag{i}', [(x,y+a-r*.60),(u-.06,y+b-r*.44),(u,y+b+.01),
                                (u-.09,y+b+r*.52),(x,y+a+r*.52)],1.015,.009,
                material='paint.oxide',bevel=0)
    s.detail = 0


def archive(s, y):
    # Stagger the blind ends like the fore edges of three heavy ledgers.
    for i,(x,span,h) in enumerate([(-1.90,2.04,1.65),(-.43,1.7,1.85),(1.05,1.24,2.05)]):
        cy = y+.93-span/2
        F.box(s, f'Binding{i}', (x,cy,-.7+h/2),(1.26,span,h),material='paint2',bevel=.065)
        F.box(s, f'Gilt{i}', (x,cy-span/2+.15,-.7+h/2),(1.28,.12,h+.03),
              material='hazard',bevel=.012)
    F.box(s, 'SealBar', (-.43,y+.16,1.24),(4.26,.34,.18),rot=(0,-.135,0),
          material='gunmetal',bevel=.022)
    F.box(s, 'Strap', (-.43,y-.32,.26),(.37,1.02,1.97),material='gunmetal',bevel=.026)
    F.box(s, 'Seal', (-.43,y+.16,1.34),(.56,.56,.13),rot=(0,-.135,0),material='bare')
    lamps(s,1.68,y+.28,.37,.48)


def helix(s, y):
    # A sealed white ampoule. A cold inspection slit cuts the shell all round.
    stations = [(-2.55,.42,.4),(-2.17,.89,.78),(-1.52,1.06,.95),(.23,1.06,.95),
                (.29,1.01,.89),(.62,1.01,.89),(.68,1.06,.95),(1.19,.94,.84),
                (1.65,.63,.58),(1.89,.23,.22)]
    F.loft(s,'IsolationCapsule',[dict(x=x,y=y,w=w,zc=.18,ht=h,hb=h,n=2.35)
                                 for x,w,h in stations], count=24,material='hazard',
           bands={3:'dark',4:'dark',5:'dark'},back_material='gunmetal',bevel=0)
    F.box(s, 'CustodyTag',(-.24,y,1.13),(.56,.22,.048), material='dark', bevel=.008)
    F.box(s, 'SealLight',(-.39,y,1.16),(.08,.16,.022),material='glow_trim.copper',bevel=0)
    lamps(s,1.88,y,.12,.18)


def lamps(s,x,y,spread,z):
    s.detail = 1
    for sign in (-1,1):
        F.light(s, 'BayLamp' if sign==1 else 'BayLamp2', (x,y+sign*spread,z), 'glow_warm', size=.12)
    s.detail = 0


PAYLOADS = {'drifter': salvage, 'drifter_archive_censor': archive, 'drifter_helix_courier': helix}
