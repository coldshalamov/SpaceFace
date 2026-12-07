// ONE WORLD CLOCK: the per-frame WorldFrame every world-space layer advances on.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  beginWorldFrame, getWorldFrame, worldDt, worldTime, worldPhase, createWorldStepper,
  noteWorldLayer, getWorldClockSpread, setWorldClockPublishTarget, resetWorldFrame, WORLD_DT_MAX_S,
} from '../src/render/worldFrame.js';

test('a frame is immutable and advances by the presented delta, not the wall delta', () => {
  resetWorldFrame();
  beginWorldFrame({ wallDt: 0.033, presentedS: 10, leadS: 10.05 });
  const frame = beginWorldFrame({ wallDt: 0.050, presentedS: 10.03, leadS: 10.08 });
  assert.ok(Object.isFrozen(frame));
  assert.equal(frame, getWorldFrame());
  assert.ok(Math.abs(frame.dt - 0.03) < 1e-9, 'dt is what the drawn world advanced');
  assert.ok(Math.abs(frame.leadDt - 0.03) < 1e-9);
  assert.equal(frame.t, 10.03);
  assert.equal(frame.leadT, 10.08);
  assert.equal(frame.wallDt, 0.050);
  assert.equal(worldDt(), frame.dt);
  assert.equal(worldTime(), 10.03);
  assert.equal(frame.frame, 2);
});

test('a held world gives dt 0 to every layer while the wall keeps running', () => {
  resetWorldFrame();
  beginWorldFrame({ wallDt: 0.033, presentedS: 5 });
  const phase = worldPhase();
  for (let i = 0; i < 30; i++) {
    const frame = beginWorldFrame({ wallDt: 0.033, presentedS: 5 });
    assert.equal(frame.dt, 0);
    assert.equal(frame.leadDt, 0);
  }
  assert.equal(worldPhase(), phase, 'phase clocks hold with the world');
});

test('a re-seat leaps the moment but nothing integrates the leap', () => {
  resetWorldFrame();
  beginWorldFrame({ wallDt: 0.033, presentedS: 5 });
  const leap = beginWorldFrame({ wallDt: 0.040, presentedS: 8.5, jumped: true });
  assert.equal(leap.t, 8.5);
  assert.equal(leap.jumped, true);
  assert.ok(Math.abs(leap.dt - 0.040) < 1e-9, 'one wall step, never 3.5 s');
  // An unflagged leap larger than one step and a backwards clock are treated the same way.
  const big = beginWorldFrame({ wallDt: 0.033, presentedS: 8.5 + WORLD_DT_MAX_S + 1 });
  assert.equal(big.jumped, true);
  assert.ok(big.dt <= WORLD_DT_MAX_S);
  const back = beginWorldFrame({ wallDt: 0.033, presentedS: 1 });
  assert.equal(back.jumped, true);
  assert.ok(Math.abs(back.dt - 0.033) < 1e-9);
});

test('without a fence sample (pause, held frame, menus) the frame free-runs and t never steps back', () => {
  resetWorldFrame();
  beginWorldFrame({ wallDt: 0.033, presentedS: 5 });
  // The state mirror sits a little AHEAD of the presented moment. A paused frame must not report
  // it: the next flight frame would then run the clock backwards and clear live effects.
  const paused = beginWorldFrame({ wallDt: 0.02, free: true, fallbackS: 5.2 });
  assert.equal(paused.free, true);
  assert.equal(paused.t, 5, 't holds the last presented moment');
  assert.ok(Math.abs(paused.dt - 0.02) < 1e-9);
  const before = worldPhase();
  beginWorldFrame({ wallDt: 0.02, free: true, fallbackS: 5.2 });
  assert.ok(worldPhase() > before, 'phase keeps moving so held-scene decor animates');
  // Back in flight the stream gained 0.15 s meanwhile: one wall step is integrated, not the gap.
  const flight = beginWorldFrame({ wallDt: 0.033, presentedS: 5.15 });
  assert.ok(flight.t >= paused.t, 'the clock never ran backwards across the pause');
  assert.ok(Math.abs(flight.dt - 0.033) < 1e-9);
  assert.equal(flight.jumped, false);
});

