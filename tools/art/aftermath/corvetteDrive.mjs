// A Concord Bastion lost at the citadel joint. The two long belts are
// armour, not the pressure hull. The near belt has left its shoes behind.
// +X looks into the breach. The nested rings of all three drives are cold.
import { V } from '../cathedral/yard.mjs';
import {
  HULL, VENT, STEEL, LIFT, OXIDE, ENAMEL, VOID, GLASS, CAUTION, CHALK, HOT, ALARM, NO13, MARK,
} from './paint.mjs';

const X = [1, 0, 0], AFT = [-1, 0, 0], UP = [0, 1, 0];
const both = [-1, 1];
const full = [0, 0, 1, 1], white = [.04, .07, .81, .29];
const seam = { cut: .28, edge: STEEL, cap: HULL };
const chamfer = { cut: .33, edge: HULL, cap: STEEL };
const panel = { cut: .11, edge: STEEL, cap: HULL };
const dark = { cut: .36, edge: VOID };
const TAU = Math.PI * 2;

// The three spindle bearings are recessed into the same load frame. The
// lighter centre bell clears both outer radiators by rising half a deck.
function torch(g, side) {
  const { beam, lathe } = g;
  const y = side ? -7.57 : -5.04, z = 9.74 * side;
  const c = V(-27.06, y, z);
  const r = side ? 6.48 : 4.92;
  const count = side ? 20 : 16;
  const run = side === 1 ? 9.07 : 9.44;
  // A polished hinge, a black isolator, a second shoulder with a rusty
  // return, a rolled rim and a pale inner baffle down in the throat.
  lathe(c, AFT, [
    [0, r*.85], [2.04, r*.95, HULL], [2.43, r, STEEL], [3.21, r, HULL],
    [3.52, r*.87, STEEL], [3.52, r*.7, VOID], [4.8, r*.7, VENT],
    [4.95, r*.81, STEEL], [5.58, r*.81, OXIDE], [5.87, r*.69, STEEL],
    [6.6, r*.69, VOID], [run-.51, r*.925, HULL], [run-.43, r*.98, STEEL],
    [run-.15, r*.98, OXIDE], [run, r*.94, STEEL], [run, r*.8, HULL],
    [run-.2, r*.745, STEEL], [6.33, r*.46, VOID], [6.22, r*.39, STEEL],
    [6.22, r*.32, HULL], [5.76, r*.3, VOID],
  ], count);
  // Dark stop across the bore, behind the iris. No engine lamp on a wreck.
  beam(VOID, [c.x-5.48,y,z], [c.x-5.9,y,z], r*.8,r*.8, { cut: .55 });
  const fins = count / 2;
  for (let i=0; i<fins; i++) {
    const a = i*TAU/fins;
    const up = V(0,Math.cos(a),Math.sin(a));
    const p = (l,h) => V(c.x-l,y,z).addScaledVector(up,h*r);
    // A broken sector exposes the adjustment ring and its copper backing.
    if (side===1 && (i===1 || i===2)) {
      beam(OXIDE, p(6.13,.68), p(7.75,.97), r*.3, .18, { up, endWidth:r*.09, cap:STEEL });
      if (i===1) beam(STEEL, p(7.7,.96), p(8.47,1.26), r*.1,.16,{ up,endWidth:.07 });
      continue;
    }
    beam(i%3===0 ? STEEL : HULL, p(2.3,.96), p(5.48,.8), r*.115,.43,
      { up, endWidth:r*.17, endHeight:.33, cap:STEEL });
    beam(i===0 ? CHALK : i===fins-1 ? OXIDE : STEEL, p(5.88,.69), p(run-.52,.926),
      r*.29,.25, { up, endWidth:r*.37, endHeight:.21, cap:HULL });
    beam(HULL, p(run-.19,.77), p(6.47,.47), r*.093,.18, { up, endWidth:.19, cap:STEEL });
  }
}

