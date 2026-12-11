import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ProjectileStore } from '../src/core/projectileStore.js';
import { flyProjectiles, flyBatch, quantizedYaw } from '../src/core/projectileFlight.js';
import { preloadLaneCore } from '../src/core/crowdCore/loader.js';

const fixture = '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';
const fr = Math.fround;
function bolts() {
  let seed = 12345;
  const rng = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  return Array.from({ length: 200 }, (_, i) => ({ id: i, type: 'projectile', alive: true,
    pos: { x: fr((rng() - .5) * 3000), z: fr((rng() - .5) * 3000) },
    vel: { x: fr((rng() - .5) * 700), z: fr((rng() - .5) * 700) },
    rot: (rng() - .5) * 6, data: { kind: i % 5 ? 'bullet' : 'missile' } }));
}
const context = () => ({ steps: 1, substeps: 6, h: fr(fr(1 / 60) / 6), ox: 0, oz: 0,
  consumeCommand: () => null, consumeContinuation: () => null, massOf: () => 1 });

test('lowest free slot is deterministic over 10,000 allocation and release cycles', () => {
  const store = new ProjectileStore(), live = [];
  for (let i = 0; i < 10000; i++) {
    if (live.length && i % 3 === 0) { const n = (i * 17) % live.length; store.free(live.splice(n, 1)[0]); }
    const expected = Array.from({ length: live.length + 1 }, (_, n) => n).find(n => !live.includes(n));
    const slot = store.alloc({}); assert.equal(slot, expected); live.push(slot);
    if (live.length > 64) store.free(live.shift());
  }
});

test('200 bolts reproduce the recorded old flight after 60 ticks, including a core loading mid-flight', async () => {
  const list = bolts(), ctx = context();
  for (let tick = 0; tick < 60; tick++) {
    if (tick === 30) assert.ok(await preloadLaneCore());
    flyProjectiles(list, ctx);
  }
  const actual = Buffer.from(new Float64Array(list.flatMap(e => [e.pos.x, e.pos.z])).buffer).toString('base64');
  assert.equal(actual, fixture);
  const firstSlot = list[0]._slot;
  list.shift().alive = false;
  flyProjectiles(list, ctx);
  const replacement = bolts()[0]; list.push(replacement);
  flyProjectiles(list, ctx);
  assert.equal(replacement._slot, firstSlot);
});

test('live flight applies impulses, bounce continuations, steering and displaced poses', () => {
  const [bolt, missile] = bolts(); missile.data.kind = 'missile';
  const list = [bolt, missile], ctx = context();
  flyProjectiles(list, ctx);
  bolt.pos.x += 10; bolt.pos.z -= 5;
  missile.vel.x = 42; missile.vel.z = -19;
  ctx.consumeCommand = e => e === bolt ? { impulses: [{ x: 4, z: -8 }] } : null;
  ctx.massOf = () => 2;
  ctx.consumeContinuation = e => e === bolt ? { velocity: { x: 7, z: 9 }, yaw: .8 } : null;
  const x = Float64Array.of(fr(bolt.pos.x), fr(missile.pos.x));
  const z = Float64Array.of(fr(bolt.pos.z), fr(missile.pos.z));
  const vx = Float64Array.of(7, 42), vz = Float64Array.of(9, -19);
  flyBatch(x, z, vx, vz, 2, ctx.steps, ctx.substeps, ctx.h);
  flyProjectiles(list, ctx);
  assert.deepEqual(list.map(e => [e.pos.x, e.pos.z, e.vel.x, e.vel.z]), [[x[0], z[0], 7, 9], [x[1], z[1], 42, -19]]);
  assert.equal(bolt.rot, quantizedYaw(.8));
  ctx.consumeContinuation = () => null;
  const prior = bolt.vel.x;
  flyProjectiles(list, ctx);
  assert.equal(bolt.vel.x, fr(prior + 2));
});

import { createSimulation } from '../src/core/sim.js';
import { weapons } from '../src/systems/weapons.js';
import { WEAPONS } from '../src/data/weapons.js';
import { physics, projectileHitPayload } from '../src/core/physics.js';
import { save } from '../src/save/saveSystem.js';
import { projectileStore, projectileDamage, bindBoltColumns, freeProjectileSlot } from '../src/core/projectileFlight.js';
import { insertAsteroidFieldRock } from '../src/world/asteroidField.js';

function liveShot() {
  const sim = createSimulation({ seed: 4242, systems: [weapons, physics] });
  const { state } = sim;
  state.mode = 'flight';
  const shooter = sim.spawn({ type: 'ship', team: 0, pos: { x: -45, z: 0 } });
  state.playerId = shooter.id;
  const def = WEAPONS.find(row => row.id === 'wpn_pulse_laser_s');
  sim.registry.get('weapons')._spawnProjectile(shooter, { ...def, defId: def.id }, def, 0, null, false, state, {});
  return { sim, shot: state.entityIndex.projectiles.at(-1) };
}

