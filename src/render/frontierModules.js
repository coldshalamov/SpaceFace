// Barn Raising. The axle on every delivery faces the frame (-Z). Everything
// forward of that latch is the same piece of machinery before and after tow.
import * as THREE from 'three';
import { FRONTIER_FRAME, FRONTIER_MODULES } from '../data/factions/free.js';
import { createKitSurfaceBatch } from './kitSurfaceBatch.js';
import { plated, YARD_TRIM } from './relayStation.js';
import { getGeometry } from './visualResources.js';
import { invalidateVisualBounds } from './visualCullRadius.js';
import { createPoseOffsetRecord } from './instanceLayer/poseOffsets.js';

const { INSET, SHIELD, CLAMP, STRAKE, LOUVRE, DOOR, SPINDLE } = YARD_TRIM;
const GAP = 0x111b29, NAVY = 0x233346, WEB = 0x4e6070, STEEL = 0x9dacad, EDGE = 0xd6d9cb;
const TEAL = 0x247487, MINT = 0x83d6cf, BONE = 0xe9d9b6, BRASS = 0xe49435, RUST = 0xaf5736;
const SIDES = [-1, 1];

// Sections run aft to fore. Each gives z, half-beam, half-height, paint
// and stock up to the next cut, then optional offsets for the keel line.
function casting(out, cuts) {
  let prev;
  for (const [i, [z, w, h, ink, , x = 0, y = 0]] of cuts.entries()) {
    const b = Math.min(w, h) * .39;
    const rim = [[w-b,h],[b-w,h],[-w,h-b],[-w,b-h],[b-w,-h],[w-b,-h],[w,b-h],[w,h-b]]
      .map(([u,v]) => [x+u, y+v, z]);
    if (!prev) out.face([...rim].reverse(), NAVY);
    else {
      const [, , , color, tile] = cuts[i-1];
      for (let j = 0; j < 8; j++) {
        const k = (j+1) % 8;
        const upper = j === 1 || j === 7;
        out.face([prev[j], prev[k], rim[k], rim[j]], upper ? STEEL : color,
          upper ? 1 : j >= 3 && j <= 5 ? .52 : [.82, .82, 1, 1], j % 2 ? undefined : tile);
      }
    }
    prev = rim;
    if (i === cuts.length-1) out.face(rim, ink ?? WEB);
  }
}

// Meridian from the crown to the foot, turned about a tilted shaft. A
// returning meridian also makes open dishes with an enamelled underside.
function turn(out, [x,y,z], pitch, sides, profile) {
  const c = Math.cos(pitch), s = Math.sin(pitch);
  const rings = profile.map(([r,h]) => Array.from({ length: sides }, (_, i) => {
    const a = (i-.5) * Math.PI * 2 / sides;
    const p = r * Math.sin(a);
    return [x + r*Math.cos(a), y + h*c - p*s, z + h*s + p*c];
  }));
  for (let j = 0; j < rings.length-1; j++) {
    const [r, , color, tile] = profile[j], a = rings[j], b = rings[j+1];
    for (let i = 0; i < sides; i++) {
      const k = (i+1) % sides;
      const ink = typeof color === 'function' ? color(i) : color;
      if (!r) out.face([a[i], b[k], b[i]], ink);
      else if (!profile[j+1][0]) out.face([a[i], a[k], b[i]], ink);
      else out.face([a[i], a[k], b[k], b[i]], ink, [1, 1, .81, .81], tile);
    }
  }
}

// Square-cut tube between two bearings, with both ends buried in their seats.
function strut(out, start, end, width, ink) {
  const d = new THREE.Vector3().subVectors(new THREE.Vector3(...end), new THREE.Vector3(...start)).normalize();
  const u = new THREE.Vector3(...(Math.abs(d.x) < .9 ? [1,0,0] : [0,1,0])).cross(d).setLength(width/2);
  const v = new THREE.Vector3().crossVectors(d, u);
  const corners = p => [[1,1],[-1,1],[-1,-1],[1,-1]].map(([a,b]) =>
    new THREE.Vector3(...p).addScaledVector(u,a).addScaledVector(v,b));
  const a = corners(start), b = corners(end);
  for (let i = 0; i < 4; i++) {
    const k = (i+1) % 4;
    out.face([a[i],a[k],b[k],b[i]], ink, [.68,.68,1,1]);
  }
}

