import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';



function targetName(target) {
  return target ? `${target.width}x${target.height}` : 'screen';
}

function rendererHarness(options = {}) {
  const events = [];
  let activeTarget = null;
  let renderCount = 0;
  const renderer = {
    capabilities: { isWebGL2: false, maxSamples: 0 },
    autoClear: true,
    setRenderTarget(target) {
      activeTarget = target;
      events.push(`target:${targetName(target)}`);
    },
    getRenderTarget() { return activeTarget; },
    setViewport() {},
    getViewport(out) { if (out) { out.x = 0; out.y = 0; out.z = 0; out.w = 0; return out; } return { x: 0, y: 0, z: 0, w: 0 }; },
    setScissor() {},
    getScissor(out) { if (out) { out.x = 0; out.y = 0; out.z = 0; out.w = 0; return out; } return { x: 0, y: 0, z: 0, w: 0 }; },
    setScissorTest() {},
    getScissorTest() { return false; },
    clear() { events.push(`clear:${targetName(activeTarget)}`); },
    render(scene) {
      if (renderer.autoClear) renderer.clear();
      renderCount += 1;
      events.push(`render:${scene && scene.kind || 'quad'}:${targetName(activeTarget)}`);
      if (renderCount === options.throwOnRenderCall) throw new Error('injected bloom draw failure');
    },
  };
  return { renderer, events, get renderCount() { return renderCount; } };
}

function instrumentationHarness(events) {
  const origin = { frameId: 47 };
  let activeGpuLabel = null;
  const tier1 = {
    isEnabled: () => true,
    countRenderPassPixels(bytes, label) { events.push(`pixels:${label}:${bytes}`); },
  };
  const perf = {
    renderWorkEnabled: true,
    tier1,
    recordRenderWork(label, durationMs) {
      assert(Number.isFinite(durationMs) && durationMs >= 0);
      events.push(`cpu:${label}`);
    },
  };
  const gpu = {
    enabled: true,
    begin(label, candidateOrigin) {
      assert.equal(activeGpuLabel, null, 'bloom pass timers remain sequential');
      assert.strictEqual(candidateOrigin, origin);
      activeGpuLabel = label;
      events.push(`gpu:begin:${label}`);
      return true;
    },
    end() {
      events.push(`gpu:end:${activeGpuLabel}`);
      activeGpuLabel = null;
    },
  };
  return {
    hooks: {
      getPerf: () => perf,
      getGpuTimers: () => gpu,
      getGpuOrigin: () => origin,
    },
    get activeGpuLabel() { return activeGpuLabel; },
  };
}

function timingEvents(events) {
  return events.filter((event) => event.startsWith('gpu:') || event.startsWith('cpu:'));
}

const TIMED_FRAME_EVENTS = [
  'gpu:begin:bloomScene', 'gpu:end:bloomScene', 'cpu:bloomScene',
  'gpu:begin:bloomDownsample', 'gpu:end:bloomDownsample', 'cpu:bloomDownsample',
  'gpu:begin:bloomComposite', 'gpu:end:bloomComposite', 'cpu:bloomComposite',
];








