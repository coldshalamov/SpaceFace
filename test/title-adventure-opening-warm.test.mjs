// ADVENTURE-TITLE-WARM-1: while the player reads the title, the Adventure door's lane links the
// opening sector's ship, station and gate programs, so the post-click drain finds them linked.
// A fake renderer records the material keys compileAsync is asked for; its program cache is the
// set of keys already linked (a stand-in for three's parameter-keyed program cache).
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createTitleDwellRunner } from '../src/core/titleDwellRunner.js';
import { registerTitleWarmLanes } from '../src/render/titlePipelineWarm.js';
import * as precompile from '../src/render/precompile.js';
import * as compileModule from '../src/render/compilePipelinesSafely.js';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { installVisualOverrides } from '../src/render/visualOverrides.js';

// Hull textures draw on canvases; a no-op 2D context is enough for the probes to build in node.
const noop2d = () => {
  const target = function () {};
  const handler = {
    get: (_t, prop) => (prop === 'measureText' ? () => ({ width: 8 })
      : prop === 'getImageData' ? (_x, _y, w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h })
        : prop === Symbol.toPrimitive ? () => 0 : new Proxy(target, handler)),
    set: () => true,
    apply: () => new Proxy(target, handler),
  };
  return new Proxy(target, handler);
};
if (!globalThis.document) {
  globalThis.document = {
    createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => noop2d(), addEventListener() {}, toDataURL: () => '' }),
  };
}

const { adventureOpeningWarmSpecs, adventureOpeningWarmKeepAlive, makeProbeEntity } = precompile;

const materialKey = (m) => [m.type, m.name || '', m.transparent ? 't' : 'o', m.side, m.map ? 'map' : '',
  m.userData?.spacefaceProgramFamily || ''].join('|');
const materialsOf = (root) => {
  const out = [];
  root.traverse((o) => { for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) out.push(m); });
  return out;
};

function fakeGpu() {
  const linked = new Set();
  const log = []; // { key, fresh }
  const renderer = {
    extensions: { get: (name) => (name === 'KHR_parallel_shader_compile' ? {} : null) },
    info: { programs: [] },
    properties: { get: () => ({}) },
    compileAsync: async (subject) => {
      for (const m of materialsOf(subject)) {
        const key = materialKey(m);
        log.push({ key, fresh: !linked.has(key) });
        linked.add(key);
      }
    },
  };
  return { renderer, linked, log, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(50, 1, 0.1, 10000) };
}

// The global warm is its own (slow, already tested) job: the ordering tests stand a short one in for it.
const quickGlobal = {
  ...precompile,
  precompileGlobalPipelines: async (_r, _s, _c, options) => {
    for (let i = 0; i < 5; i++) await options.yieldToMain();
    return { programs: 0 };
  },
};

function rig({ hasSave = false, fakeGlobal = false } = {}) {
  let clock = 0;
  const frames = [];
  const runner = createTitleDwellRunner({ now: () => clock, requestFrame: (fn) => frames.push(fn), isHidden: () => false });
  const gpu = fakeGpu();
  const marks = [];
  registerTitleWarmLanes({
    runner, now: () => clock, isLive: () => true, gpu,
    loadModules: async () => [fakeGlobal ? quickGlobal : precompile, compileModule],
    bootMark: (name, detail) => marks.push(detail ? `${name}:${detail}` : name),
    hasSave: () => hasSave,
  });
  // Drive ticks until `until()` holds or the runner idles.
  let ticks = 0;
  const drive = async (until, maxFrames = 6000) => {
    for (let i = 0; i < maxFrames && !until(); i++) {
      clock += 16;
      const fn = frames.shift();
      if (fn) { fn(); ticks++; }
      for (let k = 0; k < 4; k++) await new Promise((resolve) => setImmediate(resolve));
      if (!fn && !until()) await new Promise((resolve) => setTimeout(resolve, 5));
    }
    return until();
  };
  return { runner, gpu, marks, drive, ticks: () => ticks };
}

const done = (marks, name) => marks.some((m) => m.startsWith(`${name}-done`));

