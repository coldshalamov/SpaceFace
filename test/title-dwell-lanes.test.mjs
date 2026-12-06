// Lane bodies for the title dwell runner: each step respects the budget rule, nothing pages itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTitleDwellRunner } from '../src/render/titleDwellRunner.js';
import {
  createCanvasDrainLane, createScreenPrewarmLane, createParkedJobLane,
  createYieldGateLane, paintWarmAllowed, TITLE_PAINT_WARM_SCREENS,
} from '../src/render/titleDwellLanes.js';
import { canvasDrainAllowed } from '../src/render/canvasTextureStore.js';

function rig() {
  let clock = 0;
  const frames = [];
  const runner = createTitleDwellRunner({ now: () => clock, requestFrame: (fn) => frames.push(fn), isHidden: () => false });
  const frame = async (ms = 16) => {
    clock += ms;
    const fn = frames.shift();
    if (fn) fn();
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    return !!fn;
  };
  return { runner, frame, frames, advance: (ms) => { clock += ms; }, now: () => clock };
}

test('canvas drain: one encode per tick, and only where canvasDrainAllowed says so', async () => {
  const r = rig();
  let pending = 3; let encodes = 0;
  const gate = { mode: 'menu', loading: false, docked: false, interactive: false };
  r.runner.registerLane(createCanvasDrainLane({
    pending: () => pending,
    drainOne: () => { encodes++; pending--; return true; },
    allowed: () => canvasDrainAllowed(gate.mode, gate.loading, gate.docked, gate.interactive),
  }));
  await r.frame();
  assert.equal(encodes, 0, 'title not yet interactive: nothing encodes');
  assert.equal(r.frames.length, 0, 'gate shut: the runner idles');
  gate.interactive = true; r.runner.wake();
  await r.frame();
  assert.equal(encodes, 1, 'one encode per tick');
  await r.frame();
  assert.equal(encodes, 2);
  gate.mode = 'loading'; gate.loading = true;
  await r.frame();
  assert.equal(encodes, 2, 'never while loading');
  gate.mode = 'paused'; gate.loading = false; r.runner.wake();
  await r.frame();
  assert.equal(encodes, 3, 'runs in pause, with the runner never started');
});

test('screen prewarm: mount and paint are separate ticks; the title paints only door-path screens', async () => {
  const r = rig();
  const queue = ['pause', 'newGame', 'help'];
  const calls = [];
  let mode = 'menu';
  r.runner.registerLane(createScreenPrewarmLane({
    peek: () => queue[0] ?? null,
    shift: () => queue.shift(),
    mount: (id) => calls.push('mount:' + id),
    paint: (id) => calls.push('paint:' + id),
    canRun: () => true,
    mode: () => mode,
  }));
  for (let i = 0; i < 8; i++) await r.frame();
  assert.deepEqual(calls, ['mount:pause', 'mount:newGame', 'paint:newGame', 'mount:help']);
  mode = 'loading';
  queue.push('help2');
  r.runner.wake();
  for (let i = 0; i < 4; i++) await r.frame();
  assert.deepEqual(calls.slice(4), ['mount:help2', 'paint:help2'], 'outside the title every screen is painted');
  assert.equal(paintWarmAllowed('pause', 'menu'), false);
  assert.equal(paintWarmAllowed('pause', 'paused'), true);
  assert.ok(TITLE_PAINT_WARM_SCREENS.includes('crucible') && TITLE_PAINT_WARM_SCREENS.includes('newGame'));
});

test('screen prewarm: a shut gate parks the lane with no frames scheduled', async () => {
  const r = rig();
  const queue = ['a'];
  let open = false;
  r.runner.registerLane(createScreenPrewarmLane({
    peek: () => queue[0] ?? null, shift: () => queue.shift(), mount() {}, paint() {},
    canRun: () => open, mode: () => 'menu',
  }));
  await r.frame();
  assert.equal(r.frames.length, 0);
  open = true; r.runner.wake();
  assert.equal(r.frames.length, 1);
});

test('parked job: resumes once per tick, charges measured resume-to-park time, abort ends it with AbortError', async () => {
  const r = rig();
  r.runner.start();
  let slices = 0; let abortedWith = null;
  r.runner.registerLane(createParkedJobLane({
    id: 'job', runner: r.runner, now: r.now,
    run: async ({ yieldToMain }) => {
      try {
        for (let i = 0; i < 5; i++) { slices++; r.advance(2); await yieldToMain(); }
      } catch (e) { abortedWith = e.name; throw e; }
    },
  }));
  await r.frame();            // starts the job: first slice runs in the step's sync prefix
  assert.equal(slices, 1);
  await r.frame();            // resumes once
  assert.equal(slices, 2);
  await r.frame();
  assert.equal(slices, 3, 'one resume per tick');
  assert.ok(r.runner.report().spentMs >= 4, 'slices are charged');
  r.runner.abortAndHandOver();
  await r.frame();
  assert.equal(abortedWith, 'AbortError');
  const before = slices;
  await r.frame(); await r.frame();
  assert.equal(slices, before, 'nothing steps after the abort');
});

test('parked job: a job that finishes leaves the runner idle', async () => {
  const r = rig();
  r.runner.start();
  r.runner.registerLane(createParkedJobLane({
    id: 'short', runner: r.runner, now: r.now,
    run: async ({ yieldToMain }) => { await yieldToMain(); },
  }));
  for (let i = 0; i < 6; i++) await r.frame();
  assert.equal(r.frames.length, 0);
});

test('yield gate lane: one waiter resumes per tick, the gate holds them, abort releases all', async () => {
  const r = rig();
  let open = false;
  const g = createYieldGateLane({ id: 'g', door: 'swarm', priority: 1, runner: r.runner, now: r.now, gate: () => open });
  r.runner.registerLane(g.lane);
  r.runner.start();
  const resumed = [];
  for (let i = 0; i < 3; i++) g.yieldToMain().then(() => resumed.push(i));
  await r.frame();
  assert.deepEqual(resumed, [], 'gate shut: nobody resumes');
  open = true; r.runner.wake();
  await r.frame();
  assert.deepEqual(resumed, [0], 'one waiter per tick');
  await r.frame();
  assert.deepEqual(resumed, [0, 1]);
  r.runner.abortAndHandOver();
  await r.frame();
  assert.deepEqual(resumed, [0, 1, 2], 'abort releases every parked waiter');
  assert.equal(g.size(), 0);
});
