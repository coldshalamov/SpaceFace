import test from 'node:test';
import assert from 'node:assert/strict';

import { render } from '../src/render/renderer.js';
import { worldPixelRatio } from '../src/core/videoSettingsDefaults.js';

test('the selected short edge preserves viewport aspect and never upscales a smaller display', () => {
  for (const [width, height, dpr, resolution, expectedWidth, expectedHeight] of [
    [1920, 1080, 1, undefined, 1280, 720],
    [1536, 864, 1.25, 720, 1280, 720],
    [1280, 720, 1, 720, 1280, 720],
    [720, 1280, 2, 720, 720, 1280],
    [1024, 576, 1, 720, 1024, 576],
    [2560, 1440, 2, 1080, 1920, 1080],
    [1536, 864, 1.25, 'native', 1920, 1080],
  ]) {
    const ratio = worldPixelRatio(width, height, dpr, resolution);
    assert.deepEqual([Math.floor(width * ratio), Math.floor(height * ratio)], [expectedWidth, expectedHeight]);
  }
});

test('ordinary software and hardware draws use the same raster and skip repeated buffer writes', () => {
  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 1536, innerHeight: 864, devicePixelRatio: 1.25 };
  const writes = [];
  const sceneSizes = [];
  const canvas = { width: 300, height: 150, style: {} };
  let logicalWidth = 300, logicalHeight = 150, ratio = 1, scale = 1;
  const owner = Object.assign(Object.create(render), {
    state: {
      settings: { video: { qualityMode: 'auto', renderScale: 0.5, pixelRatioCap: 0.5, dynamicResolution: true } },
      render: { gpu: { tier: 'software', software: true } },
    },
    renderer: {
      domElement: canvas,
      getSize: (out) => out.set(logicalWidth, logicalHeight),
      getPixelRatio: () => ratio,
      getDrawingBufferSize: (out) => out.set(canvas.width, canvas.height),
      setDrawingBufferSize: (width, height, pixelRatio) => {
        logicalWidth = width;
        logicalHeight = height;
        ratio = pixelRatio;
        canvas.width = Math.floor(width * ratio);
        canvas.height = Math.floor(height * ratio);
        writes.push([canvas.width, canvas.height]);
      },
    },
    bloom: {
      setContentScale: (value) => { scale = value; },
      setSize: (width, height) => sceneSizes.push([width * scale, height * scale]),
    },
  });
  try {
    owner._applySize();
    assert.deepEqual(canvas.style, { width: '1536px', height: '864px' });
    assert.deepEqual(writes, [[1280, 720]]);
    assert.deepEqual(sceneSizes.at(-1), [1280, 720]);

    owner.state.render.lastPresentDtMs = 100;
    owner.state.render.gpu = { tier: 'integrated', software: false };
    owner._applySize();
    assert.deepEqual(writes, [[1280, 720]]);
    assert.deepEqual(sceneSizes.at(-1), [1280, 720]);

    owner.state.settings.video.resolution = 'native';
    owner._applySize();
    assert.deepEqual(writes, [[1280, 720], [1920, 1080]]);
    assert.deepEqual(sceneSizes.at(-1), [1920, 1080]);
  } finally {
    globalThis.window = previousWindow;
  }
});