test('the opening sector warm set is the new-game sector: ships, stations and a gate', () => {
  const specs = adventureOpeningWarmSpecs();
  assert.ok(specs.filter((s) => !s.kind).length >= 5, 'the sector hulls');
  assert.ok(specs.some((s) => s.kind === 'station'), 'a station probe');
  assert.ok(specs.some((s) => s.kind === 'gate'), 'a gate probe');
});

test('Adventure door intent: every opening-sector probe is linked before the click, the drain compiles nothing new', async (t) => {
  const r = rig();
  r.runner.start();
  r.runner.focusDoor('adventure', { source: 'focus' });
  assert.ok(await r.drive(() => done(r.marks, 'title-adventure-warm')), `adventure warm finished (${r.marks.join(', ')})`);
  assert.ok(!done(r.marks, 'title-pipeline-warm'), 'the global job parks while the Adventure door is pointed at');

  t.diagnostic(`adventure warm: ${r.gpu.log.length} material units, ${r.gpu.linked.size} distinct programs, ${r.ticks()} dwell ticks`);
  const keep = adventureOpeningWarmKeepAlive(r.gpu.renderer);
  assert.ok(keep, 'the linked probes are kept alive');
  const specs = adventureOpeningWarmSpecs();
  assert.equal(keep.children.length, specs.length, 'every ship, station and gate probe was staged and kept');
  const warmKeys = new Set();
  for (const mesh of keep.children) for (const m of materialsOf(mesh)) warmKeys.add(materialKey(m));
  assert.ok(warmKeys.size > 0);
  for (const key of warmKeys) assert.ok(r.gpu.linked.has(key), `linked before the click: ${key}`);

  // The click: the dwell stops. Then the opening drain compiles the live scene's own materials
  // (fresh objects, same programs): none of them may be a first link.
  r.runner.abortAndHandOver();
  const vf = installVisualOverrides(createVisualFactory(), { releaseMode: true });
  const before = r.gpu.log.length;
  specs.forEach((spec, i) => {
    const live = vf.build(makeProbeEntity(spec, 1000 + i));
    assert.ok(live, `live build for ${spec.key}`);
    return r.gpu.renderer.compileAsync(live);
  });
  await new Promise((resolve) => setImmediate(resolve));
  const drain = r.gpu.log.slice(before);
  assert.ok(drain.length > 0);
  assert.deepEqual(drain.filter((e) => e.fresh).map((e) => e.key), [], 'the drain links nothing the title warm had not');
});

test('Swarm door intent: the Adventure lane never runs ahead of the global one', async () => {
  const r = rig({ fakeGlobal: true });
  r.runner.start();
  r.runner.focusDoor('swarm', { source: 'focus' });
  assert.ok(await r.drive(() => done(r.marks, 'title-pipeline-warm')), 'global warm finished');
  await r.drive(() => false, 200);
  assert.ok(!r.marks.includes('title-adventure-warm-start'), 'Swarm focus never starts the Adventure lane');
  assert.equal(adventureOpeningWarmKeepAlive(r.gpu.renderer), null);
});

test('a new profile with no door focused warms the global set first, then the Adventure opening', async () => {
  const r = rig({ hasSave: false, fakeGlobal: true });
  r.runner.start();
  assert.ok(await r.drive(() => done(r.marks, 'title-adventure-warm')), r.marks.join(', '));
  assert.ok(r.marks.indexOf('title-pipeline-warm-start') >= 0);
  const globalDoneAt = r.marks.findIndex((m) => m.startsWith('title-pipeline-warm-done'));
  const adventureStartAt = r.marks.indexOf('title-adventure-warm-start');
  assert.ok(globalDoneAt >= 0 && globalDoneAt < adventureStartAt, 'global first');
});

test('a returning profile with a save does not warm the Adventure opening unless its door is pointed at', async () => {
  const r = rig({ hasSave: true, fakeGlobal: true });
  r.runner.start();
  assert.ok(await r.drive(() => done(r.marks, 'title-pipeline-warm')));
  await r.drive(() => false, 100);
  assert.ok(!r.marks.includes('title-adventure-warm-start'));
  r.runner.focusDoor('adventure', { source: 'focus' });
  assert.ok(await r.drive(() => done(r.marks, 'title-adventure-warm')), 'pointing at the door warms it');
});
