import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { bindBoltColumns, flyProjectiles, freeProjectileSlot, projectileAtContact, projectileStoreFor } from '../src/core/projectileFlight.js';
import { weapons } from '../src/systems/weapons.js';
import { combat, makeEnemySpawnSpec } from '../src/systems/combat.js';
import { WEAPONS } from '../src/data/weapons.js';
import { GUN_FAMILY_BANDS, SCREEN_DEPTH_WU } from '../src/data/gunFamilies.js';
import { compileAttackSpec } from '../src/combat/attackSpec.js';
import { createLineage } from '../src/combat/attackLineage.js';
import { COMBAT_DRAW_ROW as ROW } from '../src/runtime/combatDrawPacket.js';
import { createProjectileDrawView, createProjectileDrawWriter } from '../src/runtime/projectileDrawFrames.js';
import { bindStuntEvidence, unbindStuntEvidence } from '../src/combat/stuntEvidence.js';
import { StuntFlightObserver } from '../src/combat/stuntFlightEvidence.js';
import { mines } from '../src/systems/mines.js';
import { getAsteroidFieldRock, insertAsteroidFieldRock } from '../src/world/asteroidField.js';
import { getFarActor, insertFarActor } from '../src/world/farActorTable.js';
import { queryFieldBodies } from '../src/core/fields/fieldStepAccelerator.js';

const DT = 1 / 60;
const fr = Math.fround;
const flightCtx = (store = null) => ({ steps: 1, substeps: 6, h: fr(fr(DT) / 6), ox: 0, oz: 0, store,
  consumeCommand: () => null, consumeContinuation: () => null, massOf: () => 1 });
const ship = (sim, x, z, team, radius = 3) => sim.spawn(
  { type: 'ship', team, pos: { x, z }, radius, hull: 800, hullMax: 800, collides: true });
const bolt = (sim, ownerId) => sim.spawn({ type: 'projectile', team: 0, ownerId,
  pos: { x: -20, z: 0 }, vel: { x: 3600, z: 0 }, radius: 1, ttl: 5, collides: true,
  data: { kind: 'bullet', damage: 17 } });

function flyAndSweep(sim, shot) {
  flyProjectiles(sim.state.entityIndex.projectiles, flightCtx(projectileStoreFor(sim.state)));
  assert.ok(shot.pos.x > 35, `bolt flew to x=${shot.pos.x}`);
  sim.registry.get('physics').sweepProjectiles(DT, sim.state);
}

test('a climb evades a flat bolt but a rising bolt sweeps through the same shield', t => {
  const sim = createSimulation({ seed: 19, systems: [physics] });
  t.after(() => sim.dispose());
  sim.state.mode = 'flight';
  const pilot = ship(sim, 10, 0, 1, 4);
  pilot.shield = 100;
  pilot.isPlayer = pilot._chaseFlight = true;
  pilot.pos.y = pilot.prevPos.y = 20;
  sim.state.playerId = pilot.id;
  const hits = [];
  sim.bus.on('projectile:hit', p => hits.push(p));
  const flat = bolt(sim, 400);
  flyAndSweep(sim, flat);
  assert.equal(hits.length, 0);
  flat.alive = false;
  const rising = bolt(sim, 401);
  rising.vel.y = 2400;
  flyAndSweep(sim, rising);
  assert.equal(hits.length, 1);
  const p = hits[0];
  assert.equal(p.targetId, pilot.id);
  assert.equal(p.projectileVelocity.y, 2400);
  assert.ok(p.pos.y > 17 && p.pos.y < 18 && p.normal.y < -.5);
  assert.equal(p.segment.to.y, p.pos.y);
  assert.ok(Math.abs(p.receipt.point.y - p.pos.y) < .01);
  assert.ok(Math.abs(p.receipt.normal.y - p.normal.y) < .01);
});

test('a level shot passes under a raised NPC and contacts a lower ship behind it', t => {
  const sim = createSimulation({ seed: 41, systems: [physics] });
  t.after(() => sim.dispose());
  sim.state.mode = 'flight';
  const above = sim.spawn({ type: 'ship', team: 1, pos: { x: 4, y: 20, z: 0 },
    radius: 4, hull: 30, shield: 20, collides: true });
  const below = ship(sim, 20, 0, 1, 4);
  const hits = [];
  sim.bus.on('projectile:hit', p => hits.push(p.targetId));
  flyAndSweep(sim, bolt(sim, 401));
  assert.equal(above.pos.y, 20);
  assert.deepEqual(hits, [below.id]);
});

