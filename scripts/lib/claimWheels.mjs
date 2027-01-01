import { Matrix4, Vector3 } from 'three';
import { expandPositionRange } from './shipTierSurfaces.mjs';

import { duct } from './fittingDuct.mjs';

// In the original export the final spoke endpoint overwrote the crew
// cabin's location. That embeds the whole cabin in the refinery tanks or
// bastion turret. Recover those two original lower-rim stations, moving
// only the welded cabin surfaces. Never move an object origin or socket.
const spoke = 13.5 / Math.SQRT2;
function cabinSurface(part, point, scale) {
  const u = point.x - spoke, v = point.y + spoke, z = point.z;
  if (part === 'Hull' || part === 'Livery') {
    return Math.abs(u) < 10.6 * scale && Math.abs(v) < 7.8 * scale && z < -1.85;
  }
  if (part === 'Lights_Warm') {
    return Math.abs(u) < 8 * scale && Math.abs(v) < 4 * scale && Math.abs(z + 2.15 + 9 * scale) < .12;
  }
  const mast = Math.abs(u + 6 * scale) < .5 && Math.abs(v - 5 * scale) < .65
    && z < -1.9 - 9 * scale && z > -2.5 - 11.2 * scale;
  if (part !== 'Armor') return mast;
  return mast || (Math.abs(u) < 6.8 * scale && Math.abs(v) < 4.8 * scale
    && Math.abs(z + 2.8 + 9 * scale) < .8 * scale + .05);
}

function seatCabin(nodeAt, scale, u, v) {
  const parts = ['Lights_Warm'];
  if (u !== spoke) parts.push('Hull', 'Armor', 'Livery', 'Mechanical', 'Beacon_Amber');
  for (const part of parts) {
    const node = nodeAt(part), p = node.getMesh().listPrimitives()[0];
    const world = new Matrix4().fromArray(node.getWorldMatrix());
    const local = world.clone().invert(), point = new Vector3();
    const pos = p.getAttribute('POSITION'), selected = new Uint8Array(pos.getCount());
    for (let i = 0; i < selected.length; i++) {
      point.fromArray(pos.getElement(i, [])).applyMatrix4(world);
      selected[i] = cabinSurface(part, point, scale) ? 1 : 0;
    }
    // A nearby brace can cross the search box. Keep its entire surface
    // fixed and reject any topology change that would stretch a seam.
    const ids = p.getIndices().getArray(), used = new Uint8Array(selected.length);
    for (let j = 0; j < ids.length; j += 3) {
      const a = ids[j], b = ids[j + 1], c = ids[j + 2];
      const flag = selected[a] && selected[b] && selected[c] ? 1 : 2;
      used[a] |= flag;
      used[b] |= flag;
      used[c] |= flag;
    }
    if (used.includes(3)) throw new Error('Cabin shares a seam with ' + node.getName());
    if (!used.includes(1)) continue;
    expandPositionRange(p);
    const out = p.getAttribute('POSITION');
    for (let i = 0; i < used.length; i++) {
      if (used[i] !== 1) continue;
      point.fromArray(pos.getElement(i, [])).applyMatrix4(world);
      point.x += u - spoke;
      point.y += v + spoke;
      if (part === 'Lights_Warm') {
        // Move the existing glazing through the weather shield.
        if (scale === 1) point.x = u + (point.x - u) * .78;
        point.z -= .65 + .8 * scale;
      }
      out.setElement(i, point.applyMatrix4(local).toArray());
    }
  }
}

// Eight rounded work lamps were wholly encased inside solid clamp feet.
// Remove only those triangles before welding. Their replacements sit on the
// inner edge of the foot, clear of the red and green navigation markers.
function removeEnclosedLamps(node) {
  const p = node.getMesh().listPrimitives()[0], index = p.getIndices();
  const world = new Matrix4().fromArray(node.getWorldMatrix());
  const pos = p.getAttribute('POSITION'), v = new Vector3();
  const inside = new Uint8Array(pos.getCount());
  for (let i = 0; i < inside.length; i++) {
    v.fromArray(pos.getElement(i, [])).applyMatrix4(world);
    if (Math.abs(v.z + 2.6) > .51) continue;
    const step = Math.PI / 4;
    const angle = Math.round(Math.atan2(v.y, v.x) / step) * step;
    if (Math.hypot(v.x - 40.4 * Math.cos(angle), v.y - 40.4 * Math.sin(angle)) < .59) inside[i] = 1;
  }
  const data = index.getArray(), keep = [];
  for (let i = 0; i < data.length; i += 3) {
    const a = data[i], b = data[i + 1], c = data[i + 2];
    if (!inside[a] || !inside[b] || !inside[c]) keep.push(a, b, c);
  }
  p.setIndices(index.clone().setArray(new data.constructor(keep)));
}

