import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';

import {
  collectOpeningEffectSubjects,
  openingEffectWarmAllowed,
  openingEffectWarmPassState,
  OPENING_EFFECT_PLUME_DRIVE_RE,
} from '../src/render/openingEffectWarm.js';
import { render } from '../src/render/renderer.js';
import { bindResidencyDevice } from '../src/render/contextResourceLifecycle.js';
import { createResidencyPlanTable } from '../src/render/residency/planTable.js';
import { deferred } from './helpers/deferred.mjs';

function flushMicrotasks(times = 12) {
  let chain = Promise.resolve();
  for (let i = 0; i < times; i++) chain = chain.then(() => {});
  return chain;
}

function installFakeTimers() {
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  const realNow = performance.now.bind(performance);
  const jobs = new Map();
  let nextId = 0;
  let now = 0;
  globalThis.setTimeout = (callback, delay = 0) => {
    const id = ++nextId;
    jobs.set(id, { callback, delay: Number(delay) || 0 });
    return id;
  };
  globalThis.clearTimeout = (id) => { jobs.delete(id); };
  performance.now = () => now;
  return {
    runNext(delay) {
      const entry = [...jobs.entries()].find(([, job]) => delay === undefined || job.delay === delay);
      if (!entry) return false;
      jobs.delete(entry[0]);
      now += entry[1].delay;
      entry[1].callback();
      return true;
    },
    pending(delay) {
      return [...jobs.values()].filter((job) => delay === undefined || job.delay === delay).length;
    },
    restore() {
      globalThis.setTimeout = realSetTimeout;
      globalThis.clearTimeout = realClearTimeout;
      performance.now = realNow;
    },
  };
}

function makeWarmOwner(state, touchSubjectExactTarget) {
  const owner = Object.create(render);
  owner.state = state;
  owner.renderer = { extensions: { get: () => null } };
  owner.scene = new THREE.Scene();
  state.render.warmupOpeningEffectSubset = () => ({ plasma: true, plumes: 1, ribbon: true });
  state.render.touchSubjectExactTarget = touchSubjectExactTarget;
  return owner;
}

function warmState() {
  const state = {
    mode: 'loading',
    playerId: 'player',
    entities: { get: () => ({ id: 'player' }) },
    world: {},
    contextRestoreSeq: 0,
    render: { gpu: { software: true, tier: 'software' }, admissionRunGeneration: 1 },
  };
  return state;
}

const mesh = (name, materialName) => {
  const m = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  m.name = name;
  m.material.name = materialName || '';
  return m;
};

test('one subject per measured effect family; families that do not link post-lift on master stay out', () => {
  const scene = new THREE.Scene();
  const plasma = new THREE.Group(); plasma.name = 'sf-liquid-plasma-root';
  plasma.add(mesh('strand', ''));
  plasma.add(mesh('inner', 'plume:family_industrial_main_plume:core'));
  scene.add(plasma);
  scene.add(mesh('a', 'plume:family_industrial_main_plume:core'));
  scene.add(mesh('b', 'plume:family_industrial_main_plume:core'));
  scene.add(mesh('c', 'plume:family_vector_main_plume:core'));
  scene.add(mesh('c2', 'plume:family_industrial_main_plume:distortion'));
  scene.add(mesh('d', 'SF_ActionPrimitiveMatter'));
  scene.add(mesh('e', 'Forge_ore_barge_paint'));
  scene.add(mesh('f', 'SF_FilteredForceParticleTransport'));
  scene.add(mesh('SF_RibbonTrail', ''));
  const jets = new THREE.Group(); jets.name = 'sf-overflow-jets'; jets.add(mesh('jet', ''));
  scene.add(jets);
  const seen = new Set();
  const keys = collectOpeningEffectSubjects(scene, seen).map((row) => row.key).sort();
  assert.deepEqual(keys, [
    'material:SF_ActionPrimitiveMatter',
    'material:SF_FilteredForceParticleTransport',
    'material:plume:family_industrial_main_plume:core',
    'root:SF_RibbonTrail',
    'root:sf-liquid-plasma-root',
    'root:sf-overflow-jets',
  ]);
  scene.add(mesh('g', 'SF_StructuralPlateMaterial'));
  assert.deepEqual(collectOpeningEffectSubjects(scene, seen).map((row) => row.key),
    ['material:SF_StructuralPlateMaterial']);
  assert.ok(OPENING_EFFECT_PLUME_DRIVE_RE.test('plume:family_industrial_main_plume:core'));
  assert.ok(!OPENING_EFFECT_PLUME_DRIVE_RE.test('plume:hitch_kestrel_main_plume:core'));
});

