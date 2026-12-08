import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimStepProfiler } from '../src/core/simStepProfiler.js';

test('the last-tick report names the simulation tick of the measured step', () => {
  const profiler = createSimStepProfiler({ ringTicks: 8 });
  profiler.setEnabled(true);
  assert.equal(profiler.lastTick().simTick, null, 'no measured tick has been handed a tick yet');

  assert.equal(profiler.beginTick(), true);
  profiler.record('a', 1000);
  profiler.endTick(120);
  const first = profiler.lastTick();
  assert.equal(first.simTick, 120, 'the measured step reports the sim tick it ran');
  assert.equal(first.tick, 1, 'tick stays the profiler measured-count');

  assert.equal(profiler.beginTick(), true);
  profiler.record('a', 1000);
  profiler.endTick(121);
  const second = profiler.lastTick();
  assert.equal(second.simTick, 121, 'the next measured step updates the sim tick');
  assert.equal(second.tick, 2);

  profiler.reset();
  assert.equal(profiler.lastTick().simTick, null, 'reset clears the remembered sim tick');
});

test('a sampled-out tick does not overwrite the last measured sim tick', () => {
  const profiler = createSimStepProfiler({ ringTicks: 8 });
  profiler.setEnabled(true);
  profiler.setSampleEvery(2);

  assert.equal(profiler.beginTick(), true, 'the first stride is measured');
  profiler.record('a', 1000);
  profiler.endTick(120);
  assert.equal(profiler.lastTick().simTick, 120);

  assert.equal(profiler.beginTick(), false, 'the second stride is sampled out');
  profiler.record('a', 2000);
  profiler.endTick(121);
  const last = profiler.lastTick();
  assert.equal(last.simTick, 120, 'the prior measured tick stays until a measured step closes');
  assert.equal(last.tick, 1, 'a skipped tick is not counted as measured');
});
