// Pressure plumbing for the Ilex Ark and its jettisoned seed banks.
// Keep the leaves under the crown of the glass ribs. Each pod takes all
// its own hardware away with the original release pivot.
import { Matrix4, Vector3 } from 'three';

const sides = [-1,1];

// The old opaque sprigs are fifteen heavily bevelled rectangular rods.
// Retire the sprigs and mullions separately. The sprigs share a finish
// with the belly and coaming. The mullions share the pressure vessel.
function removeTrayDetail(node, select) {
  const p = node.getMesh().listPrimitives()[0];
  const m = new Matrix4().fromArray(node.getWorldMatrix());
  const pos = p.getAttribute('POSITION'), point = new Vector3();
  const beds = Array.from({length:pos.getCount()}, (_,i) =>
    select(point.fromArray(pos.getElement(i, [])).applyMatrix4(m)));
  const indices = p.getIndices(), old = indices.getArray(), kept = [];
  for (let i=0; i<old.length; i+=3) {
    const a = beds[old[i]], b = beds[old[i+1]], c = beds[old[i+2]];
    if (a !== b || b !== c) throw new Error('Ilex planting beds are no longer separate from the coaming');
    if (!a) kept.push(old[i],old[i+1],old[i+2]);
  }
  if (!kept.length || kept.length === old.length) throw new Error('Missing Ilex planting bed');
  p.setIndices(indices.clone().setArray(new old.constructor(kept)));
}

function seedBank(get, level, nodeAt, prefix, x, z) {
  const dark = get(prefix+'MechanicalDark'), lime = get(prefix+'Hull');
  removeTrayDetail(nodeAt(prefix+'MechanicalDark'), p => p.y > 1.90);
  // Near and medium exports use hundreds of faces on the four thin
  // mullions. Keep the original endpoints and replace the bevels.
  if (level < 2) {
    const bars = prefix ? lime : get('Armor', true);
    if (prefix) {
      removeTrayDetail(nodeAt(prefix+'Hull'), p => {
        const d = Math.abs(p.x-x);
        // At the keel centre the pressure vessel itself crests at y=1.9.
        // All mullion vertices lie on the two ends of their extrusion.
        return p.y > 1.89 && Math.abs(p.z-z) > 1.2 && Math.abs(p.z-z) < 1.3
          && (Math.abs(d-2)<.06 || Math.abs(d-.7)<.06);
      });
    }
    for (const dx of [-2,-.7,.7,2]) bars.box([x+dx,1.94,z],[.105,.08,2.56]);
  }
  // Three occupied trays. A folded blade catches the light on just one
  // half, and the tips lean towards the warm edge of the glass.
  for (const row of [-1,0,1]) {
    const u = x+row*1.35, lean = row<0 ? -1 : 1;
    dark.box([u,1.928,z],[.069,.038,1.62]);
    const count = [row === 0 ? 6 : 5,4,3][level];
    for (let i=0; i<count; i++) {
      const s = (i%2 ? -1 : 1)*lean;
      const reach = .495-.055*((i+row+2)%3);
      const v = z+.66+.042*row-i*1.15/(count-1);
      const root = [u,1.932,v], tip = [u+s*reach,1.924,v-.396];
      const rib = [u+s*reach*.47,1.966,v-.14];
      const point = (a,b) => [u+s*reach*a,1.924,v+b];
      if (level === 2) {
        const blade = [root,point(.7,-.02),tip,point(.23,-.27)];
        dark.face(s>0 ? blade : blade.reverse());
        continue;
      }
      const leaf = [root, point(.42,-.012), point(.74,-.087), tip, point(.51,-.273), point(.2,-.217)];
      if (s<0) leaf.reverse();
      for (let k=0; k<leaf.length; k++) {
        const surface = k===(s>0 ? 2 : 1) && i!==0 ? lime : dark;
        surface.face([leaf[k],leaf[(k+1)%leaf.length],rib]);
      }
    }
  }

  for (const s of sides) {
    // End bonnets clear the original lifting collars. Keep the loose
    // vault's envelope even when it tumbles end-on past the pilot.
    const rings = level === 2 ? [[4,1.26],[4.46,.91]] : [[3.96,1.21],[4.19,1.26],[4.46,.91]];
    if (s<0) rings.reverse();
    dark.radial(0,[x,0,z],rings.map(([d,r])=>[s*d,r]),[12,10,7][level]);
    if (level === 2) continue;
    for (const side of sides) {
      const top = [x+1.98*s,1.8,z+1.47*side];
      const bend = [x+2.22*s,1.12,z+2.23*side];
      dark.beam(top,bend,.172,1,5);
      const knee = [x+2.35*s,.24,z+2.37*side];
      dark.beam(bend,knee,.125,1,5);
      dark.beam(knee,[x+2.46*s,-.7,z+2.24*side],.13,1,5);
      if (level === 0) lime.beam([x+2.17*s,1.28,z+2.07*side],bend,.212,1,6);
    }
  }
}