test('a descending bolt spends its range vertically before a planar target', t => {
  const sim = createSimulation({ seed: 19, systems: [physics] });
  t.after(() => sim.dispose());
  sim.state.mode = 'flight';
  ship(sim, 10, 0, 1, 3);
  const hits = [];
  sim.bus.on('projectile:hit', p => hits.push(p));
  const shot = bolt(sim, 401);
  shot.vel.y = -3600;
  shot.prevPos.y = shot.pos.y = 30;
  shot.data.spawnPos = { x: -20, y: 30, z: 0 };
  shot.data.maxDistance = 32;
  flyAndSweep(sim, shot);
  assert.equal(hits.length, 0);
  assert.equal(shot.alive, false);
  assert.ok(Math.abs(Math.hypot(shot.pos.x + 20, shot.pos.y - 30) - 32) < .01);
});

test('bound bolt hits the nearest eligible target despite reversed candidates, then its recycled slot ignores the old bolt', () => {
  const sim = createSimulation({ seed: 4242, systems: [physics] });
  let replacement = null;
  try {
    const { state, bus } = sim;
    state.mode = 'flight';
    const owner = ship(sim, 0, 0, 0); // on the path, but ineligible: the bolt's owner
    const far = ship(sim, 35, 0, 1); // spawned before near, so candidates arrive far-first
    const near = ship(sim, 20, 0, 1);
    const shot = bolt(sim, owner.id);
    const slot = shot._slot;
    assert.equal(projectileStoreFor(sim.state).owner[slot], owner.id);
    assert.equal(projectileStoreFor(sim.state).damage[slot], 17);
    const hits = [];
    bus.on('projectile:hit', payload => {
      hits.push(payload);
      if (replacement || payload.projectileId !== shot.id) return;
      freeProjectileSlot(shot, projectileStoreFor(state));
      replacement = { id: 900001, type: 'projectile', alive: true, team: 2, ownerId: 987654,
        pos: { x: 500, z: 500 }, vel: { x: 0, z: 0 }, rot: 0, radius: 2, ttl: 3, collides: true,
        flags: { fresh: true }, data: { kind: 'bullet', damage: 3, ownerId: 987654 } };
      bindBoltColumns(replacement, state.tick, projectileStoreFor(state));
    });
    flyAndSweep(sim, shot);
    assert.equal(hits[0]?.targetId, near.id);
    assert.equal(hits[0].damage, 17);
    assert.ok(replacement, 'hit listener recycled the slot');
    assert.equal(replacement._slot, slot);
    assert.equal(shot.alive, false);
    assert.equal(replacement.alive, true);
    assert.deepEqual(replacement.pos, { x: 500, z: 500 });
    assert.equal(hits.length, 1);
    shot.data.damage = 99; shot.data.ownerId = 111111;
    assert.equal(replacement.ownerId, 987654);
    assert.equal(replacement.data.damage, 3);
  } finally {
    if (replacement) freeProjectileSlot(replacement);
    sim.dispose();
  }
});

test('equal-time contacts keep the first candidate under the existing tie policy', () => {
  const sim = createSimulation({ seed: 4242, systems: [physics] });
  try {
    const { state, bus } = sim;
    state.mode = 'flight';
    const first = ship(sim, 10, 8, 1, 10);
    const second = ship(sim, 10, -8, 1, 10);
    const owner = ship(sim, -60, 0, 0);
    const shot = bolt(sim, owner.id);
    const hits = [];
    bus.on('projectile:hit', payload => { if (payload.projectileId === shot.id) hits.push(payload); });
    flyAndSweep(sim, shot);
    assert.equal(hits[0]?.targetId, first.id);
    assert.notEqual(hits[0]?.targetId, second.id);
  } finally { sim.dispose(); }
});

test('one incoming bolt threatens the pilot, misses the dodging hull and hits the mine behind it', t => {
  const sim = createSimulation({ seed: 4242, systems: [physics, mines, combat] });
  const { state, bus } = sim;
  state.mode = 'flight';
  const pilot = ship(sim, 0, 0, 0, 6);
  state.playerId = pilot.id;
  const enemy = sim.spawn(makeEnemySpawnSpec('reaver_pirate', 1, { x: 300, z: 0 }));
  const mine = sim.helpers.placeMine({ ownerId: pilot.id, team: 0, pos: { x: -70, z: 0 }, hull: 15 });
  const round = sim.spawn({ type: 'projectile', team: 1, ownerId: enemy.id, radius: 1, ttl: 5, collides: true,
    pos: { x: 160, z: 0 }, vel: { x: -360, z: 0 }, data: { kind: 'bullet', damage: 500 } });
  bindStuntEvidence(state);
  t.after(() => { unbindStuntEvidence(state); freeProjectileSlot(round); sim.dispose(); });
  const observer = new StuntFlightObserver();
  const misses = [], hits = [];
  bus.on('projectile:nearMiss', p => misses.push(p.projectileId));
  bus.on('projectile:hit', p => hits.push(p.targetId));
  for (let i = 0; i < 45 && round.alive; ++i) {
    state.tick++;
    state.simTime = state.tick * DT;
    if (i === 2) pilot.pos.z = 16;
    round.prevPos.copy(round.pos);
    flyProjectiles(state.entityIndex.projectiles, flightCtx(projectileStoreFor(state)));
    sim.registry.get('physics').sweepProjectiles(DT, state);
    observer.update(state);
    if (i === 0) {
      assert.equal(state.entityIndex.ready, true);
      assert.deepEqual([...observer.tracks.values()].map(row => row.entityId), [round.id],
        `threat at ${round.pos.x} moving ${round.vel.x} from ${round.ownerId} alive=${round.alive} hit=${hits}`);
    }
  }
  assert.deepEqual(misses, [round.id]);
  assert.deepEqual(hits, [mine.id]);
  assert.equal(pilot.hull, 800);
});