function latch(out, radius, snapped) {
  out.part('Tow socket');
  casting(out, [
    [-956,186,110,TEAL,CLAMP,0,-110], [-850,186,110,GAP,undefined,0,-110],
    [-794,152,88,WEB,STRAKE,0,-110], [-140,140,98,NAVY,undefined,0,-110],
  ]);
  if (!snapped) return;
  // Slot centres sit four world units outside the two collision radii.
  // Bridge to the lower band of the fixed hoist, clear of the rotating drum.
  out.part('Welded transfer bridge');
  const unit = 1000 / radius, frame = FRONTIER_FRAME.radius * unit;
  const z = -1000 - 4*unit - .13*frame, y = -.15*frame;
  for (const side of SIDES) {
    strut(out,[side*unit*1.05,y,z],[side*101,-110,-909],1.28*unit,STEEL);
  }
  strut(out,[0,y-unit*.15,z],[0,-120,-912],unit*1.9,TEAL);
  out.box([0,y,z+unit*.48],[3.8*unit,2.85*unit,unit],WEB);
}

function habitat(out, lit) {
  out.part('Stacked pressure cabins');
  // Stagger the cabins so both window belts catch the overhead view.
  for (const level of SIDES) {
    const y = level*223, z = -level*184;
    turn(out,[0,y,z],0,12,[
      [0,260,NAVY], [254,260,STEEL], [278,232,TEAL,STRAKE],
      [371,224,i => i % 4 === 1 ? TEAL : BONE,SHIELD], [603,148,EDGE],
      [645,108,WEB], [643,74,GAP], [582,64,NAVY], [582,-81,WEB],
      [650,-101,TEAL,INSET], [616,-189,WEB], [472,-258,NAVY], [0,-258],
    ]);
    for (let j = 0; j < 12; j++) {
      const a = j * Math.PI/6, c = Math.cos(a), s = Math.sin(a);
      const p = (u,h) => [565*c-u*s,y+h,z+565*s+u*c];
      if ((j + level) % 5 === 0) continue;
      for (const b of [-120,8]) lit.face([p(b,49),p(b+110,49),p(b+110,-63),p(b,-63)],
        j % 4 ? 0xffd88b : 0xffaf54, [1,1,.61,.61]);
    }
  }
  out.part('Roof airlock and service lifts');
  turn(out,[0,482,-184],0,8,[[0,46,STEEL],[140,46,EDGE],[162,23,WEB,CLAMP],[167,-15]]);
  for (const side of SIDES) {
    out.box([side*619,0,0],[141,575,232],NAVY);
    out.box([side*619,182,0],[167,102,251],TEAL);
    out.box([side*619,261,0],[108,68,186],STEEL);
    lit.box([side*619,299,0],[57,16,115],0x7aefe5);
  }
}

function tank(out, lit) {
  out.part('Insulated dewar and pressure bands');
  const check = i => i % 2 ? NAVY : BRASS;
  turn(out,[0,0,0],Math.PI/2,16,[
    // Recessed fill port, bare sealing face and dogged retaining collar.
    [0,868,GAP],[61,868,WEB],[62,924,EDGE],[111,924,RUST,CLAMP],
    [129,901,STEEL],[154,838,GAP,LOUVRE],[176,763,TEAL,INSET],
    [331,694,i => i % 4 ? BONE : STEEL,SHIELD],[469,570,WEB],
    [491,572,EDGE,STRAKE],[507,541,STEEL],[553,416,NAVY,LOUVRE],
    [590,415,check],[590,354,i => check(i+1)],[590,293,WEB],[550,281,BONE,SHIELD],
    [550,-236,STEEL],[586,-241,TEAL,CLAMP],[586,-371,GAP],[535,-376,STEEL],
    [476,-544,TEAL,SHIELD],[315,-704,NAVY,CLAMP],[120,-752,WEB],[0,-752],
  ]);
  out.part('Return pipes and frost gauge');
  for (const side of SIDES) {
    const x = side*609;
    out.box([x,0,6],[74,78,852],RUST);
    for (const z of [-310,352]) out.box([side*567,0,z],[232,174,84],STEEL);
    const elbow = [side*431,147,674];
    strut(out,[x,0,415],elbow,47,RUST);
    out.box(elbow,[71,76,69],WEB);
    strut(out,elbow,[side*107,62,847],49,STEEL);
  }
  out.box([0,548,19],[212,57,479],NAVY);
  for (let i = 0; i < 5; i++) {
    const z = -182+i*84;
    lit.face([[-65,581,z],[-65,581,z+53],[65,581,z+53],[65,581,z]],i === 4 ? 0xffab39 : 0x83f4e4);
  }
  for (const side of SIDES) out.box([side*93,579,19],[18,29,454],STEEL);
  lit.box([0,0,877],[88,28,24],0x7ef6ea);
}

