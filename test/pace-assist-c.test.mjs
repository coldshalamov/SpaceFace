import test from 'node:test';
import assert from 'node:assert/strict';
import { FixedStepClock, PacingRamp, SIM_DT } from '../src/core/clock.js';
import { FlightStepClock } from '../src/core/flightPacing.js';
import { createHeadlessRunner } from '../scripts/test-kit/headlessLoop.mjs';
import { createGameState } from '../src/core/gameState.js';
import { createPacePresentation } from '../src/render/pacePresentation.js';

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

test('the headless clock produces a shed episode that pulses the live pace cue once', () => {
  const state = createGameState(5);
  state.mode = 'flight';
  const runner = createHeadlessRunner(state, { step(dt, boundary) { state.tick++; state.simTime += dt; boundary.publishInputCommand(state.input, state.tick); } });
  const elements = [];
  const doc = { body: { appendChild: el => elements.push(el) }, createElement: () => ({ style: {}, setAttribute() {} }) };
  const cue = createPacePresentation(state, doc);
  try {
    assert.equal(runner.maxSteps, 4);
    const result = runner.advance(0.5, 1, 4);
    assert.equal(result.steps, 4);
    assert.ok(result.shedSteps > 0);
    cue.frame(0.1);
    assert.ok(Number(elements[0].style.opacity) > 0);
    runner.advance(0.2, 1, 4);
    cue.frame(1);
    assert.equal(Number(elements[0].style.opacity), 0);
    assert.equal(state.paceShedSequence, 1);
  } finally { runner.destroy?.(); }
});
