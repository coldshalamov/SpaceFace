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
  assert.equal(frame.leadT, frame.gameT, 'the player and world share a moment');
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
  assert.equal(leap.gameDt, 0, 'a cut never integrates the jump');
  // An unflagged leap larger than one step and a backwards clock are treated the same way.
  const big = beginWorldFrame({ wallDt: 0.033, presentedS: 8.5 + WORLD_DT_MAX_S + 1 });
  assert.equal(big.jumped, true);
  assert.ok(big.dt <= WORLD_DT_MAX_S);
  const back = beginWorldFrame({ wallDt: 0.033, presentedS: 1 });
  assert.equal(back.jumped, true);
  assert.equal(back.gameDt, 0);
});

test('without a fence sample (pause, held frame, menus) the frame free-runs and t never steps back', () => {
  resetWorldFrame();
  beginWorldFrame({ wallDt: 0.033, presentedS: 5 });
  // The state mirror sits a little AHEAD of the presented moment. A paused frame must not report
  // it: the next flight frame would then run the clock backwards and clear live effects.
  const paused = beginWorldFrame({ wallDt: 0.02, free: true, fallbackS: 5.2 });
  assert.equal(paused.free, true);
  assert.equal(paused.t, 5, 't holds the last presented moment');
  assert.equal(paused.gameDt, 0);
  const before = worldPhase();
  beginWorldFrame({ wallDt: 0.02, free: true, fallbackS: 5.2 });
  assert.ok(worldPhase() > before, 'phase keeps moving so held-scene decor animates');
  const flight = beginWorldFrame({ wallDt: 0.033, presentedS: 5.03 });
  assert.ok(flight.t >= paused.t, 'the clock never ran backwards across the pause');
  assert.ok(Math.abs(flight.dt - 0.03) < 1e-9);
  assert.equal(flight.jumped, false);
});

test('a lifecycle change clears history, phase, rate and the previous frame id', () => {
  resetWorldFrame();
  const history = { count: 1, ticks: [{ tick: 18000, simTime: 300, rate: 0.03, epoch: 1 }] };
  beginWorldFrame({ frame: 1, wallDt: 0.1, history });
  const next = beginWorldFrame({ frame: 1, lifecycleGeneration: 1, worldState: 'held', wallDt: 0.02 });
  assert.equal(next.cut, 'lifecycle');
  assert.equal(next.gameT, 0);
  assert.equal(next.gameDt, 0);
  assert.equal(next.wallT, 0.02);
  assert.equal(next.phase, 0.02);
  assert.equal(next.rate, 1);
  assert.equal(next.bracket.a, null);
});

test('a callback owns its record even if the renderer or a free frame tries to open it again', () => {
  resetWorldFrame();
  const record = beginWorldFrame({ frame: 1, wallDt: 0.5, wallNowMs: 900 });
  assert.equal(record.wallDt, 0.25);
  assert.equal(record.uiDt, 0.1);
  assert.equal(beginWorldFrame({ frame: 1, wallNowMs: 901 }), record);
  assert.equal(beginWorldFrame({ wallDt: 0.02, presentedS: 200 }), record);
  assert.equal(beginWorldFrame({ wallDt: 0.02, free: true }), record);
  assert.equal(beginWorldFrame({ frame: 2, wallDt: 0.2, carry: true }).wallDt, 0.25);
});

test('a dry ring holds the drawn time and resuming integrates no more than one step of the leap', () => {
  resetWorldFrame();
  const history = { count: 1, ticks: [{ tick: 60, simTime: 1, rate: 0.88, epoch: 1 }] };
  const first = beginWorldFrame({ frame: 1, history });
  const dry = beginWorldFrame({ frame: 2, wallDt: 0.05 });
  assert.equal(dry.gameT, first.gameT);
  assert.equal(dry.gameDt, 0);
  assert.equal(dry.bracket, first.bracket);
  history.ticks[0] = { tick: 600, simTime: 10, rate: 1, epoch: 1 };
  const jumped = beginWorldFrame({ frame: 3, wallDt: 0.05, history });
  assert.equal(jumped.cut, 'jump');
  assert.equal(jumped.gameT, 10);
  assert.equal(jumped.gameDt, WORLD_DT_MAX_S);
  assert.equal(jumped.arrival, 1);
});

// Twelve pictures a second, a worker whose replies come late and a four-tick history: a busy fight on a slow machine.
test('sparks keep pace with the ships through a run of late pictures', () => {
  resetWorldFrame();
  const history = { count: 4, ticks: [0, 1, 2, 3].map(() => ({})) };
  const fill = tick => history.ticks.forEach((row, i) => Object.assign(row, { tick: tick - i, simTime: (tick - i) / 60, rate: 1, epoch: 1 }));
  let effects = 0; let first = null; let cuts = 0;
  for (let frame = 1; frame <= 240; frame++) {
    const stale = frame % 8 >= 5; // three late pictures in every eight
    if (!stale) fill(60 + frame * 5);
    const now = beginWorldFrame({ frame, wallDt: 1 / 12, history, worldRun: { state: 'running', pictureStale: stale } });
    first ??= now.gameT;
    effects += now.dt;
    if (now.cut) cuts += 1;
  }
  const ships = getWorldFrame().gameT - first;
  assert.ok(cuts > 20, `the ships leap past the late pictures (${cuts})`);
  assert.ok(ships - effects < 3, `effects fell ${(ships - effects).toFixed(2)} s behind ${ships.toFixed(2)} s of ships`);
});

test('a new place, a new timeline or a step back never ages the effects', () => {
  for (const change of [{ enterSerial: 1 }, { lifecycleGeneration: 1 }, { epoch: 2 }, { back: true }]) {
    resetWorldFrame();
    const row = { tick: 600, simTime: 10, rate: 1, epoch: 1 };
    beginWorldFrame({ frame: 1, wallDt: 0.05, history: { count: 1, ticks: [row] } });
    const { epoch = 1, back, ...input } = change;
    const next = back ? { tick: 300, simTime: 5, rate: 1, epoch } : { tick: 612, simTime: 10.2, rate: 1, epoch };
    const frame = beginWorldFrame({ frame: 2, wallDt: 0.05, history: { count: 1, ticks: [next] }, ...input });
    assert.ok(frame.cut, JSON.stringify(change));
    assert.equal(frame.gameDt, 0, JSON.stringify(change));
  }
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
  resetWorldFrame();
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
