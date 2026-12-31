import test from 'node:test';
import assert from 'node:assert/strict';
import * as mod from '../src/systems/survivalWave.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { foundryHallContains } from '../src/data/foundryHall.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { SWARM_SPAWN_RETRY_TICKS } from '../src/systems/swarmSafety.js';

const proto = Object.values(mod).find((v) => v && typeof v === 'object' && typeof v._commitStragglers === 'function');

function wave(enemyPos) {
  const sys = Object.create(proto);
  const player = { id: 1, alive: true, pos: { x: 0, z: 0 } };
  const enemy = { id: 7, alive: true, type: 'ship', pos: { ...enemyPos }, data: { runCohort: 'survival', ai: { combatDoctrineId: 'pack_pursuit' } } };
  const removed = [];
  sys.state = { playerId: 1, entities: new Map([[1, player], [7, enemy]]) };
  sys.helpers = { removeEntity: (id) => removed.push(id) };
  sys._swarm = { killTarget: true };
  sys._wave = 6;
  sys._admittedTotal = 15;
  sys._plannedBodies = 15;
  sys._pending = [];
  sys._bossIds = new Set();
  sys._cohort = new Map([[7, { entity: enemy }]]);
  return { sys, enemy, removed };
}

test('a distant straggler commits after the grace window and stays alive in the cohort', () => {
  const { sys, enemy, removed } = wave({ x: 4000, z: 0 });
  for (let i = 0; i < 8 * 60 - 1; i++) sys._commitStragglers();
  assert.equal(enemy.data.ai.combatDoctrineId, 'pack_pursuit');
  sys._commitStragglers();
  assert.deepEqual(removed, []);
  assert.equal(enemy.alive, true);
  assert.equal(sys._cohort.has(enemy.id), true);
  assert.equal(enemy.data.ai.combatDoctrineId, 'brawler_commit');
  assert.equal(enemy.data.ai.swarmLastStand, true);
  assert.equal(enemy.data.ai.swarmHunt, true);
  assert.equal(enemy.data.ai.activity?.kind, 'attack_run');
  assert.equal(enemy.data.ai.activity?.reason, 'swarm_hunt:6');
  assert.equal(enemy.data.ai.activity?.targetId, 1);
});


test('a live straggler commits during the arrival phase instead of waiting out the round clock', () => {
  const { sys, enemy } = wave({ x: 2000, z: 0 });
  sys._admittedTotal = 14;
  sys._plannedBodies = 15;
  sys._pending = [{ id: 'inbound' }];
  for (let i = 0; i < 8 * 60; i++) sys._commitStragglers();
  assert.equal(enemy.data.ai.swarmHunt, true);
  assert.equal(enemy.data.ai.activity?.kind, 'attack_run');
  assert.equal(enemy.data.ai.activity?.reason, 'swarm_hunt:6');
});

test('a last-stand straggler still receives the missing hunt order', () => {
  const { sys, enemy } = wave({ x: 700, z: 0 });
  enemy.data.ai.swarmLastStand = true;
  enemy.data.ai.combatDoctrineId = 'brawler_commit';
  for (let i = 0; i < 8 * 60; i++) sys._commitStragglers();
  assert.equal(enemy.data.ai.swarmHunt, true);
  assert.equal(enemy.data.ai.activity?.kind, 'attack_run');
  assert.equal(enemy.data.ai.activity?.reason, 'swarm_hunt:6');
  assert.equal(enemy.data.ai.activity?.targetId, 1);
});


test('a hunted straggler that still cannot reach the fight is re-admitted inside it', () => {
  const { sys, enemy } = wave({ x: 2000, z: 0 });
  enemy.radius = 12;
  enemy.vel = { x: 90, y: 0, z: 0 };
  for (let i = 0; i < 10 * 60 - 1; i++) sys._commitStragglers();
  assert.equal(enemy.pos.x, 2000, 'the grace window still belongs to the hunt order');
  sys._commitStragglers();
  const d = Math.hypot(enemy.pos.x, enemy.pos.z);
  assert.ok(d <= 320, `the re-admitted hull lands inside fighting reach, not across the room (${d.toFixed(1)})`);
  assert.equal(enemy.vel.x, 0);
  assert.equal(enemy.data.ai.swarmHunt, true);
  assert.equal(enemy.data.ai.activity?.reason, 'swarm_hunt:6');
});