function ark(get, level, nodeAt) {
  const dark = get('MechanicalDark'), shell = get('Hull');
  // At distance the reduced hatch roofs dip just below the nine
  // heat-return bars. Extend the feet to meet the roof, keeping their
  // original tops as the high point of the ship.
  if (level === 2) {
    const node = nodeAt('MechanicalDark');
    const m = new Matrix4().fromArray(node.getWorldMatrix());
    const local = m.clone().invert(), point = new Vector3();
    const pos = node.getMesh().listPrimitives()[0].getAttribute('POSITION');
    for (let i=0; i<pos.getCount(); i++) {
      point.fromArray(pos.getElement(i, [])).applyMatrix4(m);
      if (point.y < 3.67 || point.y > 3.695 || Math.abs(point.z) > .66) continue;
      point.y = 3.64;
      pos.setElement(i, point.applyMatrix4(local).toArray());
    }
  }
  let id = 0;
  for (const x of [-12,0,12]) {
    for (const s of sides) {
      seedBank(get,level,nodeAt,'MOTION_ILEX_VAULT_'+(++id)+'_',x,10*s);
      // A sheltered stem manifold with two exposed supply arms. Keep
      // both joints on the carrier side of the release sockets.
      if (level === 2) {
        shell.box([x,.08,4.55*s],[2.97,1.38,3.47]);
        continue;
      }
      const socket = [[2.91,1.74,.64,.38],[4.5,1.51,.84,.41],[5.25,1.47,.81,.42],[6.22,1.01,.54,.34]];
      if (s<0) socket.reverse();
      shell.section(2,[x,.08,0],socket.map(([d,...shape])=>[d*s,...shape]));
      dark.radial(1,[x,0,4.79*s],[[.74,1.14],[1.05,.94]],8);
      shell.radial(1,[x,0,4.79*s],[[1.04,.68],[1.21,.59]],8);
      dark.beam([x-.36,1.22,4.64*s],[x+.36,1.22,4.94*s],.087,1,4);
      for (const a of sides) {
        dark.beam([x+2.65*a,.52,2.14*s],[x+1.54*a,.24,5.92*s],.31,1,6);
        shell.beam([x+1.55*a,.05,6.77*s],[x+1.55*a,.05,7.27*s],.51,1,6);
      }
    }
    // The service lines disappear under the three pressure saddles.
    for (const s of sides) {
      const width = x<0 ? 3.74 : x===0 ? 3.55 : 3.16;
      const high = x<0 ? 3.16 : x===0 ? 3.31 : 2.99;
      const shoulder = [x,high-.37,s*width*.768], knee = [x,high*.53,s*width*.95];
      const crest = [x,3.26,s*1.24];
      if (level === 2) {
        dark.beam(crest,[x,.5,4.23*s],.48,1,4);
        continue;
      }
      dark.beam(crest,shoulder,.45,1,7);
      dark.beam(shoulder,knee,.46,1,7);
      dark.beam(knee,[x,.63,4.48*s],.44,1,6);
      if (level === 0) {
        shell.beam([x,shoulder[1]-.32,shoulder[2]+s*.17],shoulder,.515,1,7);
        dark.beam([x-2.17,high-.19,1.92*s],[x+2.17,high-.19,1.92*s],.172,1,6);
      }
    }
  }
}

export const seedBanks = [
  ['SF_SHIP_ILEX_ARK', ark],
  ['SF_PROP_ILEX_VAULT', (get, level, nodeAt) => seedBank(get,level,nodeAt,'',0,0)],
];
