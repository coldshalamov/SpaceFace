// ADVENTURE-TITLE-WARM-1: while the player reads the title, the Adventure door's lane links the
// opening sector's ship, station and gate programs, so the post-click drain finds them linked.
// A fake renderer records the material keys compileAsync is asked for; its program cache is the
// set of keys already linked (a stand-in for three's parameter-keyed program cache).
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createTitleDwellRunner } from '../src/core/titleDwellRunner.js';
import { render } from '../src/render/renderer.js';
import { registerTitleWarmLanes } from '../src/render/titlePipelineWarm.js';
import * as precompile from '../src/render/precompile.js';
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

// A fake renderer that keys programs the way three does on the fields that matter here: the material
// key plus outputColorSpace, toneMapping and the shadow-map state, with the render target deciding
// the first two (the screen is sRGB + neutral tone mapping; the bloom scene target is linear, none).
function fakeGpu() {
  const linked = new Set();
  const scene = new THREE.Scene();
  const log = []; // { key, fresh, variant }
  const stagingSizes = [];
  let target = null;
  const renderer = {
    extensions: { get: (name) => (name === 'KHR_parallel_shader_compile' ? {} : null) },
    info: { programs: [] },
    properties: { get: () => ({}) },
    outputColorSpace: 'srgb',
    toneMapping: 7,
    shadowMap: { enabled: false },
    setRenderTarget(t) { target = t || null; },
    getRenderTarget: () => target,
    compileAsync: async (subject) => {
      const staging = scene.getObjectByName('SF_Precompile_Staging');
      if (staging) stagingSizes.push(staging.children.length);
      const variant = [target ? 'linear' : renderer.outputColorSpace, target ? 0 : renderer.toneMapping,
        renderer.shadowMap.enabled ? 'shadow' : 'noshadow'].join('/');
      for (const m of materialsOf(subject)) {
        const key = `${materialKey(m)}#${variant}`;
        log.push({ key, fresh: !linked.has(key), variant });
        linked.add(key);
      }
    },
  };
  const keyLight = new THREE.DirectionalLight(0xffffff, 1);
  scene.add(keyLight);
  const sceneTarget = { isWebGLRenderTarget: true, name: 'rtScene' };
  // Match the game: state.render exposes handles, only the render system owns the graph compile.
  const handles = { renderer, scene, camera: new THREE.PerspectiveCamera(50, 1, 0.1, 10000) };
  const owner = Object.assign(Object.create(render), { renderer, state: { render: handles }, _renderGraph: { sceneTarget } });
  return { renderer, linked, log, scene, owner, handles, camera: handles.camera, stagingSizes };
}

function rig({ hasSave = false, fakeGlobal = false, gate = null } = {}) {
  const live = { on: true };
  const loads = { started: 0, gate };
  let clock = 0;
  const frames = [];
  const runner = createTitleDwellRunner({ now: () => clock, requestFrame: (fn) => frames.push(fn), isHidden: () => false });
  const gpu = fakeGpu();
  const marks = [];
  const lanes = registerTitleWarmLanes({
    runner, now: () => clock, isLive: () => live.on, gpu: gpu.handles,
    registry: new Map([[render.name, gpu.owner]]),
    loadPrecompile: async () => { loads.started++; if (loads.gate) await loads.gate; return fakeGlobal ? quickGlobal(gpu) : precompile; },
    bootMark: (name, detail) => marks.push(detail ? `${name}:${detail}` : name),
  });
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
  return { runner, gpu, marks, drive, lanes, hasSave, live, loads, ticks: () => ticks };
}

// The global warm is its own (slow, already tested) job: the ordering tests stand a short one in for
// it. It still links one unit through the host's preparePipelines, like the real one's units.
const GLOBAL_PROBE_NAME = 'SF_Test_Global_Probe';
const globalProbe = () => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  m.material.name = GLOBAL_PROBE_NAME;
  return m;
};
const quickGlobal = (gpu) => ({
  ...precompile,
  precompileGlobalPipelines: async (_r, _s, _c, options) => {
    const group = new THREE.Group();
    group.add(globalProbe());
    gpu.scene.add(group);
    try {
      for (let i = 0; i < 5; i++) await options.yieldToMain();
      await options.preparePipelines(group);
      await precompile.prepareDirectionalShadowPipelineVariant(_r, _s, group, options.preparePipelines);
    } finally { group.removeFromParent(); }
    return { programs: 0 };
  },
});

const done = (marks, name) => marks.some((m) => m.startsWith(`${name}-done`));

