import test from 'node:test';
import assert from 'node:assert/strict';
import { decideAfterExit, statedResetMs, zcodeModel } from '../scripts/fleet/zcode-policy.mjs';

const now = Date.parse('2026-12-01T10:00:00+08:00');
const lim = 'zcode: turn failed: [1308][Usage limit reached for 5 hour. Your limit will reset at 2026-12-01 19:09:21]';

test('never resumes while a turn is running', () => {
  assert.equal(decideAfterExit({ running: true, exitCode: 2, tail: lim, now, cardsAvailable: 1 }).action, 'wait');
});
test('limit with a banked card: use it and resume at once', () => {
  const d = decideAfterExit({ exitCode: 2, tail: lim, now, cardsAvailable: 1 });
  assert.equal(d.action, 'use-card-then-resume'); assert.equal(d.waitMs, 0);
});
test('limit without a card: wait until reset + 1 minute', () => {
  const d = decideAfterExit({ exitCode: 2, tail: lim, now });
  assert.equal(d.action, 'wait-then-resume');
  assert.equal(d.waitMs, statedResetMs(lim) - now + 60_000);
});
test('engine did not start / prompt already running are transient, never fatal', () => {
  for (const t of ['zcode: turn failed: engine did not start the turn', 'A prompt is already running for this session']) {
    assert.equal(decideAfterExit({ exitCode: 2, tail: t, now }).action, 'retry-later');
  }
});
test('receipt or clean exit finishes; model is pinned', () => {
  assert.equal(decideAfterExit({ exitCode: 2, tail: lim, receiptDone: true }).action, 'finish');
  assert.equal(decideAfterExit({ exitCode: 0, tail: 'done' }).action, 'finish');
  assert.equal(zcodeModel(), 'glm-5.3-flash');
});

import { classifyAgyExit } from '../scripts/fleet/zcode-policy.mjs';
test('agy out of credits: no resume, distinct non-zero exit', () => {
  const tail = 'error: Your AI credits balance is too low to continue.\nAGY_ERROR: {"status":"RESOURCE_EXHAUSTED","retryable":false}';
  assert.deepEqual(classifyAgyExit({ code: 0, tail }), { outOfCredits: true, resume: false, code: 3 });
});
test('agy empty run is a failure, never code 0', () => {
  assert.equal(classifyAgyExit({ code: 0, tail: 'warning: run ended with no output and no recorded error' }).code, 1);
  assert.equal(classifyAgyExit({ code: 0, tail: 'fine' }).code, 0);
});
