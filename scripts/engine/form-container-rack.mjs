// The live Forge rack has seven loaded cells and two vacancies. Refit the
// external steel without re-exporting the loads, lamps or operator cab.
//   node scripts/engine/decimate-place-lods.mjs --only=place_container_rack
import { fabrication, flat, retain, writeStock } from './place-stock.mjs';

const WEB = 'Armor', STEEL = 'Mechanical', PAINT = 'Warning', SAFETY = 'Hull';
const COLS = [-3.7, 0, 3.7], FLOORS = [-3.92, -.32, 3.28], POSTS = [-5.55, -1.85, 1.85, 5.55];
const vacant = (x, y) => x === -3.7 && y === -.32 || x === 3.7 && y === 3.28;

function cradle(g, base, padDepth, side, near) {
  const z = side * 3.3;
  // The old beams, skid and all eight pads shared an underside. A separate
  // sole now sits beneath the crosshead and clears the lower occupancy lamps.
  g.slab(STEEL, 0, -4.075, z, 12.1, .13, .48, .09);
  for (const x of POSTS) {
    const pad = flat(x, -4.09, z, .35, padDepth);
    const sole = flat(x, base, z, .32, .32);
    g.face(WEB, sole.slice().reverse());
    g.join(WEB, sole, pad);
    const seat = flat(x, -3.81, z, .236, .235);
    g.join(STEEL, pad, seat);
    g.face(STEEL, seat);
    g.slab(WEB, x, 1.5, z, .345, 10.71, .344);
    g.slab(PAINT, x, -3.49, z, .406, .47, .402);
    g.slab(PAINT, x, 6.52, z, .406, .3, .402);
    if (near) for (const y of [-.32, 3.28]) {
      g.slab(STEEL, x, y, z, .468, .43, .39);
      g.slab(WEB, x, y, side * 3.501, .24, .23, .046);
    }
  }
  for (const y of [...FLOORS, 6.72]) {
    g.slab(WEB, 0, y, z, 11.4, .286, .28);
    if (near) g.slab(STEEL, 0, y-.114, side * 3.422, 11.19, .052, .074);
  }
  // Carry the original machined rail heads on a wider continuous bearing.
  // The truck wheels run at 7.09 and the bottom of the rail is at 6.94.
  g.slab(WEB, 0, 6.892, z, 11.94, .145, .255);
  if (near) for (const sign of [-1, 1]) g.slab(PAINT, sign * 5.84, 7.055, z, .21, .34, .34);
  if (side < 0) for (const x of COLS) for (const y of FLOORS) {
    g.slab(STEEL, x, y+.02, z-.144, .46, .2, .079);
    if (!vacant(x,y)) continue;
    for (const sign of [-1, 1]) g.slab(PAINT, x + sign * 1.15, y, z-.14, .35, .303, .085);
  }
}

function transverse(g, near) {
  for (const y of [...FLOORS, 6.72]) {
    for (const x of POSTS) g.bar(WEB, [x,y,-3.3], [x,y,3.3], .255, .26);
    if (y === 6.72) continue;
    for (const x of COLS) for (const sign of [-1, 1]) {
      const rail = x + sign * 1.15;
      g.bar(STEEL, [rail,y+.05,-3.3], [rail,y+.05,3.3], .2, .18);
      if (!near || vacant(x,y)) continue;
      // A keeper bridges the two lock rods on each door.
      for (const end of [-1, 1]) {
        g.slab(STEEL, x + sign * .48, y+1.22, end * 3.011, .66, .096, .172);
        g.slab(PAINT, x + sign * .76, y+1.22, end * 3.104, .135, .17, .055);
      }
    }
  }
  // The safety cages formerly had standoffs terminating in the open X.
  for (const x of [-5.55, 5.55]) {
    for (const z of [-.3, .3]) g.bar(STEEL, [x,-3.92,z], [x,6.72,z], .13);
    for (let i = 0; i < 3; i++) for (const sign of [-1, 1]) {
      g.bar(WEB, [x,FLOORS[i],sign * 3.3], [x,FLOORS[i+1] ?? 6.72,-sign * 3.3], .14, sign > 0 ? .136 : .165);
    }
  }
}