test('a hit during the hunt leaves the Corsair moving through its real recovery', () => {
  const { sys, enemy } = wave({ x: 461, z: 101 });
  const m = sys._cohort.get(enemy.id);
  enemy.vel = { x: 51, y: 0, z: -19 };
  for (let tick = 1; tick <= 600; tick++) {
    sys.state.simTime = tick / 60;
    if (tick === 464) enemy.lastDamageT = sys.state.simTime;
    sys._commitStragglers();
  }
  assert.equal(enemy.data.ai.swarmHunt, true, 'keep flying toward the pilot');
  assert.equal(m.strayTicks, 0);
  assert.deepEqual(enemy.pos, { x: 461, z: 101 });
  assert.deepEqual(enemy.vel, { x: 51, y: 0, z: -19 });
  assert.equal(enemy.flags?.noInterp, undefined);
  // Still stuck after another whole quiet interval. The rescue remains available.
  for (let tick = 601; tick <= 1200; tick++) {
    sys.state.simTime = tick / 60;
    sys._commitStragglers();
  }
  assert.ok(Math.hypot(enemy.pos.x, enemy.pos.z) <= 320);
});

test('the rescue never moves a held fighter, an active throw or a recovering hull', () => {
  for (const who of ['line', 'cold', 'plow', 'orbit', 'released', 'launched', 'tumble', 'recover', 'old line', 'old plow', 'old orbit', 'expired']) {
    const { sys, enemy } = wave({ x: 469, z: 0 });
    const s = sys.state;
    s.simTime = 10;
    sys._cohort.get(enemy.id).strayTicks = 599;
    enemy.occupantGeneration = 2;
    if (who.includes('line')) s.combat = { attachments: { byId: { F: {
      state: 'active', targetId: enemy.id, targetGeneration: who === 'line' ? 2 : 1, ownerId: s.playerId,
    } } } };
    if (who === 'cold') s.player = { telekinesis: { coldHeld: [enemy.id] } };
    if (who.includes('orbit')) s.player = { telekinesis: { orbit: [{ id: enemy.id, generation: who === 'orbit' ? 2 : 1 }] } };
    if (who.includes('plow')) s.fields = { plow: { held: [{ id: enemy.id, generation: who === 'plow' ? 2 : 1 }] } };
    if (who === 'released') enemy.data.thrownByPlayerUntil = 11;
    if (who === 'launched') Object.assign(enemy.data, { energisedBy: 1, energisedUntil: 11 });
    if (who === 'tumble') s.combat = { entities: { [enemy.id]: { pendingStatuses: [{ id: 'status_tumbling' }] } } };
    if (who === 'recover') enemy.data.recoveringUntil = 11;
    if (who === 'expired') Object.assign(enemy.data, { energisedBy: 1, energisedUntil: 10, thrownByPlayerUntil: 9, recoveringUntil: 10 });
    sys._commitStragglers();
    assert.equal(enemy.pos.x === 469, !who.startsWith('old') && who !== 'expired', who);
  }
});

test('a hunter that closed the gap gets another approach, a hull pinned in place does not', () => {
  const { sys, enemy } = wave({ x: 475, z: 0 });
  enemy.radius = 16;
  enemy.vel = { x: -70, y: 0, z: 0 };
  for (let i = 0; i < 480; i++) sys._commitStragglers();
  enemy.pos.x = 417;
  for (let i = 0; i < 120; i++) sys._commitStragglers();
  assert.equal(enemy.pos.x, 417);
  enemy.pos.x = 387;
  for (let i = 0; i < 120; i++) sys._commitStragglers();
  assert.equal(enemy.pos.x, 387, 'the Corsair closes a further 30 despite a wide turn by the pilot');
  assert.equal(enemy.vel.x, -70);
  for (let i = 0; i < 120; i++) sys._commitStragglers();
  assert.ok(Math.hypot(enemy.pos.x, enemy.pos.z) <= 320, 'no more progress despite the velocity');
});

test('a blocked hunt pull retries on the next arrival interval', () => {
  const { sys, enemy } = wave({ x: 2000, z: 0 });
  enemy.radius = 12;
  // One disc covering the whole candidate annulus: every seat the pull search
  // can propose (all bearings, radii to ~480 WU) overlaps it, so it finds none.
  const blocker = { id: 99, alive: true, type: 'asteroid', pos: { x: 0, z: 0 }, radius: 1000, vel: { x: 0, y: 0, z: 0 } };
  sys.state.entities.set(blocker.id, blocker);
  const step = () => { sys._commitStragglers(); };
  for (let i = 0; i < 10 * 60; i++) step();
  assert.equal(enemy.pos.x, 2000, 'the first pull opportunity at tick 600 finds no seat');
  sys.state.entities.delete(blocker.id);
  for (let i = 0; i < SWARM_SPAWN_RETRY_TICKS - 1; i++) step();
  assert.equal(enemy.pos.x, 2000, 'no retry inside the retry window');
  step();
  const d = Math.hypot(enemy.pos.x, enemy.pos.z);
  assert.ok(d <= 320, `re-admitted on the retry tick (${d.toFixed(1)})`);
});