function solar(out, lit) {
  out.part('Gimbal and inverters');
  casting(out,[
    [-715,118,123,TEAL,INSET],[-331,162,165,WEB,STRAKE],
    [364,162,165,BONE,CLAMP],[691,97,101,NAVY],
  ]);
  out.box([0,-30,0],[1688,67,126],STEEL);
  turn(out,[0,121,0],0,8,[[0,158,WEB],[107,158,EDGE],[132,120,TEAL,LOUVRE],[158,21]]);
  lit.box([0,284,0],[124,16,42],0x77f2e0);
  lit.box([0,0,699],[111,49,21],0xffc673);
  out.part('Four angled photovoltaic wings');
  for (const side of SIDES) for (const wing of SIDES) {
    // Incline adjacent banks in opposite directions. The shared torque
    // shaft remains visible through the cross-shaped expansion gap.
    const p = (x,z,h) => [side*544+x, 29 + wing*z*.28+h, wing*243+z];
    const panel = (x,z,w,d,h) => [p(x,z,h),p(x,z+d,h),p(x+w,z+d,h),p(x+w,z,h)];
    const top = panel(-320,-203,640,406,0), bottom = panel(-320,-203,640,406,-42);
    out.face(top,STEEL);
    out.face([...bottom].reverse(),WEB,1,STRAKE);
    for (let j = 0; j < 4; j++) {
      const k = (j+1)%4;
      out.face([top[j],bottom[j],bottom[k],top[k]],j % 2 ? BONE : TEAL,1,SHIELD);
    }
    out.face(panel(-308,-190,616,380,3),WEB);
    for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) {
      const color = (i+j) % 4 === 1 ? 0x474978 : 0x2a3351;
      out.face(panel(i*101-300,j*93-182,95,86,6),color,[.57,1.5,1.22,.61]);
    }
    // Short bronze collector combs run across both fields.
    for (const z of [-93,93]) out.face(panel(-308,z-4,616,8,9),0xb48464);
  }
}

function dock(out, lit) {
  out.part('Berth sill and lock');
  casting(out,[
    [-694,385,130,WEB,STRAKE],[-492,652,202,TEAL,INSET],[-297,674,183,NAVY],
  ]);
  out.box([0,-138,-43],[890,99,550],WEB);
  out.box([0,-81,-51],[728,27,558],GAP);
  out.box([0,60,-294],[585,229,68],STEEL);
  out.box([0,54,-251],[525,189,28],GAP);
  lit.box([0,119,-229],[412,32,19],0x6affb0);
  // Guide chevrons lead in from the void between the jaws, toward the lock.
  for (const z of [-167,-35,97]) for (const s of SIDES) {
    const points = [[0,-64,z],[s*191,-64,z+64],[s*191,-64,z+114],[0,-64,z+50]];
    lit.face(s > 0 ? points.reverse() : points, 0xffce61);
  }
  out.part('Winged capture shoes');
  for (const s of SIDES) {
    casting(out,[
      [-438,162,162,WEB,CLAMP,493*s],[-241,196,226,BRASS,SHIELD,579*s],
      [-13,173,182,NAVY,LOUVRE,625*s],[272,131,135,STEEL,STRAKE,575*s],
      [360,141,157,0xffc439,INSET,531*s],[548,128,177,BRASS,undefined,570*s],
      [690,97,117,GAP,undefined,602*s],
    ]);
    out.box([s*630,169,103],[78,47,269],BRASS);
    for (let i = 0; i < 4; i++) {
      out.box([s*479,0,17+i*65],[137,107,48],i%2 ? BONE : NAVY);
    }
    out.box([s*591,133,561],[123,123,121],NAVY);
    lit.box([s*591,188,572],[81,62,94],0x68ffb0);
    lit.box([s*602,0,698],[91,139,23],0xffce61);
  }
}

