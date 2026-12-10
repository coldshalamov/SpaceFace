import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isCatchupPresentationSkip,
  shouldSkipSystemOnCatchup,
  shouldSkipSystemThisStep,
} from '../src/core/catchupPolicy.js';
import {
  advanceFixedTimestep,
  LOOP_FIXED_DT,
} from '../src/core/loop.js';
import { createSimTestHost } from '../src/testing/simTestHost.js';

test('HUD and voice skip only on extra catch-up steps', () => {
  const first = { simCatchupIndex: 0, tick: 0 };
  const extra = { simCatchupIndex: 1, tick: 0 };
  assert.equal(isCatchupPresentationSkip(first), false);
  assert.equal(isCatchupPresentationSkip(extra), true);
  assert.equal(shouldSkipSystemOnCatchup('physics', extra), false);
  assert.equal(shouldSkipSystemOnCatchup('mining', extra), false);
  assert.equal(shouldSkipSystemOnCatchup('masslineHud', first), false);
  assert.equal(shouldSkipSystemOnCatchup('masslineHud', extra), true);
  assert.equal(shouldSkipSystemOnCatchup('voiceArbiter', extra), true);
  assert.equal(shouldSkipSystemOnCatchup('massSeedHud', extra), true);
  assert.equal(shouldSkipSystemOnCatchup('barkDirector', extra), true);
  assert.equal(shouldSkipSystemOnCatchup('lawSecurity', extra), true);
  assert.equal(shouldSkipSystemOnCatchup('npcJobsRuntime', extra), true);
  assert.equal(shouldSkipSystemThisStep('barkDirector', extra), true);
  assert.equal(shouldSkipSystemThisStep('physics', extra), false);
});

test('fixed-step advance sheds whole overdue ticks beyond the cap and preserves the sub-tick phase', () => {
  // Characterized from the deleted page-thread runner tests: this math is
  // shipping (the worker lane's clock consumes it), so the cases move here
  // through the loop facade instead of dying with the runner.
  const cases = [
    { accumulator: 0, frameDt: 0, timeScale: 1, steps: 0, shedSteps: 0, shedBacklog: false, remainder: 0 },
    { accumulator: LOOP_FIXED_DT * 0.5, frameDt: -1, timeScale: 1, steps: 0, shedSteps: 0, shedBacklog: false, remainder: LOOP_FIXED_DT * 0.5 },
    { accumulator: Number.NaN, frameDt: Number.POSITIVE_INFINITY, timeScale: 1, steps: 0, shedSteps: 0, shedBacklog: false, remainder: 0 },
    { accumulator: LOOP_FIXED_DT * 0.75, frameDt: 0.2, timeScale: 0, steps: 0, shedSteps: 0, shedBacklog: false, remainder: LOOP_FIXED_DT * 0.75 },
    { accumulator: 0, frameDt: LOOP_FIXED_DT, timeScale: 1, steps: 1, shedSteps: 0, shedBacklog: false, remainder: 0 },
    { accumulator: LOOP_FIXED_DT * 0.25, frameDt: LOOP_FIXED_DT * 3, timeScale: 1, steps: 3, shedSteps: 0, shedBacklog: false, remainder: LOOP_FIXED_DT * 0.25 },
    { accumulator: 0, frameDt: LOOP_FIXED_DT * 10.25, timeScale: 1, steps: 4, shedSteps: 6, shedBacklog: true, remainder: LOOP_FIXED_DT * 0.25 },
  ];
  for (const sample of cases) {
    let stepped = 0;
    const result = advanceFixedTimestep(sample.accumulator, sample.frameDt, sample.timeScale, () => { stepped++; });
    assert.equal(result.steps, sample.steps, JSON.stringify(sample));
    assert.equal(stepped, sample.steps, JSON.stringify(sample));
    assert.equal(result.shedSteps, sample.shedSteps, JSON.stringify(sample));
    assert.equal(result.shedBacklog, sample.shedBacklog, JSON.stringify(sample));
    assert.ok(Math.abs(result.accumulator - sample.remainder) < 1e-12, JSON.stringify(sample));
  }
});

test('the worker test host advances exact ticks in one directive (new rule: catch-up steps are worker ticks, skipped presentation is policy above)', async (t) => {
  const host = await createSimTestHost({ seed: 47 });
  t.after(() => host.dispose());
  const before = host.state.tick;
  const reply = await host.advance(3);
  assert.equal(reply.stepsExecuted, 3);
  assert.equal(host.state.tick, before + 3);
});
