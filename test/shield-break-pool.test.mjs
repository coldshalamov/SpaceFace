import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { vfx } from '../src/render/vfx.js';

function setup(t, reduced = false) {
  const scene = new THREE.Scene();
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 6 };
  const target = { id: 2, type: 'ship', alive: true, pos: { x: 8, z: 3 }, vel: { x: 0, z: 0 }, radius: 8 };
  const state = { playerId: 1, player: {}, entities: new Map([[1, player], [2, target]]), entityList: [player, target],
    simTime: 12, tick: 720, settings: { video: { particleQuality: 'low' }, accessibility: { flashReduce: reduced } },
    render: { scene, renderer: { domElement: { addEventListener() {}, removeEventListener() {} } } } };
  const bus = createBus();
  const system = Object.create(vfx);
  system.init({ state, bus, helpers: { player: () => player } });
  t.after(() => system.destroy());
  return { system, bus, target };
}

test('combat shield break emits the radial shards into the live pool', t => {
  const { system, bus, target } = setup(t);
  assert.ok(system._leanEffects, 'the ordinary renderer has a GPU particle pool');

  bus.emit('combat:damage', { targetId: target.id, attackerId: 1, amount: 20, brokeShield: true,
    shieldAbsorbed: true, pos: { x: 8, z: 3 }, normal: { x: -1, z: 0 } });
  const pool = system._leanEffects;
  assert.ok(pool.liveCount('shard') >= 28, 'all shield-glass shards reach the shared pool');
  const family = pool.families.shard;
  const data = family.data;
  assert.ok(data[4] >= 140 && data[4] <= 260, 'first shard travels outward at authored speed');
  assert.equal(data[7], 0.5, 'shard lifetime is half a second');
});

test('reduced motion calms the shield break', t => {
  const { system, bus, target } = setup(t, true);
  bus.emit('combat:damage', { targetId: target.id, attackerId: 1, amount: 20, brokeShield: true,
    shieldAbsorbed: true, pos: { x: 8, z: 3 }, normal: { x: -1, z: 0 } });
  const family = system._leanEffects.families.shard;
  assert.ok(Math.hypot(family.data[4], family.data[6]) <= 65, 'the shield shards move more slowly');
  assert.equal(system._leanEffects.liveCount('shard'), 16, 'eight break shards plus the existing reduced contact particles');
});

test('a saturated pool ages delayed shield shards from the original hit', async t => {
  const { createGpuParticlePool, GPU_PARTICLE_RECORD_STRIDE: stride } = await import('../src/render/vfx/gpuParticlePool.js');
  const pool = createGpuParticlePool(new THREE.Scene(), { shardCapacity: 1 });
  t.after(() => pool.dispose());
  const spawn = x => pool.spawnShard(x, 0, 0, 150, 0, 0, 0.5, 1, 0, 1, 1, 1, 0, 0, 0, 0.9, 0, 2, 0, 0.5);
  assert.equal(spawn(1), 0);
  assert.equal(spawn(2), -1, 'the second shard waits for a fading slot');
  pool.advance(0.21);
  assert.equal(pool._pendingSpawns.length, 0);
  const data = pool.families.shard.data;
  assert.equal(data[0], 2);
  assert.ok(Math.abs(data[3]) < 1e-6, 'the birth time stays at the original hit');
  assert.ok(Math.abs(pool.families.shard.death[0] - 0.5) < 1e-6, 'the lifetime does not restart at admission');
  assert.ok(stride > 3);
});


test('a saturated puff keeps its original hit time too', async t => {
  const { createGpuParticlePool } = await import('../src/render/vfx/gpuParticlePool.js');
  const sheet = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const pool = createGpuParticlePool(new THREE.Scene(), { puffCapacity: 1, smokeSheet: sheet });
  t.after(() => { pool.dispose(); sheet.dispose(); });
  const spawn = x => pool.spawnPuff(x, 0, 0, 0, 0, 0.32, 1, 2, 0.3, 0, 1, 1, 1, 0, 0, 1, 0.5);
  assert.equal(spawn(1), 0);
  assert.equal(spawn(2), -1);
  pool.advance(0.21);
  assert.equal(pool.families.puff.data[0], 2);
  assert.ok(Math.abs(pool.families.puff.data[3]) < 1e-6);
  assert.ok(Math.abs(pool.families.puff.death[0] - 0.32) < 1e-6);
});

import { planPlayerShieldSplash } from '../src/render/weapons/playerSurfaceSplash.js';
import { submitShieldHit, readShieldContacts, readShieldContactMeta, ageShieldContacts, clearShieldContacts } from '../src/render/weapons/shieldContacts.js';

test('FX-38 receipt planner preserves the split and drains the outward tear', t => {
  const { bus, target } = setup(t);
  clearShieldContacts();
  t.after(() => clearShieldContacts());
  target.shieldMax = 100;
  // Exercise the additive receipt adapter explicitly. The current VFX break
  // branch emits debris only and never forwards the receipt to the shell.
  bus.on('combat:damage', p => submitShieldHit(planPlayerShieldSplash(p, target)));
  const receipt = { targetId: target.id, attackerId: 1, pos: target.pos, normal: { x: -1, z: 0 },
    shieldAbsorbed: true, before: { shield: 12 }, shieldDamage: 12, hullDamage: 8, amount: 20 };
  bus.emit('combat:damage', { ...receipt, brokeShield: true });
  const [seat] = readShieldContactMeta(target.id);
  assert.ok(seat.broken && seat.gap === 1);
  assert.equal(seat.absorbed, 12);
  assert.equal(seat.passed, 8);
  const wire = readShieldContacts(target.id);
  assert.ok(Math.hypot(wire[0],wire[1],wire[2]) >= 9);
  const peak = wire[3];
  ageShieldContacts(.10);
  assert.ok(wire[3] < peak*.25);
  clearShieldContacts();
  bus.emit('combat:damage', { ...receipt, shieldDamage: 5, hullDamage: 0, amount: 5 });
  assert.ok(readShieldContactMeta(target.id)[0].low);
  assert.ok(readShieldContacts(target.id)[3] < 1);
});
