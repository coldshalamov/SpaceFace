// The save and offer keep the original Chain Feeder IDs.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { ownedSwarmLegendaryIds, swarmLegendaryById } from '../src/data/swarmDraft.js';
import {
  swarmChain,
  swarmHotStreakLive,
  swarmChainFireRateScale,
} from '../src/systems/swarmChain.js';

const SEED = 4242;

function feederRun({ legendaryId = 'chain_feeder', phase = 'active' } = {}) {
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: SEED });
  run.phase = phase;
  run.arenaId = 'helios_core';
  run.modifiers = legendaryId
    ? [{ kind: 'swarm_legendary', legendaryId, atWave: 4, price: 95 }]
    : [];
  return run;
}

test('chain_feeder is a catalogued service-counter legendary', () => {
  const row = swarmLegendaryById('chain_feeder');
  assert.equal(row.name, 'Hot Streak');
  assert.equal(row.offerId, 'legendary_chain_feeder');
  assert.equal(row.category, 'Service');
  const run = feederRun();
  assert.deepEqual(ownedSwarmLegendaryIds(run), ['chain_feeder']);
});

function session(t, legendaryId) {
  const sim = createSimulation({ seed: SEED, systems: [swarmChain] });
  t.after(() => sim.dispose());
  sim.state.mode = 'flight';
  sim.state.run = feederRun({ legendaryId });
  return sim;
}

test('the firing host sees its own chain ten and overdrive, with no leak into another run', t => {
  const a = session(t), b = session(t);
  a.bus.emit('swarm:broodKills', { count: 9, cause: 'gun' });
  assert.equal(swarmHotStreakLive(a.state), false);
  a.bus.emit('swarm:broodKills', { count: 1, cause: 'gun' });
  assert.equal(swarmHotStreakLive(a.state), true);
  assert.equal(swarmHotStreakLive(b.state), false);
  a.bus.emit('swarm:broodKills', { count: 50, cause: 'gun' });
  assert.equal(swarmChainFireRateScale(a.state), 3);
  assert.equal(swarmChainFireRateScale(b.state), 1);
  a.bus.emit('run:ended', {});
  assert.equal(swarmHotStreakLive(a.state), false);
  assert.equal(swarmChainFireRateScale(a.state), 1);
});

test('a hot meter cannot substitute for a live Swarm award', t => {
  const sim = session(t, 'domino');
  sim.bus.emit('swarm:broodKills', { count: 30, cause: 'gun' });
  assert.equal(sim.registry.get('swarmChain').chainState().chain, 30);
  for (const run of [sim.state.run, feederRun({ phase: 'ended' }), null, feederRun({ legendaryId: null })]) {
    sim.state.run = run;
    assert.equal(swarmHotStreakLive(sim.state), false);
  }
});
