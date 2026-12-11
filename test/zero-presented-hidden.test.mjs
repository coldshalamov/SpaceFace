import test from 'node:test';
import assert from 'node:assert/strict';
import { applyBoundMeshVisibility, applyEntityMeshVisibility, shouldSubmitEntityMesh } from '../src/render/entityMeshVisibility.js';
import { ensureFrameTruth } from '../src/core/frameTruth.js';

test('a shown body stays submitted through pending work and missing poses; deliberate culls stay legal', () => {
  const state = { render: { drawMisses: { hiddenAgain: 0 } } };
  const recorder = ensureFrameTruth(state);
  const mesh = { visible: true };
  const frame = (options, deliberate = false) => {
    applyEntityMeshVisibility(mesh, shouldSubmitEntityMesh(options), state.render.drawMisses, deliberate);
    recorder.ingestFrame({ frameDtMs: 16.7 });
  };
  frame({ onLiveGlass: true });
  frame({ onLiveGlass: true, snapshotMissing: true, alreadyDrawn: true, residencyHeld: true, pipelinesPending: true,
    authoredPending: true, geometryPending: true });
  assert.equal(shouldSubmitEntityMesh({ onLiveGlass: true, snapshotMissing: true, alreadyDrawn: false }), false,
    'a new identity waits for its own pose');
  const replacement = { visible: false };
  applyBoundMeshVisibility(replacement, mesh.visible, true);
  assert.equal(replacement.visible, true, 'a replacement inherits the visible body');
  frame({ onLiveGlass: false }, true);
  frame({ onLiveGlass: true });
  frame({ hidden: true, onLiveGlass: true }, true);
  const trace = recorder.exportJSON({ download: false });
  assert.deepEqual(trace.columns.hiddenAgain, [0, 0, 0, 0, 0]);
});

test('the frame trace records an unexpected visible-to-hidden transition', () => {
  const state = { render: { drawMisses: { hiddenAgain: 0 } } };
  const recorder = ensureFrameTruth(state);
  const mesh = { visible: true };
  applyEntityMeshVisibility(mesh, false, state.render.drawMisses);
  recorder.ingestFrame({ frameDtMs: 16.7 });
  assert.deepEqual(recorder.exportJSON({ download: false }).columns.hiddenAgain, [1]);
});

