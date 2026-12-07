// R45-MAW-END — when a Swarm boss dies its pack routs and the round closes.
//
// The last boss hull resolving cancels owed arrivals and stamps every remaining non-boss
// cohort member with the S7 rout (forceFlee + swarmPanicked). The out-of-fight seam resolves
// them without a kill and the round clears while they fly out.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';

const WAVE = 5;
const PACK = 8;
const OWED = 6;

function bootBossRound() {
  const state = createGameState(4242);
  const bus = createBus();
  const helpers = {};
  state.playerId = 0;
  state.entities.set(0, { id: 0, alive: true, type: 'ship', pos: { x: 0, z: 0 }, data: {} });
  spawnBudget.init({ state, bus, helpers });
  runSession.init({ state, bus });
  survivalWave.init({ state, bus, helpers });
  const killed = [];
  const cleared = [];
  bus.on('entity:killed', (p) => killed.push(p && p.id));
  bus.on('run:waveCleared', (p) => cleared.push(p));
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 4242, arenaId: 'helios_core' });
  for (const nextPhase of ['arena_intro', 'wave_intro', 'active']) {
    bus.emit('run:transitionRequested', { expectedPhase: state.run.phase, nextPhase });
  }
  bus.emit('run:wavePlanned', {
    wave: WAVE,
    plan: { ok: true, schedule: [], completionRules: {},
      swarm: { killTarget: 1 + PACK + OWED, concurrent: 16, boss: true } },
  });
  bus.emit('run:waveStarted', { wave: WAVE });

  let nextId = 11;
  const body = (data = {}) => {
    const id = nextId++;
    const entity = {
      id, alive: true, type: 'ship', pos: { x: 60 + id * 4, z: 0 }, vel: { x: 0, z: 0 },
      hull: 100, hullMax: 100,
      data: { runCohort: 'survival', runWave: WAVE, ai: {}, ...data },
    };
    state.entities.set(id, entity);
    survivalWave._cohort.set(id, { role: data.boss ? 'boss' : 'chaff', entity });
    return entity;
  };
  const boss = body({ boss: { kind: 'swarm', wave: WAVE } });
  survivalWave._bossIds.add(boss.id);
  const pack = [];
  for (let i = 0; i < PACK; i++) pack.push(body());
  // Six owed arrivals, far enough out that they never land inside the test window on their own.
  survivalWave._pending = [{ entry: { atTick: 1e6, count: OWED, enemyId: 'wasp_swarmer', role: 'chaff' }, index: 0 }];
  survivalWave._admittedTotal = 1 + PACK;
  survivalWave._plannedBodies = 1 + PACK + OWED;

  return {
    state, bus, killed, cleared, boss, pack,
    killBoss() {
      boss.alive = false;
      bus.emit('entity:killed', { id: boss.id, killerId: 0, tick: survivalWave._cursor });
    },
    tick(n) {
      for (let i = 0; i < n && cleared.length === 0; i++) {
        state.simTime = (state.simTime || 0) + 1 / 60;
        survivalWave.update();
      }
    },
    close() { survivalWave.destroy(); spawnBudget.destroy(); runSession.destroy(); },
  };
}

test('the boss dies, the pack routs and the round clears with no kills credited', () => {
  const h = bootBossRound();
  try {
    h.tick(5);
    assert.equal(h.cleared.length, 0, 'the round is open while the boss flies');
    h.killBoss();
    assert.equal(survivalWave._pendingBodies(), 0, 'owed arrivals are cancelled');
    assert.equal(survivalWave._plannedBodies, survivalWave._admittedTotal, 'the quota closes at what landed');
    for (const e of h.pack) {
      assert.equal(e.data.ai.forceFlee, true, `hull ${e.id} breaks off`);
      assert.equal(e.data.ai.swarmPanicked, true, `hull ${e.id} carries the rout stamp`);
    }
    h.tick(180);
    assert.equal(h.cleared.length, 1, 'the round clears within 180 ticks of the boss death');
    for (const e of h.pack) {
      assert.ok(!h.killed.includes(e.id), `no kill is credited for routed hull ${e.id}`);
      assert.equal(e.alive, true, `routed hull ${e.id} flies out alive`);
    }
  } finally { h.close(); }
});

test('a champion wingmate still owed is not the boss down — no rout yet', () => {
  const h = bootBossRound();
  try {
    survivalWave._pending.push({ entry: { atTick: 1e6, count: 1, enemyId: 'wasp_swarmer', role: 'boss', champion: true }, index: 1 });
    h.killBoss();
    assert.ok(survivalWave._pendingBodies() > 0, 'owed arrivals stay owed while a champion is owed');
    for (const e of h.pack) assert.notEqual(e.data.ai.forceFlee, true);
    h.tick(30);
    assert.equal(h.cleared.length, 0);
  } finally { h.close(); }
});

test('a Circuit objective round (no kill quota) keeps its own completion — no rout', () => {
  const h = bootBossRound();
  try {
    // The planner zeroes killTarget on every objective kind (survive, defend, escort, nodes,
    // hold, collect, commander, reach); the round closes on its objective, never on a rout.
    survivalWave._swarm.killTarget = 0;
    survivalWave._swarm.circuit = { stage: 1, localRound: 2, kind: 'commander',
      commanderName: 'Test', commanderMarked: true };
    h.killBoss();
    assert.equal(survivalWave._pendingBodies(), OWED, 'owed arrivals stay owed');
    assert.equal(survivalWave._plannedBodies, 1 + PACK + OWED, 'the quota is untouched');
    for (const e of h.pack) assert.notEqual(e.data.ai.forceFlee, true, `hull ${e.id} is not routed`);
  } finally { h.close(); }
});

test('a Circuit stage boss round routs and clears like any Swarm boss round', () => {
  const h = bootBossRound();
  try {
    survivalWave._swarm.circuit = { stage: 1, localRound: 5, kind: 'boss' };
    assert.ok(survivalWave._swarm.killTarget > 0, 'a Circuit boss round keeps its kill quota');
    h.tick(5);
    h.killBoss();
    assert.equal(survivalWave._pendingBodies(), 0, 'owed arrivals are cancelled');
    for (const e of h.pack) {
      assert.equal(e.data.ai.forceFlee, true, `hull ${e.id} breaks off`);
      assert.equal(e.data.ai.swarmPanicked, true, `hull ${e.id} carries the rout stamp`);
    }
    h.tick(180);
    assert.equal(h.cleared.length, 1, 'the Circuit boss round clears within 180 ticks of the boss death');
    for (const e of h.pack) assert.ok(!h.killed.includes(e.id), `no kill is credited for routed hull ${e.id}`);
  } finally { h.close(); }
});
