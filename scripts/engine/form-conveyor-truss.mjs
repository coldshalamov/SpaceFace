// Finish Forge's ore bridge after the far cut. Re-run from either an untouched
// export or the shipped source with:
//   node scripts/engine/decimate-place-lods.mjs --only=place_conveyor_truss
// Keep the socket tree, footprint, lamps, texture set and six material owners.
import { fabrication, flat, writeStock } from './place-stock.mjs';

const SHELL = 'Hull', WEB = 'Armor', STEEL = 'Mechanical', SEAL = 'MechanicalDark', OCHRE = 'Warning';
const slope = x => 1.4 + (x + 9.2) * 1.4 / 18.4;
// Stepped cartridge on each end of a through shaft. The old caps were
// coplanar with the belt stripe and the flat wall of the feed casting.
function cartridge(g, drive, side, near) {
  const x = drive ? 11.5 : -11.5, y = drive ? 5.4 : 4.2;
  const r = drive ? 1.09 : .87, z = drive ? 2.12 : 1.95;
  const n = near ? 16 : 8;
  const ring = (radius, h, segments = n) => Array.from({ length: segments }, (_, i) => {
    const a = (i + .5) * 2 * Math.PI / segments;
    return [x + r * radius * Math.cos(a), y + side * r * radius * Math.sin(a), side * (z + h)];
  });
  const rim = ring(1, .28), gap = ring(.76, .28), hub = ring(.47, .32);
  g.join(SEAL, ring(1.06, -.08), rim);
  g.join(STEEL, rim, gap, true);
  if (near) {
    const seat = ring(.66, .2);
    g.join(WEB, gap, seat);
    g.join(SEAL, seat, ring(.53, .2), true);
    g.join(STEEL, ring(.53, .2), hub);
  } else g.join(SEAL, gap, hub);
  g.face(drive ? WEB : STEEL, hub);
  if (near) {
    const socket = ring(.22, .375, 6);
    g.join(STEEL, ring(.28, .315, 6), socket);
    g.face(SEAL, socket);
    for (const i of [0, 4, 8, 12]) {
      const tick = ring(1.015, .285), inside = ring(.8, .285);
      g.face(i === 4 ? OCHRE : WEB, [tick[i], tick[i+1], inside[i+1], inside[i]]);
    }
  }
}

function endHouses(g, near) {
  // Feed hopper and discharge gearbox. Leave both original lower ports clear.
  g.slab(SEAL, -11.5, 1.24, 0, 3, 1.28, 2.6, .18);
  g.slab(WEB, -11.5, 3.36, 0, 4.6, 3.32, 4, .32);
  g.slab(STEEL, -11.5, 5.01, 0, 4.22, .18, 3.85, .22);
  g.slab(SEAL, -9.65, 1.63, 0, 1.24, 1.1, 3.72);
  g.slab(SEAL, 11.5, 1.96, 0, 4.92, .52, 4.02, .27);
  const foot = flat(11.5, 2.09, 0, 2.74, 2.26, .38);
  const top = flat(11.5, 6.42, 0, 2.47, 2.07, .32);
  g.face(STEEL, foot.slice().reverse());
  g.join(SHELL, foot, top);
  const roof = flat(11.5, 6.7, 0, 2.24, 1.84, .2);
  g.join(SHELL, top, roof);
  g.face(SHELL, roof);
  // Both half-bands terminate against the bearing housing, not across it.
  for (const side of [-1, 1]) {
    g.slab(OCHRE, 11.5 + side * 1.94, 5.6, 0, 1.82, .58, 4.52, .2);
    cartridge(g, true, side, near);
    cartridge(g, false, side, near);
    g.slab(WEB, 11.5, 3.11, side * 2.195, 3.43, 1.12, .17, .05);
    if (near) {
      for (const x of [10.1, 12.9]) g.slab(STEEL, x, 3.12, side * 2.3, .19, 1.28, .15);
      for (const h of [2.9, 3.15, 3.4]) g.slab(SEAL, 11.5, h, side * 2.29, 2.28, .108, .11);
      g.slab(OCHRE, -12.98, 3.5, side * 2.008, .37, 1.67, .09);
    }
  }
  g.slab(WEB, 11.5, 6.71, 0, 3.42, .19, 2.57, .26);
  g.slab(SEAL, 11.5, 6.81, 0, 2.91, .055, 2.16);
  if (near) for (let i = -3; i <= 3; i++) g.slab(STEEL, 11.5 + .375*i, 6.86, 0, .185, .115, 2);
  g.slab(STEEL, 11.5, 6.59, 2.04, .65, .54, .84);
}

