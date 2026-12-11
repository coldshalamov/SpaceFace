// Brightness and hardware presets apply at once: the post-options cache key includes the
// brightness-adjusted exposure, and a pixelRatioCap change (Balanced -> iGPU 60) resizes
// the drawing buffer through the same onResize path the settings listener drives.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { applyQualityPreset } from '../src/core/videoSettingsDefaults.js';
import { render } from '../src/render/renderer.js';

test('moving Brightness to 150% pushes exposure 1.5 through the post-options sync at once', () => {
  const pushes = [];
  const owner = Object.assign(Object.create(render), {
    state: {
      mode: 'flight',
      settings: { video: { qualityPreset: 'medium', brightness: 1 } },
      render: { gpu: { tier: 'discrete' } },
    },
    // The live post route: _syncPostOptions pushes the brightness-adjusted exposure to the
    // render graph (and mirrors it onto renderer.toneMappingExposure for the fallback path).
    _renderGraph: { setOptions: (opts) => pushes.push(opts) },
    renderer: {},
    _sectorPost: null,
  });

  owner._syncPostOptions();
  assert.equal(pushes.length, 1, 'first sync pushes post options');
  assert.ok(Math.abs(pushes[0].exposure - 1) < 1e-9, 'neutral brightness keeps authored exposure 1');
  assert.ok(Math.abs(owner.renderer.toneMappingExposure - 1) < 1e-9);

  owner.state.settings.video.brightness = 1.5;
  owner._syncPostOptions();
  assert.equal(pushes.length, 2, 'a brightness-only change must miss the post-options cache');
  assert.ok(Math.abs(pushes[1].exposure - 1.5) < 1e-9, '150% brightness reaches the post chain at once');
  assert.ok(Math.abs(owner.renderer.toneMappingExposure - 1.5) < 1e-9);

  owner._syncPostOptions();
  assert.equal(pushes.length, 2, 'unchanged settings still hit the cache');
});

test('a pixelRatioCap preset change resizes the drawing buffer via onResize, and the listener routes to it', (t) => {
  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 1280, innerHeight: 720, devicePixelRatio: 2 };
  t.after(() => { globalThis.window = previousWindow; });

  // The live producer: picking iGPU 60 from Balanced moves pixelRatioCap 2 -> 1.
  const settings = { video: { qualityPreset: 'medium', resolution: 'native' } };
  applyQualityPreset(settings, 'medium');
  assert.equal(settings.video.pixelRatioCap, 2, 'Balanced caps the ratio at 2');

  const writes = [];
  const canvas = { width: 300, height: 150, style: {} };
  let logicalWidth = 300, logicalHeight = 150, ratio = 1;
  const owner = Object.assign(Object.create(render), {
    state: { settings, render: { gpu: { tier: 'discrete' } } },
    renderer: {
      domElement: canvas,
      getSize: (out) => out.set(logicalWidth, logicalHeight),
      getPixelRatio: () => ratio,
      getDrawingBufferSize: (out) => out.set(canvas.width, canvas.height),
      setDrawingBufferSize: (width, height, pixelRatio) => {
        logicalWidth = width;
        logicalHeight = height;
        ratio = pixelRatio;
        canvas.width = Math.floor(width * pixelRatio);
        canvas.height = Math.floor(height * pixelRatio);
        writes.push([width, height, pixelRatio]);
      },
    },
    bloom: { setContentScale() {}, setSize() {} },
    cam: { onResize() {} },
    _authoredPreparationEpoch: 0,
  });

  owner.onResize();
  assert.deepEqual(writes, [[1280, 720, 2]], 'Balanced on a 2x display draws at 2x');

  const applied = applyQualityPreset(settings, 'igpu60');
  assert.ok(applied.changed.includes('pixelRatioCap'), 'the preset move carries a pixelRatioCap change');
  assert.equal(settings.video.pixelRatioCap, 1, 'iGPU 60 caps the ratio at 1');

  owner.onResize();
  // displayPixelRatio floors any cap below 1.5 at 1.5, so iGPU 60 draws at 1.5x, not the old 2x.
  assert.deepEqual(writes.at(-1), [1280, 720, 1.5], 'the cap change resizes the drawing buffer at once, no relaunch');
  assert.equal(`${canvas.width}x${canvas.height}`, '1920x1080');

  // The settings:changed listener (registered in render.init) must route pixelRatioCap to onResize;
  // init needs a live WebGL context, so pin the live route in source and drive its target above.
  const source = fs.readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const at = source.indexOf("p.key === 'pixelRatioCap'");
  assert.ok(at > -1, 'the video-settings listener handles pixelRatioCap');
  assert.match(source.slice(at, at + 160), /this\.onResize\(\)/, 'the listener resizes on a pixelRatioCap change');
});