test('the Foundry re-admission seat stays inside the closed hall', () => {
  const { sys, enemy } = wave({ x: 2000, z: 0 });
  enemy.radius = 12;
  sys.state.run = { kind: 'survival', phase: 'active', arenaId: FOUNDRY_ARENA_ID, ruleset: SWARM_RULESET };
  const hall = ensureFoundryHall(sys.state);
  for (let i = 0; i < 10 * 60; i++) sys._commitStragglers();
  const d = Math.hypot(enemy.pos.x, enemy.pos.z);
  assert.ok(d <= 420, `the seat is in the pilot's fight (${d.toFixed(1)})`);
  assert.equal(foundryHallContains(hall, enemy.pos.x, enemy.pos.z, enemy.radius, 4), true,
    'the seat is not behind the outer wall');
});

test('a ship or a boss outside the Foundry wall is put back in the room, however near it is', () => {
  for (const boss of [false, true]) {
    const { sys, enemy } = wave({ x: 2700, z: 0 });
    enemy.radius = 12;
    if (boss) { enemy.data.boss = { kind: 'swarm', wave: 6 }; sys._bossIds.add(enemy.id); }
    sys.state.run = { kind: 'survival', phase: 'active', arenaId: FOUNDRY_ARENA_ID, ruleset: SWARM_RULESET };
    const hall = ensureFoundryHall(sys.state);
    const pilot = sys.state.entities.get(1);
    pilot.pos = { x: 2540, z: 0 };
    for (let i = 0; i < 10 * 60; i++) sys._commitStragglers();
    assert.equal(foundryHallContains(hall, enemy.pos.x, enemy.pos.z, enemy.radius, 4), true, `boss ${boss}`);
    const seat = { ...enemy.pos };
    // Inside the room a boss keeps its own distance.
    pilot.pos = { x: -1000, z: 0 };
    for (let i = 0; boss && i < 20 * 60; i++) sys._commitStragglers();
    assert.deepEqual({ x: enemy.pos.x, z: enemy.pos.z }, { x: seat.x, z: seat.z });
  }
});

test('a straggler in range keeps the round open', () => {
  const { sys, removed } = wave({ x: 300, z: 0 });
  for (let i = 0; i < 20 * 60; i++) sys._commitStragglers();
  assert.deepEqual(removed, []);
});

function lastStand(count, elapsed) {
  const sys = Object.create(proto);
  const player = { id: 1, alive: true, pos: { x: 0, z: 0 } };
  const entities = new Map([[1, player]]);
  const cohort = new Map();
  for (let i = 0; i < count; i++) {
    const id = 10 + i;
    const enemy = { id, alive: true, type: 'ship', pos: { x: 500, z: i * 40 }, data: { runCohort: 'survival', ai: { combatDoctrineId: 'pack_pursuit' } } };
    entities.set(id, enemy);
    cohort.set(id, { entity: enemy });
  }
  sys.state = { playerId: 1, entities };
  sys._swarm = { killTarget: true };
  sys._admittedTotal = 15;
  sys._plannedBodies = 15;
  sys._pending = [];
  sys._bossIds = new Set();
  sys._cohort = cohort;
  sys._elapsedSeconds = () => elapsed;
  sys._durationSeconds = () => 60;
  sys._commitLastStand();
  return [...cohort.values()].map((m) => m.entity.data.ai.combatDoctrineId);
}

test('once the round clock is spent the last few survivors commit to the pilot', () => {
  assert.deepEqual(lastStand(3, 61), ['brawler_commit', 'brawler_commit', 'brawler_commit']);
});

test('the pack keeps its own doctrine while the clock runs or while many remain', () => {
  assert.deepEqual(lastStand(3, 30), ['pack_pursuit', 'pack_pursuit', 'pack_pursuit']);
  assert.ok(lastStand(5, 90).every((d) => d === 'pack_pursuit'));
});


test('a carried survivor releases last stand with the old round hunt', () => {
  const { sys, enemy } = wave({ x: 300, z: 0 });
  enemy.data.ai.swarmHunt = true;
  enemy.data.ai.swarmLastStand = true;
  enemy.data.ai.nextEventAtT = 12;
  enemy.data.nextEventAtT = 12;
  sys._releaseHuntOrders();
  assert.equal(enemy.data.ai.swarmHunt, false);
  assert.equal(enemy.data.ai.swarmLastStand, false);
  assert.equal(enemy.data.ai.nextEventAtT, undefined);
  assert.equal(enemy.data.nextEventAtT, undefined);
  assert.equal(enemy.data.ai.activity?.reason, 'survival_pursuit');
});
