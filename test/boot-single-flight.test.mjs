// boot()'s entry is single-flight (design call 2026-12-06 23:45): calling the entry twice
// runs the body once — so a fast click re-driving the boot path cannot register a second
// bus listener for 'sim:laneFailed' (or anything else).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSingleFlightEntry } from '../src/core/singleFlightEntry.js';

test("calling boot's entry twice runs the body once, with one bus listener for 'sim:laneFailed'", async () => {
  let bodyRuns = 0;
  const listeners = [];
  const bus = { on: (name, fn) => listeners.push([name, fn]) };
  const entry = createSingleFlightEntry(async () => {
    bodyRuns += 1;
    bus.on('sim:laneFailed', () => {});
    await new Promise((resolve) => setTimeout(resolve, 5));
    return 'booted';
  });
  // the second call lands while the first pass is still awaiting — the re-entry shape
  const [first, second] = await Promise.all([entry(), entry()]);
  assert.equal(first, 'booted');
  assert.equal(second, 'booted', "every caller receives the first flight's promise");
  assert.equal(bodyRuns, 1, 'the boot body ran once even though the entry was called twice');
  assert.equal(listeners.filter(([name]) => name === 'sim:laneFailed').length, 1,
    "exactly one bus listener for 'sim:laneFailed' — a re-entered boot would have registered two");
});

test('a body that throws still flies once — the rejection is the stored flight', async () => {
  let bodyRuns = 0;
  const entry = createSingleFlightEntry(async () => { bodyRuns += 1; throw new Error('boot failed'); });
  await assert.rejects(entry(), /boot failed/);
  await assert.rejects(entry(), /boot failed/);
  assert.equal(bodyRuns, 1);
});
