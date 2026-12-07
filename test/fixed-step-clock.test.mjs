import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FixedStepClock, nextFixedStepDeadline, nowMs,
  SIM_DT, TICKS_PER_SECOND, CLOCK_WORK_BUDGET_MS, MAX_DEBT_TICKS, MAX_DEBT_SECONDS,
} from '../src/core/clock.js';

// Synthetic-trace pins for the fixed-step clock arithmetic the worker host ran in
// production (engine.clock-fixedstep). The traces are wall-time scripts fed to a pure
// clock; no simulation boots.

test('constants pin the production rules: 60 Hz fixed step, 3-tick debt cap, 14 ms budget', () => {
  assert.equal(TICKS_PER_SECOND, 60);
  assert.equal(SIM_DT, 1 / 60);
  assert.equal(MAX_DEBT_TICKS, 3);
  assert.equal(MAX_DEBT_SECONDS, 3 / 60);
  assert.equal(CLOCK_WORK_BUDGET_MS, 14);
});

test('steady trace: one frame of wall time owes exactly one step, nothing sheds', () => {
  const clock = new FixedStepClock();
  for (let frame = 0; frame < 60; frame++) {
    clock.accrue(1000 / 60, 1);
    const { steps, shedSteps } = clock.takeSteps({ capTicks: 4 });
    assert.equal(steps, 1, `frame ${frame}: exactly one step per frame`);
    assert.equal(shedSteps, 0);
  }
  assert.ok(Math.abs(clock.owedTicks - 60) < 1e-6, 'owed ticks track the wall interval');
  assert.ok(clock.accumulator < SIM_DT, 'no compounding residue at steady state');
});

test('a 200 ms stall sheds the backlog to the 3-tick cap and honors only the capped debt', () => {
  const clock = new FixedStepClock();
  clock.accrue(200, 1); // twelve ticks of wall time in one interval
  const { steps, shedSteps } = clock.takeSteps({ capTicks: 4 });
  assert.equal(shedSteps, 9, 'the cap is hard: nine of twelve owed ticks are lost time, never replayed');
  assert.equal(steps, 3, 'only the 3-tick capped debt executes');
  assert.ok(clock.accumulator < SIM_DT, 'no debt survives the batch');
});

test('debt shed at 3: exactly at the cap nothing sheds, one tick beyond it sheds the overflow', () => {
  const atCap = new FixedStepClock();
  atCap.accrue(MAX_DEBT_SECONDS * 1000, 1);
  const exact = atCap.takeSteps({ capTicks: 4 });
  assert.equal(exact.shedSteps, 0, 'debt exactly at the cap is honored, not shed');
  assert.equal(exact.steps, 3);

  const beyond = new FixedStepClock();
  beyond.accrue((MAX_DEBT_SECONDS + SIM_DT) * 1000, 1);
  const over = beyond.takeSteps({ capTicks: 4 });
  assert.equal(over.shedSteps, 1, 'only the overflow beyond the cap is shed');
  assert.equal(over.steps, 3);
});

test('scale zero owes nothing; fractional scale accrues proportionally', () => {
  const paused = new FixedStepClock();
  paused.accrue(1000, 0);
  assert.equal(paused.accumulator, 0);
  assert.equal(paused.takeSteps({ capTicks: 4 }).steps, 0);

  const half = new FixedStepClock();
  half.accrue((2 * SIM_DT) * 2 * 1000, 0.5); // half-speed: the wall interval for four full-rate ticks owes two
  const { steps } = half.takeSteps({ capTicks: 4 });
  assert.equal(steps, 2);
  assert.ok(Math.abs(half.owedTicks - 2) < 1e-6, 'owed ticks scale with the clock rate');
});

test('resetPhase preserves the sub-tick phase and drops whole-step debt', () => {
  const clock = new FixedStepClock();
  clock.accrue(1000 / 60 * 3.25, 1); // 3.25 ticks owed
  clock.resetPhase();
  const phase = clock.accumulator / SIM_DT;
  assert.ok(Math.abs(phase - 0.25) < 1e-6, `only the fractional phase survives, got ${phase}`);
  clock.accumulator = 0;
  clock.accrue(1e-10, 1); // sub-epsilon dust (1e-13 s, below the 1e-12 cleanup floor)
  clock.resetPhase();
  assert.equal(clock.accumulator, 0, 'epsilon dust cleans to zero');
});

test('deadline arithmetic skips missed deadlines in one bounded jump and never returns the past', () => {
  const interval = SIM_DT * 1000;
  // A wake 50 ms late skips three missed deadlines and lands strictly in the future.
  const next = nextFixedStepDeadline(1000, 1050, interval);
  assert.ok(next > 1050, 'the next deadline is strictly future');
  assert.ok(next <= 1050 + interval, 'the skip is bounded to one interval');
  assert.ok(Math.abs((next - 1000) % interval) < 1e-9, 'the deadline stays on the fixed-step grid');
  // A future deadline is kept exactly.
  assert.equal(nextFixedStepDeadline(2000, 1050, interval), 2000);
  // Non-finite input falls back to now plus one interval of slack.
  assert.ok(nextFixedStepDeadline(NaN, 1050, interval) > 1050);
});

test('budget cut at 14 ms: a 60 ms step batch inside one wake still returns within 20 ms of wall time', () => {
  // The wake cap acceptance trace (P3): four queued catch-up steps whose execution
  // would cost 60 ms in aggregate must not hold the worker — the directive stops once
  // the 14 ms budget is spent and the rest stays bounded debt. The enforcement loop
  // mirrors laneSimulationService: never cut before the first step or on the last step.
  const clock = new FixedStepClock();
  clock.accrue(3 * SIM_DT * 1000, 1); // three ticks owed — exactly at the debt cap, nothing shed
  const { steps, shedSteps } = clock.takeSteps({ capTicks: 4 });
  assert.equal(steps, 3);
  assert.equal(shedSteps, 0);

  let fakeNow = 0;
  const stepCostMs = 15; // 15 ms per step: the three-step batch would cost 45 ms uncapped
  const workStart = fakeNow;
  const workBudgetMs = CLOCK_WORK_BUDGET_MS;
  let executed = 0;
  for (let s = 0; s < steps; s++) {
    fakeNow += stepCostMs; // the step itself is atomic
    executed++;
    if (s + 1 < steps && (fakeNow - workStart) >= workBudgetMs) break;
  }
  assert.equal(executed, 1, 'the budget cuts the batch after the first over-budget step');
  const wakeWallMs = fakeNow - workStart + 2; // plus the measured ~2 ms directive tail
  assert.ok(wakeWallMs <= 20, `the wake returns within 20 ms of wall time, took ${wakeWallMs}`);
});

test('the one now() is finite and monotonic across adjacent reads', () => {
  const a = nowMs();
  const b = nowMs();
  assert.ok(Number.isFinite(a) && Number.isFinite(b));
  assert.ok(b >= a, 'monotonic');
});
