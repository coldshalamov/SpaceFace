import test from 'node:test';
import assert from 'node:assert/strict';
import {
  afterPresent, afterPresentStats, beginPacedFrame, createAfterPresentDispatcher, idlePacedFrames,
  createFrameTaskScheduler, notePacedFrameSpend, pacedFrameSpend, PACED_FRAME_BUDGET_MS,
  yieldForLoadWork,
} from '../src/core/pacedSlice.js';
import { createDecodeTaskBudget, scheduleGltfCompile, scheduleGltfParse, regradeGltfParse } from '../src/render/decodeTasks.js';
import { AUTHORED_ASYNC_DEADLINE_MS } from '../src/render/asyncAdmission.js';
import { createResourceGovernor } from '../src/render/resourceGovernor.js';

function host(t) {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.after(idlePacedFrames);
  const spend = ms => { now += ms; };
  const jobs = createFrameTaskScheduler();
  const busy = jobs.register('busy', () => spend(PACED_FRAME_BUDGET_MS));
  async function frame({ cost = 0, elapsed = 16 } = {}) {
    spend(elapsed);
    beginPacedFrame();
    if (cost === PACED_FRAME_BUDGET_MS) {
      busy.request();
      jobs.run();
    } else if (cost) notePacedFrameSpend(cost);
    t.mock.timers.tick(0);
    await new Promise(resolve => setImmediate(resolve));
  }
  return { spend, frame };
}

test('a busy frame defers parse and compile together, then respects promotion and the remaining deadline', async t => {
  const { spend, frame } = host(t);
  const calls = [];
  const token = {};
  const compile = scheduleGltfCompile(() => calls.push('compile'), 'ambient');
  const parse = scheduleGltfParse(() => { calls.push('parse'); spend(3); }, token);
  const small = afterPresent({ estimateMs: 1, run(deadline) {
    calls.push('small');
    assert.equal(deadline - performance.now(), 1);
    spend(1);
    notePacedFrameSpend(1);
  } });
  await frame({ cost: PACED_FRAME_BUDGET_MS });
  assert.deepEqual(calls, []);
  assert.equal(regradeGltfParse(token, 'visible'), true);
  await frame({ cost: 4 });
  assert.deepEqual(calls, ['parse', 'small']);
  assert.equal(pacedFrameSpend(), 8, 'already-debited work is counted once');
  assert.equal(regradeGltfParse(token, 'visible'), false);
  await frame();
  await Promise.all([compile, parse, small]);
  assert.deepEqual(calls, ['parse', 'small', 'compile']);
});

test('an overdue opening gets a turn and an older warm cannot starve behind repeated restores', async t => {
  const { frame } = host(t);
  const calls = [];
  const warm = afterPresent({ run: () => calls.push('warm') });
  const opening = afterPresent({ required: true, run: () => calls.push('open') });
  const restore = afterPresent({ required: true, run: () => calls.push('restore') });
  await frame({ cost: 14, elapsed: 500 });
  assert.deepEqual(calls, ['open'], 'a long gap cannot trigger a catch-up storm');
  await frame({ cost: 14 });
  assert.deepEqual(calls, ['open', 'warm']);
  await frame({ cost: 14 });
  await Promise.all([warm, opening, restore]);
  assert.deepEqual(calls, ['open', 'warm', 'restore']);
});

test('a retired owner settles without consuming the next frame and errors stay with their caller', async t => {
  const { frame } = host(t);
  const controller = new AbortController();
  const cancelled = afterPresent({ signal: controller.signal, run: () => assert.fail('aborted start') });
  const stale = scheduleGltfParse(() => assert.fail('retired scene'), {}, () => false);
  const failed = scheduleGltfCompile(() => { throw new Error('compile failed'); });
  const rejected = assert.rejects(failed, /compile failed/);
  const live = scheduleGltfParse(() => 'replacement');
  controller.abort();
  assert.equal(await cancelled, null);
  await frame();
  assert.equal(await stale, null);
  assert.equal(await live, 'replacement');
  await rejected;
});

test('a resumed cook pays for its continuation, and a nested paint wait always crosses frames', async t => {
  const { spend, frame } = host(t);
  const calls = [];
  const cook = (async () => {
    await yieldForLoadWork();
    calls.push('cook');
    spend(7);
    await yieldForLoadWork();
    calls.push('finish');
    await afterPresent();
    calls.push('nested');
  })();
  await frame();
  assert.deepEqual(calls, ['cook']);
  await frame();
  assert.deepEqual(calls, ['cook', 'finish']);
  await frame();
  await cook;
  assert.deepEqual(calls, ['cook', 'finish', 'nested']);
});

