import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { projectileStoreFor } from '../src/core/projectileFlight.js';
import { WEAPONS } from '../src/data/weapons.js';
import { weapons } from '../src/systems/weapons.js';
import { combat } from '../src/systems/combat.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { createKillcamRecorder, encodeKillcamTape } from '../src/sim/killcamTape.js';
import { killReplay, ADVENTURE_POSE_STRIDE } from '../src/systems/killReplay.js';
import { bindStuntEvidence, unbindStuntEvidence } from '../src/combat/stuntEvidence.js';
import { compileAttackSpec } from '../src/combat/attackSpec.js';
import { createLineage } from '../src/combat/attackLineage.js';
import {
  sampleProjectileEvidence, serializeProjectileEvidence, restoreProjectileEvidence,
} from '../src/combat/stuntProjectileEvidence.js';
import {
  createProjectileDrawView, createProjectileDrawWriter, PROJECTILE_DRAW_SCOPE,
} from '../src/runtime/projectileDrawFrames.js';
import { COMBAT_DRAW_ROW as ROW } from '../src/runtime/combatDrawPacket.js';

const DT = 1 / 60;

test('indexed death tape keeps list order across swap removal, oversubscribed rounds and a vanished hull', t => {
  const sim = createSimulation({ seed: 47, systems: [], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  const ship = x => sim.spawn({ type: 'ship', team: 1, pos: { x, z: 0 }, radius: 8 });
  const pilot = ship(0);
  state.playerId = pilot.id;
  const victim = ship(10);
  for (let x = 0; x < 32; x++) sim.spawn({ type: 'asteroid', pos: { x, z: 1 }, radius: 1 });
  const recorders = [0, 1].map(() => createKillcamRecorder({ sampleCount: 5, maxRounds: 2 }));
  const capture = tick => {
    state.tick = tick;
    recorders[0].note(state);
    recorders[1].note({ tick, playerId: state.playerId, entityList: state.entityList });
  };
  for (let x = 0; x < 4; x++) sim.spawn({ type: 'projectile', pos: { x, z: 2 }, radius: 1 });
  capture(0);
  victim.pos.x += 1;
  capture(2);
  sim.helpers.removeEntity(victim.id, { immediate: true });
  capture(4);
  const [indexed, walked] = recorders.map(rec => encodeKillcamTape(rec));
  assert.equal(indexed.flashes.length, 1);
  assert.equal(indexed.rounds.length, 2);
  assert.deepEqual(indexed, walked);
});

test('perception, tape and stunt history distinguish two shots that reused both id and flight row', t => {
  const sim = createSimulation({ seed: 47, systems: [aiPorts, weapons, killReplay], updateOrder: [] });
  const { state } = sim;
  t.after(() => { unbindStuntEvidence(state); sim.dispose(); });
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 6 });
  const fighter = sim.spawn({ type: 'ship', team: 1, pos: { x: 125, z: 0 }, radius: 6 });
  state.playerId = pilot.id;
  bindStuntEvidence(state);
  const def = WEAPONS.find(w => w.id === 'wpn_pulse_laser_s');
  const fire = () => {
    sim.registry.get('weapons')._spawnProjectile(pilot, { ...def, defId: def.id }, def, 0, fighter, false, state, {});
    return state.entityIndex.projectiles.at(-1);
  };
  const record = () => {
    for (let i = 0; i < ADVENTURE_POSE_STRIDE; ++i) {
      state.tick++;
      sim.registry.get('killReplay').update(1 / 60, state);
    }
    sampleProjectileEvidence(state, sim.bus);
    const rows = state.replay.latestPoseSample.poses.filter(e => e.type === 'projectile');
    assert.equal(rows.length, 1);
    const seen = sim.helpers.aiSensors.liveFrameFor(fighter.id, state.tick).contacts
      .filter(c => String(c.id) === rows[0].id);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].ownerId, pilot.id);
    assert.equal(seen[0].team, rows[0].team);
    assert.equal(seen[0].pos.x, rows[0].x);
    return rows[0];
  };
  // Only a shot fired while flying keeps a stunt record.
  pilot.pos.x = -40;
  pilot.vel.x = 10;
  sampleProjectileEvidence(state, sim.bus);
  pilot.pos.x = 0;
  pilot.vel.x = 0;
  pilot.vel.z = 10;
  const first = fire(), slot = first._slot;
  const oldPose = record();
  const saved = serializeProjectileEvidence(state);
  assert.equal(Object.keys(saved.shots).length, 1);
  restoreProjectileEvidence(state, saved);
  sim.helpers.removeEntity(first.id, { immediate: true });
  state.tick++;
  sampleProjectileEvidence(state, sim.bus);
  pilot.pos.x = 40;
  pilot.vel.x = 10;
  pilot.vel.z = 0;
  const next = fire();
  assert.equal(next.id, first.id);
  assert.equal(next._slot, slot);
  const newPose = record();
  assert.equal(newPose.generation, next.occupantGeneration);
  assert.equal(oldPose.generation, first.occupantGeneration);
  assert.equal(newPose.x - oldPose.x, 40);
  const history = serializeProjectileEvidence(state);
  assert.deepEqual(Object.keys(history.shots), [next.data.stuntProjectile.lifeId]);
});

