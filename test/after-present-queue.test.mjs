import test from 'node:test';
import assert from 'node:assert/strict';
import {
  afterPresent, beginPacedFrame, idlePacedFrames, createFrameTaskScheduler,
  notePacedFrameSpend, pacedFrameSpend, PACED_FRAME_BUDGET_MS, yieldForLoadWork,
} from '../src/core/pacedSlice.js';
import { scheduleGltfCompile, scheduleGltfParse, regradeGltfParse } from '../src/render/decodeTasks.js';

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