test('recycling a bolt before combat retains one burn credited to its original owner', () => {
  let shot, replacement, hit;
  const recycle = { name: 'recycle', init({ bus, state }) {
    bus.on('projectile:hit', p => {
      hit = p;
      assert.equal(projectileAtContact(state, hit), shot);
      freeProjectileSlot(shot, projectileStoreFor(state));
      replacement = { id: shot.id, type: 'projectile', alive: true, ownerId: p.targetId, team: 1,
        radius: 1, ttl: 2, data: { kind: 'bullet', damage: 1 } };
      bindBoltColumns(replacement, state.tick, projectileStoreFor(state));
      shot.data.damagePacket.statuses.length = 0;
      shot.data.damagePacket.channels.thermal = 0;
    });
  } };
  const sim = createSimulation({ seed: 4242, systems: [physics, recycle, weapons, combat] });
  try {
    const { state, bus } = sim;
    state.mode = 'flight';
    const pilot = ship(sim, -60, 0, 0);
    state.playerId = pilot.id;
    const target = ship(sim, 20, 0, 1);
    shot = bolt(sim, pilot.id);
    shot.data.damagePacket = { channels: { thermal: 17 }, statuses: [{ id: 'status_burning' }] };
    const damage = [], burns = [];
    bus.on('combat:damage', p => damage.push([p.attackerId, p.targetId]));
    bus.on('combat:statusApplied', p => burns.push([p.attackerId, p.targetId, p.statusId]));
    flyAndSweep(sim, shot);
    assert.equal(hit.bolt.slot, replacement._slot);
    assert.notEqual(hit.bolt.generation, projectileStoreFor(sim.state).generation[replacement._slot]);
    assert.equal(projectileAtContact(state, hit), null);
    assert.equal(hit.bolt.team, 0);
    assert.ok(Object.isFrozen(hit.bolt));
    assert.deepEqual(damage, [[pilot.id, target.id]]);
    assert.equal(hit.damagePacket.channels.thermal, 17);
    state.tick++;
    sim.registry.get('combat').ensureKernel().prePhysics(DT);
    assert.deepEqual(burns, [[pilot.id, target.id, 'status_burning']]);
    assert.equal(replacement.data.damage, 1);
  } finally { if (replacement) freeProjectileSlot(replacement); sim.dispose(); }
});

function fireAndIntegrate(sim, target, modifiers, ricochet = false, weaponId = 'wpn_pulse_laser_s') {
  const { state } = sim;
  state.mode = 'flight';
  const shooter = ship(sim, -60, 0, 0);
  state.playerId = shooter.id;
  const def = { ...WEAPONS.find(row => row.id === weaponId), hullRicochet: ricochet };
  const compiled = compileAttackSpec({ weaponId: def.id, modifiers: modifiers ?? def.attackTraits });
  assert.equal(compiled.ok, true);
  const spec = compiled.spec;
  const liveRuntime = createLineage({ spec, createdTick: state.tick, sourceEntityId: shooter.id });
  sim.registry.get('weapons')._spawnProjectile(shooter, { ...def, defId: def.id }, def, 0, target, false, state, { spec, liveRuntime });
  const shot = state.entityIndex.projectiles.at(-1);
  shot.prevPos.set(-20, 0, 0);
  shot.pos.set(-20, 0, 0);
  shot.vel.set(3600, 0, 0);
  const host = sim.registry.get('physics');
  host._integrateProjectiles(state, {
    world: { integrationParameters: { numSolverIterations: 4 } },
    fixedDt: DT, _frameOrigin: { x: 245, z: -300 },
  }, 1);
  return { shot, runtime: liveRuntime };
}

test('one live step spends two pierces in distance order and stops on the third hull', () => {
  const sim = createSimulation({ seed: 4242, systems: [weapons, physics, combat] });
  try {
    const far = ship(sim, 30, 0, 1), middle = ship(sim, 15, 0, 1), near = ship(sim, 0, 0, 1);
    const { shot, runtime } = fireAndIntegrate(sim, near, [['mod_piercing_core', 2]]);
    const hits = [];
    sim.bus.on('projectile:hit', payload => hits.push(payload));
    sim.registry.get('physics').sweepProjectiles(DT, sim.state);
    assert.deepEqual(hits.map(hit => hit.targetId), [near.id, middle.id, far.id]);
    assert.ok(hits.every(hit => hit.damage === shot.data.damage && hit.projectileId === shot.id));
    assert.ok([near, middle, far].every(target => target.hull < 800));
    assert.equal(runtime.remaining.pierces, 0);
    assert.equal(shot.alive, false);
  } finally { sim.dispose(); }
});

