"""Three original working crew hulls, with real jobs and one finite inert yard frame.

Build: blender -b --python tools/blender/forge/ships/towline_table.py -- --live
"""
import argparse
import json
import shutil
import sys
from pathlib import Path
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE))
import forge as F
from concept_export import export_family

SPEC = 'design/program/world-depth-2026-10-02/references/sf20-2026-10-03/package/concepts/06_towline_table.md'
COLORS = {'paint': '#6a746a', 'paint2': '#8b4327', 'stripe': '#a69d8a', 'dark': '#252a27',
          'glass': '#263f3e', 'glow_drive': '#6aa4a8', 'glow_warm': '#b89a62'}

def crew_details(s, width, top, stern, windows_x=5.6, knot_top=None, window_top=None, xoff=0):
    # The common slash is seated in the roof, and the mark is an original three-ended knot.
    # knot_top/window_top let a hull whose deck steps down forward of the shoulder seat each
    # mark on its own surface instead of hovering at the shoulder's height. xoff slides the
    # whole mark layout along the hull so it lands inside the deck that carries it.
    if knot_top is None: knot_top = top
    if window_top is None: window_top = top
    F.beams(s, 'CrewWhiteSlash', [((-3+xoff,-width*.60,top),(.7+xoff,width*.65,top))], .40,
            h=.035, material='stripe', bevel=.006)
    F.beams(s, 'ThreeEndedKnot', [((2.4+xoff,0,knot_top),(3.6+xoff,0,knot_top)),((3.1+xoff,0,knot_top),(2.7+xoff,.9,knot_top)),
            ((3.1+xoff,0,knot_top),(2.7+xoff,-.9,knot_top))], .14,h=.04,material='stripe',bevel=.005)
    F.boxes(s, 'SeatedCrewWindows', [((windows_x+xoff,y,window_top+.025),(.55,.20,.07)) for y in (-.65,0,.65)],
            material='glow_warm', bevel=.018)
    for y in (-width*.50,width*.50):
        F.nozzle(s, 'WorkingDrive'+str(y), (stern,y,-.2), .82,.63,
                 material='dark',segments=24)
    s.socket('SOCKET_Engine_Main',(stern-.1,0,-.2),(-1,0,0))
    s.socket('SOCKET_Trail_Main',(stern-.2,0,-.2),(-1,0,0))
    s.socket('SOCKET_Camera_Focus',(0,0,top*.5))
    s.socket('SOCKET_Massline',(10.2,0,-.4),(1,0,0))

def source_ship(family, colors):
    F.reset_scene()
    s=F.Ship(family,colors)
    s.refresh_lod_normals=True
    s.collision_scale=1
    return s

