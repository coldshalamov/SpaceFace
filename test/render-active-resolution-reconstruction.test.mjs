import assert from 'node:assert/strict';
import test from 'node:test';
import { render as renderSystem } from '../src/render/renderer.js';
import { readWorldRasterSize } from '../src/render/worldRaster.js';
import { Vector2 } from 'three';

test('flight sizing feeds dynamic resolution to the graph at the ordinary video setting', () => {
  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1 };
  let width = 1280, height = 720, ratio = 1;
  const renderer = {
    getPixelRatio: () => ratio,
    getSize(out) { return out.set(width, height); },
    setDrawingBufferSize(w, h, r) { width = w; height = h; ratio = r; },
    getDrawingBufferSize(out) { return out.set(width * ratio, height * ratio); },
  };
  // a0a443f9a6 ("Zoom, resize, rotation and restore always show a complete frame
  // [FND:PLAY-FRAME]") changed the sizing contract: renderer passes options as the
  // third setSize argument (mirroring spaceRenderGraph.setSize), not setOptions first.
  const graph = { setOptions(value) { this.options = value; }, setSize(w, h, options) { if (options) this.setOptions(options); this.size = [w, h]; this.sceneTarget = { width: w * this.options.renderScale, height: h * this.options.renderScale }; } };
  const owner = Object.assign(Object.create(renderSystem), {
    renderer, _renderGraph: graph, _drawBufferAspectClass: 'land',
    state: { settings: { video: { renderGraph: false, qualityMode: 'auto', renderScale: 1, pixelRatioCap: 2 } },
      render: { dynResScale: 0.75, worldContentScale: 1, gpu: { tier: 'discrete' } } },
  });
  try {
    owner._applySize();
    assert.equal(graph.options.renderScale, 0.75);
    assert.deepEqual(graph.size, [1280, 720]);
    assert.deepEqual(readWorldRasterSize(renderer, new Vector2()).toArray(), [960, 540]);
  } finally { globalThis.window = previousWindow; }
});