// The working face of the wheel is -Z. Its positive-Z side is just as
// visible in flight. Retain the open spans, four installation pads and the
// +X approach. The rock sits between the eight clamp feet on the back.
function claimWheel(get, level, nodeAt, scale, role) {
  const aged = get('Hull_aged'), bone = get('Hull'), steel = get('Mechanical');
  const ink = get('MechanicalDark'), stripe = get('Livery');
  const close = level === 0, near = level < 2;
  const at = (i, radius, z) => [radius * Math.cos(i * Math.PI / 4), radius * Math.sin(i * Math.PI / 4), z];

  for (const name of ['Mechanical', 'Lights_Warm']) removeEnclosedLamps(nodeAt(name));
  const lamp = get('Lights_Warm');
  const v = role === 'REFINERY' ? -26 : role === 'BASTION' ? -30 : -spoke;
  const u = v === -spoke ? spoke : 0;
  seatCabin(nodeAt, scale, u, v);
  if (u === 0) {
    steel.section(1, [0, 0, -1.4], [[v - 3, 1.7, 4, 1], [v + 4, 2, 4, 1], [-14, 1.5, 2.6, .7]]);
  }
  if (near) {
    fitPlant(get, level, role);
    const face = -(2.8 + 9.8 * scale);
    for (const sign of [-1, 1]) {
      steel.box([u, v + sign * 4.08 * scale, face], [12.5 * scale, .62 * scale, .38]);
      aged.box([u + sign * 6.66 * scale, v, face + .88], [.92 * scale, 8.4 * scale, 1.98]);
    }
    if (close) stripe.box([u, v, face], [12.6 * scale, .78 * scale, .22]);
  }
  // Bare spoke tips formerly stopped 4-7m short of the operations block.
  // The front ring carries the hab, the deeper split shoes take the rock.
  duct(steel, [0, 0, 0], [[-2.28, 15.25], [1.35, 15.25], [1.35, 11.6], [-2.28, 11.6]], 16, 0, Math.PI * 2, 2);
  if (near) duct(aged, [0, 0, 0], [[-2.36, 14.6], [-2.18, 14.6], [-2.18, 13.3], [-2.36, 13.3]], 16, 0, Math.PI * 2, 2);
  for (let i = 0; i < 8; i++) {
    const even = i % 2 === 0;
    const [lx, ly] = at(i, 39.08, -3.5);
    lamp.box([lx, ly, -3.48], [1.22, .51, .19]);
    if (even) {
      aged.beam(at(i, 5, -1.5), at(i, 14, -1.5), 1.72, 1, 6);
      if (near) stripe.beam(at(i, 10, -1.5), at(i, 11.7, -1.5), 1.86, 1, 6);
    }
    if (near) {
      const [x, y] = at(i, 39.1, 0);
      aged.section(2, [x, y, 0], [[-1.8, 2.25, 2.25, .5], [1.3, 2.45, 2.45, .75], [2.5, 1.7, 1.7, .65]]);
      // Double shear lugs on the rear of the frame.
      steel.beam(at(i, 14, .52), at(i, 18, 7.35), 1.24, 1, 5);
      bone.beam(at(i - .18, 18, 7.22), at(i + .18, 18, 7.22), 1.12, 1, 5);
      if (close) {
        ink.box([lx, ly, -3.32], [1.79, 1.06, .32]);
        aged.beam(at(i, 40, 1.42), at(i + 1, 40, 1.42), .46, 1, 4);
        stripe.beam(at(i, 18, 7.2), at(i, 19.6, 7.2), 1.21, 1, 6);
      }
    }
  }

  // Worn strips either side of each empty module rack. A solid deck or a
  // full-height container here would foul the player's installed module.
  for (const u of [-20, 20]) for (const v of [-20, 20]) {
    for (const d of [-1, 1]) {
      aged.box([u, v + d * 5.25, -2.17], [10.5, .86, .26]);
      if (near) steel.box([u + d * 4.8, v, -.92], [1.5, 11, 1.78]);
    }
    if (close) {
      for (const k of [-3, 0, 3]) steel.box([u + k, v, -2.14], [1.25, 8.7, .14]);
    }
  }
  // A deep counterbore breaks up the blank reverse of the core.
  ink.radial(2, [0, 0, 0], [[-1.7, 6.1], [1.1, 6.1], [2.6, 4.3]], near ? 12 : 8);
  if (near) {
    duct(aged, [0, 0, 0], [[1, 6.25], [2.2, 5.7], [2.2, 5.05], [1, 5.18]], 12, 0, Math.PI * 2, 2);
    steel.radial(2, [0, 0, 0], [[2.3, 3.45], [2.94, 2.8]], 8);
  }
}

