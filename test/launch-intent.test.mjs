import test from 'node:test';
import assert from 'node:assert/strict';
import { createRunTransitionGuard } from '../src/core/runTransitionGuard.js';
import { waitForSimLaneLaunch } from '../src/core/simLaneLaunchWait.js';
import { runNewGameStartTransition } from '../src/core/newGameStartTransition.js';

function intentHarness() {
  const guard = createRunTransitionGuard();
  const prepared = [], entered = [], failed = [];
  function press(options, worker, picture = Promise.resolve(true)) {
    const token = guard.claimNewGame(options);
    if (!token) return null;
    const cancel = waitForSimLaneLaunch({
      readyPromise: worker,
      onFail(reason) {
        guard.releaseLaunch(token);
        failed.push(reason);
      },
      onReady() {
        runNewGameStartTransition({
          guard, token,
          prepareRun: () => prepared.push(options.seed),
          waitForLibrary: () => true,
          waitForVisuals: () => picture,
          enterFlight: () => entered.push(options.seed),
        }).finally(() => guard.releaseLaunch(token));
      },
    });
    guard.bindWorkerWait(token, cancel);
    return token;
  }
  return { press, guard, prepared, entered, failed };
}
const nextTurn = () => new Promise(resolve => setImmediate(resolve));
const ready = Promise.resolve({ ok: true });

test('Back cancels a silent worker and its late reply cannot start the abandoned world', async () => {
  const h = intentHarness();
  const worker = Promise.withResolvers();
  const original = h.press({ seed: 47 }, worker.promise);
  assert.equal(h.press({ seed: 47 }, worker.promise), null);
  h.guard.begin('exit-to-menu');
  h.press({ seed: 52, crucibleSetup: { survivalRuleset: 'swarm' } }, ready);
  worker.resolve({ ok: true });
  await nextTurn();
  assert.equal(h.guard.isCurrent(original), false);
  assert.deepEqual(h.prepared, [52]);
  assert.deepEqual(h.entered, [52]);
  assert.deepEqual(h.failed, []);
});

test('duplicates during the picture wait do not rebuild, and a different starter can supersede', async () => {
  const h = intentHarness();
  const picture = Promise.withResolvers();
  const opts = { seed: 1, starter: 'kestrel' };
  h.press(opts, ready, picture.promise);
  await nextTurn();
  assert.deepEqual(h.prepared, [1]);
  assert.equal(h.press({ ...opts }, ready), null);
  const replacement = { seed: 2, starter: 'lark' };
  const next = Promise.withResolvers();
  h.press(replacement, ready, next.promise);
  picture.resolve(true);
  await nextTurn();
  assert.equal(h.press(replacement, ready), null, 'the old finally left the new launch alone');
  next.resolve(true);
  await nextTurn();
  assert.deepEqual(h.prepared, [1, 2]);
  assert.deepEqual(h.entered, [2]);
});

test('a failed wait can retry the same selection, while Continue cancels the old failure pane', async () => {
  const h = intentHarness();
  h.press({ seed: 1 }, Promise.resolve({ ok: false }));
  await nextTurn();
  assert.deepEqual(h.failed, ['failed']);
  assert.ok(h.press({ seed: 1 }, ready));
  await nextTurn();
  h.press({ seed: 3 }, Promise.resolve({ ok: false }));
  h.guard.begin('load');
  await nextTurn();
  assert.deepEqual(h.entered, [1]);
  assert.deepEqual(h.failed, ['failed']);
});
