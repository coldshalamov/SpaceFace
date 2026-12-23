// The round's heaviest ship comes last, when ten are left, so the pilot meets it with a haul.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { SWARM_CHARACTER_SHEET } from '../src/data/swarmCharacter.js';
import { SWARM_COURSE_CAST, SWARM_ROUND_BUDGET, SWARM_ROUND_CLOSERS, swarmCastFirstWaveFor, swarmCastIdsFor } from '../src/data/swarmCourseCast.js';
import { resetSwarmPressureState } from '../src/data/swarmMode.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';

const ARENA = 'helios_core';

/** The real wave owner on a real plan. Ships die through the ordinary kill events. */
function room(wave, options = {}) {
  resetSwarmPressureState();
  const state = createGameState(73311);
  state.mode = 'flight';
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 73311 }),
    { arenaId: ARENA, wave, phase: 'active' });
  const pilot = { id: 'pilot', type: 'ship', alive: true, radius: 14, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
  state.playerId = pilot.id;
  state.entities.set(pilot.id, pilot);
  state.entityList.push(pilot);
  const bus = createBus();
  const calls = [];
  const cleared = [];
  const arrivals = [];
  bus.on('swarm:announce', (p) => { if (p.kind === 'closer') calls.push(p.text); });
  bus.on('run:waveCleared', (p) => cleared.push(p));
  const waves = Object.create(survivalWave);
  waves.init({ state, bus, helpers: {
    spawnBudget: makeBudgetApi(state),
    spawnEntity(spec) {
      const entity = { ...spec, id: String(state.nextEntityId++), alive: true, pos: { ...spec.pos }, vel: { x: 0, z: 0 } };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      if (entity.type === 'ship') arrivals.push(entity);
      return entity;
    },
  } });
  const plan = planWave({ seed: 73311, arenaId: ARENA, wave, ruleset: 'swarm', playerOrigin: pilot.pos, ...options });
  bus.emit('run:wavePlanned', { wave, plan });
  bus.emit('run:waveStarted', { wave });
  noteSwarmPilotAction(state);
  const live = () => arrivals.filter((e) => e.alive);
  const kill = (entity) => {
    entity.alive = false;
    state.entities.delete(entity.id);
    state.entityList.splice(state.entityList.indexOf(entity), 1);
    bus.emit('entity:killed', { id: entity.id, type: entity.type, entity, killerId: pilot.id });
    bus.emit('entity:destroyed', { id: entity.id, type: entity.type, entity });
  };
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) { state.tick += 1; state.simTime += 1 / 60; waves.update(); }
  };
  return { waves, live, kill, tick, calls, cleared, arrivals };
}
const kindOf = (e) => e.data.lootTableId;

for (const [wave, kind, line] of [[2, 'corsair_raider', 'And a Corsair.'], [3, 'reaver_pirate', 'And a Reaver.'],
  [4, 'bruiser_brawler', 'And a Bruiser.']]) {
  test(`round ${wave}: its one ${kind} arrives when ten are left, is named once, and must die`, (t) => {
    const h = room(wave);
    t.after(() => h.waves.destroy());
    const total = SWARM_ROUND_BUDGET[wave - 1];
    let killed = 0;
    const heavy = () => h.arrivals.filter((e) => kindOf(e) === kind);
    for (let i = 0; i < 120 * 60 && total - killed > 10; i++) {
      h.tick();
      assert.equal(heavy().length, 0, `no ${kind} while ${total - killed} are owed`);
      const next = i % 15 === 14 && h.live()[0];
      if (next) { h.kill(next); killed += 1; }
    }
    assert.equal(total - killed, 10);
    h.tick(5 * 60);
    assert.equal(heavy().length, 1, `the ${kind} comes`);
    assert.deepEqual(h.calls, [line]);
    for (let i = 0; i < 120 * 60 && killed < total - 1; i++) {
      h.tick();
      const next = i % 15 === 14 && h.live().find((e) => kindOf(e) !== kind);
      if (next) { h.kill(next); killed += 1; }
    }
    h.tick(10 * 60);
    assert.equal(h.cleared.length, 0, 'the round waits for its heaviest ship');
    h.kill(heavy()[0]);
    h.tick(120);
    assert.equal(h.cleared.length, 1, 'and ends with it');
    assert.equal(h.arrivals.length, total, 'the round fields exactly the ships it owes');
    assert.equal(h.calls.length, 1);
  });
}

test('every light ship dying at once cannot strand the round without its closer', (t) => {
  const h = room(4);
  t.after(() => h.waves.destroy());
  for (let i = 0; i < 180 * 60 && h.cleared.length === 0; i++) {
    h.tick();
    for (const e of h.live()) if (kindOf(e) !== 'bruiser_brawler' || i % 600 === 599) h.kill(e);
  }
  assert.equal(h.arrivals.filter((e) => kindOf(e) === 'bruiser_brawler').length, 1);
  assert.equal(h.arrivals.length, 24);
  assert.equal(h.cleared.length, 1);
});

test('each closer is as heavy as anything its round fields, and is met when the table says', () => {
  const mass = new Map(SWARM_CHARACTER_SHEET.map((row) => [row.enemyId, row.mass]));
  for (const [round, closer] of Object.entries(SWARM_ROUND_CLOSERS)) {
    assert.equal(SWARM_COURSE_CAST[round - 1].closer, closer);
    for (const id of swarmCastIdsFor(+round)) assert.ok(mass.get(closer.enemyId) >= mass.get(id), `round ${round}: ${id}`);
  }
  assert.equal(swarmCastFirstWaveFor('corsair_raider'), 2);
  assert.equal(swarmCastFirstWaveFor('reaver_pirate'), 3);
  assert.equal(swarmCastFirstWaveFor('bruiser_brawler'), 4);
  const matinee = planWave({ seed: 1, arenaId: ARENA, wave: 2, ruleset: 'swarm', swarmStake: 'exhibition' });
  const last = matinee.schedule.find((e) => e.atOwedLeft);
  assert.ok(last.atOwedLeft < 10 && last.count === 1, 'a thin round holds its closer back longer');
});
