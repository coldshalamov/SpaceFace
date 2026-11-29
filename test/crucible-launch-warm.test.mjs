import assert from 'node:assert/strict';
import test from 'node:test';
import { waitForCrucibleLaunchWarm } from '../src/ui/screens/crucibleDraft.js';

function context(phase = 'draft') {
  return { run: { retireToken: 5, phase, wave: 10 }, render: { admissionRunGeneration: 2 } };
}

test('Armory launch waits for both matching warm jobs and a failed Bench warm still permits play', async () => {
  const state = context();
  let finishFoundry, finishLegacy;
  state.render.prepareFoundryNextWave = () => new Promise((resolve) => { finishFoundry = resolve; });
  state.render.swarmDeferredWarm = {
    wave: 11, pending: true, promise: new Promise((resolve) => { finishLegacy = resolve; }),
  };
  let launched = false;
  const warm = waitForCrucibleLaunchWarm(state, 'draft', { legacy: true }).then((current) => {
    launched = current;
  });
  finishFoundry();
  await Promise.resolve();
  assert.equal(launched, false);
  finishLegacy();
  await warm;
  assert.equal(launched, true);

  const bench = context('refit');
  bench.render.prepareFoundryNextWave = () => Promise.reject(new Error('device unavailable'));
  assert.equal(await waitForCrucibleLaunchWarm(bench, 'refit'), true);
  delete bench.render.prepareFoundryNextWave;
  assert.equal(waitForCrucibleLaunchWarm(bench, 'refit'), null);
});

test('a late warm completion rejects a reused phase, wave, or scene admission', async () => {
  for (const invalidate of [
    (state) => { state.run = { ...state.run, retireToken: 6 }; },
    (state) => { state.run.wave++; },
    (state) => { state.run.phase = 'refit'; },
    (state) => { state.render.admissionRunGeneration++; },
  ]) {
    const state = context();
    let finish;
    state.render.prepareFoundryNextWave = () => new Promise((resolve) => { finish = resolve; });
    const warm = waitForCrucibleLaunchWarm(state, 'draft');
    invalidate(state);
    finish();
    assert.equal(await warm, false);
  }
});
