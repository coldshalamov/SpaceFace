// SIM-MAW-BIG — in Swarm the round-5 Iron Maw is twice its Adventure size: 112 across,
// a 120-wide Keelbreaker lane, its mouth riding the bow of the bigger hull. Adventure
// keeps the 28-radius Maw it has; the Cryo champion keeps its own size.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createProductionCapitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import { IRON_MAW } from '../src/data/encounters/capital-boss/iron-maw.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { materializeWaveBatch } from '../src/systems/waveMaterialization.js';
import { resolvePhysicsBodySpec } from '../src/core/physicsAuthority.js';
import { readIronMawMouth, resolveBossShapes } from '../src/combat/capitalBossGeometry.js';
import { observeCapitalBody } from '../src/systems/capitalBossEncounters.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { foundryGatehouseBay, foundryHallFieldSpot } from '../src/data/foundryHall.js';
import { bootFoundrySwarm, DT } from './helpers/foundryHallRuntime.mjs';

const SEED = 4242;

function spawnChampion(arenaId, wave = 5) {
  const plan = planWave({ seed: SEED, arenaId, wave, ruleset: 'swarm' });
  const champion = plan.packages.find((entry) => entry.champion);
  assert.ok(champion, `${arenaId} round ${wave} fields a champion`);
  const state = createGameState(SEED);
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: SEED });
  state.run.phase = 'wave_intro';
  state.run.wave = wave;
  state.run.arenaId = arenaId;
  const helpers = {
    spawnBudget: { request: (count) => count, bindEntity: () => true, releaseSome() {} },
    spawnEntity(spec) {
      const entity = { ...spec, id: state.nextEntityId++, alive: true };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const scoreId = plan.swarm.bossScoreId;
  const receipt = materializeWaveBatch({ state, helpers }, {
    ...champion, ownerId: `champion:${arenaId}`, level: plan.level,
    seed: SEED, wave, arenaId, swarm: true, bossName: plan.swarm.bossLabel,
    capitalBoss: Boolean(scoreId), capitalEncounterId: scoreId,
  });
  assert.equal(receipt.admitted, 1);
  return state.entities.get(receipt.spawnedIds[0]);
}

test('the round-5 helios champion materializes at radius 56, mass 1200, hull 680, lane 120', () => {
  const boss = spawnChampion('helios_core');
  assert.equal(boss.radius, 56);
  assert.equal(boss.mass, 1200);
  assert.equal(boss.hull, 680);
  assert.equal(boss.hullMax, 680);
  assert.equal(boss.data.capitalLaneWidth, 120);
  assert.equal(resolvePhysicsBodySpec(boss).radius, 56, 'the physics body agrees with the hull shape');
  assert.equal(IRON_MAW.actors.find((a) => a.role === 'capital_hull').radius, 28,
    'the authored actor stays the 28-radius Adventure hull');
  assert.deepEqual(IRON_MAW.swarmHull, { radius: 56, mass: 1200, laneWidth: 120 });
});

test('a Cryo round-5 champion keeps its own size (no swarmHull stamp)', () => {
  const boss = spawnChampion('cryo_drift');
  assert.notEqual(boss.radius, 56, 'the Cryo champion is not resized to the Maw');
  assert.equal(boss.data.capitalLaneWidth, undefined, 'no Maw lane stamp on the Cryo champion');
});

test('the Keelbreaker lane is 120 wide in Swarm and the beat width in Adventure', () => {
  const boss = spawnChampion('helios_core');
  const beat = IRON_MAW.score.beats.find((b) => b.id === 'keelbreaker');
  const lane = beat.shapes.find((s) => s.kind === 'lane');
  const target = { pos: { x: boss.pos.x + 400, z: boss.pos.z } };
  const swarmLane = resolveBossShapes(beat, observeCapitalBody(boss), target).find((s) => s.kind === 'lane');
  assert.equal(swarmLane.radius * 2, Math.max(lane.width, 120), 'Swarm lane carries the 120 hull width');
  const adventureBoss = { ...boss, data: { ...boss.data } };
  delete adventureBoss.data.capitalLaneWidth;
  const advLane = resolveBossShapes(beat, observeCapitalBody(adventureBoss), target).find((s) => s.kind === 'lane');
  assert.equal(advLane.radius * 2, lane.width, 'Adventure keeps the authored beat width');
});

function mawFixture(t, { bossPos = { x: 0, z: 0 }, wall = null } = {}) {
  let sim;
  const helpers = {
    routeCombatDamage(packet) { return packet; },
    spawnEntity(spec) {
      const { state } = sim;
      const id = state.nextEntityId++;
      const entity = { ...spec, id, alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
        vel: spec.vel ? { ...spec.vel } : { x: 0, z: 0 } };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  sim = createSimulation({ seed: SEED, systems: [createProductionCapitalBossEncounters()], helpers });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed: SEED }),
    arenaId: 'helios_core', phase: 'active', wave: 5, telemetry: {} };
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: -900, z: 0 },
    vel: { x: 0, z: 0 }, radius: 8, mass: 40, hull: 100, hullMax: 100, collides: true });
  state.playerId = player.id;
  if (wall) sim.spawn({ type: 'asteroid', pos: wall.pos, vel: { x: 0, z: 0 }, radius: wall.radius, mass: 4000, hull: 9999, hullMax: 9999, collides: true });
  const boss = sim.spawn({ type: 'ship', team: 1, pos: bossPos, vel: { x: 0, z: 0 }, rot: 0,
    radius: 56, mass: 1200, hull: 680, hullMax: 680, collides: true, data: { isCapitalBoss: true } });
  const owner = sim.registry.get('capitalBossEncounters');
  owner.start({ encounterId: 'capital_boss_hulk', fightId: 'swarm:w5:iron_maw', bossId: boss.id, targetId: player.id });
  return { sim, state, boss, record: () => state.capitalBossEncounters.fights['swarm:w5:iron_maw'] };
}

