import assert from 'node:assert/strict';
import test from 'node:test';
import { smoothProbeNative720Mismatch, smoothProbeRaster, smoothProbeRasterMatches } from '../scripts/lib/smoothProbeRaster.mjs';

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

test('the native 720p reference requires the actual Bloom raster and Intel D3D11 context', () => {
  const gpu = { tier: 'integrated', software: false,
    renderer: 'ANGLE (Intel, Intel(R) Graphics (0x00007D45) Direct3D11 vs_5_0 ps_5_0, D3D11)' };
  const config = {
    ...measure(720, [1280, 720]), gpu,
    drawingBuffer: [1280, 720], worldRaster: { path: 'bloom', width: 1280, height: 720 },
  };
  assert.equal(smoothProbeNative720Mismatch(config), null);

  const cases = [
    [{ drawingBuffer: null }, /drawing buffer/],
    [{ drawingBuffer: [1920, 1080] }, /drawing buffer/],
    [{ worldRaster: null }, /active Bloom world raster/],
    [{ worldRaster: { ...config.worldRaster, width: 960, height: 540 } }, /active Bloom world raster/],
    [{ worldRaster: { ...config.worldRaster, path: 'straight' } }, /active Bloom world raster/],
    [{ gpu: { ...gpu, software: true } }, /native Intel 0x7D45 D3D11/],
    [{ gpu: { ...gpu, renderer: gpu.renderer.replace(/(?:Direct3D11|D3D11)/g, 'Vulkan') } }, /native Intel 0x7D45 D3D11/],
    [{ gpu: { ...gpu, renderer: gpu.renderer.replace('0x00007D45', '0x000046A6') } }, /native Intel 0x7D45 D3D11/],
  ];
  for (const [overrides, expected] of cases) {
    const observed = { ...config, ...overrides };
    assert.equal(smoothProbeRasterMatches(observed, smoothProbeRaster(720)), true,
      'the old CSS and canvas evidence looks valid for this mismatch');
    assert.match(smoothProbeNative720Mismatch(observed), expected);
  }
});