function garden(out, lit) {
  out.part('Nutrient reservoir');
  casting(out,[
    [-784,252,144,TEAL,CLAMP],[-565,472,165,WEB,STRAKE],
    [497,472,165,BONE,DOOR],[702,282,119,NAVY],
  ]);
  for (const side of SIDES) {
    out.part('Hydroponic bed');
    const x = side*344;
    out.box([x,96,0],[594,179,1138],TEAL);
    out.box([x,194,0],[528,35,1090],0x123d32);
    for (const edge of SIDES) {
      out.box([x+edge*276,185,0],[35,58,1140],STEEL);
      const rail = x+edge*241;
      lit.face([[rail-12,219,-497],[rail-12,219,497],[rail+12,219,497],[rail+12,219,-497]],0x83fd98);
      out.box([x,94,edge*551],[569,256,65],BONE);
      const end = (u,y,z) => [x+edge*u,y,edge*z];
      out.face([end(-246,0,587),end(246,0,587),end(246,190,587),end(-246,190,587)],STEEL,1,SPINDLE);
      lit.face([end(-121,41,591),end(121,41,591),end(121,79,591),end(-121,79,591)],0x79e99d);
    }
    out.part('Leaf rosettes');
    for (let row = 0; row < 4; row++) {
      const z = row*244-366;
      // Raised centre veins split each blade into a lit and a cool face.
      for (let i = 0; i < 6; i++) {
        const a = i*Math.PI/3 + (row%2 ? .29 : -.18);
        const p = (u,v,h) => [x + u*Math.cos(a)-v*Math.sin(a), h, z + (u*Math.sin(a)+v*Math.cos(a))*.66];
        const base = p(0,0,208), tip = p(194,0,326+38*((row+i)%3)), ridge = p(116,0,351);
        const hue = (row+i)%3 === 0 ? 0x99dc57 : i%2 ? 0x48b76a : 0x148663;
        for (const s of SIDES) {
          const edge = p(120,s*72,288);
          const [a,b] = s === 1 ? [base,tip] : [tip,base];
          out.face([a,edge,ridge],hue,[.66,.8,1.05]);
          out.face([ridge,edge,b],hue,[1,.66,.91]);
        }
      }
    }
    out.part('Grow arches');
    for (const z of [-506,0,506]) {
      for (const s of SIDES) {
        strut(out,[x+s*276,201,z],[x+s*210,468,z],38,STEEL);
      }
      out.box([x,466,z],[453,39,56],TEAL);
      out.face([[x-185,489,z-25],[x-185,489,z+25],[x+185,489,z+25],[x+185,489,z-25]],BONE,1,LOUVRE);
    }
    out.part('Pressure glazing and roof seals');
    // The long panes reflect the dark yard below the skylights. Only narrow
    // reflections cross the roof so the crop stays visible from overhead.
    for (const s of SIDES) {
      const wall = (u,y,z) => [x+s*u,y,s*z];
      const flank = [wall(276,203,-503),wall(210,464,-503),wall(210,464,503),wall(276,203,503)];
      const cap = [wall(-276,203,517),wall(276,203,517),wall(210,464,517),wall(-210,464,517)];
      out.face(flank,0x287872,[.28,1.25,.82,.22]);
      out.face(cap,0x337c79,[.32,.21,.81,1.43]);
      out.face(flank.reverse(),0x184435);
      out.face(cap.reverse(),0x184435);
      out.face([wall(-112,215,522),wall(-45,215,522),wall(81,456,522),wall(14,456,522)],
        MINT,[.2,.13,.6,.84]);
      out.box([x+s*207,462,0],[45,46,1054],STEEL);
      lit.face([wall(169,461,-492),wall(169,461,492),wall(188,461,492),wall(188,461,-492)],0x98ea91);
      for (const z of [-253,253]) {
        out.face([wall(260,288,z-114),wall(216,449,z+19),wall(216,449,z+85),wall(260,288,z-48)],
          MINT,[.1,.74,.55,.2]);
        strut(out,wall(276,204,z),wall(210,466,z),22,TEAL);
      }
      // One glancing reflection on each half of the clear canopy.
      const roof = (u,v) => [x+s*u,466,s*v];
      out.face([roof(-186,115),roof(-186,145),roof(186,402),roof(186,372)],MINT,[.25,.73,.18,.08]);
      out.face([roof(-186,158),roof(-186,165),roof(186,422),roof(186,415)],EDGE,[.24,.51,.18,.08]);
    }
  }
}

