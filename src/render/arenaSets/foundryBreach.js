import * as THREE from 'three';
import { foundryBreachId, FOUNDRY_FLOOR_TOP_Y } from '../../data/foundryHall.js';

// The hall batch omits -Y on every box. Seat two shells back to back
// so a tumbling piece has a closed underside. The other rows face out
// of the casting, keeping their own steel-sheet islands. Local units
// are body radii, inside the .78/.80/.86 half extents of sheared steel.
function part(row, x, y, z, w, h, d, up = 1) {
  return { row, matrix: new THREE.Matrix4().makeScale(w, up * h, up * d).setPosition(x, y, z) };
}

function casting(left, right) {
  let retained = 0;
  for (const half of [left, right]) {
    for (const piece of half) retained |= 1 << piece.row;
  }
  return { halves: [null, left, right], retained };
}

// Row numbers follow patchedSteelRows. The cross slides open to reveal
// the painted grin on one jaw and the slotted motor on its mate. Leave
// the amber gauges beside the rail clear. Sink the keys into the deck.
function cheeks(bed) {
  const rail = bed ? .24 : .17;
  const motor = bed ? .42 : .38;
  const deck = .8 - motor;
  const guide = new THREE.Matrix4().makeRotationY(-Math.PI / 2)
    .scale(new THREE.Vector3(1.31, .27, .25)).setPosition(.23, deck + .11, -.15);
  return casting([
    part(0, 0, 0, 0, 1.56, 1.60 - 2 * rail, 1.72),
    part(5, 0, -.8 + rail / 2, 0, 1.56, rail, 1.72, -1),
    part(1, 0, .79 - rail / 2, .72, 1.54, rail + .02, .24),
    part(6, -.13, .79 - rail / 2, -.72, 1.28, rail + .02, .24),
  ], [
    part(2, 0, 0, 0, 1.56, deck * 2, 1.72),
    part(8, 0, -.8 + motor / 2, 0, 1.56, motor, 1.72, -1),
    part(7, -.26, .79 - motor / 2, .01, .68, motor + .02, 1.54),
    { row: 3, matrix: guide },
  ]);
}

// crackedColumnRows gives the bottom half the grooved foot (5) and the
// top half its circular bearing (6). The straps break into unequal keys
// on opposite sides of the split, where the two casings met.
function drum(slot) {
  const up = slot ? -1 : 1;
  const lip = slot ? .20 : .35;
  return [
    part(2 * slot, 0, up * (lip / 2 - .10), 0, 1.56, 1.40 - lip, 1.72, up),
    part(5 + slot, 0, up * (-.8 + lip / 2), 0, 1.56, lip, 1.72, -up),
    part(2 * slot + 1, 0, up * .69, up * .45, 1.55, .22, .36, up),
    part(7 + slot * 2, -.19 * up, up * .65, -up * .29, 1.12, .14, .18, up),
  ];
}

const column = casting(drum(0), drum(1));
const ingots = cheeks(false);
const bed = cheeks(true);

