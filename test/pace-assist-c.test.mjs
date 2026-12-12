import test from 'node:test';
import assert from 'node:assert/strict';
import { FixedStepClock, SIM_DT } from '../src/core/clock.js';
import { frameSimStepCap } from '../src/core/simulationRunner.js';
import { createHeadlessRunner } from '../scripts/test-kit/headlessLoop.mjs';
import { createGameState } from '../src/core/gameState.js';
import { createPacePresentation } from '../src/render/pacePresentation.js';

test('clock carries bounded debt and announces one episode until recovered', () => {
  const clock = new FixedStepClock();
  clock.accrue(500, 1);
  let result = clock.takeSteps({ capTicks: 20 });
  assert.equal(result.steps, 4);
  assert.equal(result.shedSteps, 15);
  assert.ok(Math.abs(clock.accumulator - (0.25 - 4 * SIM_DT)) < 1e-12);
  assert.equal(clock.shedEpisodes, 1);
  clock.accrue(200, 1);
  result = clock.takeSteps({ capTicks: 4 });
  assert.ok(result.shedSteps > 0);
  assert.equal(clock.shedEpisodes, 1);
  while (clock.accumulator >= SIM_DT) clock.takeSteps({ capTicks: 4 });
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
    assert.equal(frameSimStepCap({ frameDt: 0.5 }), 4);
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