test('real bolt spawn preserves its saved fields, accessor and expiry release', () => {
  const { sim, shot } = liveShot();
  const slot = shot._slot, generation = projectileStore.generation[slot];
  assert.equal(projectileStore.spawnTick[slot], sim.state.tick);
  assert.equal(projectileStore.radius[slot], shot.radius);
  shot.ttl = 0.01;
  assert.equal(projectileStore.life[slot], 0.01);
  const saveHost = Object.assign(Object.create(save), { state: sim.state });
  const row = saveHost._serializeEntities().persistent.find(e => e.id === shot.id);
  assert.equal(row.ttl, shot.ttl);
  assert.equal(row.radius, shot.radius);
  assert.equal(Object.hasOwn(row, 'spawnTick'), false);
  const plainShot = { ...shot, ttl: shot.ttl, radius: shot.radius, occupantGeneration: shot.occupantGeneration };
  const oldShapeHost = Object.assign(Object.create(save), { state: { ...sim.state, entityList: sim.state.entityList.map(e => e === shot ? plainShot : e) } });
  assert.deepEqual(row, oldShapeHost._serializeEntities().persistent.find(e => e.id === shot.id));
  sim.step(1 / 60);
  assert.equal(shot.alive, false);
  assert.equal(projectileStore.entities[slot], undefined);
  assert.equal(projectileStore.generation[slot], generation + 1);
  assert.equal(shot.ttl, 0);
  assert.equal(shot.radius, 0);
  sim.dispose();
});

test('real bolt sweep hits a rock within its column-backed radius', () => {
  const { sim, shot } = liveShot();
  const { state, bus } = sim;
  shot.prevPos.x = 360; shot.prevPos.z = 0;
  shot.pos.x = 390; shot.pos.z = 0;
  shot.radius = 8;
  const rock = insertAsteroidFieldRock(state, { pos: { x: 390, z: 20 }, radius: 14, hull: 40, hullMax: 40 });
  const hits = [];
  bus.on('projectile:hit', payload => hits.push(payload));
  sim.registry.get('physics').sweepProjectiles(1 / 60, state);
  assert.ok(hits.some(hit => hit.targetId === rock.id));
  sim.dispose();
});

import { compileAttackSpec } from '../src/combat/attackSpec.js';
import { createLineage } from '../src/combat/attackLineage.js';
import { combat } from '../src/systems/combat.js';

test('spawned split bolts retain column damage, team and owner through the real sweep', () => {
  const sim = createSimulation({ seed: 4242, systems: [weapons, physics, combat] });
  try {
    const { state, bus } = sim;
    state.mode = 'flight';
    const shooter = sim.spawn({ type: 'ship', team: 0, pos: { x: -45, z: 0 } });
    state.playerId = shooter.id;
    const target = sim.spawn({ type: 'ship', team: 1, pos: { x: 0, z: 0 }, radius: 3, hull: 800, hullMax: 800, collides: true });
    const def = WEAPONS.find(row => row.id === 'wpn_pulse_laser_s');
    const compiled = compileAttackSpec({ weaponId: def.id, modifiers: [['mod_forked_core', 1]] });
    assert.equal(compiled.ok, true);
    const runtime = createLineage({ spec: compiled.spec, createdTick: state.tick, sourceEntityId: shooter.id });
    sim.registry.get('weapons')._spawnProjectile(shooter, { ...def, defId: def.id }, def, 0, target, false, state, { spec: compiled.spec, liveRuntime: runtime });
    const shot = state.entityIndex.projectiles.at(-1), slot = shot._slot;
    assert.equal(projectileStore.damage[slot], shot.data.damage);
    assert.equal(projectileStore.owner[slot], shooter.id);
    assert.equal(projectileStore.team[slot], shooter.team);
    let hit;
    bus.on('projectile:hit', payload => { if (payload.projectileId === shot.id) hit = payload; });
    shot.prevPos.set(-18, 0, 0); shot.pos.set(8, 0, 0);
    sim.registry.get('physics').sweepProjectiles(1 / 60, state);
    assert.equal(hit.damage, projectileStore.damage[slot]);
    const children = state.entityIndex.projectiles.filter(row => row !== shot);
    assert.equal(children.length, 2);
    for (const child of children) {
      assert.equal(projectileStore.team[child._slot], shooter.team);
      assert.equal(projectileStore.owner[child._slot], shooter.id);
      assert.equal(projectileStore.damage[child._slot], shot.data.damage * 0.55);
    }
  } finally { sim.dispose(); }
});