test('a penetrating round crossing a large escort over several ticks hits once, then meets a wall before cargo', () => {
  const sim = createSimulation({ seed: 4242, systems: [weapons, physics, combat] });
  try {
    const cargo = ship(sim, 225, 0, 1);
    const wall = sim.spawn({ type: 'station', pos: { x: 170, z: 0 }, radius: 14,
      collides: true, hull: 1000, hullMax: 1000, team: 1 });
    const escort = ship(sim, 70, 0, 1, 78);
    const { shot, runtime } = fireAndIntegrate(sim, escort, null, false, 'wpn_railgun_m');
    const hits = [];
    sim.bus.on('projectile:hit', p => hits.push(p.targetId));
    const host = sim.registry.get('physics');
    host.sweepProjectiles(DT, sim.state);
    assert.equal(shot.alive, true);
    assert.equal(runtime.remaining.pierces, 1);
    const afterEntry = escort.hull;
    for (let tick = 0; tick < 4 && shot.alive; tick++) {
      sim.registry.get('core').preStep(DT, sim.state);
      flyProjectiles(sim.state.entityIndex.projectiles, flightCtx(projectileStoreFor(sim.state)));
      host.sweepProjectiles(DT, sim.state);
    }
    assert.deepEqual(hits, [escort.id, wall.id]);
    assert.equal(escort.hull, afterEntry);
    assert.equal(cargo.hull, 800);
    assert.equal(shot.alive, false);
  } finally { sim.dispose(); }
});

test('the first projectile:hit listener sees the resolved bank, and a replaced slot receives no continuation', () => {
  let shot = null, replacement = null;
  const seen = [];
  const early = { name: 'early', init({ bus, state }) {
    bus.on('projectile:hit', (p) => {
      seen.push({
        damage: p.damage, ownerId: p.ownerId, boltSlot: p.bolt?.slot,
        attackContinued: p.attackContinued, segmentTo: p.segment?.to,
        channels: p.damagePacket?.channels,
      });
      if (!shot || p.projectileId !== shot.id) return;
      freeProjectileSlot(shot, projectileStoreFor(state));
      replacement = { id: shot.id, type: 'projectile', alive: true, ownerId: 999, team: 2,
        pos: { x: 500, z: 500 }, vel: { x: 0, z: 0 }, radius: 1, ttl: 2, data: { kind: 'bullet', damage: 1 } };
      bindBoltColumns(replacement, state.tick, projectileStoreFor(state));
    });
  } };
  const sim = createSimulation({ seed: 4242, systems: [physics, early, weapons, combat] });
  try {
    const { state } = sim;
    const target = ship(sim, 0, 0, 1);
    shot = fireAndIntegrate(sim, target, [['mod_bank_shot', 1]], true).shot;
    sim.registry.get('physics').sweepProjectiles(DT, state);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].ownerId, state.playerId);
    assert.equal(seen[0].attackContinued, true, 'the listener sees the resolved continuation');
    assert.ok(seen[0].damage > 0);
    assert.ok(seen[0].channels && Object.values(seen[0].channels).some(value => value > 0));
    assert.ok(seen[0].boltSlot >= 0);
    assert.ok(seen[0].segmentTo && Number.isFinite(seen[0].segmentTo.x), 'the impact segment is captured');
    assert.ok(target.hull < 800);
    assert.equal(shot.alive, false);
    assert.ok(replacement && replacement._slot === seen[0].boltSlot);
    assert.equal(replacement.alive, true);
    assert.deepEqual(replacement.pos, { x: 500, z: 500 });
    assert.deepEqual(replacement.vel, { x: 0, z: 0 });
    assert.equal(replacement.data.damage, 1);
    assert.equal(projectileStoreFor(state).owner[replacement._slot], 999);
  } finally { if (replacement) freeProjectileSlot(replacement); sim.dispose(); }
});

test('an optic absorb resolves before the first projectile:hit listener and deals no damage', () => {
  const seen = [];
  const early = { name: 'early', init({ bus }) {
    bus.on('projectile:hit', (p) => seen.push({
      damage: p.damage, channels: p.damagePacket?.channels, statuses: p.statuses,
    }));
  } };
  const sim = createSimulation({ seed: 4242, systems: [physics, early, weapons, combat] });
  try {
    const { state } = sim;
    const rock = sim.spawn({ type: 'asteroid', pos: { x: 12, z: 0 }, radius: 10, collides: true,
      hull: 80, hullMax: 80, data: { opticMaterial: 'stone', material: 'rock' } });
    fireAndIntegrate(sim, rock, []);
    sim.registry.get('physics').sweepProjectiles(DT, state);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].damage, 0);
    assert.equal(seen[0].channels?.thermal, 0);
    assert.equal(seen[0].channels?.ion, 0);
    assert.deepEqual(seen[0].statuses, []);
    assert.equal(rock.hull, 80);
  } finally { sim.dispose(); }
});

