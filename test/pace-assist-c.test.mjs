import test from 'node:test';
import assert from 'node:assert/strict';
import { FixedStepClock, PacingRamp, SIM_DT } from '../src/core/clock.js';
import { FlightStepClock } from '../src/core/flightPacing.js';

test('a tick spanning a retarget keeps the integral and deadline across wakes and budget refunds', () => {
  const clock = new FlightStepClock();
  const ramp = new PacingRamp(1);
  clock.accrueInterval(0, 7, ramp);
  ramp.retarget(0.03, 250, 7);
  clock.accrueInterval(7, 12, ramp);
  clock.accrueInterval(12, 56, ramp);
  const { steps } = clock.takeSteps({ capTicks: 4 });
  assert.equal(steps, 3);
  const first = clock.stampFor(steps);
  const earned = 7 + ramp.average(7, first.deadlineMs) * (first.deadlineMs - 7);
  assert.ok(Math.abs(earned - SIM_DT * 1000) < 1e-7);
  assert.ok(Math.abs(first.rate - earned / first.deadlineMs) < 1e-8);
  const second = { ...clock.stampFor(2) };
  clock.accumulator += 2 * SIM_DT;
  clock.accrueInterval(56, 74, ramp);
  const retry = clock.takeSteps({ capTicks: 4 });
  assert.equal(retry.steps, 3);
  assert.deepEqual(clock.stampFor(retry.steps), second);
});

test('clock carries bounded debt and announces one episode until recovered', () => {
  const clock = new FixedStepClock();
  clock.accrue(500, 1);
  let result = clock.takeSteps({ capTicks: 20 });
  assert.equal(result.steps, 4);
  assert.equal(result.shedSteps, 26);
  assert.equal(clock.accumulator, 0);
  assert.equal(clock.shedEpisodes, 1);
  clock.accrue(200, 1);
  result = clock.takeSteps({ capTicks: 4 });
  assert.ok(result.shedSteps > 0);
  assert.equal(clock.shedEpisodes, 1);
  clock.takeSteps({ capTicks: 4 }); // a wake without shedding closes the episode
  clock.accrue(500, 1);
  clock.takeSteps({ capTicks: 4 });
  assert.equal(clock.shedEpisodes, 2);
});
