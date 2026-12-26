import test from 'node:test';
import assert from 'node:assert/strict';

import { render } from '../src/render/renderer.js';
import { worldRasterPlan } from '../src/core/videoSettingsDefaults.js';
import { casSupportsScaling } from '../src/render/cas.js';
import { publishWorldRaster, readWorldRasterSize } from '../src/render/worldRaster.js';

test('the drawing buffer is the display and the world raster is the chosen short edge, never above the buffer or below half', () => {
  for (const [width, height, dpr, resolution, buffer, content] of [
    [1920, 1080, 1, undefined, [1920, 1080], [1280, 720]],
    [1536, 864, 1.25, 720, [1920, 1080], [1280, 720]],
    [1536, 864, 1.25, 900, [1920, 1080], [1600, 900]],
    [1366, 768, 1, 900, [1366, 768], [1366, 768]],
    [1280, 720, 1, 720, [1280, 720], [1280, 720]],
    [720, 1280, 2, 720, [1440, 2560], [720, 1280]],
    [1024, 576, 1, 720, [1024, 576], [1024, 576]],
    [1920, 1080, 1, 1080, [1920, 1080], [1920, 1080]],
    [1536, 864, 1.25, 'native', [1920, 1080], [1920, 1080]],
    // 720p into a 4K buffer would be 9x the input area: the raster rises to half the display.
    [3840, 2160, 1, 720, [3840, 2160], [1920, 1080]],
  ]) {
    const plan = worldRasterPlan(width, height, dpr, 2, resolution);
    assert.deepEqual([plan.bufferWidth, plan.bufferHeight], buffer, `buffer ${width}x${height}@${dpr}`);
    assert.deepEqual([plan.contentWidth, plan.contentHeight], content, `raster ${width}x${height}@${dpr} ${resolution}`);
    assert.ok(casSupportsScaling(plan.contentWidth, plan.contentHeight, plan.bufferWidth, plan.bufferHeight),
      'CAS can always reconstruct the raster to the buffer');
  }
});

test('the world raster is published per renderer and falls back to the drawing buffer', () => {
  const renderer = { getDrawingBufferSize: (out) => out.set(1920, 1080) };
  const out = { x: 0, y: 0, set(x, y) { this.x = x; this.y = y; return this; } };
  assert.deepEqual([readWorldRasterSize(renderer, out).x, out.y], [1920, 1080]);
  publishWorldRaster(renderer, 1280, 720);
  assert.deepEqual([readWorldRasterSize(renderer, out).x, out.y], [1280, 720]);
});

test('ordinary software and hardware draws use the same raster and skip repeated buffer writes', () => {
  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 1536, innerHeight: 864, devicePixelRatio: 1.25 };
  const writes = [];
  const sceneSizes = [];
  const canvas = { width: 300, height: 150, style: {} };
  let logicalWidth = 300, logicalHeight = 150, ratio = 1;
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
    _renderGraph: {
      setSize(width, height, { renderScale }) {
        this.sceneTarget = { width: Math.round(width * renderScale), height: Math.round(height * renderScale) };
        sceneSizes.push([this.sceneTarget.width, this.sceneTarget.height]);
      },
    },
  });
  try {
    owner._applySize();
    assert.deepEqual(owner.state.render.viewport, { width: 1536, height: 864 });
    assert.deepEqual(writes, [[1920, 1080]]);
    assert.deepEqual(sceneSizes.at(-1).map(Math.round), [1280, 720]);

    owner.state.render.lastPresentDtMs = 100;
    owner.state.render.gpu = { tier: 'integrated', software: false };
    owner._applySize();
    assert.deepEqual(writes, [[1920, 1080]], 'integrated GPUs keep the same buffer');
    assert.deepEqual(sceneSizes.at(-1).map(Math.round), [1280, 720]);

    owner.state.settings.video.resolution = 900;
    owner._applySize();
    assert.deepEqual(sceneSizes.at(-1), [1600, 900]);
    assert.deepEqual(owner.state.render.viewport, { width: 1536, height: 864 });

    owner.state.settings.video.resolution = 'native';
    owner._applySize();
    assert.deepEqual(writes, [[1920, 1080]], 'changing Render resolution never rewrites the drawing buffer');
    assert.deepEqual(sceneSizes.at(-1).map(Math.round), [1920, 1080]);
  } finally {
    globalThis.window = previousWindow;
  }
});
