import { stageLoadSession } from '../src/render/loadSession.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { HalfFloatType } from 'three';
import { captureSmoothWorldFrame, observeSmoothPicture } from '../scripts/lib/smoothPictureWitness.mjs';

function makeWitness() {
  let now = 0;
  const calls = [];
  const plates = new Map();
  const camera = {
    matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 4, 7, -2, 1] },
    quaternion: { x: 0, y: 1, z: 0, w: 0 }, fov: 50, zoom: 1,
  };
  const render = stageLoadSession({ worldSubmittedFrames: 0, 'paint.firstPlayableFrameAt': 70, admissionRunGeneration: 9,
    combatActors: { epoch: 12, coverageTick: 90, timeOrigin: 10_000, monotonicMs: 99 } });
  const frame = { committedPicture: { admissionGeneration: 9, epoch: 11, sequence: 4,
    coverageTick: 80, timeOrigin: 9_000, monotonicMs: 1_081 } };
  const owner = { cam: { obj: camera }, _frameMembrane: { origin: { x: -40, z: 30 } } };
  const prior = renderer => calls.push(renderer.worldSubmittedFrames);
  const page = {
    SF: { state: { render, mode: 'flight', run: { phase: 'active', wave: 12 } },
      registry: new Map([['render', owner]]), loop: { getPresentationFrame: () => frame } },
    __sm: { seg: 0 },
    __SF_WORLD_DRAW_WITNESS__: prior,
    document: { visibilityState: 'visible', getElementById: id => plates.get(id) },
    performance: { timeOrigin: 10_000, now: () => now },
  };
  return {
    page, frame, render, camera, calls, prior, plates, owner,
    observe(arg) { return observeSmoothPicture(arg, page); },
    submit(id, stamp) { render.worldSubmittedFrames = id; now = stamp; page.__SF_WORLD_DRAW_WITNESS__(render); },
  };
}

test('matches the selected old picture, accepted frame and drawn camera across the native clock epoch', () => {
  const f = makeWitness();
  assert.deepEqual(f.observe({ capacity: 6, wave: 12 }), { status: 'armed' });
  f.submit(1, 80); // Before the measured segment is armed.
  f.page.__sm.seg = 1;
  f.submit(2, 99); // In the segment but before the exact authority tape window.
  f.submit(3, 100);
  f.camera.matrixWorld.elements[12] = 10;
  f.camera.fov = 55;
  f.submit(4, 125); // Same selected old packet, now older and drawn with a moved camera.
  f.submit(4, 126); // Duplicate frame IDs cannot inflate the measurement.
  f.plates.set('sf-world-hold', {});
  f.submit(5, 130);
  f.plates.clear();
  f.submit(6, 136);

  const result = f.observe({ mode: 'finish', bounds: { start: 100, end: 135 } });
  assert.equal(result.status, 'captured');
  assert.equal(result.covered, 1);
  assert.equal(result.cameraSamples, 2);
  assert.deepEqual(result.pictureAgeMs, { count: 2, p50: 19, p95: 44, p99: 44, max: 44 });
  assert.deepEqual(result.rows, [
    [3, 100, 0, 11, 4, 80, 19, -36, 7, 28, 0, 1, 0, 0, 50, 1],
    [4, 125, 0, 11, 4, 80, 44, -30, 7, 28, 0, 1, 0, 0, 55, 1],
    [5, 130, 1, 11, 4, 80, 49, -30, 7, 28, 0, 1, 0, 0, 55, 1],
  ]);
  assert.deepEqual(f.calls, [1, 2, 3, 4, 4, 5, 6]);
  assert.equal(f.page.__SF_WORLD_DRAW_WITNESS__, f.prior);
});

test('missing selection and capacity loss are visible without replacing the display hook', () => {
  const f = makeWitness();
  f.observe({ capacity: 2, wave: 12 });
  f.page.__sm.seg = 1;
  f.submit(1, 100);
  f.frame.committedPicture = { ...f.frame.committedPicture, admissionGeneration: 8 };
  f.submit(2, 110);
  f.submit(3, 115);
  const result = f.observe({ mode: 'finish', bounds: { start: 90, end: 120 } });
  assert.equal(result.status, 'partial');
  assert.equal(result.overflow, true);
  assert.equal(result.cameraSamples, 2);
  assert.equal(result.pictureAgeMs.count, 1);
  assert.deepEqual(result.rows[1].slice(3, 7), [null, null, null, null]);
  assert.equal(f.page.__SF_WORLD_DRAW_WITNESS__, f.prior);
});

test('finishing without an exact tape window or cancelling releases only the owned hook', () => {
  const f = makeWitness();
  f.observe({ capacity: 5, wave: 12 });
  assert.deepEqual(f.observe({ mode: 'finish' }), { status: 'unavailable', reason: 'exact-tape-window-missing' });
  assert.equal(f.page.__SF_WORLD_DRAW_WITNESS__, f.prior);
  f.observe({ capacity: 5, wave: 12 });
  const replacement = () => {};
  f.page.__SF_WORLD_DRAW_WITNESS__ = replacement;
  assert.deepEqual(f.observe({ mode: 'cancel' }), { status: 'cancelled' });
  assert.equal(f.page.__SF_WORLD_DRAW_WITNESS__, replacement);
});

test('one submitted canvas is sampled with its actual scene target and chains the footage owner', async () => {
  const f = makeWitness();
  const canvas = { toDataURL: () => 'data:image/png;base64,picture' };
  const target = { isWebGLRenderTarget: true, depthTexture: {}, width: 1280, height: 720,
    texture: { type: HalfFloatType } };
  f.owner.bloom = { contextLossResources: () => [target] };
  f.owner.renderer = { readRenderTargetPixels(actual, x, y, width, height, pixels) {
    assert.equal(actual, target);
    assert.deepEqual([x, y, width, height], [632, 352, 16, 16]);
    pixels.fill(0);
    pixels[0] = 0x3c00; // 1.0 in the half-float scene color buffer.
  } };
  f.page.setTimeout = setTimeout;
  f.page.clearTimeout = clearTimeout;
  f.page.SF.state.tick = 702;
  f.render.worldSubmittedFrames = 240;
  const previous = value => f.calls.push(value);
  f.render.flightFootagePresentHook = previous;
  const result = captureSmoothWorldFrame(HalfFloatType, f.page);
  f.render.flightFootagePresentHook(canvas);
  assert.deepEqual(await result, { frame: 240, tick: 702, png: canvas.toDataURL(),
    sceneTextureType: HalfFloatType, sceneRgbNonzero: 1, sceneRgbPeakHalf: 0x3c00 });
  assert.equal(f.render.flightFootagePresentHook, previous);
  assert.deepEqual(f.calls, [canvas]);
});