test('a mixed volley with a mid-tick bank and immediate slot reuse yields ordered tracks and the bank final segment', t => {
  const sim = createSimulation({ seed: 4242, systems: [weapons, physics, combat] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const store = projectileStoreFor(state);
  const shooter = sim.spawn({ type: 'ship', team: 0, pos: { x: -60, z: 0 } });
  state.playerId = shooter.id;
  const plate = sim.spawn({ type: 'ship', team: 1, pos: { x: 0, z: 0 }, radius: 3, hull: 800, hullMax: 800, collides: true });
  const gun = sim.registry.get('weapons');
  const def = WEAPONS.find(row => row.id === 'wpn_pulse_laser_s');
  const firePlain = () => {
    gun._spawnProjectile(shooter, { ...def, defId: def.id }, def, 0, null, false, state, {});
    return state.entityIndex.projectiles.at(-1);
  };
  const first = firePlain();
  const bankDef = { ...def, hullRicochet: true };
  const compiled = compileAttackSpec({ weaponId: def.id, modifiers: [['mod_bank_shot', 1]] });
  assert.equal(compiled.ok, true);
  const liveRuntime = createLineage({ spec: compiled.spec, createdTick: state.tick, sourceEntityId: shooter.id });
  gun._spawnProjectile(shooter, { ...bankDef, defId: def.id }, bankDef, 0, plate, false, state, { spec: compiled.spec, liveRuntime });
  const banked = state.entityIndex.projectiles.at(-1);
  const missileDef = WEAPONS.find(row => row.id === 'wpn_missile_rack_m');
  gun._spawnProjectile(shooter, { ...missileDef, defId: missileDef.id }, missileDef, 0, plate, true, state, {});
  const missile = state.entityIndex.projectiles.at(-1);
  assert.equal(missile.data.kind, 'missile');
  const last = firePlain();
  banked.prevPos.set(-20, 0, 0);
  banked.pos.set(-20, 0, 0);
  banked.vel.set(3600, 0, 0);
  state.tick = 1;
  const host = sim.registry.get('physics');
  host._integrateProjectiles(state, {
    world: { integrationParameters: { numSolverIterations: 4 } },
    fixedDt: DT, _frameOrigin: { x: 245, z: -300 },
  }, 1);
  host.sweepProjectiles(DT, state);
  const bankSlot = banked._slot;
  assert.equal(banked.alive, true);
  assert.ok(store.segmentFraction[bankSlot] > 0 && store.segmentFraction[bankSlot] < 1);
  const bankStartX = store.startX[bankSlot], bankStartZ = store.startZ[bankSlot];
  const fill = createProjectileDrawWriter();
  const rows = new Float64Array(ROW.STRIDE * 8);
  const view = createProjectileDrawView();
  const ids = (count) => Array.from({ length: count }, (_, index) => rows[index * ROW.STRIDE + ROW.ID]);
  const apply = (sequence) => {
    const { rowCount } = fill(state, { rows, capacity: 8 });
    assert.ok(view.apply({ rows, rowCount, scope: PROJECTILE_DRAW_SCOPE, epoch: 1, sequence,
      coverageTick: state.tick, simTime: state.tick / 60 }));
    return rowCount;
  };
  const count1 = apply(1);
  assert.deepEqual(ids(count1), [first.id, banked.id, missile.id, last.id]);
  const bankRow = ROW.STRIDE;
  assert.equal(rows[bankRow + ROW.ID], banked.id);
  assert.ok(rows[bankRow + ROW.SHIELD_MAX] > 0 && rows[bankRow + ROW.SHIELD_MAX] < 1);
  assert.ok(Math.abs(rows[bankRow + ROW.HULL_MAX] - bankStartX) < 1e-6);
  assert.ok(Math.abs(rows[bankRow + ROW.SHIELD] - bankStartZ) < 1e-6);
  view.presentAt(state.tick / 60);
  assert.deepEqual(view.entities.map(entity => entity.id), [first.id, banked.id, missile.id, last.id]);
  // Immediate id and row reuse: the retired life leaves the span, the new life joins at its tail.
  const oldId = first.id, oldGeneration = first.occupantGeneration;
  state.tick = 2;
  sim.helpers.removeEntity(first.id, { immediate: true });
  const replacement = firePlain();
  assert.equal(replacement.id, oldId);
  assert.notEqual(replacement.occupantGeneration, oldGeneration);
  const count2 = apply(2);
  assert.deepEqual(ids(count2), [banked.id, missile.id, last.id, replacement.id]);
  view.presentAt(state.tick / 60);
  assert.deepEqual(view.entities.map(entity => entity.id), [banked.id, missile.id, last.id, replacement.id]);
  const fresh = view.entities.at(-1);
  assert.equal(fresh.occupantGeneration, replacement.occupantGeneration);
  assert.equal(fresh.sweepFrom.x, replacement.pos.x, 'one fresh streak with no cross-room segment');
});

test('a remote volley stays out of local kill replay while the ordered span still holds it', t => {
  const sim = createSimulation({ seed: 49, systems: [weapons, killReplay], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 6 });
  const remote = sim.spawn({ type: 'ship', team: 1, pos: { x: 3000, z: 0 }, radius: 6 });
  state.playerId = pilot.id;
  const gun = sim.registry.get('weapons');
  const def = WEAPONS.find(row => row.id === 'wpn_pulse_laser_s');
  const fire = (owner) => {
    gun._spawnProjectile(owner, { ...def, defId: def.id }, def, 0, null, false, state, {});
    return state.entityIndex.projectiles.at(-1);
  };
  const near = fire(pilot), far = fire(remote);
  const active = [];
  projectileStoreFor(state).visitOrdered(entity => active.push(entity));
  assert.deepEqual(active, [near, far]);
  for (let i = 0; i < ADVENTURE_POSE_STRIDE; ++i) {
    state.tick++;
    sim.registry.get('killReplay').update(1 / 60, state);
  }
  const poses = state.replay.latestPoseSample.poses.filter(entity => entity.type === 'projectile');
  assert.deepEqual(poses.map(entity => String(entity.id)), [String(near.id)]);
  assert.ok(!poses.some(entity => String(entity.id) === String(far.id)));
});
