// Exact admission must attach only rows its own GPU pass noted. The residency leg used to
// capture its own pass (and could join another pass's outstanding residency), so when the
// pass key moved during Adventure loading (nocturne shadows, tone mapping) the exact touch drew
// but attachSubject found linked rows with no upload: "Required authored appearance has no
// current fitted draw: missing GPU receipt".
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGpuResidencyAdmissionTracker, observePipelineAdmission } from '../src/render/pipelineReadiness.js';
import { preparePipelineSubjectResidency } from '../src/render/renderer.js';

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

test('an aborted queued upload does no work and cannot strand a live borrower on the same boundary', async () => {
  const calls = [], failures = [];
  const tracker = createGpuResidencyAdmissionTracker((_subject, options) => {
    calls.push(options.admissionSignal);
    return 'uploaded';
  });
  const root = {}, ownerKey = {}, pass = { key: 'flight' };
  const submit = controller => preparePipelineSubjectResidency(tracker, root, {
    ownerKey, admissionSignal: controller.signal, isActive: () => !controller.signal.aborted,
  }, false, pass);
  const creator = new AbortController(), borrower = new AbortController();
  const first = submit(creator);
  observePipelineAdmission(first, error => failures.push(error));
  const next = submit(borrower);
  creator.abort();
  const joined = submit(borrower);
  assert.equal(tracker.pendingCount, 2);
  await assert.rejects(first, error => error === creator.signal.reason);
  assert.equal(await next, 'uploaded');
  await joined;
  assert.deepEqual(calls, [borrower.signal]);
  assert.deepEqual(failures, []);
  assert.equal(tracker.pendingCount, 0);

  const shared = tracker.prepare(root, { gpuPass: pass });
  const consumer = new AbortController();
  const borrowed = submit(consumer);
  consumer.abort();
  await Promise.all([shared, borrowed]);
  assert.equal(calls.length, 2, 'ownerless work remains shared across cancelled borrowers');
  assert.equal(calls[1], undefined);
});

test('admission residency runs on the admission pass and never joins another pass key', async () => {
  const calls = [];
  const gates = [];
  const tracker = createGpuResidencyAdmissionTracker((subject, options) => {
    calls.push({ subject, options });
    const gate = deferred();
    gates.push(gate);
    return gate.promise;
  });
  const subject = { name: 'adventure-required-root' };
  const owner = () => true;
  owner.ownerKey = 7;
  const passA = { key: 'pass-shadows-off' };
  const passB = { key: 'pass-shadows-on' };

  const first = preparePipelineSubjectResidency(tracker, subject, { isActive: owner }, true, passA);
  await Promise.resolve();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.gpuPass, passA, 'the residency notes uploads on the admission pass');

  const sameKey = preparePipelineSubjectResidency(tracker, subject, { isActive: owner }, true,
    { key: passA.key });
  await Promise.resolve();
  assert.equal(calls.length, 1, 'a residency on the same pass key is joined');

  const otherKey = preparePipelineSubjectResidency(tracker, subject, { isActive: owner }, true, passB);
  await Promise.resolve();
  assert.equal(calls.length, 2, 'a residency noted under another pass key is never joined');
  assert.equal(calls[1].options.gpuPass, passB);

  // Ownerless resource work records no pass and cannot prove an exact admission's rows.
  const loose = { name: 'late-opening-root' };
  tracker.prepare(loose, { ownerKey: null });
  assert.equal(tracker.pendingFor(loose, 7, passA.key), null);
  assert.ok(tracker.pendingFor(loose, 7), 'pass-agnostic callers keep joining ownerless work');

  for (const gate of gates) gate.resolve({ skipped: false });
  await Promise.all([first, sameKey, otherKey]);
});

test('a caller without a pass keeps the old join and forwards no pass', async () => {
  const calls = [];
  const tracker = createGpuResidencyAdmissionTracker((subject, options) => {
    calls.push(options);
    return Promise.resolve({ skipped: false });
  });
  const subject = { name: 'ambient' };
  await preparePipelineSubjectResidency(tracker, subject, {}, false);
  assert.equal(calls.length, 1);
  assert.equal('gpuPass' in calls[0], false);
});