def build_mara():
    s=source_ship('towline_mara',{**COLORS,'paint2':'#a64c26'})
    core=F.loft(s,'ClampTugCore',[
        dict(x=-12,w=2.3,ht=1.9,hb=1.5,n=3),dict(x=-9,w=4.4,ht=2.6,hb=1.7,n=3),
        dict(x=3,w=4.0,ht=2.6,hb=1.7,n=3),dict(x=5,w=2.5,ht=2.1,hb=1.5,n=3)],
        material='paint',belly='dark',count=28,bevel=.08)
    components={'core':[core]}
    pivots,groups={},{}
    for side in (-1,1):
        support_start=len(s.objects)
        F.beams(s,'JawRootSupport'+str(side),[((1.6,side*3.0,-.15),(2.7,side*6.2,-.15))],
                1.35,h=1.55,material='dark',bevel=.055)
        support=s.objects[support_start:]
        # The inner rail roots into the core flank (hull half-width ~4.0 at x=3): a clamp jaw
        # that meets the body reads as one machined arm, not a pontoon floating beside it.
        outline=[(1,side*3.3),(11,side*3.3),(12.5,side*5.6),(11.5,side*8.0),(2,side*7.7)]
        if side < 0: outline.reverse()
        jaw=F.plate(s,'SupportedJaw'+str(side),outline, z0=-1.15,thickness=2.5,
            material='paint2',chamfer=.26,bevel=.035)
        components['jaw_'+('port' if side>0 else 'starboard')]=[jaw,*support]
        F.beams(s,'JawDarkRail'+str(side),[((3,side*6.25,1.42),(10.8,side*6.25,1.42))],
                .36,h=.15,material='dark',bevel=.018)
        # The heel bears on a dark kingpin. Only the shallow travelling
        # shoe moves. The three inward bites never bridge the open throat.
        F.beams(s,'JawCrosshead'+str(side),[
            ((3.22,side*2.33,1.62),(4,side*5.35,1.42))],
            1.04,h=.72,material='dark')
        F.cylinder(s,'JawHeel'+str(side),(4,side*5.35,1.30),(4,side*5.35,1.62),
                   1.17,material='dark',segments=12,bevel=0)
        F.cylinder(s,'HeelPin'+str(side),(4,side*5.35,1.60),(4,side*5.35,1.78),
                   .65,material='stripe',segments=8,bevel=0)
        F.beams(s,'JawWearBlocks'+str(side),[
            ((x,side*3.37,1.39),(x-.52,side*4.43,1.39)) for x in (6.4,8.0,9.6)],
            .73,h=.22,material='dark',bevel=0)
        F.beams(s,'JawTravelSlot'+str(side),[
            ((5.0,side*5.35,1.36),(11.3,side*5.35,1.36))],.92,h=.08,material='dark')
        start=len(s.objects)
        F.box(s,'RecessedClampShoe'+str(side),(10.1,side*5.35,1.43),(2.1,.65,.28),
              material='stripe',bevel=.055)
        key='towline_jaw_'+('port' if side>0 else 'starboard')
        groups[key]=s.objects[start:]
        pivots[key]=s.motion_group(key,(4,side*5.35,1.43),groups[key])
    F.box(s,'BridgeShoulder',(-.6,0,2.43),(4.1,3.6,.35),material='dark',bevel=.16)
    # Deck steps: shoulder panel top is 2.605, the bare roof runs flat at 2.6 to x=3 then falls
    # toward ~2.42 at the window row — seat each mark on its own surface, not on thin air.
    crew_details(s,4.2,2.62,-12.20,windows_x=3.7,knot_top=2.62,window_top=2.44)
    s.socket_names=list(s.sockets)
    s.finish()
    return s,components,pivots,groups,['Open forward throat between the two original jaw solids']

def build_odo():
    s=source_ship('towline_odo',{**COLORS,'paint':'#3a6c69','paint2':'#875138'})
    core=F.loft(s,'WinchSpine',[
        dict(x=-13,w=1.4,ht=1.5,hb=1.2,n=2.6),dict(x=-9,w=2.8,ht=2.1,hb=1.5,n=3),
        dict(x=6,w=2.4,ht=2.1,hb=1.5,n=3),dict(x=12,w=1.2,ht=1.3,hb=1.0,n=3)],
        material='paint',belly='dark',count=28,bevel=.055)
    drum_base=F.box(s,'SupportedDrumBed',(-8,0,2.0),(5.8,6.0,.65),material='dark',bevel=.16)
    # Cosmetic drum follows measured line payout. It is not an extra simulation rope.
    start=len(s.objects)
    F.cylinder(s,'WorkingWinchDrum',(-8,-1.75,3.25),(-8,1.75,3.25),2.32,
               material='paint2',cap_material='dark',segments=32)
    F.boxes(s,'DrumSpokes',[((-8+dx,0,3.25+dz),(.22,3.75,.22))
            for dx,dz in ((1.5,0),(-1.5,0),(0,1.5),(0,-1.5))],material='stripe',bevel=.02)
    # Two dark cheeks keep a narrow, half-paid winding on the drum.
    # A single light indexing bar disappears under the bed as line pays out.
    for side in (-1,1):
        F.cylinder(s,'DrumLip'+str(side),(-8,side*1.32,3.25),(-8,side*1.61,3.25),
                   2.4,material='dark',segments=24,bevel=0)
    F.cylinder(s,'WoundCable',(-8,-1.29,3.25),(-8,.72,3.25),
               2.37,material='stripe',segments=32,bevel=0)
    F.box(s,'WindingIndex',(-8,-.25,5.59),(.43,2.2,.12),material='dark',bevel=0)
    key='towline_winch'
    groups={key:s.objects[start:]}
    pivots={key:s.motion_group(key,(-8,0,3.25),groups[key])}
    # Fixed bearing pedestals sit outside the rotating spoke ends.
    for side in (-1,1):
        F.beams(s,'WinchStays'+str(side),[
            ((x,side*2.28,2.18),(-8,side*2.28,3.28)) for x in (-10.1,-5.9)],
            .56,h=.59,material='paint')
        F.cylinder(s,'AxleCap'+str(side),(-8,side*1.71,3.25),(-8,side*2.76,3.25),
                   .66,material='dark',cap_material='stripe',segments=12,bevel=0)
    # A closed guide channel, independent of the moving tow line.
    # Dip with the foredeck and leave the three cabin lights visible.
    guide = [(-5.38,-.91,2.05),(4.9,-1.17,2.03),(6,-1.17,2.02),(8.38,-1.14,1.55)]
    F.beams(s,'PayChannel',list(zip(guide,guide[1:])),.43,h=.27,material='dark')
    F.beams(s,'PayLip',[
        ((x,y-.18,z+.14),(u,v-.18,w+.14)) for (x,y,z),(u,v,w) in zip(guide,guide[1:])],
        .085,h=.065,material='paint2')
    F.beams(s,'FairleadYokes',[((7,-2,1.1),(10,-2,1.1)),((7,2,1.1),(10,2,1.1)),
            ((8.3,-2,1.1),(8.3,2,1.1))],.42,h=.48,material='dark',bevel=.04)
    F.boxes(s,'FairleadRollers',[((9,side*1.65,1.25),(1.2,.45,.6)) for side in (-1,1)],
            material='paint2',bevel=.14)
    crew_details(s,2.65,2.20,-13.10)
    s.socket_names=list(s.sockets)
    s.finish()
    return s,{'core':[core],'drum_bed':[drum_base]},pivots,groups,[]

