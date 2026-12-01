// VISUAL-DEFECTS-1: a wreck's ore-barge cream is fresh-yard paint. On the large torn faces the
// sector key clipped it to a flat near-white slab and the panel albedo's seams vanished. The
// wreck template weathers that one paint colour down (once) so the cream reads as paint, while
// the live ore-barge traffic that shares the atlas keeps its authored colour.
import assert from 'node:assert/strict';
import test from 'node:test';

import { weatherWreckPaintMaterial } from '../src/render/visualFactory.js';

function paint(name = 'Forge_ore_barge_paint', roughness = 0.46) {
  return {
    name,
    roughness,
    userData: {},
    color: {
      r: 0.52, g: 0.47, b: 0.36,
      multiplyScalar(k) { this.r *= k; this.g *= k; this.b *= k; return this; },
    },
  };
}

test('a wreck ore-barge paint weathers down once, keeping its panel albedo readable', () => {
  const material = paint();
  assert.equal(weatherWreckPaintMaterial(material), true);
  assert.ok(Math.abs(material.color.r - 0.52 * 0.68) < 1e-9);
  assert.ok(Math.abs(material.color.g - 0.47 * 0.68) < 1e-9);
  assert.ok(Math.abs(material.color.b - 0.36 * 0.68) < 1e-9);
  assert.ok(material.roughness >= 0.78, 'old paint is rougher than the fresh yard coat');
  assert.equal(material.userData.spacefaceWreckPaint, true);
  // A second patch pass (re-admission, shared template) must not darken it again.
  const afterFirst = { r: material.color.r, g: material.color.g, b: material.color.b };
  assert.equal(weatherWreckPaintMaterial(material), false);
  assert.deepEqual({ r: material.color.r, g: material.color.g, b: material.color.b }, afterFirst);
});

test('only the wreck paint is touched: other materials keep their authored colour', () => {
  for (const name of ['Forge_ore_barge_paint2', 'Forge_ore_barge_dark', 'Forge_bastion_wk_torn']) {
    const material = paint(name);
    const before = { r: material.color.r, g: material.color.g, b: material.color.b };
    assert.equal(weatherWreckPaintMaterial(material), false);
    assert.deepEqual({ r: material.color.r, g: material.color.g, b: material.color.b }, before);
  }
  assert.equal(weatherWreckPaintMaterial(null), false);
});
