import assert from 'node:assert/strict';
import test from 'node:test';
import { smoothProbeRaster, smoothProbeRasterMatches } from '../scripts/lib/smoothProbeRaster.mjs';

const measure = (resolution, canvas, pixelRatio = 1.25, renderScaleOverride = null) => ({
  video: { resolution }, canvas, pixelRatio, renderScaleOverride,
});

test('the default probe uses a physical 1280×720 raster and keeps explicit larger choices', () => {
  const defaultTarget = smoothProbeRaster(undefined);
  assert.deepEqual(defaultTarget, { resolution: 720, w: 1024, h: 576, dpr: 1.25 });
  assert.equal(smoothProbeRasterMatches(measure(720, [1280, 720]), defaultTarget), true);

  for (const selected of [1080, 'native']) {
    const target = smoothProbeRaster(selected);
    assert.deepEqual(target, { resolution: selected, w: 1536, h: 864, dpr: 1.25 });
    assert.equal(smoothProbeRasterMatches(measure(selected, [1920, 1080]), target), true);
  }
});

test('the probe refuses a different selected, scaled or stretched raster', () => {
  const target = smoothProbeRaster(720);
  assert.equal(smoothProbeRasterMatches(measure('native', [1280, 720]), target), false);
  assert.equal(smoothProbeRasterMatches(measure(720, [1280, 721]), target), false);
  assert.equal(smoothProbeRasterMatches(measure(720, [1280, 720], 1), target), false);
  const experiment = measure(720, [960, 540], 0.9375, 0.75);
  assert.equal(smoothProbeRasterMatches(experiment, target), false);
  assert.equal(smoothProbeRasterMatches(experiment, target, 0.75), true);
  assert.equal(smoothProbeRasterMatches(experiment, target, 0.5), false);
});
