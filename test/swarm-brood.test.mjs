// SWARM-07 B1 — the Brood tier: population law, determinism, the field kernel, deaths by
// rock and explosion, the throw/rope interactions, the kill receipts (chain + juice), the
// instanced render contract, and flat per-frame allocation (SWARM_EXPANSION §4 B1).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { mulberry32 } from '../src/core/rng.js';
import { runSession } from '../src/systems/runSession.js';
import { swarmChain } from '../src/systems/swarmChain.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { swarmArena } from '../src/systems/swarmArena.js';
import {
  BROOD_EXPLOSION_EVENTS,
  SWARM_BROOD_MAX,
  SWARM_BROOD_MIN,
  swarmBroodIssues,
  swarmBroodPlan,
  swarmBroodPopulation,
  BROOD_MAX_SPEED,
} from '../src/data/swarmBrood.js';
import { swarmKillCauseWord } from '../src/data/swarmJuice.js';
const DT = 1 / 60;
const SEED = 4242;

/** A minimal live-swarm GameState with a player, optional asteroids and movers. */
function boot({ wave = 3, seed = SEED, phase = 'active' } = {}) {
  const state = createGameState(seed);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const player = {
    id: state.nextEntityId++, alive: true, type: 'ship', pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 }, radius: 6, mass: 400,
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  state.entityIndex = {
    __spacefaceEntityIndexV1: true, ready: true,
    shipLike: [player], asteroids: [],
  };
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed });
  state.run.phase = phase;
  state.run.wave = wave;
  state.mode = 'flight';
  state.player = state.player || { tether: null };
  return { state, bus, emitted, player };
}

function stepSeconds(engine, state, seconds) {
  const ticks = Math.round(seconds / DT);
  for (let i = 0; i < ticks; i++) {
    state.simTime += DT;
    state.tick += 1;
    engine.step(state);
  }
}

test('the chain owner consumes brood receipts: steps, varied cause', () => {
  const h = boot({ wave: 3 });
  const ctx = { state: h.state, bus: h.bus, helpers: {} };
  runSession.init(ctx);
  swarmChain.init(ctx);
  h.emitted.length = 0;
  swarmChain._onBroodKills({ count: 40, cause: 'explosive', pos: { x: 0, z: 0 }, wave: 3 });
  assert.equal(swarmChain.chainState().chain, 40, '40 bodies = 40 same-cause steps');
  // A different cause continues the chain with the varied step.
  const before = swarmChain.chainState().chain;
  swarmChain._onBroodKills({ count: 1, cause: 'terrain', pos: { x: 0, z: 0 }, wave: 3 });
  assert.equal(swarmChain.chainState().chain, before + 2, 'varied cause pays the ×2 step');
  const chainEvents = h.emitted.filter((e) => e.event === 'swarm:chain');
  assert.ok(chainEvents.length >= 2);
  const bonuses = h.emitted.filter((e) => e.event === 'run:awardRequested'
    && e.payload.reason === 'chain');
  assert.ok(bonuses.length >= 1, 'chain bonus paid through the run envelope');
});

test('the juice layer celebrates brood wipes: one popup per receipt, SWARM WIPE, tally', () => {
  const h = boot({ wave: 3 });
  const ctx = { state: h.state, bus: h.bus, helpers: {}, timeEffects: null };
  runSession.init(ctx);
  swarmJuice.init(ctx);
  h.emitted.length = 0;
  swarmJuice._onBroodKills({ count: 40, cause: 'explosive', pos: { x: 4, z: 5 }, credits: 40, score: 480, wave: 3 });
  const popups = h.emitted.filter((e) => e.event === 'swarm:killPopup');
  assert.equal(popups.length, 1, 'one popup per receipt — the pool is not one-per-mite');
  assert.equal(popups[0].payload.word, 'BLASTED');
  assert.equal(popups[0].payload.count, 40);
  // Reactions from the same tick share one world-space impact word.
  h.state.tick = (h.state.tick ?? 0) + 1;
  swarmJuice.update(1 / 60, h.state);
  const words = h.emitted.filter((e) => e.event === 'swarm:word');
  assert.deepEqual(words.map(e => e.payload.word), ['40 DOWN']);
  // The round tally counts brood as room kills.
  swarmJuice._onWaveStarted();
  swarmJuice._onBroodKills({ count: 7, cause: 'terrain', pos: { x: 0, z: 0 }, credits: 7, score: 84, wave: 3 });
  h.state.simTime += 0.1;
  swarmJuice._onWaveCleared({ wave: 3 });
  const clear = h.emitted.find((e) => e.event === 'swarm:roundClear');
  assert.ok(clear, 'the clear tally published');
  const killsRow = clear.payload.tally.find((r) => r.id === 'kills');
  assert.ok(killsRow && killsRow.value === '7', `room kills counted brood (${JSON.stringify(killsRow)})`);
});