test('the effect warm runs under loading only and builds the narrow subset, not the full live-flight warmup', async () => {
  assert.match(render._beginCrucibleBoundedRosterWarm.toString(), /if \(profile === 'opening'\) this\._touchOpeningEffectFamilyUnderShell\(\);/);
  const body = render._touchOpeningEffectFamilyUnderShell.toString();
  assert.match(body, /if \(!loading\(\) \|\| Date\.now\(\) - startedAt > 90000\) return stop\('shell-released'\);/);
  assert.match(body, /warmupOpeningEffectSubset\(\{ plumeMaterialRe: OPENING_EFFECT_PLUME_DRIVE_RE \}\)/);
  assert.doesNotMatch(body, /warmupLiveFlightEffects\(/);
  assert.doesNotMatch(body, /boot-overlay/);
  assert.match(body, /releaseOpeningEffectSubset\(\)/);
});

test('the subset warm drives no RCS, retro jets or per-NPC ribbons and never disposes the exemplar program', async () => {
  const vfx = await readFile(new URL('../src/render/vfx.js', import.meta.url), 'utf8');
  const a = vfx.indexOf('  warmupOpeningEffectSubsetForLoading(options = {}) {');
  const b = vfx.indexOf('  restLiveFlightEffectsAfterCook() {', a);
  assert.ok(a > 0 && b > a);
  const body = vfx.slice(a, b);
  assert.doesNotMatch(body, /rcs|retroVolume|_ribbonTrails/i);
  const release = body.slice(body.indexOf('  releaseOpeningEffectSubset() {'));
  assert.doesNotMatch(release, /dispose\(/);
});

test('late first-link exemplars: stand-in + marker share the live materials; phase blink keeps both programs alive', async () => {
  const { createOpeningStandInWarmSubject } = await import('../src/render/visualOverrides.js');
  const { createPhaseBlinkWarmSubject } = await import('../src/render/phaseBlinkPresentation.js');
  const standIn = createOpeningStandInWarmSubject();
  assert.equal(standIn.name, 'SF_OpeningStandInWarm');
  // Since 50ac564081 ("instanced stand-ins/props/debris") the subject also warms the
  // one-row instanced stand-in form a waiting ship really draws, beside mesh + marker.
  assert.equal(standIn.children.length, 3);
  assert.equal(standIn.children[1].isInstancedMesh, true, 'the instanced stand-in form is warmed');
  assert.equal(standIn.children[2].name, 'AuthoredResolvingMarker_OpeningWarm');
  for (const mesh of standIn.children) assert.ok(mesh.material.isMeshStandardMaterial);
  assert.equal(standIn.children[0].material.userData.authoredResolvingMarker, true);
  // The stand-in material is the cached shared one: a second exemplar reuses it.
  assert.equal(createOpeningStandInWarmSubject().children[0].material, standIn.children[0].material);
  const blink = createPhaseBlinkWarmSubject();
  assert.equal(blink.children.length, 2);
  assert.notEqual(blink.children[0].material.fragmentShader, blink.children[1].material.fragmentShader);
  assert.ok(blink.children[0].material.uniforms.uZip);
  const blinkAgain = createPhaseBlinkWarmSubject();
  assert.equal(blinkAgain.children[0].material, blink.children[0].material);
  assert.equal(blinkAgain.children[1].material, blink.children[1].material);
  blink.userData.disposeOpeningWarm();
  blinkAgain.userData.disposeOpeningWarm();
  const renderer = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  assert.match(renderer, /\['exemplar:standIn', createOpeningStandInWarmSubject\]/);
  assert.doesNotMatch(renderer, /this\.bloom\.prepareResources\(\(\) => Promise\.resolve\(\)\)/);
});

test('warm touches start with the subset instead of waiting for the burst to drain (fx4-fx6 load)', async () => {
  const mod = await import('../src/render/openingEffectWarm.js');
  assert.equal(mod.OPENING_OVERFLOW_TOUCH_MIN_DELAY_MS, undefined);
  assert.ok(mod.OPENING_EFFECT_MATERIAL_RE.test('SF_ExplosionRupture_material-transport'));
  const renderer = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  assert.doesNotMatch(renderer, /overflowBurstDrained/);
  assert.match(renderer, /if \(firstTouchCharged\) touchSpentMs \+= spent;/);
});

test('warm touches run under a total budget with a per-touch timeout, and the live cause-mark layer is a root', async () => {
  const mod = await import('../src/render/openingEffectWarm.js');
  assert.ok(mod.OPENING_EFFECT_ROOT_NAMES.includes('sf-cause-marks'));
  assert.ok(mod.OPENING_WARM_TOUCH_BUDGET_MS > 0 && mod.OPENING_WARM_TOUCH_TIMEOUT_MS > 0);
  assert.ok(mod.OPENING_WARM_TOUCH_TIMEOUT_MS < mod.OPENING_WARM_TOUCH_BUDGET_MS);
  const renderer = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  assert.match(renderer, /touchSpentMs >= OPENING_WARM_TOUCH_BUDGET_MS/);
  const THREE = await import('three');
  const scene = new THREE.Scene();
  const marks = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial());
  marks.name = 'sf-cause-marks'; marks.visible = false;
  scene.add(marks);
  assert.deepEqual(mod.collectOpeningEffectSubjects(scene, new Set()).map((row) => row.key), ['root:sf-cause-marks']);
});

test('the opening effect warm runs only where the opening cook is not awaited (#434 review A)', async () => {
  const khr = { extensions: { get: (name) => (name === 'KHR_parallel_shader_compile' ? {} : null) } };
  const noKhr = { extensions: { get: () => null } };
  assert.equal(openingEffectWarmAllowed({ gpu: { software: true, tier: 'software' }, renderer: khr }), true);
  assert.equal(openingEffectWarmAllowed({ gpu: { software: false, tier: 'integrated' }, renderer: noKhr }), true);
  assert.equal(openingEffectWarmAllowed({ gpu: { software: false, tier: 'discrete' }, renderer: khr }), false);
  assert.equal(openingEffectWarmAllowed({ gpu: null, renderer: khr }), false);
  assert.equal(openingEffectWarmAllowed(), false);
  const body = render._touchOpeningEffectFamilyUnderShell.toString();
  const gate = body.indexOf('if (!openingEffectWarmAllowed({ gpu: state.render && state.render.gpu, renderer: this.renderer })) {');
  assert.ok(gate > 0, 'gate present');
  // The gate returns before the warm marks itself active, builds the subset or schedules a sweep.
  assert.ok(gate < body.indexOf('this._openingEffectWarmActive = true;'));
  assert.ok(gate < body.indexOf('warmupOpeningEffectSubset('));
  assert.ok(gate < body.indexOf('setTimeout('));
  assert.match(body.slice(gate, gate + 300), /reason: 'parallel-compile-cook'/);
});

test('a timed-out exemplar releases the sweep but remains attached until its touch settles (#434 findings B, D)', async () => {
  const timers = installFakeTimers();
  const unfinishedTouch = deferred();
  const touches = [];
  let deferredDrawSawVisible = false;
  const state = warmState();
  const owner = makeWarmOwner(state, (subject) => {
    touches.push(subject.name);
    if (touches.length !== 1) return Promise.resolve();
    return unfinishedTouch.promise.then(() => {
      const priorVisible = subject.visible;
      subject.visible = true;
      deferredDrawSawVisible = subject.visible;
      subject.visible = priorVisible;
    });
  });
  state.render.restLiveFlightEffectsAfterCook = () => {};
  state.render.releaseOpeningEffectSubset = () => {};
  try {
    owner._touchOpeningEffectFamilyUnderShell();
    assert.equal(timers.runNext(0), true, 'the initial loading-shell sweep starts');
    await flushMicrotasks();
    assert.deepEqual(touches, ['SF_OpeningStandInWarm']);

    assert.equal(timers.runNext(1000), true, 'the per-touch deadline fires');
    await flushMicrotasks();
    assert.deepEqual(touches, ['SF_OpeningStandInWarm', 'SF_PhaseBlinkOpeningWarm'],
      'a pending draw no longer keeps the sweep waiting after its timeout');
    const standIn = owner.scene.children.find((child) => child.name === 'SF_OpeningStandInWarm');
    assert.ok(standIn, 'the timed-out subject stays mounted while its draw is still pending');
    assert.equal(standIn.visible, false, 'the pending exemplar is hidden from ordinary scene draws');
    assert.ok(state.render.openingEffectWarm.timedOut.includes('exemplar:standIn'));

    unfinishedTouch.resolve();
    await flushMicrotasks();
    assert.equal(deferredDrawSawVisible, true, 'the exact-target port can reveal the hidden exemplar for its draw');
    assert.equal(standIn.parent, null, 'the subject is detached when the draw finally settles');
  } finally {
    unfinishedTouch.resolve();
    await flushMicrotasks();
    timers.restore();
  }
});

test('touches the exact-target port declines are not counted as touched', async () => {
  const timers = installFakeTimers();
  const touches = [];
  const state = warmState();
  const owner = makeWarmOwner(state, (subject) => {
    touches.push(subject.name);
    // The port's own decline shape: it resolves, but touched nothing.
    if (subject.name === 'SF_OpeningStandInWarm') return Promise.resolve({ skipped: true, reason: 'touch unavailable' });
    return Promise.resolve({ touched: 1 });
  });
  state.render.restLiveFlightEffectsAfterCook = () => {};
  state.render.releaseOpeningEffectSubset = () => {};
  try {
    owner._touchOpeningEffectFamilyUnderShell();
    assert.equal(timers.runNext(0), true);
    await flushMicrotasks();
    await flushMicrotasks();
    assert.deepEqual(touches.slice(0, 2), ['SF_OpeningStandInWarm', 'SF_PhaseBlinkOpeningWarm']);
    const receipt = state.render.openingEffectWarm;
    assert.ok(!receipt.touched.includes('exemplar:standIn'), 'a declined touch is not a touch');
    assert.ok(receipt.touched.includes('exemplar:phaseBlink'));
    assert.deepEqual(receipt.skipped, ['exemplar:standIn (touch unavailable)']);
    const { openingEffectWarmLine } = await import('../scripts/player-truth/verdict.mjs');
    const line = openingEffectWarmLine({ present: true, khr: false, software: true, ...receipt, reason: 'shell-released' });
    assert.match(line, new RegExp(`· ${receipt.touched.length} touched, 0 timed out, 1 skipped, 0 failed, `));
  } finally {
    timers.restore();
  }
});

test('a superseded warm cannot publish, rest effects, or clear a newer invocation', async () => {
  const timers = installFakeTimers();
  const unfinishedTouch = deferred();
  const touches = [];
  const firstState = warmState();
  const owner = makeWarmOwner(firstState, (subject) => {
    touches.push(subject.name);
    return touches.length === 1 ? unfinishedTouch.promise : Promise.resolve();
  });
  let firstRestCount = 0;
  let firstReleaseCount = 0;
  firstState.render.restLiveFlightEffectsAfterCook = () => { firstRestCount += 1; };
  firstState.render.releaseOpeningEffectSubset = () => { firstReleaseCount += 1; };
  try {
    owner._touchOpeningEffectFamilyUnderShell();
    assert.equal(timers.runNext(0), true);
    await flushMicrotasks();
    assert.deepEqual(touches, ['SF_OpeningStandInWarm']);
    const pendingExemplar = owner.scene.children.find((child) => child.name === 'SF_OpeningStandInWarm');
    assert.ok(pendingExemplar);

    const secondState = warmState();
    const secondTouches = [];
    let secondRestCount = 0;
    let secondReleaseCount = 0;
    secondState.render.touchSubjectExactTarget = (subject) => {
      secondTouches.push(subject.name);
      return Promise.resolve();
    };
    secondState.render.warmupOpeningEffectSubset = () => ({ plasma: true, plumes: 1, ribbon: true });
    secondState.render.restLiveFlightEffectsAfterCook = () => { secondRestCount += 1; };
    secondState.render.releaseOpeningEffectSubset = () => { secondReleaseCount += 1; };
    owner.state = secondState;
    owner._touchOpeningEffectFamilyUnderShell();
    assert.equal(pendingExemplar.visible, false,
      'starting a replacement state hides the old exemplar while its touch remains pending');
    assert.equal(timers.runNext(0), true, 'the replacement state starts its own warm');
    await flushMicrotasks();
    assert.deepEqual(secondTouches, ['SF_OpeningStandInWarm', 'SF_PhaseBlinkOpeningWarm']);
    const currentReceipt = secondState.render.openingEffectWarm;
    assert.ok(currentReceipt);
    assert.equal(secondRestCount, 1);
    assert.equal(secondReleaseCount, 1);
    assert.equal(owner._openingEffectWarmActive, true);

    unfinishedTouch.resolve();
    await flushMicrotasks();
    assert.equal(secondState.render.openingEffectWarm, currentReceipt,
      'the old completion does not replace the new receipt');
    assert.equal(owner._openingEffectWarmActive, true,
      'the old completion cannot clear the new invocation active flag');
    assert.equal(firstState.render.openingEffectWarm, undefined,
      'the old completion cannot publish a receipt after its state is superseded');
    assert.equal(firstRestCount, 0, 'the old completion does not rest effects after supersession');
    assert.equal(firstReleaseCount, 0, 'the old completion does not release the replacement subset');
  } finally {
    unfinishedTouch.resolve();
    await flushMicrotasks();
    timers.restore();
  }
});

test('a timed-out warm that crosses the shell release never rests live flight effects', async () => {
  const timers = installFakeTimers();
  const unfinishedTouch = deferred();
  const touches = [];
  const state = warmState();
  const owner = makeWarmOwner(state, (subject) => {
    touches.push(subject.name);
    return unfinishedTouch.promise;
  });
  let restCount = 0;
  let releaseCount = 0;
  state.render.restLiveFlightEffectsAfterCook = () => { restCount += 1; };
  state.render.releaseOpeningEffectSubset = () => { releaseCount += 1; };
  try {
    owner._touchOpeningEffectFamilyUnderShell();
    assert.equal(timers.runNext(0), true);
    await flushMicrotasks();
    assert.deepEqual(touches, ['SF_OpeningStandInWarm']);

    state.mode = 'flight';
    assert.equal(timers.runNext(1000), true);
    await flushMicrotasks();
    assert.equal(state.render.openingEffectWarm.reason, 'shell-released');
    assert.equal(owner._openingEffectWarmActive, false);
    const exemplar = owner.scene.children.find((child) => child.name === 'SF_OpeningStandInWarm');
    assert.ok(exemplar, 'the pending exact-target draw retains its subject until settlement');
    assert.equal(exemplar.visible, false, 'the pending exemplar is hidden from normal flight');
    assert.equal(restCount, 0);
    assert.equal(releaseCount, 1, 'the warm-only ribbon root is detached without resetting flight effects');

    unfinishedTouch.resolve();
    await flushMicrotasks();
    assert.equal(owner._openingEffectWarmActive, false);
    assert.equal(restCount, 0, 'late draw completion leaves the flight effects alone');
    assert.equal(exemplar.parent, null, 'the pending exemplar is detached after its draw settles');
  } finally {
    unfinishedTouch.resolve();
    await flushMicrotasks();
    timers.restore();
  }
});

test('an owned sweep error rests loading effects and releases the warm subset', async () => {
  const timers = installFakeTimers();
  const state = warmState();
  const owner = makeWarmOwner(state, () => Promise.resolve());
  let restCount = 0;
  let releaseCount = 0;
  state.render.restLiveFlightEffectsAfterCook = () => { restCount += 1; };
  state.render.releaseOpeningEffectSubset = () => { releaseCount += 1; };
  const brokenNode = { name: 'fixture-error-node' };
  Object.defineProperty(brokenNode, 'children', {
    get() { throw new Error('fixture traversal failure'); },
  });
  owner.scene.children.push(brokenNode);
  try {
    owner._touchOpeningEffectFamilyUnderShell();
    assert.equal(timers.runNext(0), true);
    await flushMicrotasks();
    assert.equal(state.render.openingEffectWarm.reason, 'error');
    assert.equal(restCount, 1, 'an owned loading error restores the live effect state');
    assert.equal(releaseCount, 1, 'an owned loading error removes the warm-only subset');
    assert.equal(owner._openingEffectWarmActive, false);
  } finally {
    timers.restore();
  }
});

test('pass-scoped warm state persists per owner and resets on a new pass key', () => {
  const ownerA = {}; const ownerB = {};
  const pass1 = { key: 'device1:pass:target-a' };
  const first = openingEffectWarmPassState(ownerA, pass1);
  first.seen.add('material:SF_ActionPrimitiveMatter');
  first.extrasDone = true;
  assert.equal(openingEffectWarmPassState(ownerA, pass1), first, 'same pass joins the same state');
  assert.ok(openingEffectWarmPassState(ownerA, pass1).seen.has('material:SF_ActionPrimitiveMatter'));
  const fresh = openingEffectWarmPassState(ownerA, { key: 'device2:pass:target-a' });
  assert.notEqual(fresh, first, 'a new device pass starts fresh proof');
  assert.equal(fresh.seen.size, 0);
  assert.equal(fresh.extrasDone, false);
  assert.notEqual(openingEffectWarmPassState(ownerB, pass1), first, 'independent owners never share warm state');
  assert.equal(openingEffectWarmPassState(ownerA, null), null, 'no residency pass never persists');
  assert.equal(openingEffectWarmPassState(null, pass1), null);
  const epochOwner = {};
  const epochFirst = openingEffectWarmPassState(epochOwner, pass1, 0);
  epochFirst.seen.add('root:sf-cause-marks');
  assert.equal(openingEffectWarmPassState(epochOwner, pass1, 0), epochFirst, 'same context epoch joins');
  const epochFresh = openingEffectWarmPassState(epochOwner, pass1, 1);
  assert.notEqual(epochFresh, epochFirst, 'a bumped context epoch (restore) starts fresh proof on the same pass key');
  assert.equal(epochFresh.seen.size, 0);
  const body = render._touchOpeningEffectFamilyUnderShell.toString();
  assert.match(body, /openingEffectWarmPassState\(this, captureGpuResidencyPass\(nativeRenderer\), context\)/);
});

test('retry on the same device pass touches only newly discovered effect families', async () => {
  const timers = installFakeTimers();
  const gl = { isContextLost: () => false };
  const native = {
    extensions: { get: () => null },
    info: { programs: [] }, properties: new WeakMap(),
    getContext: () => gl, domElement: new EventTarget(),
    toneMapping: 0, shadowMap: { type: 0 },
  };
  bindResidencyDevice(native, createResidencyPlanTable(), {
    state: { settings: { video: { qualityPreset: 'high' } } },
    getTarget: () => null, resolveEntity: () => null,
    context: () => 0, shadows: () => false, rendererGeneration: 1, isActive: () => true,
  });
  const runInvocation = async (owner, state, touches) => {
    state.render.touchSubjectExactTarget = (subject) => {
      touches.push(subject.name);
      return Promise.resolve({});
    };
    state.render.warmupOpeningEffectSubset = () => ({ plasma: true, plumes: 1, ribbon: true });
    state.render.restLiveFlightEffectsAfterCook = () => {};
    state.render.releaseOpeningEffectSubset = () => {};
    owner.state = state;
    owner._touchOpeningEffectFamilyUnderShell();
    assert.equal(timers.runNext(0), true, 'the initial sweep starts');
    await flushMicrotasks(); await flushMicrotasks(); await flushMicrotasks();
    state.mode = 'flight';
    assert.equal(timers.runNext(250), true, 'the repeat sweep observes the shell release');
    await flushMicrotasks(); await flushMicrotasks();
  };
  const firstState = warmState();
  const owner = Object.create(render);
  owner.renderer = native;
  owner.scene = new THREE.Scene();
  const plasma = new THREE.Group(); plasma.name = 'sf-liquid-plasma-root';
  plasma.add(mesh('strand', ''));
  owner.scene.add(plasma, mesh('matter', 'SF_ActionPrimitiveMatter'));
  const firstTouches = [];
  try {
    await runInvocation(owner, firstState, firstTouches);
    assert.ok(firstTouches.includes('SF_OpeningStandInWarm'), 'cold invocation touches the exemplars');
    assert.ok(firstState.render.openingEffectWarm.touched.includes('material:SF_ActionPrimitiveMatter'));
    assert.equal(owner._openingEffectWarmActive, false);

    owner.scene.add(mesh('late-plate', 'SF_StructuralPlateMaterial'));
    const secondState = warmState();
    const secondTouches = [];
    await runInvocation(owner, secondState, secondTouches);
    assert.deepEqual(secondTouches, ['late-plate'],
      'retry on the same pass touches only the newly discovered family — no exemplar or family re-touch');
    const receipt = secondState.render.openingEffectWarm;
    assert.ok(receipt.reused > 0, 'the receipt records families joined from the verified warm');
    assert.ok(receipt.touched.includes('material:SF_StructuralPlateMaterial'));
    assert.ok(!receipt.touched.includes('exemplar:standIn'));
  } finally {
    timers.restore();
  }
});

test('a family whose touch failed stays owed and is re-touched on the next invocation', async () => {
  const timers = installFakeTimers();
  const gl = { isContextLost: () => false };
  const native = {
    extensions: { get: () => null },
    info: { programs: [] }, properties: new WeakMap(),
    getContext: () => gl, domElement: new EventTarget(),
    toneMapping: 0, shadowMap: { type: 0 },
  };
  bindResidencyDevice(native, createResidencyPlanTable(), {
    state: { settings: { video: { qualityPreset: 'high' } } },
    getTarget: () => null, resolveEntity: () => null,
    context: () => 0, shadows: () => false, rendererGeneration: 1, isActive: () => true,
  });
  const runInvocation = async (owner, state, touches, failMatter) => {
    state.render.touchSubjectExactTarget = (subject) => {
      touches.push(subject.name);
      if (failMatter && subject.name === 'matter') return Promise.reject(new Error('fixture touch failure'));
      return Promise.resolve({});
    };
    state.render.warmupOpeningEffectSubset = () => ({ plasma: true, plumes: 1, ribbon: true });
    state.render.restLiveFlightEffectsAfterCook = () => {};
    state.render.releaseOpeningEffectSubset = () => {};
    owner.state = state;
    owner._touchOpeningEffectFamilyUnderShell();
    assert.equal(timers.runNext(0), true, 'the initial sweep starts');
    await flushMicrotasks(); await flushMicrotasks(); await flushMicrotasks();
    state.mode = 'flight';
    assert.equal(timers.runNext(250), true, 'the repeat sweep observes the shell release');
    await flushMicrotasks(); await flushMicrotasks();
  };
  const owner = Object.create(render);
  owner.renderer = native;
  owner.scene = new THREE.Scene();
  const plasma = new THREE.Group(); plasma.name = 'sf-liquid-plasma-root';
  plasma.add(mesh('strand', ''));
  owner.scene.add(plasma, mesh('matter', 'SF_ActionPrimitiveMatter'));
  const firstState = warmState();
  const firstTouches = [];
  try {
    await runInvocation(owner, firstState, firstTouches, true);
    assert.equal(firstTouches.filter(name => name === 'matter').length, 1, 'the failing family was attempted once');
    const firstReceipt = firstState.render.openingEffectWarm;
    assert.equal(firstReceipt.failed, 1);
    assert.ok(firstReceipt.touched.includes('root:sf-liquid-plasma-root'));
    assert.ok(!firstReceipt.touched.includes('material:SF_ActionPrimitiveMatter'));

    const secondState = warmState();
    const secondTouches = [];
    await runInvocation(owner, secondState, secondTouches, false);
    assert.deepEqual(secondTouches, ['matter'],
      'retry on the same pass re-touches exactly the family that never completed');
    const receipt = secondState.render.openingEffectWarm;
    assert.ok(receipt.touched.includes('material:SF_ActionPrimitiveMatter'));
    assert.ok(!receipt.touched.includes('root:sf-liquid-plasma-root'),
      'the completed family stays joined, not re-touched or double-counted');
  } finally {
    timers.restore();
  }
});

test('a context restore (bumped epoch) re-touches exemplars and families on the same pass key', async () => {
  const timers = installFakeTimers();
  const gl = { isContextLost: () => false };
  const native = {
    extensions: { get: () => null },
    info: { programs: [] }, properties: new WeakMap(),
    getContext: () => gl, domElement: new EventTarget(),
    toneMapping: 0, shadowMap: { type: 0 },
  };
  bindResidencyDevice(native, createResidencyPlanTable(), {
    state: { settings: { video: { qualityPreset: 'high' } } },
    getTarget: () => null, resolveEntity: () => null,
    context: () => 0, shadows: () => false, rendererGeneration: 1, isActive: () => true,
  });
  const runInvocation = async (owner, state, touches) => {
    state.render.touchSubjectExactTarget = (subject) => {
      touches.push(subject.name);
      return Promise.resolve({});
    };
    state.render.warmupOpeningEffectSubset = () => ({ plasma: true, plumes: 1, ribbon: true });
    state.render.restLiveFlightEffectsAfterCook = () => {};
    state.render.releaseOpeningEffectSubset = () => {};
    owner.state = state;
    owner._touchOpeningEffectFamilyUnderShell();
    assert.equal(timers.runNext(0), true, 'the initial sweep starts');
    await flushMicrotasks(); await flushMicrotasks(); await flushMicrotasks();
    state.mode = 'flight';
    assert.equal(timers.runNext(250), true, 'the repeat sweep observes the shell release');
    await flushMicrotasks(); await flushMicrotasks();
  };
  const owner = Object.create(render);
  owner.renderer = native;
  owner.scene = new THREE.Scene();
  const plasma = new THREE.Group(); plasma.name = 'sf-liquid-plasma-root';
  plasma.add(mesh('strand', ''));
  owner.scene.add(plasma, mesh('matter', 'SF_ActionPrimitiveMatter'));
  try {
    const firstState = warmState();
    const firstTouches = [];
    await runInvocation(owner, firstState, firstTouches);
    assert.ok(firstTouches.includes('SF_OpeningStandInWarm'));
    assert.ok(firstTouches.includes('matter'));

    const restoredState = warmState();
    restoredState.contextRestoreSeq = 1;
    const secondTouches = [];
    await runInvocation(owner, restoredState, secondTouches);
    assert.ok(secondTouches.includes('SF_OpeningStandInWarm'),
      'exemplars re-touch after a context restore on the same pass key');
    assert.ok(secondTouches.includes('matter'), 'families re-touch after a context restore');
    assert.equal(restoredState.render.openingEffectWarm.reused, 0,
      'nothing is counted reused from the dead context');
  } finally {
    timers.restore();
  }
});

test('player-truth records whether the opening effect warm ran or was skipped on this GPU (#434 bar 2.5)', async () => {
  const { openingEffectWarmLine } = await import('../scripts/player-truth/verdict.mjs');
  assert.equal(openingEffectWarmLine(null), null);
  assert.match(openingEffectWarmLine({ present: true, reason: 'parallel-compile-cook', khr: true }), /^skipped · reason parallel-compile-cook · KHR_parallel_shader_compile yes$/);
  assert.match(openingEffectWarmLine({ present: true, reason: 'shell-released', khr: false, software: true, touched: ['a', 'b'], timedOut: [], skipped: [], failed: 0, sweeps: 14 }),
    /^ran · reason shell-released · KHR_parallel_shader_compile no · software GPU · 2 touched, 0 timed out, 0 skipped, 0 failed, 14 sweeps$/);
  assert.match(openingEffectWarmLine({ present: false, khr: true }), /^not run \(no receipt\)/);
  const run = await readFile(new URL('../scripts/player-truth/run.mjs', import.meta.url), 'utf8');
  assert.match(run, /trace\.meta\.openingEffectWarm = await page\.evaluate/);
});
