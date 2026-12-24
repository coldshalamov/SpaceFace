// Round two hands you a haul: Wasps arrive in packs of five, then one Corsair to try it on.
// The real wave owner runs the round from the real plan; nothing here sets the pack size by hand.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { resetSwarmPressureState } from '../src/data/swarmMode.js';
import { swarmCastFirstWaveFor, swarmCourseCastIssues } from '../src/data/swarmCourseCast.js';
import { HAUL, haulStrength } from '../src/data/haul.js';

const ARENA = 'helios_core';
const SEED = 7;
const kindOf = (e) => e.data.lootTableId;

function begin(t, wave, mutators = [], swarmStake = undefined) {
  resetSwarmPressureState();
  const state = createGameState(SEED);
  state.mode = 'flight';
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: SEED }),
    { arenaId: ARENA, wave, phase: 'active' });
  const pilot = { id: state.nextEntityId++, type: 'ship', alive: true, radius: 8, mass: 400,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
  state.playerId = pilot.id;
  state.entities.set(pilot.id, pilot);
  state.entityList.push(pilot);
  const bus = createBus();
  const budget = makeBudgetApi(state);
  bus.on('entity:destroyed', (p) => budget.releaseEntity(p.id, p.entity));
  const born = [];
  const sys = Object.create(survivalWave);
  sys.init({ state, bus, helpers: {
    spawnBudget: budget,
    spawnEntity(spec) {
      const e = { ...spec, id: state.nextEntityId++, alive: true, pos: { ...spec.pos }, vel: { ...(spec.vel || { x: 0, z: 0 }) } };
      state.entities.set(e.id, e);
      state.entityList.push(e);
      if (e.data?.runCohort === 'survival') born.push(e);
      return e;
    },
    removeEntity(id) {
      const entity = state.entities.get(id);
      if (!entity) return;
      entity.alive = false;
      state.entities.delete(id);
      state.entityList = state.entityList.filter((e) => e !== entity);
      bus.emit('entity:destroyed', { id, entity });
    },
  } });
  t.after(() => { sys.destroy?.(); resetSwarmPressureState(); });
  const arrivals = [];
  bus.on('run:waveMaterialized', (p) => { if (p.admitted > 0) arrivals.push(p); });
  let cleared = 0;
  bus.on('run:waveCleared', () => { cleared++; });
  const plan = planWave({ seed: SEED, arenaId: ARENA, wave, ruleset: 'swarm', mutators, swarmStake });
  assert.ok(plan && plan.ok !== false, `round ${wave} plans`);
  bus.emit('run:wavePlanned', { wave, plan });
  bus.emit('run:waveStarted', { wave });
  const h = {
    born, arrivals, sys,
    cleared: () => cleared,
    alive: () => born.filter((e) => e.alive),
    tick(n = 1) {
      for (let i = 0; i < n; i++) { state.simTime += 1 / 60; state.tick += 1; sys.update(); }
    },
    kill(e) {
      e.alive = false;
      bus.emit('entity:killed', { id: e.id, tick: state.tick });
      sys.helpers.removeEntity(e.id);
    },
  };
  return h;
}

test('round 2: two packs of five Wasps, one more pack of five through one gate, and a Corsair last', (t) => {
  const h = begin(t, 2);
  h.tick(120);
  assert.deepEqual(h.arrivals.map((p) => [p.enemyId, p.admitted, p.gateGroup]),
    [['wasp_swarmer', 5, 'front'], ['wasp_swarmer', 5, 'rear']], 'the round opens in two packs');

  const wasps = () => h.alive().filter((e) => kindOf(e) === 'wasp_swarmer');
  for (let i = 0; i < 4; i++) { h.kill(wasps()[0]); h.tick(60); }
  assert.equal(h.arrivals.length, 2, 'a hole smaller than a pack stays open');

  h.kill(wasps()[0]);
  h.tick(15);
  assert.equal(h.arrivals.length, 3, 'the fifth kill brings the next pack at once');
  const pack = h.arrivals[2];
  assert.deepEqual([pack.enemyId, pack.admitted, pack.reinforcement], ['wasp_swarmer', 5, true]);
  assert.equal(new Set(h.born.slice(10).map((e) => e.data.swarmGateGroup)).size, 1, 'all five by one gate');

  h.kill(wasps()[0]);
  h.tick(15);
  assert.equal(h.arrivals.length, 4);
  assert.deepEqual([h.arrivals[3].enemyId, h.arrivals[3].admitted], ['corsair_raider', 1], 'with ten left, the Corsair');
  assert.equal(h.alive().length, 10);

  for (let guard = 0; h.alive().length && guard < 40; guard++) { h.kill(h.alive()[0]); h.tick(30); }
  h.tick(60);
  assert.equal(h.arrivals.length, 4, 'nothing else arrives');
  const kinds = h.born.map(kindOf);
  assert.equal(kinds.length, 16, 'round 2 is sixteen ships');
  assert.equal(kinds.filter((k) => k === 'wasp_swarmer').length, 15);
  assert.equal(kinds.at(-1), 'corsair_raider', 'the Corsair is the last ship in');
  assert.equal(h.cleared(), 1, 'the round ends when they are dead');
});

