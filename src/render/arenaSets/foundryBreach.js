import * as THREE from 'three';
import { foundryBreachId, FOUNDRY_FLOOR_TOP_Y } from '../../data/foundryHall.js';

// Keep the steel in the machinery batch for its entire life. The two ends
// follow Rapier, including the floor tumble. The six strips between them get
// a short ballistic flight and no collision bodies.
export function createFoundryBreaches(mesh, rows, ranges, moving = null) {
  const attr = mesh.instanceMatrix;
  const matrices = moving?.array ?? attr.array;
  const free = mesh.userData.shearedRows = new Uint8Array(rows.length);
  const owners = new Map();
  const panels = ranges.map(({ piece, start, end }) => {
    const p = { start, end, piece, body: [null, null, null], seen: false, open: false,
      original: matrices.slice(16 * start, 16 * end), age: 0, vx: 0, vz: 0 };
    owners.set('survival-room-w0-' + piece.id, { p, slot: 0 });
    owners.set(foundryBreachId(piece.id, -1), { p, slot: 1 });
    owners.set(foundryBreachId(piece.id, 1), { p, slot: 2 });
    return p;
  });
  const pose = new THREE.Object3D();
  const offset = new THREE.Vector3();
  const hidden = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001).setPosition(0, -10000, 0);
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
      return;
    }
  }
  function follow(p, slot, center) {
    const e = p.body[slot];
    const i = p.start + (slot - 1) * 2;
    if (!e?.pos) {
      write(i, hidden);
      write(i + 1, hidden);
      return;
    }
    const r = p.piece.breach.radius;
    if (e.quat) pose.quaternion.copy(e.quat);
    else pose.rotation.set(0, -(e.rot || 0), 0);
    pose.position.set(e.pos.x - center.x, e.pos.y ?? FOUNDRY_FLOOR_TOP_Y + r * 0.8, e.pos.z - center.z);
    pose.scale.set(r * 1.56, r * 1.6, r * 1.72);
    pose.updateMatrix();
    write(i, pose.matrix);
    offset.set(0, r * 0.8 + 0.85, r * 0.32).applyQuaternion(pose.quaternion);
    pose.position.add(offset);
    pose.scale.set(r * 1.58, 1.7, 4);
    pose.updateMatrix();
    write(i + 1, pose.matrix);
  }
  return {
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
    frame(dt, center) {
      if (!visible) return;
      for (const p of panels) {
        if (p.body[0]) {
          if (p.open) {
            matrices.set(p.original, 16 * p.start);
            changed(p.start, p.end, false);
            free.fill(0, p.start, p.end);
          }
          p.open = false;
          p.seen = true;
          continue;
        }
        if (!p.open) {
          if (!p.seen && !p.body[1] && !p.body[2]) continue;
          p.open = true;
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
          const [x, y, z, w, h, d, , yaw] = rows[i];
          const k = i - p.start;
          const side = k % 2 ? 1 : -1;
          const height = y + (43 + k * 4) * t - 145 * t * t;
          if (height < FOUNDRY_FLOOR_TOP_Y) { write(i, hidden); continue; }
          pose.position.set(x + (p.vx + side * k * 3) * t, height, z + (p.vz - side * (10 - k) * 5) * t);
          pose.rotation.set(k * t, yaw + side * 3 * t, side * k * t);
          pose.scale.set(w, h, d);
          pose.updateMatrix();
          write(i, pose.matrix);
        }
      }
      moving?.flush();
    },
  };
}