def build_kit():
    s=source_ship('towline_kit',{**COLORS,'paint':'#6d8581','paint2':'#a69d8a','paint2.cradle':'#bc964d'})
    core=F.plate(s,'SkiffRescueDeck',[(-11,-7),(-8,-9),(0,-9),(8,-5),(12,-2),
            (12,2),(8,5),(0,9),(-8,9),(-11,7)], z0=-.8,thickness=1.7,
            material='paint',chamfer=.28,bevel=.045)
    core['forge_uv_scale'] = 0.78
    cabin=F.loft(s,'LowRescueCabin',[dict(x=-2,w=2.7,ht=1.7,hb=.1,zc=.7,n=3),
            dict(x=5,w=2.4,ht=1.7,hb=.1,zc=.7,n=3),dict(x=7,w=1.5,ht=1.2,hb=.1,zc=.7,n=3)],
            material='paint2',belly='dark',count=24,bevel=.06)
    for side in (-1,1):
        # Empty mounts communicate a working rescue configuration without fabricated patients.
        F.box(s,'EmptyPatientMount'+str(side),(-5,side*4.6,1.06),(5.2,2.1,.38),
              material='dark',bevel=.10)
        F.beams(s,'PatientCradleRim'+str(side),[((-7.2,side*4.6-1.0,1.3),(-2.8,side*4.6-1.0,1.3)),
            ((-7.2,side*4.6+1.0,1.3),(-2.8,side*4.6+1.0,1.3))],.19,h=.17,
            material='paint2.cradle',bevel=.02)
    start=len(s.objects)
    # Lamp post must root into the cabin roof (top ~2.4), not hover above it.
    F.beams(s,'RescueLampArm',[((-1.8,0,2.38),(-1.8,0,3.30)),
            ((-1.8,0,3.3),(-.1,0,3.30))],.22,h=.20,material='dark',bevel=.02)
    F.box(s,'RescueLampHead',(-.1,0,3.30),(.60,.70,.35),material='paint2',bevel=.08)
    F.box(s,'RescueLampLens',(-.1,-.365,3.30),(.40,.035,.18),material='glow_warm',bevel=.02)
    key='towline_acknowledge'
    groups={key:s.objects[start:]}
    pivots={key:s.motion_group(key,(-1.8,0,2.38),groups[key])}
    # Marks belong on the cabin roof (top 2.4, footprint x -2..7, half-width ~2.6): the old
    # 6.2-wide layout hovered 0.07-0.2 up and ended mid-air off the cabin edge.
    crew_details(s,4.4,2.44,-11.12,windows_x=4.6,window_top=2.26,xoff=1.0)

    # Open-ended low protective hoops: bed remains visibly empty.
    for side in (-1, 1):
        y = side * 4.6
        F.beams(s, 'CradleEndFrames'+str(side), [
            ((x,y-1.0,1.25),(x,y-1.0,1.85)) for x in (-7.2,-2.8)
        ] + [((x,y+1.0,1.25),(x,y+1.0,1.85)) for x in (-7.2,-2.8)]
          + [((x,y-1.0,1.85),(x,y+1.0,1.85)) for x in (-7.2,-2.8)],
          .16,h=.16,material='paint2.cradle',bevel=.018)
        F.boxes(s, 'CradleAnchorFeet'+str(side),
            [((x,y+dy,.97),(.52,.48,.18)) for x in (-7.2,-2.8) for dy in (-1,1)],
            material='paint2',bevel=.025)
        # Fold-down boarding steps under the outboard lip. A pale
        # bracket facing each empty berth stays legible from overhead.
        F.box(s,'StepWell'+str(side),(-5,side*7.11,.90),(4.85,1.47,.11),
              material='dark',bevel=0)
        F.boxes(s,'StepTreads'+str(side),[
            ((x,side*7.11,.98),(.62,1.33,.10)) for x in (-6.72,-5.57,-4.42,-3.27)],
            material='paint2.cradle',bevel=0)
        F.beams(s,'BerthEntry'+str(side),[
            ((-8.45,y-1.1,.92),(-8.45,y+1.1,.92)),
            ((-8.5,y-1.05,.92),(-7.93,y-1.05,.92)),
            ((-8.5,y+1.05,.92),(-7.93,y+1.05,.92))],.21,h=.08,material='paint2')
    # Seated deck edge ribs carry a physical manufacturing cue without new finishes.
    F.beams(s, 'DeckEdgeSills', [((-8.0,y,.95),(-.4,y,.95)) for y in (-8.35,8.35)],
        .22,h=.18,material='paint',bevel=.025)

    # A low receiving tray protecting the cabin nose. The black bed
    # reaches the edge of the original deck, framed by two folded guards.
    F.plate(s,'ReceivingTray',[(.6,-3.12),(6.85,-3.12),(11.84,-1.83),
            (11.84,1.83),(6.85,3.12),(.6,3.12)],
            z0=.84,thickness=.13,material='dark',bevel=0)
    for side in (-1,1):
        outline=[(.8,2.94),(7.05,2.86),(10.57,1.94),(10.32,2.96),
                 (7.26,4.25),(2.38,4.24)]
        cheek=[(x,side*y) for x,y in outline]
        if side<0: cheek.reverse()
        F.plate(s,'ReceivingGuard'+str(side),cheek,z0=.87,thickness=.71,
                material='paint',side_material='dark',chamfer=.08,bevel=.04)
        F.beams(s,'GuardStripe'+str(side),[
            ((7.26,side*3.57,1.58),(9.85,side*2.64,1.58))],.49,h=.06,material='paint2.cradle')
    F.boxes(s,'TrayRollers',[((x,0,1.0),(.33,3.48,.12)) for x in (8.21,9.21,10.21)],
            material='paint2')
    # One low stern machinery assembly between the empty rescue berths.
    F.plate(s,'SternServiceCasing',[(-10.1,-1.7),(-7.2,-1.7),(-6.5,-1.1),
        (-6.5,1.1),(-7.2,1.7),(-10.1,1.7)],z0=.87,thickness=.55,
        material='paint',chamfer=.16,bevel=.025)
    F.box(s,'SternServiceHatch',(-8.05,0,1.44),(1.45,2.15,.08),
        material='paint2',bevel=.025)
    F.boxes(s,'SternServiceCooling', [((-9.4,y,1.43),(.42,.24,.055))
        for y in (-1.0,-.5,0,.5,1.0)],material='dark',bevel=.008)
    # Low fairings above each existing drive; no change to drive cores or sockets.
    for side in (-1,1):
        F.plate(s,'DriveAccessFairing'+str(side),[(-10.65,side*2.0),
            (-8.6,side*2.0),(-8.2,side*2.7),(-10.65,side*3.0)]
            if side>0 else [(-10.65,side*3.0),(-8.2,side*2.7),(-8.6,side*2.0),(-10.65,side*2.0)],
            z0=.88,thickness=.24,material='paint2',chamfer=.065,bevel=.015)
    # Kit-only geometry economy; other Towline crew keep the default finish.
    for obj in s.objects:
        if obj.name.startswith(('CradleEndFrames', 'CradleAnchorFeet', 'DeckEdgeSills',
                'SeatedCrewWindows', 'RescueLampLens', 'SternService', 'DriveAccess')):
            obj['forge_bevel_segments'] = 1
    # Restore source-like static shading after simplification, excluding the moving lamp.
    s.lod_normal_finishes = ('Hull', 'Armor', 'MechanicalDark', 'Livery')
    s.socket_names=list(s.sockets)
    s.finish()
    return s,{'deck':[core],'cabin':[cabin]},pivots,groups,[]