// Keep the steel in the machinery batch for its entire life. The two ends
// follow Rapier, including the floor tumble. Loose infill and cladding
// get a short ballistic flight and no collision bodies.
export function createFoundryBreaches(mesh, rows, ranges, moving = null) {
  const attr = mesh.instanceMatrix;
  const matrices = moving?.array ?? attr.array;
  const free = mesh.userData.shearedRows = new Uint8Array(rows.length);
  const owners = new Map();
  const panels = ranges.map(({ piece, start, end }) => {
    const mounts = piece.breach.column ? column : piece.obstacle === 'bed' ? bed : ingots;
    const p = { mounts, start, end, piece, home: piece, atHome: null, body: [null, null, null], seen: false, open: false,
      original: matrices.slice(16 * start, 16 * end), away: 0, age: 0, vx: 0, vz: 0 };
    owners.set('survival-room-w0-' + piece.id, { p, slot: 0 });
    owners.set(foundryBreachId(piece.id, -1), { p, slot: 1 });
    owners.set(foundryBreachId(piece.id, 1), { p, slot: 2 });
    return p;
  });
  const pose = new THREE.Object3D();
  const transform = new THREE.Matrix4();
  const hidden = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001).setPosition(0, -10000, 0);
  let occupancy = null;
  let visible = false;
  function changed(first, end, detached) {
    if (moving) moving.changed(first, end, detached);
    else {
      attr.addUpdateRange(first * 16, (end - first) * 16);
      attr.needsUpdate = true;
    }
  }
  function write(i, matrix) {
    const start = i * 16;
    const elements = matrix.elements;
    for (let k = 0; k < 16; k++) {
      if (matrices[start + k] === Math.fround(elements[k])) continue;
      matrix.toArray(matrices, start);
      changed(i, i + 1, true);
      return true;
    }
    return false;
  }
  // The staged level stands one stack elsewhere. Its steel goes where the solid is. The hall's cells and cutaway know it
  // by its old place, so while it is away it is drawn like a loose piece. (0, 0) is home.
  function seat(p, dx, dz) {
    if (!p.open) occupancy?.panelChanged(p.piece, false);
    const { home } = p;
    p.away = dx || dz ? 1 : 0;
    p.piece = p.away ? { ...home, local: { x: home.local.x + dx, z: home.local.z + dz } } : home;
    if (!p.open) occupancy?.panelChanged(p.piece, true);
    p.atHome ??= { original: p.original, rows: rows.slice(p.start, p.end) };
    p.original = p.atHome.original.slice();
    for (let i = p.start; i < p.end; i++) {
      const k = 16 * (i - p.start);
      p.original[k + 12] += dx;
      p.original[k + 14] += dz;
      const row = rows[i] = p.atHome.rows[i - p.start].slice();
      row[0] += dx;
      row[2] += dz;
    }
    if (p.open) return;
    matrices.set(p.original, 16 * p.start);
    changed(p.start, p.end, p.away === 1);
    free.fill(p.away, p.start, p.end);
  }
  function follow(p, slot, center) {
    const e = p.body[slot];
    const parts = p.mounts.halves[slot];
    if (!e?.pos) {
      if (write(p.start + parts[0].row, hidden)) {
        for (let k = 1; k < parts.length; k++) write(p.start + parts[k].row, hidden);
      }
      return;
    }
    const r = p.piece.breach.radius;
    if (e.quat) pose.quaternion.copy(e.quat);
    else pose.rotation.set(0, -(e.rot || 0), 0);
    pose.position.set(e.pos.x - center.x, e.pos.y ?? FOUNDRY_FLOOR_TOP_Y + r * 0.8, e.pos.z - center.z);
    pose.scale.setScalar(r);
    pose.updateMatrix();
    for (let k = 0; k < parts.length; k++) {
      const fitting = parts[k];
      transform.multiplyMatrices(pose.matrix, fitting.matrix);
      // Once a body settles, every other row is rigid to the same pose.
      if (!write(p.start + fitting.row, transform) && k === 0) return;
    }
  }
  return {
    // The stored light can arrive after the first break. Seed the actual
    // standing panels, then only notify on a break or repair.
    bindOccupancy(grid) {
      if (grid === occupancy) return;
      occupancy = grid;
      for (const p of panels) if (!p.open) occupancy.panelChanged(p.piece, true);
    },
    begin() {
      visible = false;
      for (const p of panels) p.body.fill(null);
    },
    observe(entity) {
      const id = entity.data?.roomSolidId;
      const entry = id && owners.get(id);
      if (entry) entry.p.body[entry.slot] = entity;
      if (entity.data?.foundryHallPiece) visible = true;
    },
    /** `staged`: the level's own walls stand, so a stack may stand away from its place in the plain hall. */
    frame(dt, center, staged = false) {
      if (!visible) return;
      for (const p of panels) {
        if (p.body[0]) {
          if (staged || p.away) {
            const { pos } = p.body[0], { local } = p.home;
            let dx = staged ? pos.x - center.x - local.x : 0, dz = staged ? pos.z - center.z - local.z : 0;
            if (Math.abs(dx) + Math.abs(dz) < 1) dx = dz = 0;
            if (Math.abs(dx - p.piece.local.x + local.x) + Math.abs(dz - p.piece.local.z + local.z) > 1e-3) seat(p, dx, dz);
          }
          if (p.open) {
            occupancy?.panelChanged(p.piece, true);
            matrices.set(p.original, 16 * p.start);
            changed(p.start, p.end, p.away === 1);
            free.fill(p.away, p.start, p.end);
          }
          p.open = false;
          p.seen = true;
          continue;
        }
        if (!p.open) {
          if (!p.seen && !p.body[1] && !p.body[2]) continue;
          p.open = true;
          occupancy?.panelChanged(p.piece, false);
          p.age = p.seen ? 0 : 1;
          free.fill(1, p.start, p.end);
          moving?.changed(p.start, p.end, true);
          p.vx = ((p.body[1]?.vel?.x || 0) + (p.body[2]?.vel?.x || 0)) * 0.5;
          p.vz = ((p.body[1]?.vel?.z || 0) + (p.body[2]?.vel?.z || 0)) * 0.5;
        }
        follow(p, 1, center);
        follow(p, 2, center);
        if (p.age > 1) continue;
        const t = p.age = p.age + Math.max(0, dt);
        for (let i = p.start + 4; i < p.end; i++) {
          const k = i - p.start;
          if (p.mounts.retained & (1 << k)) continue;
          const [x, y, z, w, h, d, , yaw] = rows[i];
          const side = k % 2 ? 1 : -1;
          const height = y + (43 + k * 4) * t - 145 * t * t;
          // High column straps can still be above the deck at the last tick.
          if (t >= 1 || height < FOUNDRY_FLOOR_TOP_Y) { write(i, hidden); continue; }
          pose.position.set(x + (p.vx + side * k * 3) * t, height, z + (p.vz - side * (10 - k) * 5) * t);
          pose.rotation.set(k * t, yaw + side * 3 * t, side * k * t);
          pose.scale.set(w, h, d);
          pose.updateMatrix();
          write(i, pose.matrix);
        }
      }
      moving?.flush();
      if (occupancy?.dirty) occupancy.flush();
    },
  };
}