test('the big Maw dies into two halves and its scrap, open floor or 80 from a wall', (t) => {
  for (const opts of [{}, { wall: { pos: { x: 56 + 80 + 40, z: 0 }, radius: 40 } }]) {
    const h = mawFixture(t, opts);
    h.sim.bus.emit('entity:killed', { id: h.boss.id });
    const record = h.record();
    assert.equal(record.mawDeath.halves.length, 2, 'two keel halves');
    for (const id of record.mawDeath.halves) {
      const half = h.state.entities.get(id);
      assert.ok(half?.alive, 'each half is a live body');
      assert.equal(half.radius, IRON_MAW.swarmMouth.death.halfRadius);
      assert.equal(half.data.mawHalf, true);
    }
    assert.equal(record.mawDeath.scrap.length, 60, 'the scrap fountain is unchanged');
  }
});

test('mouth geometry rides the big bow: 96 ahead, radius 40, near edge at the hull radius', () => {
  assert.equal(IRON_MAW.swarmMouth.centerAhead, 96);
  assert.equal(IRON_MAW.swarmMouth.radius, 40);
  assert.equal(IRON_MAW.swarmMouth.centerAhead - IRON_MAW.swarmMouth.radius, IRON_MAW.swarmHull.radius,
    'the near edge is still the bow');
  assert.equal(IRON_MAW.swarmMouth.death.halfSeparation, 56);
  assert.equal(IRON_MAW.swarmMouth.death.halfRadius, 44);
});

test('live round 5: the Maw waits in the gatehouse clear of both jambs, then stands in the room', async () => {
  const world = await bootFoundrySwarm({ startWave: 5 });
  const { runtime, state, player } = world;
  try {
    const hall = activeFoundryHall(state);
    assert.ok(hall, 'a live Foundry hall');
    assert.ok(hall.gateDoor.halfWidth >= 56 + 8,
      `the gatehouse door fits a radius-56 hull (${hall.gateDoor.halfWidth} half-width)`);
    const findBoss = () => [...state.entities.values()].find((e) =>
      e.alive !== false && e.data?.boss?.scoreId === 'capital_boss_hulk');
    let boss = findBoss();
    assert.ok(boss, 'the round-5 Maw is fielded');
    assert.equal(boss.radius, 56);
    assert.equal(boss.mass, 1200);
    assert.equal(boss.hullMax, 680);
    for (let i = 0; i < 120; i++) runtime.step(DT);
    boss = findBoss();
    assert.ok(foundryGatehouseBay(hall, boss.pos.x, boss.pos.z, 56),
      'with the pilot near the start the Maw waits inside the gatehouse bay, clear of the jambs');
    // Pilot to the far end of the hall: the Maw comes out and stands on clear floor inside.
    const door = hall.gateDoor;
    let far = null;
    for (const sgn of [1, -1]) {
      const cand = { x: door.pos.x + door.normal.x * 700 * sgn, z: door.pos.z + door.normal.z * 700 * sgn };
      if (foundryHallFieldSpot(hall, cand.x, cand.z, 16) && !foundryGatehouseBay(hall, cand.x, cand.z, 16)) { far = cand; break; }
    }
    assert.ok(far, 'a far-end pilot seat exists');
    player.pos.x = far.x; player.pos.z = far.z;
    player.vel.x = 0; player.vel.z = 0;
    let inside = false;
    for (let i = 0; i < 1800 && !inside; i++) {
      runtime.step(DT);
      boss = findBoss();
      inside = !!boss && !foundryGatehouseBay(hall, boss.pos.x, boss.pos.z, 0)
        && foundryHallFieldSpot(hall, boss.pos.x, boss.pos.z, 56);
    }
    assert.ok(inside, 'with the pilot at the far end the Maw stands on clear floor inside the room');
    // The mouth publishes while the jaw is open (a recovery beat); step the live fight on.
    let mouth = null;
    for (let i = 0; i < 3600 && !mouth; i++) { runtime.step(DT); mouth = readIronMawMouth(state); }
    boss = findBoss();
    assert.ok(mouth, 'the live mouth publishes once the fight is in the room');
    assert.equal(mouth.radius, 40);
    assert.ok(Math.abs(Math.hypot(mouth.x - boss.pos.x, mouth.z - boss.pos.z) - 96) < 1,
      'the live mouth centre is 96 ahead of the hull');
  } finally {
    world.runtime.dispose();
  }
});
