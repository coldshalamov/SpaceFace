import test from 'node:test';
import assert from 'node:assert/strict';
import { beginPacedFrame, idlePacedFrames, paceEpochNow, createFrameTaskScheduler, frameTaskStats, notePacedFrameSpend, pacedFrameSpend } from '../src/core/pacedSlice.js';

// A clock the test advances by hand; a job "costs" time by advancing it.
let clockStart = 1000;
function harness() {
  let t = clockStart;
  clockStart += 1000000;
  const clock = { now: () => t, advance(ms) { t += ms; } };
  globalThis.performance = { now: clock.now };
  return clock;
}

test('a frame never pays for more than the budget plus one job, whatever the frame rate', () => {
  const clock = harness();
  const s = createFrameTaskScheduler({ now: clock.now });
  const ran = [];
  for (const name of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']) {
    s.register(name, () => { ran.push(name); clock.advance(1.5); }, { hz: 30, maxLateMs: 100000 });
  }
  // An 8 fps game: every job is overdue on every frame. A plain rate throttle would run all five.
  let worst = 0;
  for (let frame = 0; frame < 40; frame++) {
    clock.advance(125);
    const before = ran.length;
    const spent = s.run();
    worst = Math.max(worst, spent);
    assert.ok(ran.length - before <= 6, 'at most six 1.5 ms jobs fit the shared 8 ms budget');
  }
  assert.ok(worst <= 9.01, `frame cost stayed bounded (worst ${worst} ms)`);
  // And every job still got its turn.
  for (const name of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']) assert.ok(ran.filter((n) => n === name).length >= 10, `${name} ran`);
});

test('at a high frame rate a job runs at its wanted rate, not every frame', () => {
  const clock = harness();
  const s = createFrameTaskScheduler({ now: clock.now });
  let count = 0;
  s.register('readout', () => { count++; }, { hz: 10 });
  for (let frame = 0; frame < 600; frame++) { clock.advance(1000 / 60); s.run(); }
  assert.ok(count >= 95 && count <= 102, `about 100 runs in 10 s at 10 Hz, got ${count}`);
});

test('the most overdue job runs first and a starving job runs even when the budget is spent', () => {
  const clock = harness();
  const s = createFrameTaskScheduler({ now: clock.now });
  const order = [];
  s.register('heavy', () => { order.push('heavy'); clock.advance(6); }, { hz: 60 });
  s.register('slow', () => { order.push('slow'); clock.advance(0.2); }, { hz: 2, maxLateMs: 300 });
  for (let frame = 0; frame < 120; frame++) { clock.advance(16); s.run(); }
  assert.ok(order.includes('slow'), 'the slow job was not starved by the heavy one');
  const stats = s.stats();
  const slow = stats.tasks.find((x) => x.name === 'slow');
  assert.ok(slow.maxLateMs <= 300 + 16 + 6 + 1, `lateness bounded near maxLateMs (${slow.maxLateMs})`);
});

test('a hitch cannot refill the active budget and idle work cannot freeze the next frame', () => {
  const previousPerformance = globalThis.performance;
  const clock = harness();
  try {
    beginPacedFrame();
    const epoch = paceEpochNow();
    notePacedFrameSpend(9);
    clock.advance(200);
    assert.equal(paceEpochNow(), epoch);
    assert.equal(pacedFrameSpend(), 9);
    // Callbacks stopped without saying so: the budget must refill.
    clock.advance(50);
    assert.equal(paceEpochNow(), -1);
    assert.equal(pacedFrameSpend(), 0);
    notePacedFrameSpend(14);
    clock.advance(9);
    assert.equal(pacedFrameSpend(), 0, 'a decoder between frames is not starved forever');
    idlePacedFrames();
    assert.equal(paceEpochNow(), -1);
    assert.equal(pacedFrameSpend(), 0);
    notePacedFrameSpend(14);
    assert.equal(pacedFrameSpend(), 14);
    clock.advance(9);
    assert.equal(pacedFrameSpend(), 0);
    notePacedFrameSpend(6);
    beginPacedFrame();
    assert.equal(paceEpochNow(), epoch + 1);
    assert.equal(pacedFrameSpend(), 0);
  } finally {
    idlePacedFrames();
    globalThis.performance = previousPerformance;
  }
});

test('overdue jobs make bounded progress when every frame starts at the shared ceiling', () => {
  const previousPerformance = globalThis.performance;
  const clock = harness();
  try {
    const s = createFrameTaskScheduler({ now: clock.now });
    let count = 0;
    for (const name of ['scope', 'target']) {
      s.register(name, () => { count++; clock.advance(1); }, { hz: 60, maxLateMs: 100 });
    }
    for (let frame = 0; frame < 100; frame++) {
      clock.advance(16);
      beginPacedFrame();
      notePacedFrameSpend(14);
      const before = count;
      s.run();
      assert.ok(count - before <= 1, 'at most one overdue job runs past the ceiling');
      assert.equal(pacedFrameSpend(), 14 + count - before, 'the job is charged to the shared ledger');
    }
    assert.ok(count > 0, 'overdue requested jobs are not starved');
    assert.ok(s.stats().tasks.every((task) => task.runs > 0), 'both jobs make progress');
  } finally {
    idlePacedFrames();
    globalThis.performance = previousPerformance;
  }
});

test('request() runs a job on the next frame and a throwing job does not break the frame', () => {
  const clock = harness();
  const s = createFrameTaskScheduler({ now: clock.now, name: 'test-group' });
  let runs = 0;
  const handle = s.register('vitals', () => { runs++; }, { hz: 1 });
  s.register('broken', () => { throw new Error('boom'); }, { hz: 60 });
  clock.advance(16); s.run();
  const afterFirst = runs;
  clock.advance(16); s.run();
  assert.equal(runs, afterFirst, 'a 1 Hz job does not rerun 16 ms later');
  handle.request();
  clock.advance(16); s.run();
  assert.equal(runs, afterFirst + 1, 'a requested job runs at the next frame');
  const group = frameTaskStats()['test-group'];
  assert.ok(group.tasks.find((x) => x.name === 'broken').errors >= 1, 'errors are counted, not thrown');
});

test('a stale register handle cannot unregister its replacement, and a job unregistered mid-run does not execute', () => {
  const clock = harness();
  const s = createFrameTaskScheduler({ now: clock.now });
  const stale = s.register('x', () => assert.fail('replaced job must not run'));
  let replacementRuns = 0;
  s.register('x', () => { replacementRuns++; });
  stale.unregister();
  assert.deepEqual(s.stats().tasks.map((t) => t.name), ['x'], 'the replacement job survives the stale handle');
  let victimRan = false;
  s.register('victim', () => { victimRan = true; }, { hz: 10, priority: 0 });
  s.register('retiree', () => { s.unregister('victim'); }, { hz: 10, priority: 9 });
  clock.advance(1000); s.run();
  assert.equal(replacementRuns, 1);
  assert.equal(victimRan, false, 'a job retired by an earlier job in the same run must not execute');
});

test('a job receives the seconds since its own last run', () => {
  const clock = harness();
  const s = createFrameTaskScheduler({ now: clock.now });
  const seen = [];
  s.register('integrator', (dt) => { seen.push(dt); }, { hz: 10 });
  clock.advance(50); s.run();
  clock.advance(250); s.run();
  assert.ok(Math.abs(seen.at(-1) - 0.25) < 1e-9, `elapsed is the real gap (${seen.at(-1)})`);
});
