import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { planForPreset, POST_CHAIN_BY_PRESET } from '../src/render/post/postChainPlan.js';
import { createNocturneAtmosphere } from '../src/render/nocturne/atmosphere.js';

// fh2-perf-bloom-size-table: bloom/atmosphere targets size from one per-preset table so the
// native-resolution flip does not grow the passes 2.25x. Driven through the same live route the

function bloomHarness() {
  let target = null;
  const draws = [];
  return {
    draws,
    renderer: {
      capabilities: { isWebGL2: false, maxSamples: 0 },
      autoClear: true,
      getContext: () => ({ getExtension: () => null }),
      getRenderTarget: () => target,
      setRenderTarget(value) { target = value; },
      setViewport() {}, getViewport(out) { return out.set(0, 0, 1920, 1080); },
      setScissor() {}, getScissor(out) { return out.set(0, 0, 1920, 1080); },
      setScissorTest() {}, getScissorTest() { return false; },
      clear() {},
      render() { draws.push(target); },
    },
  };
}

function pyramidSizes(bloom) {
  return bloom.contextLossResources()
    .filter((resource) => resource.isWebGLRenderTarget)
    .slice(1) // rtScene first; the rest is the bloom pyramid (no distortion attached here)
    .map((rt) => [rt.width, rt.height]);
}

test('post chain table: every preset but High starts bloom at 1/4, High unchanged, unknown is Balanced', () => {
  for (const id of ['low', 'medium', 'igpu60', 'phone', 'integrated']) {
    const plan = planForPreset(id);
    assert.equal(plan.bloomFirstLevelDivisor, 4, id);
    assert.equal(plan.distortionDivisor, 4, id);
    assert.equal(plan.atmosphereScaleCap, 0.5, id);
    assert.equal(plan.sceneSamples, 0, id);
    assert.ok(Object.isFrozen(plan), id);
  }
  const high = planForPreset('high');
  assert.equal(high.bloomFirstLevelDivisor, 2);
  assert.equal(high.distortionDivisor, 2);
  assert.equal(high.atmosphereScaleCap, null);
  assert.equal(high.sceneSamples, null);
  assert.equal(planForPreset('no-such-preset'), POST_CHAIN_BY_PRESET.medium);
  assert.equal(planForPreset(undefined), POST_CHAIN_BY_PRESET.medium);
});





test('atmosphere scale cap binds below the quality scale and never raises it', () => {
  let target = null;
  const viewport = new THREE.Vector4(0, 0, 1920, 1080);
  const renderer = {
    capabilities: { isWebGL2: true },
    autoClear: true,
    getContext: () => ({ getExtension: () => ({}) }),
    getRenderTarget: () => target,
    setRenderTarget(value) { target = value; },
    getViewport: (v) => v.copy(viewport),
    setViewport(a, b, c, d) { if (a?.isVector4) viewport.copy(a); else viewport.set(a, b, c, d); },
    getScissor: (v) => v.copy(viewport),
    setScissor() {},
    getScissorTest: () => false,
    setScissorTest() {},
    getClearAlpha: () => 1,
    getClearColor: (v) => v.setRGB(0, 0, 0),
    setClearColor() {},
    initRenderTarget() {}, compile() {}, render() {},
  };
  const pass = createNocturneAtmosphere(renderer, 1920, 1080, { quality: 'high' });
  try {
    assert.equal(pass.getDiagnostics().scale, 0.5);
    pass.setScaleCap(0.5); // the non-High plan row: High quality policy stays 1/2, cap is a no-op here
    assert.equal(pass.getDiagnostics().width, 960);
    pass.setScaleCap(0.25);
    const capped = pass.getDiagnostics();
    assert.equal(capped.scale, 0.25);
    assert.equal(capped.width, 480);
    assert.equal(capped.height, 270);
    pass.setScaleCap(null); // High plan row: quality policy alone decides again
    assert.equal(pass.getDiagnostics().width, 960);
  } finally { pass.dispose(); }
});
