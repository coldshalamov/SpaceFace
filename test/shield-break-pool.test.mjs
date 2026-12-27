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
  target.type = 'station'; // bulk radial discharge is reserved for non-craft shields (bc15703227)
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
  target.type = 'station'; // bulk radial discharge is reserved for non-craft shields (bc15703227)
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

import { shieldStrikeRecord, readShieldContacts, readShieldContactMeta, ageShieldContacts, clearShieldContacts } from '../src/render/weapons/shieldContacts.js';

test('FX-38 non-projectile combat damage preserves the split and drains the outward tear', t => {
  const { system, bus, target } = setup(t);
  clearShieldContacts();
  t.after(() => clearShieldContacts());
  target.shieldMax = 100;
  target.occupantGeneration = 7;
  target.shield = 0;
  const receipt = { targetId: target.id, attackerId: 1, pos: target.pos, normal: { x: -1, z: 0 },
    approach: { x: 3, z: 2 }, shieldAbsorbed: true, before: { shield: 12 }, shieldDamage: 12, hullDamage: 8, amount: 20 };
  bus.emit('combat:damage', { ...receipt, brokeShield: true });
  const seats = readShieldContactMeta(target.id, 7);
  assert.equal(seats.length, 1);
  const [seat] = seats;
  assert.ok(seat.origin.x < -.99 && seat.origin.z === 0);
  // incident is the unit approach (bc15703227 strikeAxes), not the raw {3,2} vector
  assert.ok(Math.abs(seat.incident.x - 3 / Math.hypot(3, 2)) < 1e-9
    && seat.incident.y === 0 && Math.abs(seat.incident.z - 2 / Math.hypot(3, 2)) < 1e-9);
  assert.equal(seat.fraction, 0);
  assert.ok(seat.broken && seat.gap === 1);
  assert.equal(seat.absorbed, 12);
  assert.equal(seat.passed, 8);
  const wire = readShieldContacts(target.id);
  assert.ok(Math.hypot(wire[0],wire[1],wire[2]) >= 9);
  const peak = wire[3];
  ageShieldContacts(.10);
  assert.ok(wire[3] < peak*.25);
  clearShieldContacts();
  target.shield = 7;
  system.state.tick += 1; // distinct contact receipt from the break emit above
  bus.emit('combat:damage', { ...receipt, shieldDamage: 5, hullDamage: 0, amount: 5 });
  const [ordinary] = readShieldContactMeta(target.id, 7);
  assert.ok(ordinary.low && !ordinary.broken);
  assert.equal(ordinary.absorbed, 5);
  assert.ok(Math.abs(ordinary.incident.x - 3 / Math.hypot(3, 2)) < 1e-9
    && ordinary.incident.y === 0 && Math.abs(ordinary.incident.z - 2 / Math.hypot(3, 2)) < 1e-9);
  const { x, y, z } = ordinary.tangent;
  assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-6 && z > .9);
  assert.ok(readShieldContacts(target.id)[3] < 1);
});

test('FX-38 live Line sustain reheats the same stamped face under reduced flash', t => {
  const { system, target } = setup(t, true);
  clearShieldContacts();
  t.after(() => clearShieldContacts());
  Object.assign(target, { shield: 80, shieldMax: 100, occupantGeneration: 9 });
  system.state.player.tether = { active: true, targetId: target.id, load: .8 };
  const scene = system.state.render.scene;
  const before = scene.children.slice();
  for (const load of [0, .8]) {
    system.state.player.tether.load = load;
    system._updateMasslineLatchRim(.01);
    assert.ok(scene.children.length === before.length && scene.children.every((child, i) => child === before[i]),
      'the cable shows strain on the shield without attaching a ring around the body');
  }
  assert.equal(shieldStrikeRecord(target.id).occupantGeneration, 9);
  ageShieldContacts(.1);
  system.state.simTime += .3;
  system.state.tick += 18;
  system._updateMasslineLatchRim(.01);
  const seats = readShieldContactMeta(target.id, 9);
  assert.equal(seats.length, 1);
  assert.ok(seats[0].carriedSpread > 0 && seats[0].age === 0);
  assert.ok(seats[0].incident.x > .9 && seats[0].tangent.y > .9);
});

import { createGameState } from '../src/core/gameState.js';
import { core } from '../src/core/coreSystem.js';
import { weapons } from '../src/systems/weapons.js';
import { combat } from '../src/systems/combat.js';
import { projectileHitPayload } from '../src/core/physics.js';
import { surfaceContactFromBodies } from '../src/core/surfaceContact.js';

test('FX-38 combatWorld bolt and presenter share one shell ring and one damage split', t => {
  clearShieldContacts();
  t.after(() => clearShieldContacts());
  const state = createGameState(9032), bus = createBus(), helpers = {};
  state.mode = 'flight';
  const ctx = { state, bus, helpers, registry: { get() { return null; } } };
  core.init(ctx);
  const gun = Object.create(weapons);
  gun.init(ctx);
  Object.create(combat).init(ctx);
  const player = helpers.spawnEntity({ type: 'ship', pos: { x: 0, z: 0 }, radius: 6, mass: 12,
    hull: 400, hullMax: 400, collides: true, team: 0, rot: 0, data: {} });
  state.playerId = player.id;
  player.isPlayer = true;
  state.render = { ...state.render, scene: new THREE.Scene(), meshes: new Map(),
    renderer: { domElement: { addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; } } } };
  const system = Object.create(vfx);
  system.init(ctx);
  t.after(() => system.destroy());
  const target = helpers.spawnEntity({ type: 'ship', pos: { x: 40, z: 0 }, vel: { x: -2, z: 0 },
    radius: 8, mass: 12, team: 1, hull: 5000, hullMax: 5000, shield: 100, shieldMax: 100,
    shieldRegen: 0, armorFlat: 0, collides: true, rot: 0, data: {} });
  const presenter = system._weaponPresenter;
  let surfaces = 0, damage;
  presenter._spawnImpactSurface = () => { surfaces++; };
  bus.on('combat:damage', p => { damage = { ...p }; });
  const point = { x: 32, z: 0 };
  const bolt = helpers.spawnEntity({ type: 'projectile', ownerId: player.id, team: 0,
    pos: point, vel: { x: 80, z: 20 }, radius: .1, mass: .1, rot: 0,
    data: { weaponId: 'wpn_autocannon_s', damage: 20, damageType: 'kinetic' } });
  const receipt = surfaceContactFromBodies(bolt, target, { point, normal: { x: -1, z: 0 } }, state.tick);
  const hit = projectileHitPayload(bolt, target, point, receipt);
  gun.resolveProjectileHit(hit);
  bus.emit('projectile:hit', hit);
  const [first] = readShieldContactMeta(target.id, target.occupantGeneration);
  assert.ok(first.absorbed > 0 && first.incident.z > 0);
  assert.equal(first.incident.z, damage.approach.z);
  // The projectile handler delegates shield material to damage. Exercise the
  // presenter entry point on that same receipt to catch duplicate rings.
  presenter.handleHit(damage, true);
  const seats = readShieldContactMeta(target.id, target.occupantGeneration);
  assert.equal(surfaces, 0);
  assert.equal(seats.length, 1);
  assert.equal(seats[0].serial, first.serial + 1);
  assert.equal(seats[0].absorbed, damage.shieldDamage);
  assert.equal(seats[0].overload, damage.shieldDamage >= target.shieldMax * .33);
});