test('a lethal pierce kills each crossed hull once and stops on the third', () => {
  const sim = createSimulation({ seed: 4242, systems: [weapons, physics, combat] });
  try {
    const far = ship(sim, 30, 0, 1);
    const middle = ship(sim, 15, 0, 1);
    const near = ship(sim, 0, 0, 1);
    near.hull = 1; near.hullMax = 1;
    middle.hull = 1; middle.hullMax = 1;
    const killed = [];
    sim.bus.on('entity:killed', p => killed.push(p.id));
    const { shot } = fireAndIntegrate(sim, near, [['mod_piercing_core', 2]]);
    sim.registry.get('physics').sweepProjectiles(DT, sim.state);
    assert.deepEqual(killed, [near.id, middle.id]);
    assert.equal(near.alive, false);
    assert.equal(middle.alive, false);
    assert.ok(far.hull < 800);
    assert.equal(shot.alive, false);
  } finally { sim.dispose(); }
});

test('the same escort can cross the flight line again after the point of entry has cleared', () => {
  const sim = createSimulation({ seed: 4242, systems: [weapons, physics, combat] });
  try {
    const escort = ship(sim, 5, 0, 1);
    const { shot } = fireAndIntegrate(sim, escort, null, false, 'wpn_railgun_m');
    const host = sim.registry.get('physics'), hits = [];
    sim.bus.on('projectile:hit', p => hits.push(p.targetId));
    host.sweepProjectiles(DT, sim.state);
    assert.ok(shot.pos.x > escort.pos.x + escort.radius + shot.radius);
    escort.pos.x = 75;
    sim.registry.get('core').preStep(DT, sim.state);
    flyProjectiles(sim.state.entityIndex.projectiles, flightCtx(projectileStoreFor(sim.state)));
    host.sweepProjectiles(DT, sim.state);
    assert.deepEqual(hits, [escort.id, escort.id], 'the existing attack cooldown still owns repeat damage');
  } finally { sim.dispose(); }
});

function contactForGun(weaponId, offset) {
  const sim = createSimulation({ seed: 4242, systems: [weapons, physics, combat] });
  try {
    const target = ship(sim, 12, offset, 1, 10);
    const strikes = [];
    const helpers = sim.registry.get('weapons').helpers;
    helpers.combatPhysics = { ...helpers.combatPhysics, applyImpulse(request) {
      if (request.entityId === target.id) strikes.push(request);
      return true;
    } };
    fireAndIntegrate(sim, target, [], false, weaponId);
    sim.registry.get('physics').sweepProjectiles(DT, sim.state);
    assert.equal(strikes.length, 1);
    return strikes[0];
  } finally { sim.dispose(); }
}

test('centre, shoulder and tip shots launch the same mass but earn different concussion spin', () => {
  for (const weaponId of ['wpn_concussion_cannon_s', 'wpn_concussion_cannon_m']) {
    const def = WEAPONS.find(w => w.id === weaponId);
    for (const offset of [0, 5, -9]) {
      const hit = contactForGun(weaponId, offset);
      assert.ok(Math.abs(hit.impulse.x - def.impulsePerHit) < 0.01, String(hit.impulse.x));
      assert.equal(hit.impulse.z, 0);
      assert.ok(Math.abs(hit.maxTorque - def.tumbleTorque * Math.abs(offset) / 10) < 0.01,
        `offset ${offset} gave ${hit.maxTorque}`);
    }
  }
});

test('even an unbraked light hull stays inside the stream displacement band during a burst', () => {
  for (const id of ['wpn_bank_stream_m', 'wpn_flak_turret_s']) {
    const hit = contactForGun(id, 0);
    const gun = WEAPONS.find(w => w.id === id);
    let displacement = 0;
    for (let i = 0; i < gun.rof; i++) displacement += hit.impulse.x / 16 * (1 - i / gun.rof);
    assert.ok(displacement > 0 && displacement <= SCREEN_DEPTH_WU * GUN_FAMILY_BANDS.hose.kick.max,
      `${id} pushed the reference Wasp ${displacement} units in a second`);
  }
});

