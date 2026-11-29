import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NPU_FILTER_MODES,
  resolveNpuFlairMode,
  makeSharpenWeights,
  makeBlurWeights,
  makeColorMatrixWeights,
  makeGlowMatrix,
} from '../src/render/npu/filterGraphSpec.js';

test('NPU filter graph weights have convolution tensor shapes', () => {
  assert.equal(makeSharpenWeights(3, 0.4).length, 3 * 3 * 3 * 3);
  assert.equal(makeBlurWeights(3).length, 3 * 3 * 3 * 3);
  assert.equal(makeColorMatrixWeights(NPU_FILTER_MODES.clean.grade).length, 9);
  assert.equal(makeGlowMatrix(NPU_FILTER_MODES.nocturne).length, 9);
});

test('sharpen weights preserve channel-center energy', () => {
  const weights = makeSharpenWeights(3, 0.5);
  for (let channel = 0; channel < 3; channel++) {
    const center = (((channel * 3 + channel) * 3 + 1) * 3) + 1;
    assert.equal(weights[center], 3);
  }
});

test('unknown flair modes fall back to the default experimental grade', () => {
  assert.equal(resolveNpuFlairMode('missing').id, 'nocturne');
  assert.equal(resolveNpuFlairMode('ember').id, 'ember');
});