def build_debris():
    s=source_ship('towline_debris',{**COLORS,'paint':'#6f6c58'})
    components={}
    for name,center,size in [('spine',(-3,0,0),(1.5,7,1.3)),
            ('upper',(0,3,0),(6,1.3,1.3)),('lower',(0,-3,0),(6,1.3,1.3)),
            ('bent-tip',(3,1.9,0),(1.3,3.4,1.3))]:
        components[name]=[F.box(s,'YardFrame_'+name,center,size,material='paint',bevel=.12)]
    F.beams(s,'BentFrameRibs',[((-3,-2.5,.72),(-1,-2.5,.72)),
            ((-3,2.5,.72),(1.1,2.5,.72))],.16,h=.08,material='dark',bevel=.012)
    # Salvage still wears a pair of clamp bites and the remains of a
    # diagonal yard stripe. Keep the missing corner completely open.
    F.beams(s,'YardCut',[((1.22,-3.39,.66),(1.99,-2.61,.66))],
            .58,h=.08,material='stripe')
    F.boxes(s,'ClampScars',[((x,3.1,.66),(.26,.92,.09)) for x in (1.32,1.96)],
            material='dark')
    s.socket('SOCKET_Massline',(-3,0,0))
    s.socket('SOCKET_Camera_Focus',(0,0,.65))
    s.socket_names=list(s.sockets)
    s.finish()
    return s,components,{}, {},['Real empty middle and missing corner in the bent inert yard frame']

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--live',action='store_true')
    parser.add_argument('--family', choices=('towline_mara', 'towline_odo', 'towline_kit', 'towline_debris'))
    parser.add_argument('--out', type=Path, default=ROOT/'assets/ships/forge/preview')
    args=parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
    for family,asset,builder,idea in [
        ('towline_mara','SF_SHIP_TOWLINE_MARA',build_mara,'Orange clamp with an open throat'),
        ('towline_odo','SF_SHIP_TOWLINE_ODO',build_odo,'Teal winch spine pays real line'),
        ('towline_kit','SF_SHIP_TOWLINE_KIT',build_kit,'Wide skiff keeps two berths empty'),
        ('towline_debris','SF_PROP_TOWLINE_DEBRIS',build_debris,'Bent yard frame is finite work')]:
        if args.family and family != args.family:
            continue
        s,components,pivots,groups,gaps=builder()
        preflight={'idea':idea,'authority':[SPEC],'supportedViews':['chase','close','top'],
            'palette':'Mid orange or teal work paint; light shared slash; dark machinery and real warm windows',
            'role':'A source-owned real cleanup or tow job; idle winch motion forbidden',
            'review':'Open the real game renderer image and repair material defects'}
        if family == 'towline_kit':
            preflight['rescueDeck'] = 'Wide sealed deck courses in worn teal. Warm visibility enamel marks the two exposed berth frames.'
        out=args.out/family
        paths,contract=export_family(s,out,family=family,asset_id=asset,recipe=Path(__file__),
            components=components,pivots=pivots,groups=groups,preflight=preflight,negative_space=gaps)
        if args.live:
            source=ROOT/'assets/ships/parts/wholeships'
            provenance=ROOT/'assets/ships/forge/sources'/family
            source.mkdir(parents=True,exist_ok=True)
            provenance.mkdir(parents=True,exist_ok=True)
            for path in paths:shutil.copyfile(path,source/path.name)
            for name in (family+'.blend','measured-contract.json'):shutil.copyfile(out/name,provenance/name)
            bank=out/(family.replace('_','-')+'.motion.json')
            if bank.exists():shutil.copyfile(bank,ROOT/'assets/ships/motions'/bank.name)
        print('TOWLINE_SOURCE',json.dumps({k:contract[k] for k in ('assetId','lods','bounds','physicalBounds','sockets')}))

if __name__=='__main__':main()
