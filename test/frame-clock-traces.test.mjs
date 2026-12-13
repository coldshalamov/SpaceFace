import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { DisplayClock } from '../src/core/clock.js';
import { createRenderTable, createRenderTableReader, createRenderTableWriter } from '../src/core/renderTable.js';
import { displayFixture } from './helpers/displaySample.mjs';

for (const hz of [60, 144, 30]) {
  test(`frame-clock: ${hz} Hz displays one second of 60 Hz flight without drift`, () => {
    const clock = new DisplayClock();
    let done = 0;
    for (let i = 0; i < hz; i++) {
      const next = clock.advance(1 / hz, 1, done, hz);
      assert.ok(clock.presentedTick <= done);
      assert.ok(next >= done && next - done <= 3);
      done = next;
    }
    assert.equal(done, 60);
    assert.equal(clock.presentedTick, 60 - 60 / hz);
  });
}

test('frame-clock: a 200 ms stall stops at committed history, hidden wall time is discarded', () => {
  const clock = new DisplayClock();
  clock.reset(24);
  assert.ok(clock.advance(0.2, 1, 24) <= 27);
  assert.equal(clock.presentedTick, 24);
  assert.equal(clock.advance(16, 0, 24), 24);
  assert.equal(clock.advance(1 / 60, 1, 24), 25);
  const { display: fence, publish } = displayFixture();
  for (const t of [1, 1.02]) publish([{ id: 7, alive: true, pos: { x: t, y: 0, z: 0 } }], t);
  const sample = t => fence.sample(t);
  assert.ok(Math.abs(sample(1.01) - 0.5) < 1e-8);
  assert.equal(fence.presentedTimeS, fence.leadTimeS);
  assert.equal(sample(1.15), 1);
  assert.equal(fence.presentedTimeS, 1.02);
});

test('a repeated target carries fresh input and wakes a worker blocked on physics activation', async () => {
  const table = createRenderTable({ capacity: 1, shared: true });
  const reader = createRenderTableReader(table);
  const writer = createRenderTableWriter(table);
  const demand = {};
  reader.requestSteps(17, 4, 1, 123.5, 7.5);
  const wake = writer.readDemand(demand);
  const waiting = writer.waitForDemand(wake);
  reader.requestSteps(17, 5, 1, 142.75, 19.25);
  await waiting;
  assert.notEqual(writer.readDemand(demand), wake);
  assert.deepEqual(demand, { targetTick: 17, commandSequence: 5, generation: 1, sentAtMs: 142.75, frameGapMs: 19.25 });
  reader.requestSteps(17, 0, 2);
  writer.readDemand(demand);
  assert.equal(demand.generation, 2);
  assert.equal(demand.commandSequence, 0);
});

// Simulate five seconds at 25 ms per worker tick without making the suite sleep.
test('frame-clock: a slow worker takes bounded demand through the shared header', async t => {
  const table = createRenderTable({ capacity: 1, shared: true });
  const reader = createRenderTableReader(table);
  const clock = new DisplayClock();
  const url = new URL('../src/core/renderTable.js', import.meta.url).href;
  const worker = new Worker(`
    const { parentPort, workerData } = require('node:worker_threads');
    import(workerData.url).then(({ createRenderTableWriter }) => {
      const writer = createRenderTableWriter(workerData.table);
      const demand = {};
      let completed = 0;
      parentPort.on('message', () => {
        writer.readDemand(demand);
        if (demand.targetTick > completed) writer.completeSteps(++completed);
        parentPort.postMessage(demand);
      });
    });`, { eval: true, workerData: { table, url } });
  t.after(() => worker.terminate());
  let at = 25;
  for (let frame = 1; frame <= 300; frame++) {
    const done = reader.completedSteps();
    const target = clock.advance(1 / 60, 1, done);
    assert.ok(target - done <= 3 && clock.presentedTick <= done);
    reader.requestSteps(target, frame, 1, 100000 + frame * 16, 16);
    if (frame * 1000 / 60 < at) continue;
    const sample = once(worker, 'message');
    worker.postMessage(at);
    const [demand] = await sample;
    assert.equal(demand.targetTick, target);
    assert.equal(demand.generation, 1);
    assert.equal(demand.commandSequence, frame);
    assert.equal(demand.sentAtMs, 100000 + frame * 16);
    assert.equal(demand.frameGapMs, 16);
    at += 25;
  }
  assert.equal(reader.completedSteps(), 200);
});

test('a fast worker keeps 60 ticks per second when the monitor drops frames', () => {
  for (const frames of [20, 24, 30, 40, 60]) {
    const clock = new DisplayClock();
    let done = 0;
    for (let f = 0; f < frames; f++) {
      const last = clock.presentedTick;
      const target = clock.advance(1 / frames, 1, done, 60);
      assert.ok(target - done <= 3 && clock.presentedTick <= done);
      assert.ok(clock.presentedTick >= last && clock.presentedTick - last <= 60 / frames + 1e-8);
      done = target;
    }
    assert.equal(done, 60, frames + ' delivered frames');
  }
  const clock = new DisplayClock();
  let done = 0;
  for (let i = 0; i < 30; i++) done = clock.advance(1 / 30, 0.25, done, 60);
  assert.equal(done, 15, 'slow motion keeps its actual time scale');
  for (let i = 0; i < 30; i++) clock.advance(1 / 30, 1, done, 60);
  assert.equal(clock.targetTick, 17, 'a stalled worker owes one interval only');
  const then = clock.presentedTick;
  clock.advance(1 / 60, 1, 17, 60);
  assert.ok(clock.presentedTick - then <= 1, 'no catch-up jump');
});
