"""The cargo deck reads from both sides. The spine, couplers, defence mount
and lamps belong to the carrier and run through every refit."""
import forge as F


def quarry(s, x, y):
    # A recessed ore hopper with lips worn back to raw metal. The nested
    # steps catch the light in diminishing widths like an open-cut mine.
    F.box(s, 'Bin', (x,y,-.3), (4.13,2.96,1.85), material='paint2.box',bevel=.09)
    F.box(s, 'Throat', (x,y,.64),(3.93,2.84,.12), material='dark',bevel=0)
    for k in range(3):
        a,b=1.42+k*.22,.84+k*.21
        z=.82+.275*k
        finish=('gunmetal','paint2','bare')[k]
        F.boxes(s,'Hopper%d'%k, [((x,y+t*b,z),(2*a+.25,.28,.32)) for t in (-1,1)]
                + [((x+t*a,y,z),(.28,b*2-.28,.32)) for t in (-1,1)],
                material=finish, bevel=.012)
    F.boxes(s,'Screen', [((x+i*.36,y,.72),(.10,1.53,.09)) for i in range(-3,4)],
            material='gunmetal')


def bond(s, x, y):
    # Sealed bullion vault. Pair the two canted faces across the centre
    # line, like the read heads on the broker's escort.
    F.loft(s,'Bonded', [dict(x=x+dx,y=y,zc=.07,w=w,ht=h,hb=h*.84,n=3.2)
                         for dx,w,h in ((-2.08,1.14,1.18),(-1.72,1.51,1.49),
                                        (1.72,1.51,1.49),(2.08,1.14,1.18))],
           count=12,material='paint2.b',back_material='gunmetal',front_material='gunmetal',
           bevel=0)
    for i,d in enumerate((-1.22,1.22)):
        F.box(s,f'Lien{i}',(x+d,y,1.6),(.35,3.2,.26),material='stripe')
        for side in (-1,1):
            F.box(s,f'LienPost{i}',(x+d,y+side*1.51,.15),(.33,.21,2.85),material='stripe')
    F.box(s,'Writ',(x,y,1.59),(1.76,.72,.12),material='dark')
    F.box(s,'BondSeal',(x,y,1.67),(.65,.58,.09),material='paint',rot_z=.38)


def stripped(s, x, y):
    # The raiders cut away the most valuable canister. The empty gap is
    # real. No floor or roof. A cut strap dangles from the outer jaw.
    for i,sign in enumerate((-1,1)):
        end=x+sign*1.91
        F.box(s,f'BurntJaw{i}',(end,y,-.97),(.36,3.36,.54),material='dark',bevel=.04)
        F.box(s,f'Cut{i}',(end-sign*.17,y,-.68),(.14,3.33,.085),material='bare',bevel=0)
        F.box(s,f'Broken{i}',(end,y-1.58,-.31),(.27,.28,1.06 if i else 1.59),
              rot=(0,sign*.21,0), material='paint2')
    F.sweep(s,'DeadStrap',[(x-2.26,y-1.63,1.61),(x-1.83,y-1.64,1.38),
                            (x-1.32,y-1.75,.76),(x-1.21,y-1.72,-.18)],
            .18,.07,material='hazard',bevel=0)
    F.beams(s,'Teeth', [((x+2.17,y+r,1.61),(x+1.67+(i%3)*.15,y+r,.88))
                        for i,r in enumerate((-.98,-.61,-.23,.16,.52,.91))],.12,material='gunmetal')


def cargo(s, ship_id, row, side, x, y):
    if ship_id == 'helios_span_dmc' and row == 1:
        quarry(s,x,y)
    elif ship_id == 'helios_span_mts' and row != 1:
        bond(s,x,y)
    elif ship_id == 'helios_span_reach' and row == 1 and side == 1:
        stripped(s,x,y)
    else:
        return False
    return True
