// Keep going after the round-30 win: the deep run's ending must open Run Over again.
// The win's plate spends the one-shot results latch; the deep ending runs through the
// same real page wiring (worker boundary + uiRoot's results plate owner) and must ask
// for crucibleResults a second time.
import assert from 'node:assert/strict';
import test from 'node:test';

import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { wireRunResultsPlate } from '../src/ui/uiRoot.js';
import { workerIntentLane } from './helpers/workerIntentLane.mjs';

test('Keep going after the round-30 win opens Run Over again when the deep run ends', async t => {
  const { page, worker, flush } = await workerIntentLane(t);
  const { bus, state, registry } = worker;
  state.mode = page.state.mode = 'flight';
  const shows = [];
  const pushes = [];
  page.bus.on('ui:pushScreen', payload => pushes.push(payload));
  const owner = {
    bus: page.bus,
    state: page.state,
    _crucibleResultsShown: false,
    _cancelPendingScreenRetry() {},
    _pushScreenWhenRegistered(id) { shows.push(id); },
  };
  wireRunResultsPlate(owner);

  bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed: 4242, arenaId: 'helios_core' });
  bus.emit('run:transitionRequested', { expectedPhase: 'loadout', nextPhase: 'draft', reason: 't', tick: 0 });
  state.run.wave = 30;
  bus.emit('run:draftResolved', {});
  // 463c770399: the round really waits for the level-up cards — a resolved draft alone no
  // longer leaves the breath; the pilot's breath-end intent releases it.
  bus.emit('run:breathEndRequested', {});
  registry.get('survivalRun').update(1 / 60);
  await flush();
  assert.equal(state.run.phase, 'victory');
  assert.deepEqual(shows, ['crucibleResults'], 'the round-30 win opens Run Over once');

  // The real win plate's Keep going emits run:swarmDeepRequested on the page bus.
  page.bus.emit('run:swarmDeepRequested', {});
  await flush();
  assert.equal(state.run.phase, 'draft', 'the deep run resumes at the next armory');
  assert.equal(owner._crucibleResultsShown, false, 'the deep continue re-arms the results latch');

  // The deep run ends (defeat or retirement) in the worker.
  bus.emit('run:endRequested', { outcome: 'defeat', reason: 'dead', tick: state.tick });
  await flush();
  assert.equal(state.run.phase, 'ended');
  assert.equal(shows.filter(id => id === 'crucibleResults').length, 2,
    'the deep run ending opens a fresh Run Over plate');
  assert.equal(pushes.some(p => p && p.id === 'crucibleResults'), false,
    'the results owner opens it once, never a duplicate screen push');
});