function driveCradle(g) {
  const { beam, plate, cable } = g;
  // A dark cast cradle with the bright, through-bolted arch rising above it.
  beam(HULL, [-29.46,-7.69,0], [-21.8,-7.78,0], 31.2, 11.24,
    { endWidth:38.6, endHeight:13.1, cut:.31, cap:VOID, edge:STEEL });
  for (const s of both) {
    beam(STEEL,[-27.05,-10.8,15.5*s],[-18.8,-10,20.8*s],2.2,5.65,
      { ...chamfer, endHeight:3.3 });
    beam(HULL,[-28.28,-7.89,16*s],[-24.89,-1.2,12.4*s],3.02,3.87,seam);
    beam(OXIDE,[-28.57,-7.36,s*16.23],[-25.5,-1.42,s*12.89],3.22,1.67,
      { cut:.19, endWidth:2.63, cap:STEEL });
    plate(VOID, [-21,-3.4,19.4*s],5.8,5.4,5, dark);
    // Feed tubes run into the two opposite shoulders, anchored on both ends.
    for (let i=0; i<2; i++) {
      const w = s*(7.45+i*1.02);
      cable(i ? STEEL : OXIDE,[-29.49,-2.08,w],[-20.3,-.62,w+s*3.16],
        [-.38,1.38+i*.42,0],.58,5);
      beam(HULL,[-22.24,-.43,w+s*2.56],[-19.7,-.39,w+s*3.36],1.04,1.23,seam);
    }
    // The aft steering packs carry four square ports instead of domes.
    plate(STEEL,[-21.23,-3.33,s*22.31],3.24,2.94,2.17,chamfer);
    for (const dx of both) for (const dy of both)
      plate(VOID,[-21.26+dx*.68,-3.37+dy*.58,s*23.37],.78,.72,.18,dark);
  }
  beam(HULL,[-26.87,-2.69,-14],[-26.87,-2.69,14],3.96,2.95,seam);
  beam(LIFT,[-27.22,-.94,-2.44],[-27.22,-.94,2.44],2.6,.84,{ cut:.24, edge:HULL });
  for (const s of [-1,0,1]) torch(g,s);
}

// Tapered keel and an undercut shadow behind the two spaced armour belts.
function chassis(g) {
  const { beam, plate } = g;
  beam(HULL,[-24.2,-9.69,0],[-9,-9.81,0],34,9.79,{ endWidth:43.2, endHeight:11, cut:.51,edge:STEEL });
  beam(HULL,[-9,-9.81,0],[23.24,-9.7,0],43.2,11,{ cut:.51,edge:HULL,cap:VOID });
  beam(VOID,[-21.8,-6.13,0],[23.96,-6.13,0],41.75,8.54,dark);
  beam(HULL,[-24.91,-4.3,0],[-15,-4.02,0],30.6,6.85,
    { ...panel, endWidth:39.12,endHeight:7.2 });
  beam(HULL,[-15,-4.02,0],[24.6,-4.02,0],39.12,7.2, { ...panel, cap:VOID });
  for (const s of both) {
    const z = s*21.46;
    // Hard points show in the gap between glacis and lower plates.
    for (const x of [-17.5,-8.1,1.12,10.7,19.6]) {
      plate(STEEL,[x,-7.22,z],2.08,8.4,3.23,chamfer);
      beam(HULL,[x-.51,-3.56,z],[x+.98,-2.03,19.37*s],1.14,1.77,seam);
    }
    // Long rocker panel. A torn inspection cover on the port side exposes
    // the second coolant return. No mirrored service damage.
    plate(VENT,[-4.21,-6.53,z],25.36,4.02,1.4,{uv:full});
    for (const [lo,hi] of [[-21.76,-.49],[1.94,s>0 ? 24.07 : 19.3]]) {
      const dz = s*22.86;
      const a = lo<0;
      beam(HULL,[lo,-7.42,dz],[hi,-7.42,dz],3.25,6.92,
        { cut:.26, endWidth:a?3.31:3.06, edge:STEEL, cap:a?HULL:VOID });
      // The identification stripe follows the belt onto its top ledge.
      const x = a ? -12.43 : 4.88;
      const ox = a ? 1.15 : -1.15;
      beam(OXIDE,[x-1.84,-7.42,dz],[x+1.84,-7.42,dz],3.35,7.02,
        { cut:.255, cap:OXIDE });
      plate(CHALK,[x+ox*2,-7.43,s*24.491],.38,5.5,.071);
      plate(HULL,[x+ox*2,-3.914,dz],.51,.128,1.97);
      plate(CHALK,[x+ox*2,-3.865,dz],.35,.09,1.67);
      const place = a ? -6.31 : 13.41;
      plate(VOID,[place,-6.99,s*24.44],6.87,2.92,.12);
      const label = (dx,dy) => V(place+s*dx,-6.99+dy,s*24.526);
      g.quad(a ? NO13 : VENT, label(-3.31,1.33),label(3.31,1.33),
        label(3.31,-1.33),label(-3.31,-1.33),full,V(0,0,s));
      plate(STEEL,[place,-5.17,s*24.42],7.03,.24,.18);
    }
    if (s===-1) {
      beam(OXIDE,[19.7,-6,-22.6],[27.54,-4.97,-23.16],.93,3.06,
        {endWidth:.46, endHeight:1.16, edge:STEEL,cut:.16});
      beam(STEEL,[19.2,-8.1,-22.63],[23.54,-9.13,-23.92],.71,1.5,{ endHeight:.15 });
    }
    plate(HULL,[0,-8.63,z*1.041],2.62,3.67,2.96,chamfer);
    plate(LIFT,[.4,-8.41,23.93*s],1.6,2.02,.14,{uv:full});
    beam(STEEL,[-18.65,-11.27,18.21*s],[20.94,-11.73,18.21*s],1.1,1.16,chamfer);
    for(const x of [-12.81,4.31]) {
      beam(OXIDE,[x,-11.68,20.32*s],[x,-14.97,11.48*s],2.45,.76,{ ...chamfer, edge:OXIDE });
    }
    plate(VENT,[2.94,-15.16,s*6.01],15.8,.54,4.52, {uv:full});
    beam(HULL,[-17.2,-14.35,s*2.27],[22.26,-15.16,s*2.27],1.55,1.16,seam);
  }
}