test('many retired owners settle without burning the start cap or flipping overdue fairness', async t => {
  const { frame } = host(t);
  const retired = Array.from({ length: 6 }, () => afterPresent({
    isCurrent: () => false,
    run: () => assert.fail('retired task must not run'),
  }));
  const live = [];
  const first = afterPresent({ run: () => live.push('first') });
  const second = afterPresent({ run: () => live.push('second') });
  await frame();
  assert.deepEqual(await Promise.all(retired), Array(6).fill(null));
  await Promise.all([first, second]);
  assert.deepEqual(live, ['first', 'second']);

  const order = [];
  const open1 = afterPresent({ required: true, run: () => order.push('open1') });
  const staleWarm = afterPresent({ isCurrent: () => false, run: () => assert.fail('stale warm') });
  const liveWarm = afterPresent({ run: () => order.push('liveWarm') });
  const open2 = afterPresent({ required: true, run: () => order.push('open2') });
  await frame({ cost: 14, elapsed: 500 });
  assert.deepEqual(order, ['open1']);
  await frame({ cost: 14 });
  assert.equal(await staleWarm, null);
  assert.deepEqual(order, ['open1', 'liveWarm'], 'a retired warm cannot consume the background fairness turn');
  await frame({ cost: 14 });
  await Promise.all([open1, liveWarm, open2]);
  assert.deepEqual(order, ['open1', 'liveWarm', 'open2']);
});

test('createAfterPresentDispatcher disarms on retired isCurrent and allows re-arming inside run', async t => {
  const { frame } = host(t);
  let active = false;
  const runs = [];
  const dispatch = createAfterPresentDispatcher(() => {
    runs.push(runs.length + 1);
    if (runs.length === 1) assert.equal(dispatch(), true, 're-arming inside run succeeds');
  }, { isCurrent: () => active });
  assert.equal(dispatch(), true);
  assert.equal(dispatch(), false, 'coalesces duplicate arms');
  await frame();
  assert.deepEqual(runs, []);
  active = true;
  assert.equal(dispatch(), true, 'retired isCurrent disarms instead of wedging');
  await frame();
  assert.deepEqual(runs, [1]);
  await frame();
  assert.deepEqual(runs, [1, 2]);
});

test('idlePacedFrames clears stale idle spend before arming the hidden-canvas wake', async t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.after(idlePacedFrames);
  idlePacedFrames();
  notePacedFrameSpend(PACED_FRAME_BUDGET_MS);
  let ran = false;
  const pending = afterPresent({ required: true, run: () => { ran = true; } });
  idlePacedFrames();
  t.mock.timers.tick(0);
  await pending;
  assert.equal(ran, true);
});

test('a full queue prunes retired tasks before rejecting fresh work', async t => {
  const { frame } = host(t);
  let retired = false;
  const old = Array.from({ length: 508 }, () => afterPresent({
    isCurrent: () => !retired,
    run: () => assert.fail('retired load work must not run'),
  }));
  retired = true;
  let ran = 0;
  const warm = afterPresent({ run: () => { ran++; } });
  const opening = afterPresent({ required: true, run: () => { ran++; } });
  assert.deepEqual(await Promise.all(old), Array(508).fill(null));
  await frame();
  await Promise.all([warm, opening]);
  assert.equal(ran, 2);
});

test('visible decodes get through an overdue warm backlog without starving it', async t => {
  const { frame } = host(t);
  const order = [];
  const queue = (id, lane) => scheduleGltfCompile(() => order.push(id), lane);
  const jobs = [queue('warm1', 'ambient'), queue('warm2', 'ambient'),
    queue('preview1', 'visible'), queue('preview2', 'visible')];
  for (let i = 0; i < jobs.length; i++) await frame({ cost: 14, elapsed: 500 });
  await Promise.all(jobs);
  assert.deepEqual(order, ['preview1', 'warm1', 'preview2', 'warm2']);
});

test('a stalled presentation callback gets one bounded idle slice, not one start per stalled frame', async t => {
  const { spend, frame } = host(t);
  const order = [];
  const jobs = Array.from({ length: 8 }, (_, i) => afterPresent({ run: () => order.push(i) }));
  beginPacedFrame();
  spend(2300);
  t.mock.timers.tick(0);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(order, [0, 1, 2, 3]);
  await frame();
  await Promise.all(jobs);
  assert.equal(order.length, 8);
});

