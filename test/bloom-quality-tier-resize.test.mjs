import assert from 'node:assert/strict';
import test from 'node:test';

import { getPostRenderTargetTelemetry } from '../src/render/postTelemetry.js';

function harness() {
  let target = null;
  const draws = [];
  return {
    draws,
    renderer: {
      capabilities: { isWebGL2: false, maxSamples: 0 },
      autoClear: true,
      getRenderTarget: () => target,
      setRenderTarget(value) { target = value; },
      setViewport() {}, getViewport(out) { return out.set(0, 0, 844, 390); },
      setScissor() {}, getScissor(out) { return out.set(0, 0, 844, 390); },
      setScissorTest() {}, getScissorTest() { return false; },
      clear() {},
      render() { draws.push(target); },
    },
  };
}

function targets(bloom) {
  return bloom.contextLossResources().filter((resource) => resource.isWebGLRenderTarget);
}

function assertLevels(bloom, expected) {
  const d = bloom.diagnostics();
  assert.equal(d.levels, expected);
  assert.equal(d.bloomPasses, expected);
}