// Hangar shutters, casemates and the stump of the secondary conning tower.
// The escape route disappears into the severed deck at the other end.
function citadel(g) {
  const { beam, plate, lathe, cable } = g;
  beam(HULL,[-12.1,.04,0],[-6.53,1.07,0],17.6,2.57,
    { endWidth:22.65,endHeight:6,cut:.29,edge:STEEL });
  plate(HULL,[8.38,1.07,0],29.82,6,22.65,{...seam,cap:VOID});
  // The drive return is a set of three louvres sharing one mounting plate.
  plate(VOID,[-17.74,-.52,0],9.4,2.02,13.51,dark);
  for (const z of [-4.1,0,4.1])
    plate(VENT,[-17.82,.56,z],7.71,.37,3.25,{uv:full,cap:STEEL});
  for (const x of [-22,-13.4]) plate(STEEL,[x,.37,0],.62,.74,12.88,panel);

  for (const s of both) {
    // Low cheek and scuppers. The ring gears sit on angled mountings, with
    // one gun knocked back into its collar.
    for (const x of [-13.55,-4.6,4.35,13.3,22.25]) {
      plate(HULL,[x,-.52,s*15.3],8.47,.89,6.78,{...seam,edge:HULL});
      beam(STEEL,[x-2.2,-.19,s*18.58],[x+3.63,-.12,s*18.58],.48,.57,{ cut:.22 });
    }
    for (const x of [-2.2,17.39]) {
      plate(VENT,[x,2.1,s*11.32],6.72,1.92,.25,{uv:full});
      beam(OXIDE,[x-3.82,3.61,s*10.22],[x+3.82,3.61,s*10.22],.82,.6,chamfer);
    }
    const p = V(8.83,-.4,s*14.96);
    lathe(p,UP,[[0,2.76],[.78,2.71,HULL],[1,2.34,STEEL],[1.32,2.21,VOID],
      [1.52,2.37,STEEL],[1.67,1.86,HULL],[1.67,.4,VOID]],12);
    const broken = s === -1;
    beam(broken?OXIDE:HULL,[7.04,1.14,s*14.96],[10.14,1.62,s*14.96],3.13,1.93,
      { ...seam,endWidth:2.34 });
    for (let i=0;i<2;i++) {
      const z = 14.3+i*1.26;
      beam(STEEL,[9.24,1.68,s*z],[broken?11.84:14.38,broken?1.44:2.56,s*z],.53,.52,
        {endWidth:.39,endHeight:.39,cap:VOID});
    }
    // Roof slats leave the two large navy hatches clear of extra hardware.
    plate(VOID,[.25,4.1,s*6.33],11.47,.36,5.24,dark);
    plate(HULL,[.25,4.4,s*6.33],10.95,.44,4.73,panel);
    plate(OXIDE,[-3.06,4.65,s*6.33],2.14,.15,4.37);
    plate(CHALK,[-1.65,4.65,s*6.33],.21,.16,4.37);
    plate(MARK,[3.48,4.65,s*6.42],1.84,.21,2.02);
    for (const x of [-4.77,-.87,4.95])
      beam(STEEL,[x,4.26,s*8.54],[x+.64,4.26,s*8.54],.85,.79,seam);
  }
  // The lower level has one run of amber ports still on battery power.
  plate(HULL,[17.17,6.3,0],13.8,5.44,15.9,seam);
  plate(VOID,[17.22,8.74,0],13.77,1.81,14.81,dark);
  for (const s of both) {
    for (let i=0;i<6;i++) {
      plate(i===4 && s>0 ? HOT : GLASS, [11.98+i*2.04,8.65,s*7.411],1.72,.77,.26);
      if (i%2===0) plate(STEEL,[12.97+i*2.04,8.51,s*7.4],.23,1.84,.34);
    }
    plate(ENAMEL,[17.93,6.04,s*7.99],5.08,1.57,.18,{uv:white});
    plate(OXIDE,[14.29,6.04,s*7.99],1.52,1.57,.18);
  }
  plate(STEEL,[17.22,9.35,0],14.31,.53,16.39,panel);
  plate(HULL,[19.19,11.23,0],10.13,3.88,10.58,{ ...seam,cap:VOID });
  beam(VOID,[13.89,10.94,-4.24],[13.89,10.94,4.24],.78,1.67,dark);
  for (const s of both) {
    plate(GLASS,[18.15,11.38,s*5.29],6.41,1.07,.27,{uv:full});
    plate(STEEL,[17.34,11.32,s*5.44],.36,1.47,.15);
    plate(OXIDE,[20.52,12.91,s*3.64],6.25,.78,1.95,panel);
    for (const x of [16.39,19.81]) plate(VENT,[x,13.24,s*1.28],2.85,.58,1.81,{uv:full});
  }
  // A five-storey silhouette is sold by the thin aerial and the snapped
  // stay. The collision section retains the tip of the navigation light.
  lathe([19.22,13.17,0],UP,[[0,1.32],[1.37,.83,HULL],[1.6,.94,STEEL],
    [1.8,.46,STEEL],[6.53,.27,HULL],[6.82,.45,STEEL],[7.86,.42,HULL],[7.97,.56,STEEL]],8);
  beam(VOID,[19.19,16.21,-3.38],[19.19,16.21,3.38],1.55,1.61,seam);
  for(const s of both) {
    plate(STEEL,[19.19,16.21,s*2.91],1.69,1.81,.5,seam);
    beam(OXIDE,[19.2,18.87,0],[19.21,16.61,s*2.97],.21,.21);
  }
  plate(ALARM,[19.19,21.356,0],.79,1,.79,panel);
  const base = [-6.65,4,-5.82];
  lathe(base,UP,[[0,.81],[.85,.77,HULL],[1.13,.29,STEEL],[4.69,.21,STEEL],[5.13,.2,OXIDE]],7);
  beam(STEEL,[-6.65,9.03,-5.82],[-9.24,10.89,-6.5],.28,.3,{endWidth:.14});
  cable(VOID,[-9.08,10.77,-6.5],[-12.12,2.31,-5.53],[-2.24,-1.3,-.48],.22,6);
}