test('a live bank spends only the remaining flight time on a second surface behind the muzzle', () => {
  const sim = createSimulation({ seed: 4242, systems: [weapons, physics, combat] });
  try {
    const front = ship(sim, 0, 0, 1), behind = ship(sim, -30, 0, 1);
    const { shot, runtime } = fireAndIntegrate(sim, front, [['mod_bank_shot', 1]], true);
    const hits = [];
    sim.bus.on('projectile:hit', payload => hits.push(payload));
    sim.registry.get('physics').sweepProjectiles(DT, sim.state);
    assert.deepEqual(hits.map(hit => hit.targetId), [front.id, behind.id]);
    assert.ok(front.hull < 800 && behind.hull < 800);
    assert.equal(runtime.remaining.bounces, 0);
    assert.equal(shot.alive, false);
  } finally { sim.dispose(); }
});

test('a surviving bank finishes the step in its flight column and cannot overshoot into the next hull', () => {
  const sim = createSimulation({ seed: 4242, systems: [weapons, physics, combat] });
  try {
    const front = ship(sim, 0, 0, 1), distant = ship(sim, -56, 0, 1);
    const { shot } = fireAndIntegrate(sim, front, [['mod_bank_shot', 1]], true);
    const hits = [];
    sim.bus.on('projectile:hit', payload => hits.push(payload));
    sim.registry.get('physics').sweepProjectiles(DT, sim.state);
    assert.deepEqual(hits.map(hit => hit.targetId), [front.id]);
    assert.equal(shot.alive, true);
    assert.equal(distant.hull, 800);
    assert.ok(shot.pos.x < -35 && shot.pos.x > -52);
    assert.equal(projectileStoreFor(sim.state).x[shot._slot], Math.fround(shot.pos.x - 245));
    assert.equal(projectileStoreFor(sim.state).vx[shot._slot], Math.fround(shot.vel.x));
  } finally { sim.dispose(); }
});

test('the committed picture follows a bank to its corner, keeps the missile, and snaps a recycled bolt', t => {
  const sim = createSimulation({ seed: 4242, systems: [weapons, physics, combat] });
  t.after(() => sim.dispose());
  const { state } = sim;
  const plate = ship(sim, 0, 0, 1);
  const { shot } = fireAndIntegrate(sim, plate, [['mod_bank_shot', 1]], true);
  const slot = shot._slot;
  state.tick = 1;
  sim.registry.get('physics').sweepProjectiles(DT, state);
  const missile = sim.spawn({ type: 'projectile', team: 1, ownerId: plate.id, pos: { x: 140, z: 0 },
    vel: { x: -12, z: 0 }, radius: 2, ttl: 5, data: { kind: 'missile', weaponId: 'wpn_missile_rack_s' } });
  const fill = createProjectileDrawWriter(), view = createProjectileDrawView();
  const rows = new Float64Array(ROW.STRIDE * 2);
  function commit() {
    const { rowCount } = fill(state, { rows, capacity: 2 });
    assert.equal(rowCount, 2);
    assert.ok(view.applyTable({ valid: true, epoch: 1, publish: state.tick, tick: state.tick, simTime: state.tick * DT,
      projectiles: rows, projectileCount: rowCount, groupOverflow: 0 }));
  }
  commit();
  assert.equal(rows[ROW.ID], shot.id);
  assert.equal(rows[ROW.BIRTH_TICK], 0);
  assert.equal(rows[ROW.STRIDE + ROW.ID], missile.id);
  const span = projectileStoreFor(sim.state).segmentFraction[slot];
  assert.ok(span > 0 && span < 1);
  view.presentAt((1 - span) * DT);
  const corner = view.entities.find(e => e.id === shot.id);
  assert.ok(Math.abs(corner.pos.x - projectileStoreFor(sim.state).startX[slot]) < 1e-5);
  view.presentAt(DT);
  assert.ok(Math.abs(corner.pos.x - shot.pos.x) < 1e-4);
  const oldId = shot.id, oldGeneration = shot.occupantGeneration;
  sim.helpers.removeEntity(oldId, { immediate: true });
  state.tick++;
  const replacement = sim.spawn({ id: oldId, type: 'projectile', team: 1, ownerId: plate.id, ttl: 5, radius: 1,
    pos: { x: 700, z: 30 }, vel: { x: 40, z: 0 }, data: { kind: 'bullet', weaponId: 'wpn_autocannon_s' } });
  assert.equal(replacement._slot, slot);
  assert.notEqual(replacement.occupantGeneration, oldGeneration);
  commit();
  assert.equal(rows[ROW.ID], missile.id, 'a recycled slot cannot reorder the presentation lane');
  view.presentAt(2 * DT);
  const last = view.entities.find(e => e.id === oldId);
  assert.equal(last.pos.x, 700);
  assert.equal(last.sweepFrom.x, 700, 'no cross-room streak from the previous occupant');
  assert.equal(last.ownerId, plate.id);
  sim.helpers.removeEntity(oldId, { immediate: true });
});

