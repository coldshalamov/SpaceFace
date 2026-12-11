import test from 'node:test';
import assert from 'node:assert/strict';
import { drainLoadingAdmissionsWhile } from '../src/render/pipelineReadiness.js';

function manualScheduler() {
  const queue = [];
  return { schedule: (callback) => { queue.push(callback); }, run() { const next = queue.shift(); if (next) next(); return !!next; }, get size() { return queue.length; } };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));

test('drains pending loading admissions while the cook waits, one drain in flight', async () => {
  const clock = manualScheduler();
  let pending = 3; let drains = 0; let releaseDrain;
  const render = {
    pendingPipelineAdmissions: () => pending,
    drainPendingPipelineAdmissions: () => { drains += 1; return new Promise((resolve) => { releaseDrain = () => { pending = 0; resolve({}); }; }); },
  };
  let finishCook;
  const cook = new Promise((resolve) => { finishCook = resolve; });
  assert.equal(drainLoadingAdmissionsWhile(cook, render, { schedule: clock.schedule }), cook);
  clock.run();
  assert.equal(drains, 1);
  clock.run();
  assert.equal(drains, 1, 'a second drain waits for the first');
  releaseDrain(); await flush();
  clock.run();
  assert.equal(drains, 1, 'nothing pending, nothing drained');
  finishCook('done'); await flush();
  clock.run();
  assert.equal(clock.size, 0, 'the pump stops once the cook settles');
});

test('stops for an inactive owner and ignores renders without the drain', async () => {
  const clock = manualScheduler();
  let drains = 0;
  const render = { pendingPipelineAdmissions: () => 5, drainPendingPipelineAdmissions: () => { drains += 1; return Promise.resolve(); } };
  drainLoadingAdmissionsWhile(new Promise(() => {}), render, { isActive: () => false, schedule: clock.schedule });
  clock.run();
  assert.equal(drains, 0);
  assert.equal(clock.size, 0);
  const work = Promise.resolve(1);
  assert.equal(drainLoadingAdmissionsWhile(work, {}, { schedule: clock.schedule }), work);
  assert.equal(clock.size, 0);
});