function bridge(g, near) {
  for (const side of [-1, 1]) {
    const z = side * 1.6;
    for (const h of [0, 3.2]) g.bar(WEB, [-9.65, slope(-9.65)+h, z], [9.3, slope(9.3)+h, z], .34);
    for (let i = 0; i < 8; i++) {
      const a = -9.2 + 2.3 * i, b = a + 2.3;
      // Alternate flat and deep channel sections to nest at the joints.
      g.bar(STEEL, [a, slope(a)+(i%2)*3.2, z], [b, slope(b)+(1-i%2)*3.2, z], .22, i % 2 ? .24 : .2);
    }
  }
  for (let i = 1; i < 8; i++) {
    const x = -9.2 + 2.3 * i;
    g.bar(WEB, [x,slope(x),-1.6], [x,slope(x),1.6], .19);
    if (near) g.bar(WEB, [x,slope(x)+3.2,-1.6], [x,slope(x)+3.2,1.6], .2);
  }
  g.slab(SEAL, 0, 2.6, 0, 18.6, .5, 1.2);
}

function supports(g, near, floor, spread) {
  for (const x of [-4.5, 4.5]) {
    g.bar(WEB, [x,.72,-3.5], [x,.72,3.5], .3);
    g.bar(STEEL, [x,3.33,-1.6], [x,3.33,1.6], .38);
    for (const side of [-1, 1]) {
      const z = side * 1.6;
      g.slab(WEB, x, (.75 + floor)/2, side * (spread-.7), 3.2, .75-floor, 1.4, near ? .18 : 0);
      g.slab(STEEL, x, .79, side * 3.46, 2.88, .22, 1.04);
      g.bar(WEB, [x,slope(x),z], [x,slope(x)+3.2,z], .41, .31);
      g.slab(STEEL, x, 3.29, z, .87, .63, .82);
      if (near) g.slab(OCHRE, x, 3.3, side * 2.015, .46, .31, .065);
      for (const sign of [-1, 1]) {
        const ankle = x + sign * 1.05;
        g.bar(STEEL, [ankle,.7,side * 3.46], [x,3.4,z], .39);
        if (near) g.slab(WEB, ankle, .95, side * 3.37, .65, .4, .73);
      }
    }
  }
}

function feedLine(g) {
  // The five work lights share a festoon feed. Run the cable through their
  // brackets, with enough slack between them to remove a cover for service.
  let end;
  function to(x, y) {
    const section = [[x,y-.048,1.65], [x,y+.048,1.65], [x,y+.048,1.75], [x,y-.048,1.75]];
    if (end) g.join(STEEL, end, section);
    end = section;
  }
  to(-9.67, 4.8);
  for (let i = -2; i <= 2; i++) {
    const x = i * 3.8;
    to(x, 6.39);
    if (i < 2) {
      to(x + 1.36, 5.93);
      to(x + 2.44, 5.93);
    }
  }
  to(9.42, 5.95);
}

function gallery(g, near) {
  g.slab(WEB, 0, 5.6, 0, 19, 1.7, 2.4);
  g.slab(SEAL, 0, 6.59, 0, 19.18, .31, 2.8);
  if (near) feedLine(g);
  for (let i = -2; i <= 2; i++) {
    const x = i * 3.8;
    g.slab(STEEL, x, 6.765, 0, 3.59, .17, 2.28, near ? .18 : 0);
    if (near) {
      g.slab(WEB, x, 6.85, 0, 2.87, .06, 1.62);
      g.slab(SEAL, x + 1.29, 6.895, 0, .11, .055, 1.21);
    }
    if (!(i % 2)) {
      // Painted belt direction survives at the wing tier.
      const y = near ? 6.887 : 6.858;
      for (const s of [-1, 1]) {
        const ink = [[x+.08,y,0], [x-.44,y,s*.63], [x-.05,y,s*.63], [x+.47,y,0]];
        g.face(OCHRE, s > 0 ? ink : ink.reverse());
      }
    }
    // A cantilever carries the existing beacon out beyond the roof lip.
    g.bar(STEEL, [x,5.78,1.085], [x,6.31,1.7], .28, .27);
    g.slab(WEB, x, 6.78, 1.7, .24, 1.34, .24);
    if (near) g.slab(OCHRE, x, 7.25, 1.7, .38, .17, .38);
  }
}

export function formConveyorTruss(doc) {
  const nodes = doc.getRoot().listNodes();
  for (const level of [0, 1]) {
    const part = name => nodes.find(n => n.getName() === `LOD${level}_${name}`).getMesh().listPrimitives()[0];
    const near = !level, g = fabrication();
    const column = part(WEB).getAttribute('POSITION');
    endHouses(g, near);
    bridge(g, near);
    supports(g, near, column.getMin([])[1], column.getMax([])[2]);
    gallery(g, near);
    writeStock(doc, part, g.stock);
  }
}