test('a single sweep still promotes at most the per-tick dormant cap along a corridor', () => {
  const sim = createSimulation({ seed: 4242, systems: [physics] });
  try {
    const { state } = sim;
    state.mode = 'flight';
    const owner = ship(sim, 0, 1000, 0);
    const rocks = [];
    for (let i = 1; i <= 10; i++) {
      rocks.push(insertAsteroidFieldRock(state, {
        pos: { x: i * 5, z: 0 }, radius: 2, hull: 100, hullMax: 100,
      }));
    }
    sim.spawn({ type: 'projectile', team: 0, ownerId: owner.id, pos: { x: 0, z: 0 },
      vel: { x: 3600, z: 0 }, radius: 1, ttl: 5, collides: true, data: { kind: 'bullet', damage: 17 } });
    flyProjectiles(state.entityIndex.projectiles, flightCtx(projectileStoreFor(state)));
    sim.registry.get('physics').sweepProjectiles(DT, state);
    const promoted = rocks.filter(rock => getAsteroidFieldRock(state, rock.id) === null);
    const dormant = rocks.filter(rock => getAsteroidFieldRock(state, rock.id) === rock);
    assert.equal(promoted.length, 8);
    assert.equal(dormant.length, 2);
    assert.deepEqual(dormant.map(rock => rock.id), rocks.slice(8).map(rock => rock.id));
  } finally { sim.dispose(); }
});

test('a rock inserted by a hit listener waits for the next volley', () => {
  const sim = createSimulation({ seed: 4242, systems: [physics] });
  try {
    const { state } = sim;
    state.mode = 'flight';
    const owner = ship(sim, 0, 1000, 0);
    ship(sim, 10, 0, 1);
    insertAsteroidFieldRock(state, { pos: { x: 8000, z: 0 }, radius: 8, hull: 100 });
    const first = bolt(sim, owner.id);
    const second = bolt(sim, owner.id);
    second.pos.z = 400;
    let inserted;
    sim.bus.on('projectile:hit', hit => {
      if (hit.projectileId === first.id) {
        inserted = insertAsteroidFieldRock(state, { pos: { x: 10, z: 400 }, radius: 8, hull: 100 });
      }
    });
    flyAndSweep(sim, first);
    assert.ok(inserted);
    assert.equal(getAsteroidFieldRock(state, inserted.id), inserted);
    assert.equal(second.alive, true);
  } finally { sim.dispose(); }
});

test('simultaneous distant volleys leave the untouched field between them dormant', () => {
  const sim = createSimulation({ seed: 4242, systems: [physics] });
  try {
    const { state } = sim;
    state.mode = 'flight';
    const owner = ship(sim, 0, 4000, 0);
    const leftRock = insertAsteroidFieldRock(state, { pos: { x: -960, z: 0 }, radius: 8, hull: 100 });
    const rightRock = insertAsteroidFieldRock(state, { pos: { x: 960, z: 0 }, radius: 8, hull: 100 });
    const middleRock = insertAsteroidFieldRock(state, { pos: { x: 0, z: 0 }, radius: 8, hull: 100 });
    const table = state.world.asteroidField;
    const counting = new Map(table.grid);
    const getBucket = Map.prototype.get.bind(counting);
    let middleReads = 0;
    counting.get = (key) => {
      const bucket = getBucket(key);
      if (bucket && bucket.includes(middleRock)) middleReads++;
      return bucket;
    };
    table.grid = counting;
    sim.spawn({ type: 'projectile', team: 0, ownerId: owner.id, pos: { x: -1000, z: 0 },
      vel: { x: 3600, z: 0 }, radius: 1, ttl: 5, collides: true, data: { kind: 'bullet', damage: 17 } });
    sim.spawn({ type: 'projectile', team: 0, ownerId: owner.id, pos: { x: 1000, z: 0 },
      vel: { x: -3600, z: 0 }, radius: 1, ttl: 5, collides: true, data: { kind: 'bullet', damage: 17 } });
    flyProjectiles(state.entityIndex.projectiles, flightCtx(projectileStoreFor(state)));
    sim.registry.get('physics').sweepProjectiles(DT, state);
    assert.ok(state.entities.get(leftRock.id)?.alive, 'left volley wakes its rock');
    assert.ok(state.entities.get(rightRock.id)?.alive, 'right volley wakes its rock');
    assert.equal(getAsteroidFieldRock(state, leftRock.id), null);
    assert.equal(getAsteroidFieldRock(state, rightRock.id), null);
    assert.equal(getAsteroidFieldRock(state, middleRock.id), middleRock);
    assert.equal(middleRock.alive, true);
    assert.equal(middleReads, 0, 'the field between the volleys is never requested');
  } finally { sim.dispose(); }
});

