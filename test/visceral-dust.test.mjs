import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { physics } from '../src/core/physics.js';
import { vfx } from '../src/render/vfx.js';
import { createGpuParticlePool, GPU_PARTICLE_RECORD_STRIDE as stride } from '../src/render/vfx/gpuParticlePool.js';

function contact(slide, motionReduce = false, flip = 1) {
  const bus = createBus(), scene = new THREE.Scene();
  const pool = createGpuParticlePool(scene);
  const state = { tick: 4, settings: { video: { motionReduce } }, entities: new Map([
    [1, { id: 1, type: 'ship', mass: 40, alive: true, pos: { x: 0, z: 0 }, vel: { x: -10, z: slide } }],
    [2, { id: 2, type: 'asteroid', mass: 2000, alive: true, pos: { x: 5, z: 0 }, vel: { x: 0, z: 0 } }],
  ]) };
  const effects = Object.assign(Object.create(vfx), {
    state, _leanEffects: pool, _scene: scene, _spawnLocalXZ: {},
    _toLocalXZ(x, z, out) { out.x = x - 2; out.z = z; return out; },
    _collisionAdmission: () => ({}), _emitCombatContact: () => true,
    _tableVfxCulled: () => false, _spectacleGate: () => ({}),
    _noteHullScarFromContact() {}, _composeImpact: () => true,
  });
  bus.on('physics:impact', p => effects._emitLowCollisionContact(p));
  const adapter = Object.create(physics);
  adapter.init({ state, bus, helpers: {} });
  adapter._sg02 = { drainContactImpacts: () => [{
    aId: flip > 0 ? 1 : 2, bId: flip > 0 ? 2 : 1, impulse: 29000,
    normal: { x: flip, z: 0 }, pos: { x: 3, z: 1 }, preSolveClosingSpeed: 180,
  }] };
  try {
    assert.equal(adapter._emitSg02ContactImpacts(state), 1);
    pool.commit();
    const { mesh, data } = pool.families.spark;
    assert.ok(mesh.count >= 3);
    assert.deepEqual([data[0], data[2], data[4], data[6]], [1, 1, 0, 0]);
    return Array.from({ length: mesh.count - 1 }, (_, i) => data[(i + 1) * stride + 6]);
  } finally { pool.dispose(); }
}

test('solved side slip steers the spray, centered blows split it, reduced motion limits heavy bursts', () => {
  const exit = contact(65);
  assert.ok(exit.every(v => v > 0));
  assert.ok(contact(-65, false, -1).every(v => v < 0));
  const straight = contact(0);
  assert.ok(straight.some(v => v > 0) && straight.some(v => v < 0));
  const reduced = contact(65, true);
  assert.ok(reduced.length < exit.length && Math.max(...reduced) < Math.max(...exit));
});
