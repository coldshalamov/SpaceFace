// Holding Cash out on the Swarm bench is a page-side gesture; the run it ends lives in the
// simulation worker. The screen asks through a helper shared with the simulation
// (requestSurvivalExtraction), so this drives the real screen binding across the real boundary.
import assert from 'node:assert/strict';
import test from 'node:test';

import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { crucibleRefitScreen } from '../src/ui/screens/crucibleDraft.js';
import { dispatch, installDom } from './helpers/mini-dom.mjs';
import { workerIntentLane } from './helpers/workerIntentLane.mjs';

test('a completed Cash out hold on the wave 10 bench ends the worker run and brings back its results', async t => {
  const { page, worker, flush } = await workerIntentLane(t);
  const dom = installDom();
  t.after(() => dom.restore());
  const results = [];
  page.bus.on('run:resultsReady', result => results.push(result));

  // Bench a Swarm run at the first cash-out window through the run owner's own requests.
  const { bus, state, registry } = worker;
  state.mode = 'flight';
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed: 4242, arenaId: 'helios_core' });
  bus.emit('run:transitionRequested', { expectedPhase: 'loadout', nextPhase: 'draft', reason: 't', tick: 0 });
  state.run.wave = 10;
  bus.emit('run:draftResolved', {});
  registry.get('survivalRun').update(1 / 60);
  assert.equal(state.run.phase, 'refit', 'round 10 benches');
  await flush();

  let nowMs = 1000;
  const word = dom.document.createElement('button');
  const screen = Object.create(crucibleRefitScreen);
  screen._extract = word;
  screen._bindExtractWord({ bus: page.bus, state: page.state }, { now: () => nowMs });
  dispatch(word, 'pointerdown');
  nowMs += 610;
  dispatch(word, 'pointerup');
  await flush();

  assert.equal(state.run.phase, 'ended', 'the worker run ended');
  assert.equal(results.length, 1, 'the page heard the results that open Run Over');
  assert.equal(results[0].outcome, 'extracted');
});
