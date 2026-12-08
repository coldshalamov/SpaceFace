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

import { zcodeTimeoutSec, receiptIsDone, classifyQuotaOut } from '../scripts/fleet/zcode-policy.mjs';
test('zcode turn timeout follows the run budget, never under a minute', () => {
  assert.equal(zcodeTimeoutSec(600 * 60_000), 36000);
  assert.equal(zcodeTimeoutSec(5_000), 60);
});
test('a receipt ends the run only when its Result line says done', () => {
  assert.equal(receiptIsDone('# Receipt\nResult: PARTIAL\n'), false);
  assert.equal(receiptIsDone('Result: DONE (in progress notes)'), false);
  assert.equal(receiptIsDone('Result: DONE\n'), true);
  assert.equal(receiptIsDone('**Result:** BLOCKED'), false); // bold marker is not the protocol form
  assert.equal(receiptIsDone(''), false);
});
test('muse quota wall more than an hour away ends the run with a distinct exit', () => {
  const now = Date.parse('2026-12-08T07:00:00Z');
  const tail = 'API error 429 [request_id=x]: Subscription quota exhausted. Your usage window resets at 2026-12-14T00:00:00Z. (rate_limit_error)';
  assert.deepEqual(classifyQuotaOut({ tail, now }), { quotaOut: true, until: '2026-12-14T00:00:00.000Z', untilMs: Date.parse('2026-12-14T00:00:00Z'), code: 5 });
  assert.equal(classifyQuotaOut({ tail: tail.replace('2026-12-14', '2026-12-08').replace('T00:00', 'T07:30'), now }).quotaOut, false);
  assert.equal(classifyQuotaOut({ tail: 'API error 429 rate limit, try again', now }).quotaOut, false);
});

import { cardApplied, nextWaitSliceMs } from '../scripts/fleet/zcode-policy.mjs';
test('unknown non-zero exits finish; only real transients retry, and only 20 times', () => {
  assert.equal(decideAfterExit({ exitCode: 1, tail: "'zcode.cmd' is not recognized" }).action, 'finish');
  assert.equal(decideAfterExit({ exitCode: 1, tail: 'ECONNRESET', transientCount: 3 }).action, 'retry-later');
  assert.equal(decideAfterExit({ exitCode: 1, tail: 'ECONNRESET', transientCount: 20 }).action, 'finish');
  // seen on the live seat 12-08: both are transient and must retry, not end the run
  assert.equal(decideAfterExit({ exitCode: 1, tail: 'zcode: session/create timed out after 60000ms' }).action, 'retry-later');
  assert.equal(decideAfterExit({ exitCode: 1, tail: 'Could not obtain a Coding Plan request token (project_token_network_error)' }).action, 'retry-later');
  assert.equal(decideAfterExit({ exitCode: 1, tail: 'turn timed out after 25 min' }).action, 'finish');
});
test('a reset card counts only when the banked count dropped; waits poll every 30 min', () => {
  assert.equal(cardApplied(2, 1), true);
  assert.equal(cardApplied(1, 1), false);
  assert.equal(cardApplied(1, NaN), false);
  assert.equal(nextWaitSliceMs(5 * 3600_000), 30 * 60_000);
  assert.equal(nextWaitSliceMs(60_000), 60_000);
  assert.equal(nextWaitSliceMs(-5), 0);
});
