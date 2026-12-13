import assert from 'node:assert/strict';
import test from 'node:test';
import { createGpuResidencyAdmissionTracker } from '../src/render/pipelineReadiness.js';

// Observe long deadline ownership without waiting fifty seconds or changing production bounds.
async function withDeadlineProbe(run) {
  const originalSet = globalThis.setTimeout, originalClear = globalThis.clearTimeout;
  const pending = new Map();
  globalThis.setTimeout = (fn, ms, ...args) => {
    if (ms < 10000) return originalSet(fn, ms, ...args);
    const handle = {};
    pending.set(handle, { ms, fire: () => { pending.delete(handle); fn(...args); } });
    return handle;
  };
  globalThis.clearTimeout = (handle) => pending.delete(handle) || originalClear(handle);
  try { await run(pending); }
  finally { globalThis.setTimeout = originalSet; globalThis.clearTimeout = originalClear; }
}

{
  for (const method of ['waitForCaptured', 'waitForPending']) {
    test(`residency ${method} releases its deadline after actual completion`, async () => {
      await withDeadlineProbe(async (pending) => {
        let resolve;
        const operation = new Promise(r => { resolve = r; });
        const tracker = createGpuResidencyAdmissionTracker(() => operation);
        const admitted = tracker.prepare({});
        const wait = method === 'waitForCaptured'
          ? tracker.waitForCaptured(tracker.capturePending(), { timeoutMs: 20000 })
          : tracker.waitForPending({ timeoutMs: 20000 });
        resolve('ready');
        await admitted;
        const result = await wait;
        assert.notEqual(result.timedOut, true);
        assert.equal(pending.size, 0, 'completion clears both observer and link deadlines');
      });
    });
  }
}

test('residency rejection clears deadlines without changing the error', async () => {
    await withDeadlineProbe(async (pending) => {
      let reject;
      const error = new Error('original driver failure');
      const operation = new Promise((_, fail) => { reject = fail; });
      const tracker = createGpuResidencyAdmissionTracker(() => operation);
      const admitted = tracker.prepare({});
      const admissionError = admitted.catch(value => value);
      const wait = tracker.waitForCaptured(tracker.capturePending(), { timeoutMs: 20000 });
      const rejected = assert.rejects(wait, value => value === error);
      reject(error);
      await rejected;
      assert.equal(await admissionError, error);
      assert.equal(pending.size, 0);
    });
  });