// The opening drain: the live scene's own materials (fresh objects, same programs) through the same
// post-route compile, current light state first, then the directional-shadow variant (as the drain does).
async function drain(r, builders) {
  const before = r.gpu.log.length;
  for (const build of builders) {
    const live = build();
    r.gpu.scene.add(live);
    await r.gpu.owner._compilePostRoute('renderGraph', live, r.gpu.camera, r.gpu.scene);
    await precompile.prepareDirectionalShadowPipelineVariant(r.gpu.renderer, r.gpu.scene, live,
      (subject) => r.gpu.owner._compilePostRoute('renderGraph', subject, r.gpu.camera, r.gpu.scene));
    live.removeFromParent();
  }
  return r.gpu.log.slice(before);
}

test('the opening sector warm set is the new-game sector: ships, stations and a gate', () => {
  const specs = adventureOpeningWarmSpecs();
  assert.ok(specs.filter((s) => !s.kind).length >= 5, 'the sector hulls');
  assert.ok(specs.some((s) => s.kind === 'station'), 'a station probe');
  assert.ok(specs.some((s) => s.kind === 'gate'), 'a gate probe');
});

const adventureBuilders = () => {
  const vf = installVisualOverrides(createVisualFactory(), { releaseMode: true });
  return adventureOpeningWarmSpecs().map((spec, i) => () => vf.build(makeProbeEntity(spec, 2000 + i)));
};

test('Adventure door intent: the drain after the title dwell links zero new programs, every probe kept until then', async (t) => {
  const r = rig();
  r.runner.start();
  r.runner.focusDoor('adventure', { source: 'focus' });
  assert.ok(await r.drive(() => done(r.marks, 'title-adventure-warm')), `adventure warm finished (${r.marks.join(', ')})`);
  t.diagnostic(`adventure warm: ${r.gpu.log.length} material compiles, ${r.gpu.linked.size} distinct programs, ${r.ticks()} dwell ticks`);
  assert.ok(!done(r.marks, 'title-pipeline-warm'), 'the global job had not started: Adventure door starts first');
  const variants = new Set(r.gpu.log.map((e) => e.variant));
  assert.ok([...variants].every((v) => v === 'linear/0/noshadow'), `warm links the bloom-target variant only, and never turns shadows on: ${[...variants]}`);

  const keep = adventureOpeningWarmKeepAlive(r.gpu.renderer);
  assert.ok(keep, 'the linked probes are kept alive');
  assert.equal(keep.children.length, adventureOpeningWarmSpecs().length, 'every ship, station and gate probe is kept');

  r.runner.abortAndHandOver(); // the click
  const drained = await drain(r, adventureBuilders());
  assert.ok(drained.length > 0);
  // The shadow variant is the drain's own, under the veil; every default-settings (no shadow) program is linked.
  assert.deepEqual(drained.filter((e) => e.fresh && e.variant.endsWith('/noshadow')).map((e) => e.key), [],
    'the drain links no non-shadow program the title warm had not');
  assert.ok(Math.max(...r.gpu.stagingSizes) <= 1, `staging holds only the probe in flight: ${Math.max(...r.gpu.stagingSizes)}`);

  // Flight began: the opening plan is linked, the kept probes go.
  assert.equal(precompile.releaseAdventureOpeningWarm(r.gpu.renderer), true);
  assert.equal(adventureOpeningWarmKeepAlive(r.gpu.renderer), null, 'keep-alive released after the drain');
});

test('a Swarm opening plan: the global lane links through the same variant, so its drain links nothing new', async () => {
  const r = rig({ fakeGlobal: true });
  r.runner.start();
  assert.ok(await r.drive(() => done(r.marks, 'title-pipeline-warm')));
  r.runner.abortAndHandOver();
  const drained = await drain(r, [globalProbe]);
  assert.ok(drained.length > 0);
  assert.deepEqual(drained.filter((e) => e.fresh).map((e) => e.key), []);
});

test('the two lanes never interleave: the started job ends before the other starts', async () => {
  const r = rig({ fakeGlobal: true });
  r.runner.start();
  // Point at the Adventure door while the global job is parked mid-run.
  await r.drive(() => r.marks.includes('title-pipeline-warm-start'), 50);
  r.runner.focusDoor('adventure', { source: 'focus' });
  assert.ok(await r.drive(() => done(r.marks, 'title-adventure-warm')), r.marks.join(', '));
  const gDone = r.marks.findIndex((m) => m.startsWith('title-pipeline-warm-done'));
  const aStart = r.marks.indexOf('title-adventure-warm-start');
  assert.ok(gDone >= 0 && gDone < aStart, `global ended before Adventure started: ${r.marks.join(', ')}`);
});

test('Swarm door intent: the Adventure job does not start', async () => {
  const r = rig({ fakeGlobal: true });
  r.runner.start();
  r.runner.focusDoor('swarm', { source: 'focus' });
  assert.ok(await r.drive(() => done(r.marks, 'title-pipeline-warm')));
  await r.drive(() => false, 100);
  assert.ok(!r.marks.includes('title-adventure-warm-start'));
  assert.equal(adventureOpeningWarmKeepAlive(r.gpu.renderer), null);
});