// Tearing follows the ribs. An intact circular service collar and its
// severed feed sit above a crushed lower deck with the tunnel exposed.
function fracture(g) {
  const { beam, plate, cable, lathe } = g;
  plate(VOID,[23.63,-5.01,0],2.15,19.45,38.61,{cut:.39});
  plate(VENT,[24.45,-3.86,2.96],.87,9.81,27.5,{cap:VENT,capUV:full});
  for (const y of [-11.6,-3.52,3.41])
    beam(STEEL,[24.77,y,-16.1],[24.92,y+.3,16.72],1.09,.71,chamfer);
  for (const z of [-14.73,-7.94,3.02,10.32,15.8])
    beam(VOID,[24.96,-12.21,z],[25.13,1.68,z+.55],1.88,1,seam);
  // Severed reactor trunk. The outer jacket broke behind the spring
  // collar. A ring of dark ceramic teeth survives at the interface.
  const socket = V(24.56,-4.97,2.14);
  lathe(socket,X,[[0,6.15],[1.1,6.15,HULL],[1.41,5.84,STEEL],[1.55,4.82,VOID],
    [2.56,4.82,VENT],[2.8,5.12,OXIDE],[3.73,5.12,HULL],[3.93,4.73,STEEL],
    [3.93,3.87,HULL],[3.64,3.57,STEEL],[1.77,3.46,VOID]],16);
  beam(VOID,[25.39,-4.97,2.14],[26.45,-4.97,2.14],7.49,7.41,{cut:.32});
  for (let i=0;i<8;i++) {
    const u = V(0,Math.cos(TAU*i/8),Math.sin(TAU*i/8));
    const p=(x,r)=>socket.clone().add(V(x,0,0)).addScaledVector(u,r);
    beam(i===6?OXIDE:STEEL,p(1.21,5.35),p(3.98,4.74),.83,.65,{cap:HULL,up:u});
    if (i===2 || i===3) continue;
    beam(i%2?OXIDE:HULL,p(2,3.06),p(4.38+(i%3)*.8,2.97),1.54,.89,
      { up:u,endWidth:.78,endHeight:.43,cap:STEEL });
  }
  // Residual light from an open companionway. It is a room away
  // from the outer hull so it appears as a slit at glancing angles.
  plate(HULL,[25.14,6.16,1.62],1.65,6.75,12.02,panel);
  plate(VOID,[25.92,6.1,.79],1.1,4.84,4.4,{cut:.19});
  plate(CAUTION,[26.39,8.63,.79],.58,.58,5.12,{cap:CAUTION,capUV:full});
  plate(HOT,[26.51,7.89,.79],.12,.29,2.53);
  for (const s of both) {
    plate(STEEL,[26.34,5.75,.79+s*2.42],.85,5.38,.37);
    plate(VENT,[25.52,5.17,5.68*s],1.51,3.7,2.87,{cap:VENT,capUV:full});
  }
  // The two sides did not let go together. Pale necks of drawn-out
  // metal turn into sharp blades, then reveal the darker underside.
  for(const [y,z,len,dy,dz,w,finish] of [
    [ 8.7,-4.8,12.45,1.22, -2.16,4.53,HULL],
    [ 8.1, 4.6, 6.5,-1.36,3.61,3.53,OXIDE],
    [ 2.6,-9.1, 7.6,3.2,-5.3,3.76,HULL],
    [-1.9,-15, 5.1,1.52,-4.62,4.29,STEEL],
    [-9.3,-16.8,11.28,-2.5,-2.69,4.01,OXIDE],
    [-12.1,-9.41,5.73,-6.79,1.8,3.76,HULL],
    [-13.71,-6.6,4.97,-8.03,.47,3.61,STEEL],
    [-13.73,5.08,6.08,-5.88,1.09,4.51,HULL],
    [-10.51,13.33,9.91,-5.76,.32,5.15,STEEL],
    [-4.45,17.71,6.6,-.17,4.17,3.67,OXIDE],
    [.29,12.76,5.08,3.12,4.82,3.19,HULL],
  ]) {
    const up = V(0,y+5,z).normalize();
    const a=V(22.52,y,z), b=V(24+len*.44,y+dy*.31,z+dz*.57), c=V(24+len,y+dy,z+dz);
    beam(finish,a,b,w,.75,{up, endWidth:w*.85,edge:STEEL,cut:.11});
    beam(finish,b,c,w*.86,.61,{up,endWidth:w*.18,endHeight:.22,cap:STEEL});
    beam(VOID,a.clone().addScaledVector(up,-.62),b.clone().addScaledVector(up,-.45),
      .68,.78,{up,endHeight:.41,cap:STEEL});
  }
  // Common feed, two separated conductors and a sheared lifting cradle.
  for (const s of both) {
    const p=V(30.82,-4.93,12.81*s);
    cable(OXIDE,[24,-1.28,8.96*s],p,[.32,-2.36,.88*s],.58,5);
    cable(STEEL,[23.84,-2.61,9.31*s],p,[-.37,-1.14,-.31*s],.34,5);
    beam(HULL,p,V(31.37,-5.76,s*12.46),1.48,1.21,chamfer);
    beam(STEEL,[23.28,-12.26,s*6.54],[27.1,-18.2,s*8.3],1.31,1.84,seam);
    beam(HULL,[26.8,-17.75,s*8.3],[28.39,-20.68,s*7.91],1.88,1.84,
      { ...chamfer,endWidth:1.03,endHeight:1.08 });
    plate(OXIDE,[27.84,-18.99,s*8.16],1.23,1.76,2.11,panel);
  }
  cable(VOID,[25.32,-8.62,7.13],[28.1,-19.43,-7.78],[1.51,-5.21,-1.38],.31,8);
  cable(STEEL,[26.47,-10.93,-.59],[28.2,-17.9,-7.66],[1.3,-3.62,2.82],.28,6);
}

export function corvetteDrive(g) {
  chassis(g);
  driveCradle(g);
  citadel(g);
  fracture(g);
}
