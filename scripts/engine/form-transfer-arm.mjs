//   node scripts/engine/decimate-place-lods.mjs --only=place_transfer_arm
// Keep Forge's boom, reach, lamp glass and grapple jaws on their original axes.
import { fabrication, flat, retain, writeStock } from './place-stock.mjs';

const FRAME = 'Armor', AGED = 'Hull_aged', CAB = 'Hull';
const STEEL = 'Mechanical', SEAL = 'MechanicalDark', STRIPE = 'Warning';

function base(g, footY, reach, near) {
  // The four pads take the ground load. The casting clears their sole by
  // 16 cm, leaving a dark undercut instead of five competing bottom faces.
  const deck = flat(-2, 1.775, 0, 2.5, 2.2, .14);
  const pan = flat(-2, .16, 0, 2.44, 2.11, .22);
  g.face(FRAME, pan.slice().reverse());
  g.join(FRAME, pan, deck);
  g.face(FRAME, deck);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = -2 + sx * 1.838, z = sz * (reach[sz > 0 ? 1 : 0] - .6);
    const pad = flat(x, footY, z, .7, .6, near ? .135 : 0);
    const neck = flat(x, .73, z, .665, .51, near ? .11 : 0);
    g.face(AGED, pad.slice().reverse());
    g.join(AGED, pad, neck);
    g.face(STEEL, neck);
    if (near) {
      g.slab(STEEL, x, .42, z + sz * .545, .78, .35, .064);
      g.slab(STRIPE, x, .42, z + sz * .578, .38, .15, .042);
    }
  }
  // A pair of inspection hatches between the feet, away from the two
  // original amber runs on top of the casting.
  for (const side of [-1, 1]) {
    g.slab(STEEL, -2, 1.02, side * 2.156, 2.12, .91, .09);
    g.slab(SEAL, -2, 1.02, side * 2.207, 1.79, .65, .078);
    if (near) for (const x of [-2.65, -1.35]) g.slab(AGED, x, 1.02, side * 2.24, .13, .81, .09);
  }
}

function turntable(g, near) {
  const n = near ? 20 : 10;
  const ring = (r, y) => Array.from({ length: n }, (_, i) => {
    const a = i * 2 * Math.PI / n;
    return [-2 + r * Math.cos(a), y, -r * Math.sin(a)];
  });
  // Keep the illuminated original 2.45–2.75 m collar visible all around.
  let rim = ring(1.73, 1.766);
  function turn(material, r, y) {
    const next = ring(r, y);
    g.join(material, rim, next);
    rim = next;
  }
  turn(STEEL, 1.69, 1.99);
  // Seat both ends of the recessed glass without a dark cylinder eclipsing it.
  turn(FRAME, 1.7, 2.456);
  turn(SEAL, 1.62, 2.478);
  turn(SEAL, 1.62, 2.722);
  turn(FRAME, 1.7, 2.744);
  turn(FRAME, 1.71, 3.31);
  turn(STEEL, 1.85, 3.42);
  const band = ring(1.85, 3.94);
  for (let i = 0; i < n; i++) {
    const j = (i+1) % n;
    g.face(near && i % 2 ? FRAME : STRIPE, [rim[i], rim[j], band[j], band[i]]);
  }
  rim = band;
  turn(SEAL, 1.74, 4.04);
  turn(STEEL, 1.76, 4.24);
}

function cabin(g, near) {
  // A recessed service door and a visor over the existing warm window.
  g.slab(CAB, -.6, 5.87, 1.3, 1.8, 1.77, 1.6, near ? .16 : 0);
  g.slab(SEAL, -.6, 6.1, 2.096, 1.36, .97, .108);
  g.slab(STEEL, -.6, 6.704, 1.31, 1.94, .155, 1.87, near ? .14 : 0);
  if (near) {
    g.slab(SEAL, -.6, 6.12, 2.196, .063, .89, .074);
    g.slab(STEEL, .3, 5.8, 1.35, .076, 1.2, .85);
    g.slab(STRIPE, .344, 5.81, 1.63, .082, .27, .083);
  }
  // Replace the rear block with a restrained stack of removable weights.
  g.slab(SEAL, -4.4, 5.6, 0, 1.77, 2, 2.84);
  for (const y of [4.94, 5.6, 6.26]) g.slab(AGED, -4.4, y, 0, 2, .585, 3, near ? .12 : 0);
  g.slab(STRIPE, -5.4, 5.6, 0, .3, 1.2, 3.1);
  if (near) for (const side of [-1, 1]) {
    g.slab(STEEL, -4.04, 5.6, side * 1.51, .23, 2.04, .125);
    g.slab(AGED, -4.04, 5.6, side * 1.58, .13, .31, .075);
  }
}

function tackle(g, near) {
  // The vertical wire was a heavily bevelled cylinder inside the wrist.
  // Leave the ends captured in the two sockets and keep the drop centred.
  const n = near ? 8 : 6;
  const section = y => Array.from({ length: n }, (_, i) =>
    [16.4 + .12 * Math.cos(i * 2 * Math.PI / n), y, -.12 * Math.sin(i * 2 * Math.PI / n)]);
  g.join(SEAL, section(6.95), section(8.42));
  g.bar(SEAL, [-1.6,6.8,-.68], [15.81,9.26,0], .1);
  g.slab(STRIPE, 16.4, 6.45, 0, 1.8, .6, 1.8, .19);
  g.slab(SEAL, 16.4, 6.79, 0, 1.66, .15, 1.66, .13);
  const shoulder = flat(16.4, 7.05, 0, .48, .48);
  g.join(STRIPE, flat(16.4, 6.83, 0, .785, .785), shoulder);
  g.face(STRIPE, shoulder);
  g.slab(AGED, 16.4, 8.25, 0, .7, .31, .7);
  // Seat the hoist flood and the original red strobe on the wrist shell.
  g.slab(AGED, 16.8, 9.847, 0, .47, .185, .47);
  g.slab(AGED, 15.56, 8.86, .806, .59, .17, .36);
  if (near) for (const side of [-1, 1]) {
    g.slab(AGED, 16.4, 6.41, side * .898, .53, .37, .09);
    g.slab(SEAL, 16.4, 6.41, side * .951, .18, .18, .076);
  }
}

export function formTransferArm(doc) {
  const nodes = doc.getRoot().listNodes();
  for (const level of [0, 1]) {
    const part = name => nodes.find(n => n.getName() === `LOD${level}_${name}`).getMesh().listPrimitives()[0];
    const near = !level, g = fabrication();
    const feet = part(AGED).getAttribute('POSITION'), bed = part(FRAME).getAttribute('POSITION');
    base(g, Math.min(feet.getMin([])[1], bed.getMin([])[1]), [-feet.getMin([])[2], feet.getMax([])[2]], near);
    turntable(g, near);
    cabin(g, near);
    tackle(g, near);
    retain(part(FRAME), g.stock[FRAME], (x, y) => y > 4.1);
    retain(part(STEEL), g.stock[STEEL], (x, y, z) => x > 15 || x >= 1.18 && x <= 2.01 && y >= 6.19 && z <= 1.31 && z >= .59);
    retain(part(SEAL), g.stock[SEAL], (x, y, z) => x > 15 && x < 15.58 && z > .54 && y > 8.22);
    writeStock(doc, part, g.stock);
  }
}