test('repeated visible mesh sweeps share one upload and retired bindings cannot start it', async t => {
  const { canUpgradeBoundary, queueVisibleUpgrade } = await import('../src/render/load/warmShared.js');
  const { frame } = host(t);
  const data = { admissionEpoch: 1, requestAuthoredUpgrade() {} };
  const mesh = { parent: {}, userData: data };
  let starts = 0;
  const schedule = () => queueVisibleUpgrade(mesh, null, () => ++starts);
  assert.equal(canUpgradeBoundary({ userData: {} }), false);
  const first = schedule();
  for (let n = 0; n < 100; n++) assert.equal(schedule(), first);
  data.admissionEpoch++;
  const replacement = schedule();
  await frame();
  assert.equal(await first, null);
  assert.equal(await replacement, 1);
  data.authoredAssetState = 'loading';
  const late = schedule();
  data.authoredAssetState = 'authored';
  assert.equal(canUpgradeBoundary(mesh), false);
  await frame();
  assert.equal(await late, null);
  assert.equal(starts, 1);
});

test('a reserved decode gets through a slow frame full of mesh work without starving it', async t => {
  const { frame } = host(t);
  const order = [];
  const controller = new AbortController();
  const meshes = Array.from({ length: 128 }, (_, i) => afterPresent({
    priority: 2, signal: controller.signal, run: () => order.push(i),
  }));
  const parse = scheduleGltfParse(() => order.push('parse'), {}, null, 'ambient');
  for (let i = 0; i < 2; i++) await frame({ cost: 14, elapsed: 500 });
  assert.deepEqual(order.slice().sort(), [0, 'parse']);
  controller.abort();
  await Promise.all([parse, ...meshes]);
});

test('queue diagnostics distinguish a delayed parse from visible mesh starts', async t => {
  const { frame, spend } = host(t);
  const mesh = afterPresent({ priority: 2 });
  const parse = scheduleGltfParse(() => {}, {}, null, 'visible');
  spend(2300);
  const stats = afterPresentStats();
  assert.equal(stats.priority, 2);
  assert.equal(stats.reserved, 1);
  assert.deepEqual(stats.oldestReserved, { ticket: stats.queued, priority: 2, overdueMs: 2252 });
  await frame();
  await Promise.all([parse, mesh]);
  assert.equal(afterPresentStats().oldestReserved, null);
});

test('a visible package clears both stages under a stalled renderer with a full mesh backlog', async t => {
  const { spend } = host(t);
  const controller = new AbortController();
  const starts = [];
  const run = name => { starts.push(name); spend(4); };
  const cook = () => afterPresent({ required: true, signal: controller.signal, run() {
    run('cook');
    cook();
  } });
  cook();
  // One outstanding cook, 22 earlier mesh requests and 38 reserved starts.
  // The preview still needs a compile turn after parsing. A stream of cooks
  // and the older mesh requests must both make progress while it waits.
  const meshes = Array.from({ length: 22 }, () => afterPresent({
    priority: 2, run: () => run('mesh'),
  }));
  const decodes = Array.from({ length: 37 }, () =>
    scheduleGltfCompile(() => run('decode'), 'visible'));
  const token = {};
  let parsedAt, readyAt;
  const preview = scheduleGltfParse(() => {
    run('parse');
    parsedAt = performance.now();
  }, token, null, 'visible').then(() => scheduleGltfCompile(() => {
    run('compile');
    readyAt = performance.now();
    controller.abort();
  }, 'visible', token));
  for (let frame = 0; frame < 80 && afterPresentStats().pending; frame++) {
    const before = starts.length;
    beginPacedFrame();
    spend(2118);
    t.mock.timers.tick(0);
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(starts.length - before <= 2, 'every stale slice still has only eight ms');
  }
  controller.abort();
  t.diagnostic(`simulated stalled renderer parsed at ${parsedAt}ms and compiled at ${readyAt}ms`);
  assert.ok(readyAt < AUTHORED_ASYNC_DEADLINE_MS);
  assert.ok(starts.slice(0, 8).includes('mesh'));
  assert.ok(starts.slice(0, 8).includes('cook'));
  assert.equal(afterPresentStats().pending, 0);
  await Promise.all([...meshes, ...decodes, preview]);
});

