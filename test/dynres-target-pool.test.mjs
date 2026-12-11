// Dyn-res target pool (PERF backlog #89): bloom/post RTs pre-allocate at max size;
// content-scale changes must cause ZERO render-target reallocations.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';


import {
  getPostRenderTargetTelemetry,
  resetPostRenderTargetTotals,
} from '../src/render/postTelemetry.js';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const RENDERER_SRC = readFileSync(join(ROOT, 'src/render/renderer.js'), 'utf8');
const BLOOM_SRC = readFileSync(join(ROOT, 'src/render/post/spaceRenderGraph.js'), 'utf8');

function rendererHarness() {
  const events = [];
  const binds = [];
  let activeTarget = null;
  let viewport = { x: 0, y: 0, w: 0, h: 0 };
  let scissor = { x: 0, y: 0, w: 0, h: 0 };
  let scissorTest = false;
  const renderer = {
    capabilities: { isWebGL2: false, maxSamples: 0 },
    autoClear: true,
    domElement: { width: 640, height: 360 },
    setRenderTarget(target) {
      activeTarget = target;
      events.push(`target:${target ? `${target.width}x${target.height}` : 'screen'}`);
      // Snapshot the target's own viewport/scissor the way three.js setRenderTarget copies
      // them on bind — target-scoped sub-rects are the dyn-res contract now.
      binds.push({
        size: target ? `${target.width}x${target.height}` : 'screen',
        viewport: target && target.viewport
          ? { x: target.viewport.x, y: target.viewport.y, w: target.viewport.z, h: target.viewport.w }
          : null,
        scissor: target && target.scissor
          ? { x: target.scissor.x, y: target.scissor.y, w: target.scissor.z, h: target.scissor.w }
          : null,
        scissorTest: target ? target.scissorTest === true : null,
      });
    },
    getRenderTarget() { return activeTarget; },
    setViewport(x, y, w, h) {
      if (x && typeof x === 'object') {
        viewport = { x: x.x, y: x.y, w: x.z ?? x.width, h: x.w ?? x.height };
      } else {
        viewport = { x, y, w, h };
      }
      events.push(`viewport:${viewport.w}x${viewport.h}`);
    },
    getViewport(out) {
      if (out) {
        out.x = viewport.x; out.y = viewport.y; out.z = viewport.w; out.w = viewport.h;
        return out;
      }
      return { x: viewport.x, y: viewport.y, z: viewport.w, w: viewport.h };
    },
    setScissor(x, y, w, h) {
      if (x && typeof x === 'object') {
        scissor = { x: x.x, y: x.y, w: x.z ?? x.width, h: x.w ?? x.height };
      } else {
        scissor = { x, y, w, h };
      }
      events.push(`scissor:${scissor.w}x${scissor.h}`);
    },
    getScissor(out) {
      if (out) {
        out.x = scissor.x; out.y = scissor.y; out.z = scissor.w; out.w = scissor.h;
        return out;
      }
      return { x: scissor.x, y: scissor.y, z: scissor.w, w: scissor.h };
    },
    setScissorTest(v) { scissorTest = !!v; events.push(`scissorTest:${scissorTest}`); },
    getScissorTest() { return scissorTest; },
    clear() { events.push(`clear:${activeTarget ? `${activeTarget.width}x${activeTarget.height}` : 'screen'}`); },
    render(scene) {
      if (renderer.autoClear) renderer.clear();
      events.push(`render:${scene && scene.kind || 'quad'}`);
    },
  };
  return { renderer, events, binds };
}

test('static: no runtime resolution governor; bloom exposes setContentScale for the fixed software floor', () => {
  assert.doesNotMatch(RENDERER_SRC, /createAdaptiveResolution|createGpuBudgetResolution|createSmoothDrsGovernor/,
    'owner rule 2026-11-29: nothing rescales the picture from frame time during play');
  assert.match(BLOOM_SRC, /function setContentScale\s*\(/, 'bloom must expose setContentScale');
  assert.match(BLOOM_SRC, /uUvScale/, 'downsample/composite must remap UV for content sub-rects');
  assert.match(
    RENDERER_SRC,
    /setContentScale\s*\(\s*\([^)]*worldContentScale[^)]*\)\s*\*\s*dyn\s*\)/,
    '_applySize must forward the Render resolution scale times dynResScale to bloom.setContentScale',
  );
  assert.doesNotMatch(
    RENDERER_SRC,
    /setPixelRatio\([\s\S]{0,80}base \* scale \* dyn/,
    'drawing buffer must stay at max pool size (no dyn multiply)',
  );
});





test('package script check:dynres-target-pool exists', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(
    pkg.scripts['check:dynres-target-pool'],
    'node --test test/dynres-target-pool.test.mjs',
  );
});
