// S3 — fair credit (design/program/finish/swarm/PLANS.md §S3): idling earns nothing.
// The chain, PILE-UP/DOUBLE callouts, kill popups and run awards may only reflect what
// the player caused — a body the arena killed without player impulse is environmental.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRun, SURVIVAL_ARENA_INTRO_TICKS, SURVIVAL_WAVE_INTRO_TICKS } from '../src/systems/survivalRun.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { swarmArena } from '../src/systems/swarmArena.js';
import { swarmChain } from '../src/systems/swarmChain.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { BROOD_EXPLOSION_EVENTS, SWARM_BROOD_MAX, BROOD_MAX_SPEED } from '../src/data/swarmBrood.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { createRunState } from '../src/core/runState.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { resetSwarmPressureState, bindSwarmPressureContext } from '../src/data/swarmMode.js';

const DT = 1 / 60;
const SEED = 2438149869;
const ARENA = 'helios_core';

function boot(seed = SEED) {
  const state = createGameState(seed);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const budget = makeBudgetApi(state);
  const spawned = [];
  const helpers = {
    spawnBudget: budget,
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = {
        ...spec,
        id,
        alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
      };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      spawned.push(entity);
      return entity;
    },
  };
  const player = {
    id: state.nextEntityId++, alive: true, type: 'ship',
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 6, mass: 400,
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  state.mode = 'flight';
  state.player = state.player || { tether: null };
  raw.on('entity:destroyed', (p) => budget.releaseEntity(p && p.id));

  const ctx = { state, bus, helpers, registry: { get: () => null } };
  resetSwarmPressureState();
  bindSwarmPressureContext(null);
  runSession.init(ctx);
  survivalWave.init(ctx);
  survivalRun.init(ctx);
  swarmArena.init(ctx);
  swarmChain.init(ctx);
  swarmJuice.init(ctx);
  return { state, bus, emitted, helpers, budget, spawned, ctx, player };
}

function tick(h, n = 1) {
  for (let i = 0; i < n; i++) {
    h.state.simTime += DT;
    h.state.tick += 1;
    survivalWave.update(DT);
    survivalRun.update(DT);
    swarmArena.update(DT, h.state);
    swarmChain.update(DT, h.state);
    if (typeof swarmJuice.update === 'function') swarmJuice.update(DT, h.state);
  }
}

function named(h, event) {
  return h.emitted.filter((e) => e.event === event);
}

/** Credited brood kills (count > 0), not environmental removals. */
function creditedBroodReceipts(h) {
  return named(h, 'swarm:broodKills').filter((e) => (e.payload && e.payload.count) > 0);
}

function beginSwarm(h) {
  h.bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed: SEED, arenaId: ARENA });
  h.bus.emit('run:loadoutReady', {});
  tick(h, 1);
  tick(h, SURVIVAL_ARENA_INTRO_TICKS);
  tick(h, SURVIVAL_WAVE_INTRO_TICKS);
}

test('a parked ship earns nothing — the chain, popups, callouts and awards stay at zero', () => {
  const h = boot();
  beginSwarm(h);
  // Ship at rest, no input: the whole of round 1's opening minute idles by.
  tick(h, 600);
  const credited = creditedBroodReceipts(h);
  assert.equal(credited.length, 0,
    `environmental brood deaths paid as player kills: ${JSON.stringify(credited.map((e) => e.payload.count))}`);
  const popups = named(h, 'swarm:killPopup');
  assert.equal(popups.length, 0,
    `kill popups spoke for kills the player did not cause: ${JSON.stringify(popups.map((e) => e.payload))}`);
  const announces = named(h, 'swarm:announce')
    .filter((e) => e.payload && (e.payload.kind === 'pileup' || e.payload.kind === 'multikill'));
  assert.equal(announces.length, 0,
    `idle run still called a ${JSON.stringify(announces.map((e) => e.payload.text))}`);
  const chainAwards = named(h, 'run:awardRequested')
    .filter((e) => e.payload && (e.payload.reason === 'chain' || e.payload.reason === 'brood'));
  assert.equal(chainAwards.length, 0,
    `idle run paid score/credits: ${JSON.stringify(chainAwards.map((e) => e.payload))}`);
  assert.equal(swarmChain.chainState().chain, 0, 'the chain counted environmental deaths');
  swarmChain.destroy();
  swarmJuice.destroy();
  swarmArena.destroy();
});