test('visible upload reservations leave turns for a package holding prepass bytes', async t => {
  const { spend } = host(t);
  const controller = new AbortController();
  const starts = [];
  const run = name => { starts.push(name); spend(4); };
  const cook = () => afterPresent({ required: true, signal: controller.signal, run() {
    run('cook');
    cook();
  } });
  cook();
  // Visible GPU uploads reserve turns too. Mirror a stalled flight queue with
  // 127 jobs, 121 priority, 110 reserved, and just one package still loading.
  const uploads = Array.from({ length: 125 }, (_, i) => {
    const course = i >= 100 && i < 109;
    return afterPresent({
      priority: course ? 3 : i < 109 ? 2 : i < 121 ? 1 : 0,
      reserved: i < 109, maxWaitMs: 24,
      run: () => run(course ? 'course' : 'mesh'),
    });
  });
  const token = {};
  const miner = scheduleGltfParse(() => run('parse'), token, null, 'ambient')
    .then(() => scheduleGltfCompile(() => run('compile'), 'ambient', token));
  const { pending, priority, reserved, sharedReserved } = afterPresentStats();
  assert.deepEqual([pending, priority, reserved, sharedReserved], [127, 121, 110, 1]);
  for (let frame = 0; frame < 140 && afterPresentStats().pending; frame++) {
    const before = starts.length;
    beginPacedFrame();
    spend(1933);
    t.mock.timers.tick(0);
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(starts.length - before <= 2);
    if (starts.includes('compile')) controller.abort();
  }
  controller.abort();
  assert.equal(afterPresentStats().pending, 0);
  await Promise.all([...uploads, miner]);
  t.diagnostic(`parse at start ${starts.indexOf('parse') + 1}, compile at ${starts.indexOf('compile') + 1}`);
  const parse = starts.indexOf('parse'), compile = starts.indexOf('compile');
  assert.ok(parse >= 0 && parse < 8);
  assert.ok(compile > parse && compile < 14);
  assert.ok(starts.slice(0, parse).includes('course'));
  assert.equal(starts.filter(name => name === 'mesh' || name === 'course').length, uploads.length);
  assert.ok(starts.slice(0, 8).includes('mesh'));
  assert.ok(starts.slice(0, 8).includes('cook'));
});

test('an overdue compile keeps the original reservation on priority turns only', async t => {
  const { frame } = host(t);
  const starts = [];
  const token = {};
  const parse = scheduleGltfParse(() => starts.push('parse'), token, null, 'visible');
  await frame({ cost: 14, elapsed: 500 });
  await parse;
  const jobs = [
    afterPresent({ run: () => starts.push('oldest') }),
    scheduleGltfParse(() => starts.push('newer'), {}, null, 'visible'),
    scheduleGltfCompile(() => starts.push('compile'), 'visible', token),
  ];
  for (let i = 0; i < 3; i++) await frame({ cost: 14, elapsed: 500 });
  await Promise.all(jobs);
  assert.deepEqual(starts, ['parse', 'compile', 'oldest', 'newer']);
});

test('a cancelled queued parse releases its prepass bytes without another frame', async t => {
  host(t);
  const governor = createResourceGovernor({ maxDecodeBytes: 8 });
  const budget = createDecodeTaskBudget(1, governor);
  const release = await budget.acquire({ peakBytes: 8 });
  release.workerDone();
  const next = budget.acquire({ peakBytes: 8 });
  const controller = new AbortController();
  const parse = scheduleGltfParse(() => assert.fail('cancelled parse ran'),
    {}, null, 'visible', controller.signal).finally(release);
  assert.equal(budget.queued, 1);
  assert.equal(afterPresentStats().reserved, 1);
  controller.abort();
  assert.equal(afterPresentStats().reserved, 0);
  assert.equal(await parse, null);
  const done = await next;
  done();
  assert.equal(governor.reservedDecodeBytes, 0);
});

for (const waiter of ['visible parse', 'required cook']) {
  test(`cheap work in the last millisecond cannot spend the next full turn for a ${waiter}`, async t => {
    const { frame, spend } = host(t);
    const starts = [];
    const controller = new AbortController();
    const queue = (name, required) => afterPresent({
      required, priority: required ? 0 : 2, signal: controller.signal,
      run() { starts.push(name); spend(1); },
    });
    const record = () => { starts.push(waiter); spend(2); };
    // The opening goes first. For the second case, let it hand the next
    // turn to a mesh with the cook at the head of the required queue.
    const opening = queue('opening', true);
    const large = waiter === 'required cook'
      ? yieldForLoadWork().then(record)
      : scheduleGltfParse(record, {}, null, 'visible');
    const backlog = Array.from({ length: 32 }, () => [queue('opening', true), queue('mesh', false)]).flat();
    if (waiter === 'required cook') await frame({ cost: 7, elapsed: 2300 });
    // The first callback leaves room for a cheap job, never the two-ms
    // waiter. A fresh frame fits either. Both lanes are always overdue.
    for (let i = 0; i < 4; i++) {
      await frame({ cost: 6, elapsed: 2300 });
      assert.ok(pacedFrameSpend() <= PACED_FRAME_BUDGET_MS);
    }
    const underLoad = starts.slice();
    controller.abort();
    await frame();
    await Promise.all([opening, large, ...backlog]);
    assert.deepEqual(underLoad.slice(0, 2), ['opening', 'mesh']);
    assert.ok(underLoad.includes(waiter), underLoad.join(', '));
  });
}