function mast(out, lit) {
  out.part('Receiver turret and outrigger aerials');
  turn(out,[0,0,-204],0,10,[
    [0,362,GAP],[156,362,STEEL,INSET],[180,229,EDGE],[207,221,GAP],
    [207,174,WEB,CLAMP],[224,66,TEAL,SHIELD],
    [401,-36,BONE,SHIELD],[420,-173,NAVY],[347,-291,WEB],[0,-291],
  ]);
  out.box([0,-107,-205],[1500,111,118],WEB);
  for (const s of SIDES) {
    const x = s*704;
    out.box([x,-45,-205],[108,217,725],TEAL);
    strut(out,[s*261,-9,-204],[s*686,-13,-204],33,RUST);
    out.box([s*481,-72,-204],[53,163,142],STEEL);
    for (const z of [-456,-212,32]) {
      out.box([x,46,z],[319,58,47],STEEL);
      out.face([[x-150,79,z-21],[x-150,79,z+21],[x+150,79,z+21],[x+150,79,z-21]],BONE,1,STRAKE);
      out.box([x,76,z],[65,23,71],WEB);
    }
    lit.box([x,35,164],[78,58,37],0xffb34b);
  }
  out.part('Parabolic reflector and horn');
  const pitch = .88, h = 333;
  turn(out,[0,h,0],pitch,16,[
    [0,29,NAVY],[79,29,EDGE],[96,22,GAP,LOUVRE],[121,12,STEEL],
    [289,69,WEB],[312,82,i => i%4 ? BONE : EDGE,SHIELD],
    [491,212,TEAL,CLAMP],[521,238,EDGE],[550,243,TEAL,STRAKE],
    [550,186,i => i%4 ? WEB : TEAL,INSET],
    [303,-32,NAVY],[178,-119,WEB],[0,-119],
  ]);
  const at = (x,r,t) => [x,h+t*Math.cos(pitch)-r*Math.sin(pitch),t*Math.sin(pitch)+r*Math.cos(pitch)];
  for (let i = 0; i < 3; i++) {
    const a = Math.PI*2*i/3 + Math.PI/2;
    strut(out,at(488*Math.cos(a),488*Math.sin(a),188),at(0,0,634),41,TEAL);
    strut(out,at(489*Math.cos(a),489*Math.sin(a),198),at(406*Math.cos(a),406*Math.sin(a),277),57,STEEL);
  }
  turn(out,[0,h,0],pitch,8,[[0,720,WEB],[73,720,BRASS,STRAKE],[85,632,STEEL],[105,615,GAP,LOUVRE],[92,537,WEB],[0,537]]);
  turn(lit,[0,h,0],pitch,8,[[0,782,0xff9942],[52,778,0xffc455],[52,715]]);
}

