import test from 'node:test';
import assert from 'node:assert/strict';
import { appendReaderDrain, roundHandoffSnapshot } from '../scripts/player-truth/run.mjs';

test('the public hand, door and Bench lead into the next fight', t => {
  const previous = { window: globalThis.window, document: globalThis.document };
  t.after(() => Object.assign(globalThis, previous));
  const run = { kind: 'survival', ruleset: 'swarm', wave: 10, phase: 'draft' };
  globalThis.window = { SF: { state: { run } } };
  const read = () => roundHandoffSnapshot({ previousWave: 10 });
  for (const selector of ['.pc__card', '.door-stay', '.bench-launch']) {
    if (selector === '.door-stay') run.phase = 'refit';
    globalThis.document = { querySelector: key => key === selector ? { offsetParent: {} } : null };
    assert.deepEqual(read(), { kind: 'control', selector });
  }
  run.phase = 'active';
  run.wave++;
  assert.equal(read().kind, 'active');
});

test('long paused preparation drains stay bounded while all actual opening samples and input receipts survive', () => {
  const trace = { meta: { rounds: true }, samples: [], events: [], longTasks: [], keys: [] };
  const active = { f: 1, mode: 'flight', sim: 3.6, run: { ph: 'active', w: 1 }, p: {}, e: [[97, 2, 1, 2, 0, 0]] };
  const input = { ev: 'input', kind: 'mousedown', tgt: 'CANVAS', sim: 3.7, t: 20 };
  const kill = { ev: 'killed', sim: 3.8, id: 97, byPlayer: false };
  for (let batch = 0; batch < 400; batch++) {
    const samples = Array.from({ length: 90 }, (_, n) => ({ f: 2 + batch * 90 + n,
      mode: 'flight', sim: 4, run: { ph: 'draft', w: 1 }, e: [[97, 2, 1, 2, 0, 0]] }));
    if (batch === 0) samples.unshift(active);
    appendReaderDrain(trace, { samples, events: batch === 0 ? [input, kill] : [],
      longTasks: batch === 0 ? [{ t: 21, duration: 300 }] : [], keys: ['authored-key'], firstInput: input });
    assert.ok(trace.samples.length <= 121, 'paused preparation cannot grow the retained dense sample buffer');
  }
  assert.strictEqual(trace.samples[0], active, 'the first active frame is never replaced by a later round poll');
  assert.deepEqual(trace.events, [input, kill]);
  assert.strictEqual(trace.firstInput, input);
  assert.deepEqual(trace.keys, ['authored-key']);
  assert.equal(trace.longTasks.length, 1);
  const nextActive = { ...active, f: 40000, sim: 4.1 };
  appendReaderDrain(trace, { samples: [nextActive], events: [], longTasks: [], keys: ['authored-key'], firstInput: input });
  assert.ok(trace.samples.includes(nextActive));
  trace.meta.playStartSim = 3.6;
  const afterStart = Array.from({ length: 200 }, (_, f) => ({ f: 40001 + f, mode: 'flight', sim: 4.2, run: { ph: 'draft', w: 1 }, e: [] }));
  appendReaderDrain(trace, { samples: afterStart, events: [], longTasks: [], keys: ['authored-key'], firstInput: input });
  assert.deepEqual(trace.samples.slice(-200), afterStart, 'after play starts no round transition or other recorded sample is discarded');
});

test('ordinary Adventure flight is preserved even before the actor has announced spawn', () => {
  const trace = { meta: { rounds: false }, samples: [], events: [], longTasks: [], keys: [] };
  const samples = Array.from({ length: 300 }, (_, f) => ({ f, mode: 'flight', sim: f / 60, run: { ph: 'inactive' }, e: [] }));
  appendReaderDrain(trace, { samples, events: [], longTasks: [], keys: [] });
  assert.deepEqual(trace.samples, samples);
});
