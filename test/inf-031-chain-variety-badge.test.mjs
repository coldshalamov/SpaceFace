// INF-031 — the kill-chain display explains the variety bonus at the moment it pays.
// The `swarm:chain` event carries the cause and the step the chain scored; the glass prints neither.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { runSession } from '../src/systems/runSession.js';
import {
  SWARM_CHAIN_VARIED_STEP,
  swarmChain,
} from '../src/systems/swarmChain.js';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';

const DT = 1 / 60;
let n = 0;

function boot() {
  const state = createGameState(4242);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const player = { id: state.nextEntityId++, alive: true, pos: { x: 0, z: 0 }, type: 'ship' };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  state.simTime = 0;

  const ctx = { state, bus, helpers: {} };
  runSession.init(ctx);
  swarmChain.init(ctx);
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 });
  state.run.phase = 'active';
  state.run.wave = 3;
  return { state, bus, emitted, player, ctx };
}

/** Kill one cohort body at the current sim time, with a given damage cause. */
function kill(h, cause = 'direct') {
  const id = h.state.nextEntityId++;
  const victim = {
    id, alive: true, type: 'ship', pos: { x: 10, z: 10 },
    data: { runCohort: SURVIVAL_COHORT_TAG, tag: n++ },
  };
  h.state.entities.set(id, victim);
  h.state.entityList.push(victim);
  h.bus.emit('entity:killed', {
    id, killerId: h.state.playerId, type: 'ship', pos: { x: 10, z: 10 },
    presentation: { cause },
  });
  return id;
}

function named(h, event) {
  return h.emitted.filter((e) => e.event === event);
}

test('INF-031: swarm:chain carries the cause and step the chain itself scored', () => {
  const h = boot();
  kill(h, 'kinetic');
  kill(h, 'ship_collision');
  const chains = named(h, 'swarm:chain');
  assert.equal(chains.length, 2);
  assert.equal(chains[0].payload.cause, 'direct');
  assert.equal(chains[0].payload.step, 1);
  assert.equal(chains[1].payload.cause, 'collision');
  assert.equal(chains[1].payload.step, SWARM_CHAIN_VARIED_STEP);
  swarmChain.destroy();
});