test('a profile with saves still gets the Adventure warm, after the global one', async () => {
  const r = rig({ hasSave: true, fakeGlobal: true });
  r.runner.start();
  assert.ok(await r.drive(() => done(r.marks, 'title-adventure-warm')), r.marks.join(', '));
  const gDone = r.marks.findIndex((m) => m.startsWith('title-pipeline-warm-done'));
  assert.ok(gDone >= 0 && gDone < r.marks.indexOf('title-adventure-warm-start'));
});

test('a hover on the Adventure door promotes it even when the runner is idle', async () => {
  const r = rig({ fakeGlobal: true });
  r.runner.start();
  assert.ok(await r.drive(() => done(r.marks, 'title-adventure-warm')));
  assert.equal(r.runner.focusedDoor(), null);
  r.runner.focusDoor('swarm', { source: 'hover' });
  await r.drive(() => r.runner.focusedDoor() === 'swarm', 40);
  assert.equal(r.runner.focusedDoor(), 'swarm', 'hover applied after the debounce with no other work queued');
});

test('an abort leaves no partial probe in the keep-alive group', async () => {
  const r = rig();
  r.runner.start();
  r.runner.focusDoor('adventure', { source: 'focus' });
  await r.drive(() => r.gpu.log.length > 60, 2000);
  r.runner.abortAndHandOver();
  await r.drive(() => false, 40);
  const keep = adventureOpeningWarmKeepAlive(r.gpu.renderer);
  const kept = keep ? keep.children.length : 0;
  assert.ok(kept < adventureOpeningWarmSpecs().length, 'aborted before the end');
  // A kept probe is a finished one: every material it holds was linked under the warm variant.
  for (const mesh of keep ? keep.children : []) {
    for (const m of materialsOf(mesh)) assert.ok(r.gpu.linked.has(`${materialKey(m)}#linear/0/noshadow`));
  }
});

test('a job that returned early is offered again, not marked done', async () => {
  let release;
  const r = rig({ gate: new Promise((resolve) => { release = resolve; }) });
  r.runner.start();
  r.runner.focusDoor('adventure', { source: 'focus' });
  assert.ok(await r.drive(() => r.loads.started > 0, 200), 'the Adventure job started');
  r.live.on = false; // the title stopped being live while the job loaded its modules
  release();
  await r.drive(() => false, 20);
  assert.ok(!r.marks.includes('title-adventure-warm-start'), 'it returned early');
  r.live.on = true;
  r.loads.gate = null;
  r.runner.reset(); r.runner.start();
  r.runner.focusDoor('adventure', { source: 'focus' });
  assert.ok(await r.drive(() => done(r.marks, 'title-adventure-warm')), `offered again: ${r.marks.join(', ')}`);
});

// F1 (warm-dedupe fix round): a WebGL context restore keeps the same renderer/scene/camera and
// resource generation but bumps contextRestoreSeq — completed lanes must re-offer, or the next
// launch pays the full compile behind the veil on a scope that no longer holds linked programs.
test('a context restore during a parked compile cannot mark the replacement device warm', async () => {
  const r = rig({ fakeGlobal: true });
  const starts = () => r.marks.filter((mark) => mark === 'title-pipeline-warm-start').length;
  r.runner.start();
  assert.ok(await r.drive(() => starts() === 1));
  assert.equal(done(r.marks, 'title-pipeline-warm'), false);
  r.gpu.owner.state.contextRestoreSeq = 1;
  assert.ok(await r.drive(() => done(r.marks, 'title-pipeline-warm')));
  r.runner.reset(); r.lanes.reoffer(); r.runner.start();
  assert.ok(await r.drive(() => starts() === 2, 100), 'the restored device gets its own compile');
});

test('a context restore re-offers completed lanes', async () => {
  // fakeGlobal: the real global lane runs long enough to hold the single active slot across
  // the reoffer under test; the quick stand-in settles inside the idle drive.
  const r = rig({ fakeGlobal: true });
  r.runner.start();
  r.runner.focusDoor('adventure', { source: 'focus' });
  assert.ok(await r.drive(() => done(r.marks, 'title-adventure-warm')));
  const starts = () => r.marks.filter((m) => m === 'title-adventure-warm-start').length;
  const firstStarts = starts();
  // Menu re-entry with an unchanged device scope: the completed lane stays done.
  r.runner.reset(); r.lanes.reoffer(); r.runner.start();
  await r.drive(() => false, 60);
  assert.equal(starts(), firstStarts, 'same-scope reoffer does not rerun the completed lane');
  // Context restore: only contextRestoreSeq moves.
  r.gpu.owner.state.contextRestoreSeq = 1;
  r.runner.reset(); r.lanes.reoffer(); r.runner.start();
  assert.ok(await r.drive(() => starts() > firstStarts, 600),
    'context restore re-offered the completed adventure lane');
});