test('shared volley pierce budget stays in live slots when a sibling retires', () => {
  const sim = createSimulation({ seed: 4242, systems: [weapons, physics, combat] });
  try {
    const { state } = sim; state.mode = 'flight';
    const shooter = sim.spawn({ type: 'ship', team: 0, pos: { x: -45, z: 0 } }); state.playerId = shooter.id;
    const target = sim.spawn({ type: 'ship', team: 1, pos: { x: 0, z: 0 }, radius: 3, hull: 800, hullMax: 800, collides: true });
    const def = WEAPONS.find(row => row.id === 'wpn_pulse_laser_s');
    const compiled = compileAttackSpec({ weaponId: def.id, modifiers: [['mod_piercing_core', 2]] });
    assert.equal(compiled.ok, true);
    const runtime = createLineage({ spec: compiled.spec, createdTick: state.tick, sourceEntityId: shooter.id });
    const gun = sim.registry.get('weapons');
    const launch = () => { gun._spawnProjectile(shooter, { ...def, defId: def.id }, def, 0, target, false, state, { spec: compiled.spec, liveRuntime: runtime }); return state.entityIndex.projectiles.at(-1); };
    const first = launch(), sibling = launch();
    const before = runtime.remaining.pierces;
    assert.ok(before > 0);
    assert.equal(projectileStore.pierceLeft[first._slot], before);
    assert.equal(projectileStore.pierceLeft[sibling._slot], before);
    sibling.prevPos.set(-18, 0, 40); sibling.pos.set(8, 0, 40);
    first.prevPos.set(-18, 0, 0); first.pos.set(8, 0, 0);
    sim.registry.get('physics').sweepProjectiles(1 / 60, state);
    assert.equal(runtime.remaining.pierces, before - 1);
    assert.equal(projectileStore.pierceLeft[sibling._slot], before - 1);
    sim.helpers.removeEntity(first.id, { immediate: true });
    assert.equal(runtime.remaining.pierces, before - 1);
  } finally { sim.dispose(); }
});


test('a live hull ricochet spends its column bounce budget on the sweep', () => {
  const sim = createSimulation({ seed: 4242, systems: [weapons, physics, combat] });
  try {
    const { state } = sim; state.mode = 'flight';
    const shooter = sim.spawn({ type: 'ship', team: 0, pos: { x: -45, z: 0 } }); state.playerId = shooter.id;
    const target = sim.spawn({ type: 'ship', team: 1, pos: { x: 0, z: 0 }, radius: 3, hull: 800, hullMax: 800, collides: true });
    const def = { ...WEAPONS.find(row => row.id === 'wpn_pulse_laser_s'), hullRicochet: true };
    const compiled = compileAttackSpec({ weaponId: def.id, modifiers: [['mod_bank_shot', 1]] });
    assert.equal(compiled.ok, true);
    const runtime = createLineage({ spec: compiled.spec, createdTick: state.tick, sourceEntityId: shooter.id });
    sim.registry.get('weapons')._spawnProjectile(shooter, { ...def, defId: def.id }, def, 0, target, false, state, { spec: compiled.spec, liveRuntime: runtime });
    const shot = state.entityIndex.projectiles.at(-1), slot = shot._slot;
    assert.equal(projectileStore.bounceLeft[slot], 1);
    shot.prevPos.set(-18, 0, 0); shot.pos.set(8, 0, 0);
    sim.registry.get('physics').sweepProjectiles(1 / 60, state);
    assert.equal(projectileStore.bounceLeft[slot], 0);
    assert.equal(shot.alive, true);
    assert.ok(shot.vel.x < 0);
  } finally { sim.dispose(); }
});


test('a pierce-2 bolt hits two ships then dies on the third', () => {
  const sim = createSimulation({ seed: 4242, systems: [weapons, physics, combat] });
  try {
    const { state, bus } = sim; state.mode = 'flight';
    const shooter = sim.spawn({ type: 'ship', team: 0, pos: { x: -45, z: 0 } }); state.playerId = shooter.id;
    const targets = [0, 30, 60].map(x => sim.spawn({ type: 'ship', team: 1, pos: { x, z: 0 }, radius: 3, hull: 800, hullMax: 800, collides: true }));
    const def = WEAPONS.find(row => row.id === 'wpn_pulse_laser_s');
    const compiled = compileAttackSpec({ weaponId: def.id, modifiers: [['mod_piercing_core', 2]] });
    const runtime = createLineage({ spec: compiled.spec, createdTick: state.tick, sourceEntityId: shooter.id });
    sim.registry.get('weapons')._spawnProjectile(shooter, { ...def, defId: def.id }, def, 0, targets[0], false, state, { spec: compiled.spec, liveRuntime: runtime });
    const shot = state.entityIndex.projectiles.at(-1), slot = shot._slot, damage = projectileStore.damage[slot], hits = [];
    bus.on('projectile:hit', hit => { if (hit.projectileId === shot.id) hits.push(hit); });
    for (let i = 0; i < 3; i++) {
      shot.prevPos.set(i * 30 - 18, 0, 0); shot.pos.set(i * 30 + 8, 0, 0);
      sim.registry.get('physics').sweepProjectiles(1 / 60, state);
      assert.equal(hits[i].targetId, targets[i].id);
      assert.equal(hits[i].damage, damage);
      assert.ok(targets[i].hull < 800);
      assert.equal(shot.alive, i < 2);
      assert.equal(runtime.remaining.pierces, Math.max(0, 1 - i));
      if (i < 2) assert.equal(projectileStore.pierceLeft[slot], 1 - i);
    }
  } finally { sim.dispose(); }
});

