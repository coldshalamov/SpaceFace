import { stageLoadSession } from '../src/core/loadSession.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { render, disposeRendererOwnedResources } from '../src/render/renderer.js';

// The hulk warm's first-use steps now ride the shared after-present queue
// (yieldAfterPresent in pacedSlice.js) instead of scheduling directly on
// animation/idle/timer callbacks: one timer wake drives the queue, and the
// warm's AbortSignal cancels its queued task when the hold releases.
test('retired opening warm cancels its pending present callback', async (t) => {
  let nextId = 0, uses = 0;
  const pending = new Map();
  const schedule = (fn) => {
    const id = ++nextId;
    pending.set(id, { kind: 'timer', fn });
    return id;
  };
  for (const key of ['setTimeout', 'clearTimeout']) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => descriptor ? Object.defineProperty(globalThis, key, descriptor) : delete globalThis[key]);
  }
  globalThis.setTimeout = schedule;
  globalThis.clearTimeout = (id) => pending.delete(id);
  const programs = new Map([['hulk', { cacheKey: 'hulk', getUniforms() { uses++; } }]]);
  const owner = {
    state: { mode: 'loading', world: {}, contextRestoreSeq: 1,
      render: stageLoadSession({ admissionRunGeneration: 1, 'paint.firstPlayableFrameAt': null }) },
    scene: new THREE.Scene(), cam: { obj: new THREE.PerspectiveCamera() },
    renderer: { properties: { get: () => ({ programs }) } },
    _selectPostRoute: () => 'test', _compilePostRoute: () => Promise.resolve(),
  };
  render._warmOpeningHulkProgramKeys.call(owner);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(pending.size, 1);
  const callback = [...pending.values()][0];
  assert.equal(callback.kind, 'timer');
  disposeRendererOwnedResources(owner);
  assert.equal(pending.size, 0, 'teardown removes scheduled work immediately');
  callback.fn(); // A wake already dispatched at teardown still cannot re-arm work.
  assert.equal(pending.size, 0);
  assert.equal(uses, 0);
  assert.equal(owner._openingHulkKeyWarmResource, null);
});
