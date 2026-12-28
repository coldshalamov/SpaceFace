import assert from 'node:assert/strict';
import test from 'node:test';
import { MeshBasicMaterial, MeshStandardMaterial, Vector3 } from 'three';
import { createOrdnanceMotionTracker } from '../src/render/ordnanceMotionPresentation.js';
import { applyLocalMotionPose } from '../src/render/instanceLayer/poseOffsets.js';
import { FRONTIER_FRAME, FRONTIER_MODULES } from '../src/data/factions/free.js';
import { buildFrontierModule, frontierModuleKind } from '../src/render/frontierModules.js';

const glass = new MeshBasicMaterial({ vertexColors: true });
const enamel = new MeshStandardMaterial({ vertexColors: true });

test('Frontier dispatch leaves other cargo and stale names alone', () => {
  for (const e of [
    undefined,
    { type: 'payload' },
    { type: 'payload', data: { homesteadModule: 'constructor' } },
    { type: 'pickup', data: { supplyCargo: true } },
    { type: 'payload', data: { supplyCargo: false } },
  ]) {
    assert.equal(frontierModuleKind(e), null);
    assert.equal(buildFrontierModule(e, enamel, glass), null);
  }
});

function checkSurface(geometry) {
  const { position, normal, color } = geometry.attributes;
  assert.equal(normal.count, position.count);
  assert.equal(color.count, position.count);
  assert.equal(geometry.groups.length, 0);
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3();
  const idx = geometry.index.array;
  for (let i = 0; i < idx.length; i += 3) {
    a.fromBufferAttribute(position, idx[i]);
    b.fromBufferAttribute(position, idx[i+1]).sub(a);
    c.fromBufferAttribute(position, idx[i+2]).sub(a);
    n.fromBufferAttribute(normal, idx[i]);
    assert.ok(b.cross(c).normalize().dot(n) > .9, 'degenerate triangle or reversed normal');
  }
}

test('Towed silhouettes fit the collision circle and reuse both opaque surfaces', () => {
  const shells = new Set();
  for (const { id, radius } of [...FRONTIER_MODULES, { id: 'supply', radius: 6 }]) {
    const data = Object.freeze(id === 'supply' ? { supplyCargo: true } : { homesteadModule: id });
    const e = Object.freeze({ type: 'payload', data, radius });
    assert.equal(frontierModuleKind(e), id);
    const g = buildFrontierModule(e, enamel, glass), other = buildFrontierModule(e, enamel, glass);
    assert.equal(g.children.length, 2);
    const shell = g.children[0].geometry;
    assert.equal(shell.attributes.position.count, shell.attributes.uv.count);
    assert.ok(!shells.has(shell.id), id);
    shells.add(shell.id);
    let reach = 0;
    for (const [i, mesh] of g.children.entries()) {
      assert.equal(mesh.material.transparent, false);
      assert.equal(mesh.material.id, other.children[i].material.id);
      assert.equal(mesh.geometry.id, other.children[i].geometry.id);
      assert.equal(mesh.scale.x, radius);
      checkSurface(mesh.geometry);
      const p = mesh.geometry.attributes.position;
      for (let j = 0; j < p.count; j++) reach = Math.max(reach, Math.hypot(p.getX(j), p.getZ(j)));
    }
    assert.ok(reach > .8 && reach <= 1, id);
  }
});

test('an airborne module stops tumbling as the bridge takes hold, turns with the slot, and disconnects', () => {
  const motion = createOrdnanceMotionTracker();
  const e = { id: 41, type: 'payload', radius: 14, data: { homesteadModule: 'tank' } };
  const mesh = buildFrontierModule(e, enamel, glass);
  const [body, lamps] = mesh.children;
  const old = body.geometry;
  mesh.rotation.set(.4, -1, -.9);
  applyLocalMotionPose(mesh, motion.updateOrdnanceMotion(e, mesh, 0, .1));
  const slot = e.data.slotOffset = { dx: 78, dz: 0 };
  e.data.snapped = true;
  const pose = motion.updateOrdnanceMotion(e, mesh, 1, .1);
  applyLocalMotionPose(mesh, pose);
  assert.deepEqual(mesh.rotation.toArray().slice(0, 3), [0, Math.PI/2, 0]);
  const welded = body.geometry;
  assert.notEqual(welded, old);
  slot.dx = 0; slot.dz = -78;
  const reseat = motion.updateOrdnanceMotion(e, mesh, 2, .1);
  assert.equal(reseat, pose);
  assert.equal(reseat.ry, Math.PI);
  assert.equal(body.geometry, welded);
  assert.equal(mesh.children[1], lamps);
  e.data.snapped = false;
  assert.equal(motion.updateOrdnanceMotion(e, mesh, 3, .1)?.yawValid, false);
  assert.equal(body.geometry, old);
});

test('A snap extends the bridge to the fixed hoist, sharing the original lights', () => {
  for (const { id, radius } of FRONTIER_MODULES) {
    const e = { type: 'payload', radius, data: { homesteadModule: id } };
    const loose = buildFrontierModule(e, enamel, glass);
    const dz = FRONTIER_FRAME.radius + radius + 4;
    e.data.snapped = true;
    e.data.slotOffset = { dx: 0, dz };
    const mounted = buildFrontierModule(e, enamel, glass);
    const shell = mounted.children[0].geometry;
    assert.notEqual(shell.id, loose.children[0].geometry.id);
    assert.equal(mounted.children[1].geometry.id, loose.children[1].geometry.id);
    checkSurface(shell);
    const end = (dz + shell.boundingBox.min.z * radius) / FRONTIER_FRAME.radius;
    assert.ok(end > .85 && end < .88, id);
  }
});