test('bare bullet bridges writes, flags, retirement and slot reuse', () => {
  const sim = createSimulation({ seed: 4242, systems: [weapons, physics] });
  try {
    const spawn = (team, ownerId) => sim.spawn({ type: 'projectile', team, ownerId, pos: { x: 0, z: 9 }, vel: { x: 10, z: 0 }, radius: 1, ttl: 5, data: { kind: 'bullet' } });
    const old = spawn(1, 4242), slot = old._slot;
    old.data.damage = 42; old.data.ownerId = 999; old.flags = { tagged: true };
    assert.equal(projectileDamage(old), 42); assert.equal(projectileStore.damage[slot], 42);
    assert.equal(old.ownerId, 999); assert.equal(projectileStore.owner[slot], 999);
    assert.equal(projectileStore.flags[slot], old.flags);
    sim.helpers.removeEntity(old.id, { immediate: true });
    for (const value of [old.data.damage, old.data.ownerId, old.team, old.ownerId, old.flags, old.ttl, old.radius]) assert.equal(value, 0);
    const next = spawn(5, 123);
    assert.equal(next._slot, slot); assert.equal(next.data.damage, 0); assert.equal(next.team, 5); assert.equal(next.ownerId, 123);
    assert.notDeepEqual(next.flags, { tagged: true });
    old.data.damage = 99; old.ownerId = 888; old.flags = { stale: true };
    assert.equal(next.data.damage, 0); assert.equal(next.ownerId, 123); assert.notDeepEqual(next.flags, { stale: true });
    assert.equal(old.data.damage, 0);
  } finally { sim.dispose(); }
});

test('optic prism children retain the parent columns', () => {
  const sim = createSimulation({ seed: 4242, systems: [weapons] });
  try {
    const { state, bus } = sim; state.mode = 'flight';
    const shooter = sim.spawn({ type: 'ship', team: 2, pos: { x: -100, z: 0 } }); state.playerId = shooter.id;
    const prism = sim.spawn({ type: 'asteroid', pos: { x: 0, z: 0 }, radius: 13, collides: true, data: { opticMaterial: 'diamond' } });
    const parent = sim.spawn({ type: 'projectile', ownerId: shooter.id, team: 2, pos: { x: -20, z: 0 }, vel: { x: 220, z: 0 }, ttl: 10, radius: 1, data: { kind: 'bullet', damageType: 'energy', damage: 20, ownerId: shooter.id } });
    const before = new Set(state.entityIndex.projectiles.map(e => e.id));
    bus.emit('projectile:hit', projectileHitPayload(parent, prism, prism.pos));
    const children = state.entityIndex.projectiles.filter(e => !before.has(e.id));
    assert.equal(children.length, 8);
    for (const child of children) {
      assert.equal(projectileStore.team[child._slot], parent.team);
      assert.equal(projectileStore.owner[child._slot], parent.ownerId);
      assert.equal(projectileStore.damage[child._slot], parent.data.damage * 0.92);
    }
  } finally { sim.dispose(); }
});

test('columns grow beyond 1024 live bolts without losing values', () => {
  const bolts = [];
  try {
    for (let i = 0; i < 1100; i++) {
      const bolt = { type: 'projectile', data: { kind: 'bullet', damage: i + 1 }, team: i % 3, ownerId: i + 10, flags: 0, ttl: 5, radius: 1 };
      bindBoltColumns(bolt); bolts.push(bolt);
    }
    assert.ok(projectileStore.capacity > 1024);
    for (let i = 0; i < bolts.length; i++) {
      const bolt = bolts[i]; assert.equal(projectileStore.damage[bolt._slot], i + 1);
      assert.equal(projectileStore.team[bolt._slot], i % 3); assert.equal(projectileStore.owner[bolt._slot], i + 10);
    }
  } finally { for (const bolt of bolts) freeProjectileSlot(bolt); }
});