// The equipment is on the working face, but its reaction loads carry
// through the frame. Distinguish each installation even on an aft pass.
function fitPlant(get, level, role) {
  const shell = get('Hull_aged'), pipe = get('Mechanical'), ivory = get('Hull');
  const close = level === 0;
  if (role === 'REFINERY') {
    // Two pairs of pressure vessels, each with a recessed cap and
    // a return pipe. Keep the narrow original tank bands exposed.
    for (const x of [-10.5, 10.5]) for (const y of [-9, 9]) {
      const axis = [x, y, 0];
      pipe.radial(2, axis, [[-13.2, 3.45], [-12.4, 4.85]], 10);
      if (close) {
        ivory.radial(2, axis, [[-13.45, 1.52], [-13.1, 2.22]], 8);
      }
      pipe.radial(2, axis, [[-2.6, 4.7], [2.6, 4.7], [3.7, 3.45]], 8);
      if (close) ivory.beam([x, y, 3.02], [x, 0, 3.02], .68, 1, 6);
    }
  } else if (role === 'BASTION') {
    // Recoil jackets, a stepped mantlet, and paired cheek plates.
    duct(pipe, [0, 4, 0], [[-12.85, 8.4], [-11, 9.6], [-11, 7], [-12.85, 7.7]], 16, 0, Math.PI * 2, 2);
    for (const s of [-1, 1]) {
      shell.radial(1, [s * 2.4, 0, -11.6], [[10, 1.62], [14, 1.42], [16.5, 1.1]], 8);
      if (close) pipe.radial(1, [s * 2.4, 0, -11.6], [[19, .9], [22, 1.15]], 8);
      pipe.section(2, [s * 15.7, 2, 0], [[-11.8, 1.4, 8, 1.2], [-9.4, 3.4, 12, 2.1], [-5, 3.4, 12, 2]]);
      shell.section(1, [s * 10.5, 0, 1.4], [[-13, 1.5, 2, 1], [9, 3, 3.8, 1], [15, 1.2, 2, .8]]);
    }
  } else if (role === 'CATCHER') {
    // Capstans tie the two ends of each padded jaw to the ring.
    for (const x of [-32, 33]) for (const y of [-15, 15]) {
      const axis = [x, y, 0];
      shell.radial(2, axis, [[-8.74, 2.46], [-6.4, 2.9], [-1, 2.1], [1.2, 2.75]], 8);
      if (close) {
        pipe.radial(2, axis, [[-8.89, 1.43], [-8.45, 1.72]], 8);
        ivory.beam([x, y, 1], [x * .68, y, .24], .74);
      }
    }
  } else if (role === 'RELAY') {
    // Tilt bearings at the dish axis and an A-frame for the counterweight.
    for (const s of [-1, 1]) {
      const axle = [s * 15, 10, 0];
      shell.radial(2, axle, [[-4.46, 2.36], [-3.4, 3.32], [2, 3.32], [4.4, 2.7]], 10);
      pipe.beam([s * 3, 0, 9], [s * 15, 10, 3.2], 1.1, 1, 6);
      ivory.beam([s * 14, 9.4, 3], [s * 23, .1, -.2], .83, 1, 6);
      if (close) pipe.radial(2, axle, [[-4.81, 1.2], [-4.4, 1.7]], 8);
    }
  } else if (role === 'FENCE') {
    // Insulators at the roots of the ten wire pylons.
    for (let i = 0; i < 10; i++) {
      const a = Math.PI * (i + .5) / 5, x = Math.cos(a), y = Math.sin(a);
      shell.beam([37 * x, 37 * y, -.1], [43 * x, 43 * y, -3.88], 1.21, 1, 6);
      if (close) ivory.radial(2, [43 * x, 43 * y, 0], [[-7.2, 1.12], [-5.95, 1.65], [-5.1, 1.18]], 6);
    }
  } else {
    // Tie the base's lone pennant mast back to the rim.
    const a = Math.PI / 15, x = Math.cos(a) * 39, y = Math.sin(a) * 39;
    shell.beam([40, 0, -.2], [x, y, -1.6], .94);
    pipe.beam([39.3, 3.15, -.65], [x, y, -6.2], .49);
    if (close) ivory.radial(2, [x, y, 0], [[-4.5, .56], [-1.34, 1.15]], 6);
  }
}

export const claimWheels = ['BASE', 'REFINERY', 'RELAY', 'BASTION', 'CATCHER', 'FENCE']
  .map(role => {
    const scale = role === 'BASE' ? 1 : role === 'REFINERY' || role === 'FENCE' ? .6 : .55;
    return ['SF_PLACE_CLAIM_OUTPOST_' + role, (get, level, nodeAt) => claimWheel(get, level, nodeAt, scale, role)];
  });
