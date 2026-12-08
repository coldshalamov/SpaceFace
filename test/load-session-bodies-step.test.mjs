// The loading step has a bodies slot (the veil waits on it) and a late-draw count.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { LOAD_STEP_LISTS, LoadStepError, createLoadSession, load } from '../src/core/loadSession.js';
import { drawMisses, noteDrawMiss } from '../src/core/frameTruth.js';

test('every door lists a bodies step', () => {
  for (const name of ['swarm', 'adventure-opening', 'continue']) {
    assert.ok(LOAD_STEP_LISTS[name].includes('bodies'), name);
  }
});

test('the veil drops only after the bodies step reports complete', async () => {
  const session = createLoadSession({ kind: 'launch' });
  let release; let done = false;
  const gate = new Promise((resolve) => { release = resolve; });
  const run = load(session, 'adventure-opening', { bodies: () => gate }).then((r) => { done = true; return r; });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(done, false, 'no timer fails the veil open');
  release(true);
  const result = await run;
  assert.equal(result.ok, true);
  assert.deepEqual(result.ran, [...LOAD_STEP_LISTS['adventure-opening']]);
});

test('a missing hook is a resolved stub; a failing one raises a retryable error', async () => {
  assert.equal((await load(createLoadSession(), 'continue')).ok, true);
  await assert.rejects(load(createLoadSession(), 'continue', { bodies: async () => false }),
    (e) => e instanceof LoadStepError && e.retryable && e.stage === 'bodies');
  await assert.rejects(load(createLoadSession(), 'swarm', { bodies: async () => { throw new Error('boom'); } }),
    (e) => e instanceof LoadStepError && e.stage === 'bodies');
});

test('an aborted session stops the list', async () => {
  const session = createLoadSession();
  const result = await load(session, 'continue', { save: () => { session.abort('x'); return true; } });
  assert.equal(result.aborted, true);
});

test('noteDrawMiss counts per kind and ignores unknown kinds', () => {
  const before = drawMisses.rock;
  assert.equal(noteDrawMiss('rock'), true);
  assert.equal(drawMisses.rock, before + 1);
  assert.equal(noteDrawMiss('nonsense'), false);
});
