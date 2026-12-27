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

test('mineral contact carries grit with the moving face in either solver order and keeps hot filings on steel', () => {
  const ice = { id: 1, type: 'asteroid', data: { material: 'cryo' }, pos: { x: 8, z: 2 },
    vel: { x: 15, z: 4 }, angVel: 2 };
  const rock = { id: 2, type: 'asteroid', pos: { x: 16, z: 5 } };
  const hull = { id: 3, type: 'ship' };
  let sparks = 0, matter;
  const effects = Object.assign(Object.create(vfx), {
    state: { settings: {}, entities: new Map([ice, rock, hull].map(e => [e.id, e])) },
    _scene: {}, _leanEffects: { spawnSpark() { sparks++; } },
    _toLocalXZ: (x, z) => ({ x, z }), _collisionAdmission: () => ({}),
    _emitCombatContact: () => true, _tableVfxCulled: () => false, _spectacleGate: () => ({}),
    _noteHullScarFromContact() {},
    _composeImpact(x, y, z, nx, ny, nz, signed, severity, mat, radius, opts) {
      matter = [mat, opts.targetId, signed, y, opts.vx, opts.vz]; return true;
    },
  });
  const hit = (aId, bId) => effects._emitLowCollisionContact({
    aId, bId, impulse: 7200, preSolveClosingSpeed: 132,
    pos: { x: 11, y: 2.4, z: 4 }, normal: { x: aId < bId ? 1 : -1, z: 0 },
  });
  for (const ids of [[1, 2], [2, 1]]) {
    hit(...ids);
    assert.deepEqual(matter, ['ice', 1, false, 2.4, 11, 10]);
    assert.equal(sparks, 0);
  }
  hit(3, 2);
  assert.deepEqual(matter, ['rock', 2, false, 2.4, 0, 0]);
  assert.ok(sparks > 0);
  hit(3, null);
  assert.equal(matter[0], 'hull');
});
