// The fixed furnace behind Iron Maw's articulated shears. All iron stays
// on the back of the hull, clear of the throat and its two motion roots.
import { Matrix4, Vector3 } from 'three';
import { duct } from './fittingDuct.mjs';

// The drive block used to cap all three bells at x=-26.6. Its four
// bevelled corners are well outside the round liners. Bring just that
// back face inboard of the luminous cores at -25.56, leaving the front
// face seated in the hull and the drive sockets and liners where built.
function uncoverEngines(node) {
  const pos = node.getMesh().listPrimitives()[0].getAttribute('POSITION');
  const world = new Matrix4().fromArray(node.getWorldMatrix());
  const local = world.clone().invert(), p = new Vector3();
  for (let i=0; i<pos.getCount(); i++) {
    p.fromArray(pos.getElement(i, [])).applyMatrix4(world);
    if (p.x > -26 || Math.abs(p.z) < 14.6 || Math.abs(p.y-.5) < 3.9) continue;
    p.x += 1.24;
    pos.setElement(i, p.applyMatrix4(local).toArray());
  }
}

export function furnaceDeck(get, level, nodeAt) {
  uncoverEngines(nodeAt('MechanicalDark'));
  const bone = get('Hull'), steel = get('Mechanical'), soot = get('MechanicalDark');
  const red = get('Livery');
  // Three independent cast seats. Leave the hot band and the gaps in
  // the spark arrestors open. The aft seat has a primer-red repair.
  for (const z of [-5, 0, 5]) {
    const x = z ? -11 : -15;
    const seat = level === 2 ? [[9.43,3.32], [10.31,2.04], [9.43,1.85]] : [
      [9.48,3.14], [9.93,2.95], [10.24,2.11], [9.48,1.91],
    ];
    duct(z ? steel : red, [x,0,z], seat, [12,8,6][level], 0, 2*Math.PI, 1);
    if (level === 0) {
      for (const side of [-1,1]) {
        bone.box([x,10.02,z+side*2.59], [.81,.3,.62]);
      }
    }
  }
  // Keep a dark lip around the newly exposed cores. This leaves around
  // half of the hot face visible from dead aft without touching its light.
  for (const z of [-9,0,9]) {
    const liner = level === 2 ? [[-26.26,3.2], [-25.84,3.01], [-26.13,1.86]] : [
      [-26.31,3.18], [-25.78,3.04], [-25.78,1.82], [-26.31,2.02],
    ];
    duct(steel, [0,.5,z], liner, [12,8,6][level]);
  }
  if (level > 0) {
    soot.box([-18.99,7.95,-13.57],[3.1,.37,.4]);
  }
  // Side windows used to sit out in space where the hull tapers away.
  if (level === 2) {
    steel.beam([-16,7.29,11],[-16,11.4,11],.15,1,4);
    steel.beam([-14,12.04,0],[-14,12.57,0],.16,1,4);
  }
  for (const s of [-1,1]) {
    steel.beam([-20.7,4.84,14.1*s],[-22,6.29,15.2*s],.54,1,5);
    if (level === 1) {
      soot.box([-4.8,7.38,8*s],[3.26,.16,3.81]);
    }
    if (level < 2) {
      soot.section(2,[-3.5,2.4,20.39*s],[
        [-1.065,5.48,.51,.23],[1.065,5.48,.51,.23],
      ]);
    }
    // Blast shutters form two banks swept aft into the drive housing.
    // Keep daylight between the vanes and the casing of the next stack.
    const z = 5.94*s;
    if (level === 2) {
      steel.box([-16.85,9.96,z],[3.78,1.08,4.8]);
      continue;
    }
    steel.section(1,[-16.85,0,z], [
      [9.42,2.19,2.92,.59],[9.92,2.03,2.65,.48],
    ]);
    soot.box([-16.85,9.94,z],[3.28,.2,4.52]);
    for (const dx of [-1.18,-.23,.72]) {
      const x = -16.85+dx;
      steel.sweep(2,[x,0,z],[-2.31,2.31].map(d=>[d,[
        [-.21,9.96], [.28,9.96], [.57,10.72], [.16,10.72],
      ]]));
    }
    // A pair of diagonal pipes runs down the stepped back to the three
    // engine bells. Ferrules sit on the pipe, clear of the stern face.
    const end = [-24.66,4.49,8.95*s];
    const start = [-18.92,9.71,7.46*s];
    steel.beam(start,end,.76,1,level === 0 ? 8 : 5);
    const lerp = t => start.map((v,i) => v+(end[i]-v)*t);
    for (const t of [.14,.77]) bone.beam(lerp(t),lerp(t+.083),.93,1,6);
    // The throat side of each shoulder is a field-replaceable cheek.
    // Set the lifting recess on the bone without crossing the trim.
    soot.section(1,[-.45,0,16.1*s],[[6.19,1.58,3.22,.54],[6.65,1.31,2.89,.41]]);
    for (const k of [-1,0,1]) {
      const out = (16.1+k*1.79)*s;
      (s<0 && k===1 ? red : steel).beam([-1.52,6.72,out+.33*s],[.62,6.72,out-.33*s],.41,1,5);
    }
  }
}