function fireLongBank(sim, target, startX, speed = 12000) {
  const { state } = sim;
  state.mode = 'flight';
  const shooter = ship(sim, startX - 2000, 600, 0);
  state.playerId = shooter.id;
  const def = { ...WEAPONS.find(row => row.id === 'wpn_pulse_laser_s'), hullRicochet: true };
  const compiled = compileAttackSpec({ weaponId: def.id, modifiers: [['mod_bank_shot', 1]] });
  assert.equal(compiled.ok, true);
  const spec = compiled.spec;
  const liveRuntime = createLineage({ spec, createdTick: state.tick, sourceEntityId: shooter.id });
  sim.registry.get('weapons')._spawnProjectile(
    shooter, { ...def, defId: def.id }, def, 0, target, false, state, { spec, liveRuntime });
  const shot = state.entityIndex.projectiles.at(-1);
  shot.prevPos.set(startX, 0, 0);
  shot.pos.set(startX, 0, 0);
  shot.vel.set(speed, 0, 0);
  const host = sim.registry.get('physics');
  host._integrateProjectiles(state, {
    world: { integrationParameters: { numSolverIterations: 4 } },
    fixedDt: DT, _frameOrigin: { x: 0, z: 0 },
  }, 1);
  return shot;
}

test('a bank across a cell edge promotes and hits the first dormant rock once', () => {
  const sim = createSimulation({ seed: 4242, systems: [weapons, physics, combat] });
  try {
    const { state, bus } = sim;
    state.mode = 'flight';
    const front = ship(sim, -960, 0, 1);
    const rock = insertAsteroidFieldRock(state, { pos: { x: -1125, z: 0 }, radius: 14, hull: 100, hullMax: 100 });
    const hits = [];
    bus.on('projectile:hit', payload => hits.push(payload.targetId));
    fireLongBank(sim, front, -975);
    sim.registry.get('physics').sweepProjectiles(DT, state);
    assert.deepEqual(hits, [front.id, rock.id], 'the banked shot wakes and hits the rock in the new cell once');
    assert.equal(getAsteroidFieldRock(state, rock.id), null);
    assert.ok(state.entities.get(rock.id)?.alive);
  } finally { sim.dispose(); }
});

test('a bank across a cell edge promotes and hits the first moving far actor once', () => {
  const sim = createSimulation({ seed: 4242, systems: [weapons, physics, combat] });
  try {
    const { state, bus } = sim;
    state.mode = 'flight';
    const front = ship(sim, -1060, 0, 1);
    const actorId = 50001;
    insertFarActor(state, {
      id: actorId, type: 'ship', alive: true, pos: { x: -1225, z: 0 },
      vel: { x: 0, z: 0 }, rot: 0, angVel: 0, radius: 15, mass: 20,
      hull: 100, hullMax: 100, team: 1, collides: true, data: {},
    }, 0, sim.helpers);
    const hits = [];
    bus.on('projectile:hit', payload => hits.push(payload.targetId));
    fireLongBank(sim, front, -1075);
    sim.registry.get('physics').sweepProjectiles(DT, state);
    assert.deepEqual(hits, [front.id, actorId], 'the banked shot wakes and hits the far actor in the new cell once');
    assert.equal(getFarActor(state, actorId), null);
    assert.ok(state.entities.get(actorId)?.alive);
  } finally { sim.dispose(); }
});

test('fields see pre-step bound shots and mid-tick supplements through the ordered store span', () => {
  const sim = createSimulation({ seed: 4244, systems: [] });
  try {
    const { state, helpers } = sim;
    state.mode = 'flight';
    const host = sim.registry.get('core');
    const store = projectileStoreFor(state);
    const shot = (x, z, id) => helpers.spawnEntity({
      id, type: 'projectile', team: 0, ownerId: null, pos: { x, z }, vel: { x: 120, z: 0 },
      radius: 1, ttl: 5, collides: true, data: { kind: 'bullet', damage: 3 },
    });
    const first = shot(40, 0);
    assert.equal(state.entityIndex.movables.includes(first), false);
    host.preStep(DT, state);
    assert.ok(store.boundCount >= 1);
    const ids = () => queryFieldBodies(state, { x: 0, z: 0 }, 120, [])
      .filter(entity => entity.type === 'projectile').map(entity => entity.id).sort((a, b) => a - b);
    assert.deepEqual(ids(), [first.id], 'pre-step shot layer is filled from the store span');
    const second = shot(70, 4);
    assert.deepEqual(ids(), [first.id, second.id],
      'a mid-tick spawn supplements the same pre-step shot layer');
    host.preStep(DT, state);
    assert.deepEqual(ids(), [first.id, second.id],
      'the next rebuild folds the supplement into the ordered span without duplicates');
    helpers.removeEntity(second.id, { immediate: true });
    const replacement = shot(70, -4, second.id);
    assert.notEqual(replacement.occupantGeneration, second.occupantGeneration);
    assert.deepEqual(ids(), [first.id, replacement.id],
      'a recycled slot replaces the dead row once mid-tick');
    host.preStep(DT, state);
    assert.deepEqual(ids(), [first.id, replacement.id],
      'the next pre-step keeps one live row per shot');
  } finally { sim.dispose(); }
});
