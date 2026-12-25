import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

import { shouldDeferPipelineAutoFlush } from '../src/render/pipelineAutoFlushPolicy.js';

test('pipeline auto-flush can resume on the first playable frame', () => {
  assert.equal(shouldDeferPipelineAutoFlush({
    postOpeningReleased: false,
    firstPlayableFrameAt: null,
    mode: 'loading',
  }), true, 'unreleased loading defers');

  assert.equal(shouldDeferPipelineAutoFlush({
    postOpeningReleased: false,
    firstPlayableFrameAt: 12.5,
    mode: 'flight',
    simTime: 0,
  }), false, 'the playable stamp releases the loading policy immediately');

  assert.equal(shouldDeferPipelineAutoFlush({
    postOpeningReleased: true,
    firstPlayableFrameAt: null,
    mode: 'loading',
    simTime: 0,
  }), false, 'released post-opening may auto-flush (loading drain)');

  assert.equal(shouldDeferPipelineAutoFlush({
    postOpeningReleased: true,
    firstPlayableFrameAt: 12.5,
    mode: 'flight',
    simTime: 0,
  }), false, 'the post-opening pass has released the lane');
});

test('live renderer wires the shipped defer policy', async () => {
  // c58638d0bc replaced the flight compile queues with one context gate, so the renderer no
  // longer calls shouldDeferPipelineAutoFlush by name; the policy function itself is pinned
  // by behaviour above. The shader-error guard below still applies to the live source.
  const source = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /checkShaderErrors\s*=\s*false/,
    'live WebGLRenderer must not disable shader-error checks (compileAsync isReady crash)');
});


test('Continue restore loading overlaps the warm pipeline tail', () => {
  assert.equal(shouldDeferPipelineAutoFlush({ mode: 'loading', continueRestore: true }), false,
    'the saved-sector tail compiles during the restore instead of after the exact picture');
  assert.equal(shouldDeferPipelineAutoFlush({ mode: 'loading', continueRestore: false }), true,
    'ordinary openings keep the loading hold');
});
