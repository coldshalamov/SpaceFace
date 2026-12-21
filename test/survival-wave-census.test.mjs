import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { survivalWave } from '../src/systems/survivalWave.js';

function harness() {
  const state = createGameState(4242);
  state.playerId = 1;
  const run = createRunState({ kind: 'survival' });
  run.phase = 'active';
  run.wave = 1;
  run.ruleset = 'scored';
  state.run = run;
  state.entities = new Map();
  state.entities.set(1, { id: 1, alive: true, team: 1, pos: { x: 0, z: 0 } });
  const bus = createBus();
  const waveSys = Object.assign({}, survivalWave);
  waveSys.init({ state, bus, helpers: {} });
  return { state, bus, waveSys };
}

function ship(id, x, z, extra = {}) {
  return { id, type: 'ship', alive: true, team: 2, pos: { x, z }, data: { ai: { state: 'hunt' } }, ...extra };
}

function fixture() {
  const h = harness();
  const { state, waveSys, bus } = h;
  const ents = {
    plain: ship(10, 100, 0),
    far: ship(11, 9000, 0),
    off: ship(12, 50, 50),
    disabledFlag: ship(13, 60, 0, { disabled: true }),
    boss: ship(14, 70, 0, { data: { boss: 'x', ai: { state: 'hunt' } } }),
    fled: ship(15, 80, 0, { data: { ai: { state: 'hunt', forceFlee: true } } }),
    surrender: ship(16, 90, 0, { data: { ai: {}, pirateDisengage: { phase: 'surrender' } } }),
    crippled: ship(17, 95, 0),
    dead: ship(18, 99, 0, { alive: false }),
  };
  bus.emit('run:wavePlanned', { wave: 1, plan: { ok: true, schedule: [], completionRules: { blockingRoles: ['mass'] } } });
  state.combat.entities = { 17: { capabilities: { drive: false, weapon: false } } };
  for (const e of Object.values(ents)) {
    state.entities.set(e.id, e);
    waveSys._cohort.set(e.id, { role: 'mass', entity: e });
  }
  waveSys._blockingRoles.add('mass');
  bus.emit('run:waveStarted', { wave: 1 });
  waveSys._admittedTotal = 9;
  waveSys._plannedBodies = 9;
  return { ...h, ents };
}

test('census rows match the per-hull answers, in cohort order', () => {
  const { waveSys, ents } = fixture();
  waveSys._cursor = 5;
  const c = waveSys._census();
  assert.equal(c.count, 9);
  const by = (e) => c.rows.find((r) => r.id === e.id);
  assert.deepEqual(c.rows.slice(0, c.count).map((r) => r.id), [10, 11, 12, 13, 14, 15, 16, 17, 18]);
  assert.equal(by(ents.plain).actionable, true);
  assert.equal(by(ents.far).actionable, true);
  assert.equal(by(ents.far).dist2, 9000 * 9000);
  assert.equal(by(ents.disabledFlag).disabled, true);
  assert.equal(by(ents.disabledFlag).actionable, false);
  assert.equal(by(ents.boss).dataBoss, true);
  assert.equal(by(ents.boss).outOfFight, false);
  assert.equal(by(ents.fled).outOfFight, false, 'flight never resolves a survival hull');
  assert.equal(by(ents.fled).actionable, true);
  assert.equal(by(ents.surrender).outOfFight, true, 'a surrendered hull leaves the count');
  assert.equal(by(ents.crippled).disabled, true, 'drive and weapon both lost reads from the combat record');
  assert.equal(by(ents.crippled).combat, waveSys.state.combat.entities[17]);
  assert.equal(by(ents.dead).disabled, true);
  assert.equal(c.actionable, 5);
  assert.equal(waveSys._actionableCohortCount(), 5);
  assert.equal(waveSys._disabledCohortCount(), 3);
});

test('one tick counts the pack once, not once per pass', () => {
  const { state, waveSys } = fixture();
  let lookups = 0;
  const table = state.combat.entities;
  state.combat.entities = new Proxy(table, { get(t, k) { if (typeof k === 'string') lookups++; return t[k]; } });
  const before = waveSys._censusBuilds;
  waveSys.update();
  assert.equal(waveSys._censusBuilds, before + 1, 'the passes share one census');
  assert.equal(lookups, 9, 'one combat-record lookup per hull per tick');
  waveSys.update();
  assert.equal(waveSys._censusBuilds, before + 2);
  assert.equal(lookups, 18);
});

test('a roster change inside the tick rebuilds, an unchanged roster does not', () => {
  const { state, waveSys } = fixture();
  waveSys._cursor = 3;
  waveSys._census();
  const builds = waveSys._censusBuilds;
  waveSys._census();
  assert.equal(waveSys._censusBuilds, builds);
  const late = ship(20, 5, 5);
  state.entities.set(20, late);
  waveSys._cohort.set(20, { role: 'mass', entity: late });
  assert.equal(waveSys._census().count, 10);
  assert.equal(waveSys._censusBuilds, builds + 1);
});

test('member state stays cached until the cursor advances', () => {
  const { state, waveSys } = harness();
  waveSys._cursor = 0;
  waveSys._census();
  waveSys._resetWave();
  assert.equal(waveSys._censusState, null, 'a new run drops the previous census and its entities');

  const steady = ship(30, 10, 0);
  const downed = ship(31, 20, 0);
  for (const e of [steady, downed]) {
    state.entities.set(e.id, e);
    waveSys._cohort.set(e.id, { role: 'mass', entity: e });
  }
  waveSys._cursor = 0;
  const first = waveSys._census();
  assert.equal(first.count, 2);
  assert.equal(first.disabled, 0);
  assert.equal(first.actionable, 2);

  downed.data.disabled = true;
  const sameCursor = waveSys._census();
  assert.equal(sameCursor, first, 'a member flip does not rebuild the census inside the tick');
  assert.equal(sameCursor.disabled, 0, 'the cached rows keep the state read at build time');
  assert.equal(sameCursor.actionable, 2);

  waveSys._cursor += 1;
  const nextCursor = waveSys._census();
  assert.equal(nextCursor.disabled, 1, 'the advance rebuilds and sees the flip');
  assert.equal(nextCursor.actionable, 1);
});

test('rows are reused after warm-up', () => {
  const { waveSys } = fixture();
  waveSys._cursor = 1;
  const first = waveSys._census().rows[0];
  waveSys._cursor = 2;
  assert.equal(waveSys._census().rows[0], first);
});
