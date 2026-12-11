// Pacing for almost-frozen time: the eased ramp, its exact mean, the instant-edge pull, and
// the ease carried on time-effects requests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PacingRamp, FixedStepClock, SIM_DT, isInstantTelekinesisEdge } from '../src/core/clock.js';
import { createTimeEffects, readTimeEaseMs, applyRemoteTimeEffectsSnapshot, readLocalTimeEffectsSnapshot } from '../src/core/timeEffects.js';

test('ramp eases from the old scale to the new over easeMs, never a snap', () => {
  const r = new PacingRamp(1);
  r.retarget(0.03, 250, 1000);
  assert.equal(r.value(1000), 1);
  const mid = r.value(1125);
  assert.ok(mid < 1 && mid > 0.03);
  assert.ok(Math.abs(mid - (1 + (0.03 - 1) * 0.5)) < 1e-9, 'smooth step midpoint');
  assert.equal(r.value(1250), 0.03);
  assert.equal(r.active(1100), true); assert.equal(r.active(1250), false);
});

test('the mean over an interval is the exact integral, however the interval is cut', () => {
  const r = new PacingRamp(1);
  r.retarget(0.1, 200, 0);
  const whole = r.average(0, 400) * 400;
  let parts = 0; for (let t = 0; t < 400; t += 7) parts += r.average(t, Math.min(400, t + 7)) * (Math.min(400, t + 7) - t);
  assert.ok(Math.abs(whole - parts) < 1e-6);
  const numeric = (() => { let a = 0; for (let t = 0; t < 400; t += 0.01) a += r.value(t + 0.005) * 0.01; return a; })();
  assert.ok(Math.abs(whole - 130) < 1e-9 && Math.abs(whole - numeric) < 1e-2);
});

test('changes to or from zero, lab speed and a zero ease are snaps', () => {
  const r = new PacingRamp(1);
  r.retarget(0, 250, 0); assert.equal(r.value(1), 0);
  r.retarget(1, 250, 10); assert.equal(r.value(11), 1);
  r.retarget(0.5, 0, 20); assert.equal(r.value(20), 0.5);
  r.retarget(4, 250, 30); assert.equal(r.value(30), 4);
});

test('pullNextTick raises owed time to exactly one tick and never more', () => {
  const c = new FixedStepClock();
  c.accrue(555, 0.03); // 16.65 ms owed: just under one tick
  c.accumulator = 0.004;
  const added = c.pullNextTick();
  assert.ok(Math.abs(added - (SIM_DT - 0.004)) < 1e-12);
  assert.equal(c.accumulator, SIM_DT);
  assert.equal(c.pullNextTick(), 0, 'a whole tick already owed adds nothing');
  assert.deepEqual(c.takeSteps({ capTicks: 4 }), { steps: 1, shedSteps: 0 });
  c.accumulator = 2.5 * SIM_DT;
  assert.equal(c.pullNextTick(), 0); assert.equal(c.accumulator, 2.5 * SIM_DT, 'never lowered');
});

test('every button and key edge pulls a tick; pointer travel and repeats do not', () => {
  assert.equal(isInstantTelekinesisEdge({ type: 'mouseup', button: 0 }), true);
  assert.equal(isInstantTelekinesisEdge({ type: 'mouseup', button: 2 }), true, 'a box drag release is read at once');
  assert.equal(isInstantTelekinesisEdge({ type: 'mousedown', button: 0 }), true);
  assert.equal(isInstantTelekinesisEdge({ type: 'keyup', code: 'KeyF' }), true, 'the line release throws at once');
  assert.equal(isInstantTelekinesisEdge({ type: 'mousemove' }), false);
  assert.equal(isInstantTelekinesisEdge({ type: 'keydown', code: 'Backspace' }), true);
  assert.equal(isInstantTelekinesisEdge({ type: 'keydown', code: 'Backspace', repeat: true }), false);
  assert.equal(isInstantTelekinesisEdge({ type: 'keydown', code: 'Tab' }), true, 'a Tab lock lands on the next frame');
  assert.equal(isInstantTelekinesisEdge({ type: 'keydown', code: 'KeyW', repeat: true }), false);
});

test('a right-button tap and a right drag release both pull a tick', async () => {
  const { flightMouseDownDescriptor, flightMouseUpDescriptor } = await import('../src/core/inputCapture.js');
  const down = (x, y) => flightMouseDownDescriptor({ button: 2, clientX: x, clientY: y, target: null, timeStamp: 1 }, null, {}, null);
  down(100, 100);
  const tap = flightMouseUpDescriptor({ button: 2, clientX: 102, clientY: 101, timeStamp: 2 });
  assert.equal(tap.tap, true);
  assert.equal(isInstantTelekinesisEdge(tap), true);
  down(100, 100);
  const drag = flightMouseUpDescriptor({ button: 2, clientX: 220, clientY: 180, timeStamp: 3 });
  assert.equal(drag.tap, undefined);
  assert.equal(isInstantTelekinesisEdge(drag), true, 'a right drag release is a verb edge too');
});

test('time effects carry the ease in on the lowering request and the release ease on its lift', () => {
  const state = {};
  const fx = createTimeEffects(state);
  fx.set('a', { scale: 0.03, easeMs: 250, releaseEaseMs: 90 });
  assert.equal(state.timeScale, 0.03); assert.equal(readTimeEaseMs(state), 250);
  fx.clear('a');
  assert.equal(state.timeScale, 1); assert.equal(readTimeEaseMs(state), 90);
  fx.set('a', { scale: 0.5 }); assert.equal(readTimeEaseMs(state), 0, 'ordinary callers snap');
  fx.clear('a', { easeMs: 120 }); assert.equal(readTimeEaseMs(state), 120, 'clear can carry its own ease');
});

test('the ease survives the realm boundary snapshot', () => {
  const sim = {}; const main = {};
  const fx = createTimeEffects(sim); createTimeEffects(main);
  fx.set('t', { scale: 0.03, easeMs: 250, releaseEaseMs: 90 });
  assert.ok(applyRemoteTimeEffectsSnapshot(main, 'sim', readLocalTimeEffectsSnapshot(sim)));
  assert.equal(main.timeScale, 0.03); assert.equal(readTimeEaseMs(main), 250);
  fx.clear('t');
  assert.ok(applyRemoteTimeEffectsSnapshot(main, 'sim', readLocalTimeEffectsSnapshot(sim)));
  assert.equal(main.timeScale, 1); assert.equal(readTimeEaseMs(main), 90);
});

test('fallback runner pullNextTick raises the owed time to exactly one tick, like the worker clock', async () => {
  const { createSimulationRunner } = await import('../src/core/simulationRunner.js');
  const { createGameState } = await import('../src/core/gameState.js');
  const state = createGameState(5);
  const runner = createSimulationRunner(state, { step() {} });
  try {
    state.accumulator = 0.004;
    const added = runner.pullNextTick();
    assert.ok(Math.abs(state.accumulator - runner.fixedDt) < 1e-12, 'exactly one tick is owed');
    assert.ok(added > 0);
    assert.equal(runner.pullNextTick(), 0, 'a whole tick already owed adds nothing');
    state.accumulator = 0.5 * runner.fixedDt * 5;
    runner.pullNextTick();
    assert.ok(state.accumulator > runner.fixedDt, 'a larger debt is left alone');
  } finally { runner.destroy?.(); }
});