test('a different session (new run, load, the dock) moves t to its own clock', () => {
  resetWorldFrame();
  beginWorldFrame({ wallDt: 0.033, presentedS: 300 });
  const docked = beginWorldFrame({ wallDt: 0.02, free: true, fallbackS: 0 });
  assert.equal(docked.t, 0);
  const menu = beginWorldFrame({ wallDt: 0.02, free: true });
  assert.equal(menu.t, 0, 'no sim clock at all holds t');
  const flight = beginWorldFrame({ wallDt: 0.033, presentedS: 0.4 });
  assert.equal(flight.t, 0.4);
  assert.ok(Math.abs(flight.dt - 0.033) < 1e-9, 'a fresh stream integrates one wall step');
});

test('a stepper hands a module the world seconds since its last call', () => {
  resetWorldFrame();
  beginWorldFrame({ wallDt: 0.033, presentedS: 1 });
  const step = createWorldStepper();
  assert.equal(step(), 0);
  beginWorldFrame({ wallDt: 0.033, presentedS: 1.02 });
  beginWorldFrame({ wallDt: 0.033, presentedS: 1.05 });
  assert.ok(Math.abs(step() - 0.05) < 1e-9, 'skipped frames are not lost');
  assert.equal(step(), 0, 'two calls in one frame do not double-advance');
});

test('the spread instrument is 0 when layers integrate the frame and exposes one that does not', () => {
  resetWorldFrame();
  const target = {};
  setWorldClockPublishTarget(target);
  beginWorldFrame({ wallDt: 0.033, presentedS: 1 });
  beginWorldFrame({ wallDt: 0.033, presentedS: 1.03 });
  noteWorldLayer('particles', worldDt());
  noteWorldLayer('backdrop', worldDt());
  beginWorldFrame({ wallDt: 0.050, presentedS: 1.06 });
  assert.equal(target.worldClockSpreadMs, 0);
  assert.equal(target.worldClockSpreadMaxMs, 0);
  noteWorldLayer('particles', worldDt());
  noteWorldLayer('wall-paced-trail', 0.050); // a layer still on the wall clock
  beginWorldFrame({ wallDt: 0.033, presentedS: 1.09 });
  assert.ok(Math.abs(target.worldClockSpreadMs - 20) < 1e-6);
  assert.equal(target.worldClockSpreadWorstLayer, 'wall-paced-trail');
  assert.equal(getWorldClockSpread().offFrames, 1);
  setWorldClockPublishTarget(null);
});

test('frameClock: one wall step, wall phase, world step and rate per rendered frame, live while the world is held', async () => {
  const { frameClock, beginWorldFrame } = await import('../src/render/worldFrame.js');
  const state = { tick: 0, timeScale: 1 };
  beginWorldFrame({ wallDt: 0.016, presentedS: 100, leadS: 100 });
  beginWorldFrame({ wallDt: 0.016, presentedS: 100, leadS: 100 }); // a held world: presented time did not move
  const held = frameClock(state);
  assert.equal(held.worldDt, 0, 'the world is held');
  assert.ok(Math.abs(held.wallDt - 0.016) < 1e-9, 'the wall step is still live');
  assert.equal(frameClock(state), held, 'the same record for the whole frame');
  const t0 = held.wallT;
  beginWorldFrame({ wallDt: 0.5, presentedS: 100, leadS: 100 });
  const next = frameClock(state);
  assert.equal(next.wallDt, 0.1, 'a hitch is clamped');
  assert.ok(Math.abs(next.wallT - (t0 + 0.1)) < 1e-9, 'wall phase is the running sum');
  assert.equal(next.rate, 1, 'no slow time requested: rate 1');
});