function ladder(g, side) {
  const x = side * 6.15;
  for (const z of [-.3, .3]) {
    g.slab(SAFETY, x, 1.625, z, .08, 11.39, .08);
    for (const y of [-2.12, -.02, 2.08, 3.58, 5.68]) {
      g.bar(SAFETY, [side*5.55,y,z], [x,y,z], .08);
    }
  }
  for (let i = 0; i < 28; i++) {
    const y = -3.77 + i * 10.79 / 28;
    g.bar(i % 5 === 0 ? STEEL : SAFETY, [x,y,-.3], [x,y,.3], .058);
  }
  // The three straps pick up ten hoops. Splay the returns back to the
  // rails rather than stopping just outside them. Mitre each corner.
  const back = side * 6.65;
  g.slab(SAFETY, back, 2.53, 0, .05, 8.15, .05);
  for (const z of [-.358, .358]) g.slab(SAFETY, side*6.39, 2.53, z, .052, 8.15, .052);
  for (let i = 0; i < 10; i++) {
    const y = -1.52 + .9 * i;
    const section = (u, z, a, b) => [[u-a,y-.025,z-b], [u-a,y+.025,z-b],
      [u+a,y+.025,z+b], [u+a,y-.025,z+b]];
    const p = section(back, -.42, -.025, side*.025);
    const q = section(back, .42, -.025, -side*.025);
    g.join(SAFETY, section(x, -.3, 0, side*.025), p);
    g.join(SAFETY, p, q);
    g.join(SAFETY, q, section(x, .3, 0, -side*.025));
  }
}

function winch(g, near) {
  // Two outboard cheeks on the trolley. The previous drum stopped inside
  // the closed carriage on both sides. Keep the fall of the original cables.
  for (const sign of [-1, 1]) {
    const ring = (out, r) => Array.from({ length: near ? 12 : 8 }, (_, i) => {
      const a = i * 2 * Math.PI / (near ? 12 : 8);
      return [3.7 + sign * out, 7.255 + r * Math.cos(a), -.8 + sign * r * Math.sin(a)];
    });
    const collar = ring(.474, .205), hub = ring(.5, .106);
    g.join(STEEL, ring(.37, .238), collar);
    g.join(STEEL, collar, hub);
    g.face(PAINT, hub);
  }
}

export function formContainerRack(doc) {
  const nodes = doc.getRoot().listNodes();
  for (const level of [0, 1]) {
    const part = name => nodes.find(n => n.getName() === `LOD${level}_${name}`).getMesh().listPrimitives()[0];
    const g = fabrication(), near = !level;
    const base = part(WEB).getAttribute('POSITION').getMin([])[1];
    const padDepth = part(STEEL).getAttribute('POSITION').getMax([])[2] - 3.3;
    for (const side of [-1, 1]) {
      cradle(g, base, padDepth, side, near);
      ladder(g, side);
    }
    transverse(g, near);
    winch(g, near);
    // Keep the internal door cages, cab, locking rods, hook and original lights.
    retain(part(WEB), g.stock[WEB], (x, y, z) => y > 7.68 || y > -3.8 && x < 5.37 && z < 3.015);
    retain(part(SAFETY), g.stock[SAFETY], x => x < 4.3);
    retain(part(PAINT), g.stock[PAINT], (x, y, z) => z < 2.08 && y < 6.55);
    retain(part(STEEL), g.stock[STEEL], (x, y, z) =>
      y > -3.65 && y < 6.55 && z > 2.93 && z < 3.065 || y > 6.91 && x > 5.2 && x < 5.9 ||
      y > 7.68 || x > 3.5 && x < 3.9 && y > 4.1 && y < 4.73 && z < 1.1);
    writeStock(doc, part, g.stock);
  }
}