function supply(out, lit) {
  for (const s of SIDES) {
    const x = s*308;
    out.part('Strapped provision cases');
    casting(out,[
      [-673,241,261,STEEL,CLAMP,x],[-565,289,308,WEB,SHIELD,x],
      [-320,289,308,s > 0 ? RUST : TEAL,DOOR,x],[320,289,308,WEB,SHIELD,x],
      [565,289,308,STEEL,CLAMP,x],[673,241,261,BONE,undefined,x],
    ]);
    // A folded tensioner stands proud of each webbing strap. The flat
    // serial plate on the lid remains clear of the hoist in the middle.
    for (const z of [-352,352]) {
      casting(out,[
        [z-61,301,321,EDGE,undefined,x],[z-46,306,339,BRASS,STRAKE,x],
        [z+46,306,339,NAVY,undefined,x],[z+61,301,321,WEB,undefined,x],
      ]);
      out.box([x,339,z],[171,52,127],NAVY);
      out.box([x,365,z],[109,38,104],STEEL);
      out.face([[x-51,387,z-48],[x-51,387,z+48],[x+51,387,z+48],[x+51,387,z-48]],EDGE,1,CLAMP);
      out.box([x+s*295,0,z],[44,168,112],WEB);
    }
    out.face([[x-85,311,-211],[x-85,311,-47],[x+94,311,-47],[x+94,311,-211]],BONE,1,SPINDLE);
    out.part('Service hatch and rear vents');
    casting(out,[
      [666,193,184,STEEL,undefined,x],[705,171,158,NAVY,undefined,x],[734,153,131,GAP,undefined,x],
    ]);
    out.face([[x-129,-104,738],[x+129,-104,738],[x+129,15,738],[x-129,15,738]],STEEL,1,LOUVRE);
    for (let k = -1; k <= 1; k++) lit.box([x+k*83,68,736],[70,54,20],k === s ? 0xfe983b : 0xffcb74);
    out.face([[x+174,-143,-678],[x-174,-143,-678],[x-174,141,-678],[x+174,141,-678]],STEEL,1,DOOR);
    for (const y of [-177,177]) out.box([x,y,-686],[371,37,51],WEB);
  }
  out.part('Recessed lift bail');
  out.box([0,316,0],[339,86,568],NAVY);
  for (const z of [-188,188]) out.box([0,392,z],[179,149,67],STEEL);
  casting(out,[
    [-225,93,55,TEAL,CLAMP,0,471],[-133,77,45,BONE,STRAKE,0,471],
    [133,77,45,TEAL,CLAMP,0,471],[225,93,55,WEB,undefined,0,471],
  ]);
  lit.box([0,518,0],[57,21,228],0x7ff0ca);
}

const builders = { habitat, tank, solar, dock, garden, mast, supply };
const radii = new Map(FRONTIER_MODULES.map(m => [m.id, m.radius]));

export function frontierModuleKind(e) {
  if (e?.type !== 'payload') return null;
  const kind = e.data?.homesteadModule;
  if (radii.has(kind)) return kind;
  return e.data?.supplyCargo === true ? 'supply' : null;
}

function fitting(kind, radius, key, snapped) {
  // Both batches are cut together on a cache miss. Lamps stay identical as
  // the coupler extends. Every delivered copy reuses the same two buffers.
  let stock;
  function cut() {
    if (!stock) {
      const body = plated(), lamps = createKitSurfaceBatch({ units: .001 });
      if (kind !== 'supply') latch(body, radius, snapped);
      builders[kind](body, lamps);
      stock = { body, lamps };
    }
    return stock;
  }
  const shell = getGeometry(key + (snapped ? ':welded' : ':loose'), () => cut().body.finish());
  const lamps = getGeometry(key + ':lamps', () => cut().lamps.finish());
  return { shell, lamps };
}

function berth(data) {
  const p = data?.snapped && data.slotOffset;
  return Number.isFinite(p?.dx) && Number.isFinite(p?.dz) && (p.dx || p.dz) ? p : null;
}

// The same payload remains in the world when the weld catches. Extend the
// bridge on that transition, leaving both the body and its live lights mounted.
// Reuse the pose even on a held picture, when the snapshot can reset yaw.
function installJoint(g, body, kind, radius, key, seated) {
  let x, z;
  const pose = createPoseOffsetRecord();
  pose.yawValid = true;
  g.userData.updateFrontierJoint = entity => {
    const p = berth(entity.data);
    if (!!p !== seated) {
      seated = !!p;
      body.geometry = fitting(kind, radius, key, seated).shell;
      invalidateVisualBounds(body);
    }
    if (!p) return null;
    if (p.dx !== x || p.dz !== z) {
      x = p.dx; z = p.dz;
      pose.ry = Math.atan2(x, z);
    }
    return pose;
  };
}

export function buildFrontierModule(e, ringMat, glass) {
  const kind = frontierModuleKind(e);
  if (!kind) return null;
  const radius = radii.get(kind) ?? 6;
  const key = 'frontier:' + kind;
  const seated = kind !== 'supply' && !!berth(e.data);
  const { shell, lamps } = fitting(kind, radius, key, seated);
  const g = new THREE.Group();
  g.userData.kind = 'payload';
  const body = new THREE.Mesh(shell, ringMat), lights = new THREE.Mesh(lamps, glass);
  body.name = key;
  lights.name = key + ':lamps';
  body.scale.setScalar(e.radius || radius);
  lights.scale.copy(body.scale);
  g.add(body, lights);
  g.userData.visualLanguage = key;
  if (kind !== 'supply') installJoint(g, body, kind, radius, key, seated);
  return g;
}