test('round 2: one throw that takes all ten still brings the last pack and the Corsair', (t) => {
  const h = begin(t, 2);
  h.tick(120);
  for (const e of h.alive()) h.kill(e);
  h.tick(30);
  assert.deepEqual(h.alive().map(kindOf).sort(), ['corsair_raider', ...Array(5).fill('wasp_swarmer')]);
  for (const e of h.alive()) h.kill(e);
  h.tick(60);
  assert.equal(h.cleared(), 1);
});

test('round 2 on Matinee: the three Wasps still owed come as one pack too, not before a kill and not one by one', (t) => {
  const h = begin(t, 2, [], 'exhibition');
  h.tick(200);
  assert.deepEqual(h.arrivals.map((p) => [p.enemyId, p.admitted, p.gateGroup]),
    [['wasp_swarmer', 3, 'front'], ['wasp_swarmer', 3, 'rear']],
    'both opening packs land whole, and nothing refills a room nobody has thinned');

  const wasps = () => h.alive().filter((e) => kindOf(e) === 'wasp_swarmer');
  h.kill(wasps()[0]);
  h.tick(60);
  assert.equal(h.arrivals.length, 2, 'a hole smaller than what is owed stays open');
  h.kill(wasps()[0]);
  h.tick(15);
  assert.deepEqual(h.arrivals.slice(2).map((p) => [p.enemyId, p.admitted, p.reinforcement]),
    [['wasp_swarmer', 3, true]], 'the last three arrive together');
  assert.equal(new Set(h.born.slice(6).map((e) => e.data.swarmGateGroup)).size, 1, 'by one gate');

  for (let guard = 0; guard < 40 && (h.alive().length || !h.cleared()); guard++) {
    if (h.alive().length) h.kill(h.alive()[0]);
    h.tick(30);
  }
  const kinds = h.born.map(kindOf);
  assert.equal(kinds.length, 10, 'round 2 on Matinee is ten ships');
  assert.deepEqual(kinds.flatMap((k, i) => (k === 'corsair_raider' ? [i] : [])), [9], 'one Corsair, the last ship in');
  assert.equal(h.cleared(), 1, 'the round ends when they are dead');
});

test('round 3 has no packs: a hole of one ship is filled by one ship', (t) => {
  const h = begin(t, 3);
  h.tick(420);
  const before = h.arrivals.length;
  const whole = h.alive().length;
  h.kill(h.alive().find((e) => kindOf(e) === 'wasp_swarmer'));
  h.tick(30);
  const refills = h.arrivals.slice(before);
  assert.deepEqual(refills.map((p) => [p.admitted, p.reinforcement]), [[1, true]]);
  assert.equal(h.alive().length, whole);
});

test('a heavies-only round 2 is not the course round, so it keeps the ordinary stream', (t) => {
  const h = begin(t, 2, ['heavies_only']);
  h.tick(420);
  const before = h.arrivals.length;
  h.kill(h.alive()[0]);
  h.tick(30);
  assert.deepEqual(h.arrivals.slice(before).map((p) => p.admitted), [1]);
});

test('round 4 says "Eight aboard, then let go.": only a haul let go breaks the Bruiser', (t) => {
  const h = begin(t, 4);
  for (let guard = 0; guard < 60 && !h.born.some((e) => kindOf(e) === 'bruiser_brawler'); guard++) {
    if (h.alive().length) h.kill(h.alive()[0]);
    h.tick(30);
  }
  const mass = (id) => h.born.find((e) => kindOf(e) === id).mass;
  const eight = { livingMass: 8 * mass('wasp_swarmer') };
  const bruiser = mass('bruiser_brawler');
  assert.ok(haulStrength({ ...eight, coreMass: HAUL.coreStrengthMax }) < bruiser, 'eight on the Rope bounce off him');
  assert.ok(haulStrength({ ...eight, coreMass: HAUL.coreStrengthMin, released: true }) >= bruiser, 'eight let go break him');
});

test('no sniper before round 7, and the cast table is honest', () => {
  assert.equal(swarmCastFirstWaveFor('lancer_sniper'), 7, 'the first Lancer comes in round 7');
  assert.deepEqual(swarmCourseCastIssues(), []);
});
