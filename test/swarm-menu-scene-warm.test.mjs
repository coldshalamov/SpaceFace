import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

// LOAD-03 — the Swarm door's sector-scene warm. While the crucible (Swarm arena/PLAY)
// screen is up, the renderer also warms the picked arena's sector recipe: the authored
// bodies, traffic hulls, debris-rock family and instanced rock programs the first survival
// cook otherwise links behind the veil. These tests pin the trigger (crucible screen +
// embark speculation), the retarget on arena change, the cancel on leaving, and the
// Adventure path staying untouched.

// No jsdom in this repo: hull panels paint to canvas, so stub document the way
// opening-species-warm does.
function makeStubCanvas() {
  const context = {
    canvas: { width: 256, height: 256 }, fillRect() {}, strokeRect() {}, clearRect() {},
    fillText() {}, strokeText() {},
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, setTransform() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, rect() {},
    bezierCurveTo() {}, quadraticCurveTo() {}, fill() {}, stroke() {}, drawImage() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    createImageData(width, height) { return { data: new Uint8ClampedArray(width * height * 4), width, height }; },
    getImageData(_x, _y, width, height) { return { data: new Uint8ClampedArray(width * height * 4), width, height }; },
    putImageData() {}, measureText() { return { width: 10 }; },
    fillStyle: '', strokeStyle: '', font: '', lineWidth: 1, globalAlpha: 1,
  };
  return { width: 256, height: 256, getContext: () => context, style: {}, addEventListener() {} };
}
globalThis.document = {
  createElement: (tag) => (tag === 'canvas' ? makeStubCanvas() : { style: {}, appendChild() {}, addEventListener() {} }),
};

const { render: renderSystem } = await import('../src/render/renderer.js');
const { ROCK_BODIES } = await import('../src/data/rockSubstances.js');
const { PART_LIBRARY_CONTRACT } = await import('../src/render/partsLibrary.js');
const { planFoundryGeologyReserve } = await import('../src/runtime/foundryVisualReservePlan.js');
const { FOUNDRY_ARENA_ID, survivalArenaById } = await import('../src/data/survivalArenas.js');
const { emitSandboxEmbarkSpeculation } = await import('../src/ui/sandbox/sandboxSetup.js');

const RENDERER_SOURCE = readFileSync(
  new URL('../src/render/renderer.js', import.meta.url), 'utf8',
);

function menuOwner(extra = {}) {
  const owner = Object.create(renderSystem);
  Object.assign(owner, {
    renderer: {},
    scene: new THREE.Scene(),
    vf: {},
    state: { mode: 'menu', render: {} },
    _menuSwarmSceneWarm: null,
    _menuSwarmSpec: null,
    _rosterPrewarmRoots: [],
    _rosterPrewarmPending: new Set(),
    _rosterPrewarmPendingLabels: new WeakMap(),
    _asteroidInstancePool: null,
    _contextLost: false,
    _noteShadowMeshAdded() {},
    _noteShadowMeshRemoved() {},
  }, extra);
  return owner;
}

test('sector-scene warm begins hidden, mounted, and owned by the shared prewarm lanes', () => {
  const owner = menuOwner();
  const warm = owner._beginMenuSwarmSceneWarm({ sectorId: 'sector_helios_prime', seed: 7 });
  assert.ok(warm, 'begin mints the cohort');
  assert.equal(owner._menuSwarmSceneWarm, warm);
  assert.equal(warm.sectorId, 'sector_helios_prime');
  assert.equal(warm.root.visible, false, 'warm subjects never draw');
  assert.equal(warm.root.parent, owner.scene, 'boundary requests need a mounted root');
  assert.equal(warm.root.userData.warmBuilding, true, 'park sweeps skip an admitting root');
  assert.ok(owner._rosterPrewarmRoots.includes(warm.root),
    'run-end release and reskin sweeps reach the root');
  warm.building = false;
  owner._menuSwarmSceneWarm = null;
});

test('sector-scene warm refuses behind flight and without a sector', () => {
  const flight = menuOwner({ state: { mode: 'flight', render: {} } });
  assert.equal(
    flight._beginMenuSwarmSceneWarm({ sectorId: 'sector_helios_prime' }), null,
    'a live run owns its scene — mid-run crucible screens mint nothing');
  const noSector = menuOwner();
  assert.equal(noSector._beginMenuSwarmSceneWarm({ seed: 1 }), null);
  assert.equal(noSector._beginMenuSwarmSceneWarm(null), null);
});

test('the arm is a same-sector no-op and a sector change retargets', () => {
  const owner = menuOwner();
  owner._armMenuSwarmSceneWarm({ sectorId: 'sector_helios_prime' });
  const first = owner._menuSwarmSceneWarm;
  assert.ok(first && first.sectorId === 'sector_helios_prime');
  // A same-sector re-arm (speculation re-posted by picker dwell) keeps the cohort.
  owner._armMenuSwarmSceneWarm({ sectorId: 'sector_helios_prime' });
  assert.equal(owner._menuSwarmSceneWarm, first, 'same sector must not restart the work');
  // The arena pick flipped: the old cohort dies, the new sector's warm mints.
  owner._armMenuSwarmSceneWarm({ sectorId: 'sector_ceres_belt' });
  const second = owner._menuSwarmSceneWarm;
  assert.ok(second && second !== first, 'sector change replaces the cohort');
  assert.equal(second.sectorId, 'sector_ceres_belt');
  assert.equal(first.building, false, 'the replaced cohort stops admitting');
  assert.equal(first.root.parent, null, 'the replaced root leaves the scene');
  assert.ok(!owner._rosterPrewarmRoots.includes(first.root));
  assert.ok(owner._rosterPrewarmRoots.includes(second.root));
  second.building = false;
  owner._menuSwarmSceneWarm = null;
});

test('leaving the menu warm discards the scene cohort and its speculation', () => {
  const owner = menuOwner({
    _earlyCrucibleWarm: { root: new THREE.Group() },
  });
  owner._menuSwarmSpec = { sectorId: 'sector_helios_prime', seed: 3 };
  owner._armMenuSwarmSceneWarm(owner._menuSwarmSpec);
  const warm = owner._menuSwarmSceneWarm;
  assert.ok(warm);
  owner._discardEarlyCrucibleWarm();
  assert.equal(owner._menuSwarmSceneWarm, null, 'scene cohort dies with the menu warm');
  assert.equal(owner._menuSwarmSpec, null, 'stale speculation cannot re-arm it');
  assert.equal(warm.building, false);
  assert.equal(warm.root.parent, null);
  assert.ok(!owner._rosterPrewarmRoots.includes(warm.root));
});

test('the Swarm warm run excludes campaign places, mints the rock cohort, and settles clean', async () => {
  const compiled = [];
  const requests = [];
  const owner = menuOwner({
    state: {
      mode: 'menu',
      render: { compileObjectPipelines: async (subject) => { compiled.push(subject); return { ok: true }; } },
    },
    _renderGraph: { prepareResources: async () => ({ warmed: true }) },
    _rosterPrewarmPendingLabels: { set(_promise, label) { requests.push(label); } },
  });
  const warm = {
    root: new THREE.Group(),
    sectorId: 'sector_helios_prime',
    arenaOnly: true,
    building: true,
  };
  warm.root.visible = false;
  warm.root.userData.warmBuilding = true;
  owner.scene.add(warm.root);
  owner._menuSwarmSceneWarm = warm;
  await owner._runMenuSwarmSceneWarm(warm, { sectorId: 'sector_helios_prime', seed: 42 });
  assert.equal(warm.building, false, 'settle drops the building latch');
  assert.equal(warm.root.userData.warmBuilding, false);
  assert.equal(warm.root.parent, null, 'a settled cohort leaves the presented scene');
  assert.ok(compiled.length >= 1, 'the rock-leaf family at least compiled behind the menu');
  const files = requests.filter(key => key.startsWith('menu-scene:file:'));
  assert.ok(files.some(key => key.includes('/place_rock_')));
  assert.ok(files.every(key => key.includes('/place_rock_')), 'the arena warms no campaign sector files');
  assert.ok(requests.includes('menu-scene:post'), 'shared post resources remain staged');
});

test('launch stops a yielded menu post allocation and drains the warm receipt', async () => {
  let gpuAllocations = 0;
  let cancellationName = null;
  const owner = menuOwner({
    state: { mode: 'menu', render: {} },
    _renderGraph: {
      async prepareResources({ yieldToMain }) {
        await yieldToMain();
        gpuAllocations++;
        const nextAllocation = yieldToMain();
        owner.state.mode = 'loading';
        try { await nextAllocation; }
        catch (error) { cancellationName = error.name; return; }
        gpuAllocations++;
      },
    },
  });
  const warm = { root: new THREE.Group(), sectorId: 'sector_helios_prime', arenaOnly: true, building: true };
  owner._menuSwarmSceneWarm = warm;
  owner.scene.add(warm.root);
  await owner._runMenuSwarmSceneWarm(warm, { sectorId: warm.sectorId, seed: 42 });
  assert.equal(gpuAllocations, 1, 'the allocation after Play is reserved for the live cook');
  assert.equal(cancellationName, 'AbortError');
  assert.equal(owner._rosterPrewarmPending.size, 0);
  assert.equal(warm.root.parent, null);
});

test('the Swarm loading census owns mounted pickups while the roster and required lanes still admit', async () => {
  const start = RENDERER_SOURCE.indexOf('const preReleaseLaneOptions =');
  const end = RENDERER_SOURCE.indexOf('state.render.touchSubjectExactTarget =', start);
  assert.ok(start >= 0 && end > start);
  const state = { mode: 'loading', render: {} };
  const owner = { _postOpeningPipelineAdmissionReleased: false };
  const calls = [];
  const admit = (subject, options) => {
    calls.push({ subject, options });
    return Promise.resolve({ compiled: true });
  };
  new Function('state', 'admitSubjectPipelines', 'survivalRunHoldsArena', 'openingCohort',
    RENDERER_SOURCE.slice(start, end)).call(owner, state, admit, () => true, { frozen: true });

  const mountedPickup = { userData: { kind: 'pickup', pickupVisual: 'credit_chip' } };
  const rosterPickup = { userData: { kind: 'pickup', rosterPrewarm: 'custody-pod' } };
  const mount = { debugBy: 'entity-mesh-mount' };
  const compile = state.render.compileObjectPipelines;
  assert.equal((await compile(mountedPickup, mount)).reason, 'opening-scene-census-owns-mounted-root');
  assert.deepEqual(calls, []);
  await compile(rosterPickup, { explicit: true });
  assert.equal(calls.at(-1).subject, rosterPickup);
  await compile(mountedPickup, { ...mount, openingRequired: true });
  assert.equal(calls.at(-1).options.strict, true);
  state.render.liveSectorGpuAdmission = true;
  assert.deepEqual(await compile(mountedPickup, mount), { compiled: true });
  state.render.liveSectorGpuAdmission = false;
  owner._postOpeningPipelineAdmissionReleased = true;
  assert.deepEqual(await compile(mountedPickup, mount), { compiled: true });
});

test('the Swarm embark marker warms the picked hull without borrowing the Adventure opening cast', () => {
  const requests = [];
  const owner = menuOwner({
    _warmSectorRecipeStubs(places, ships, roster) { requests.push({ places, ships, roster }); },
  });
  const spec = { sectorId: 'sector_helios_prime', seed: 4242, shipDefId: 'ship_hornet' };
  owner._prefetchEmbarkVisuals({ ...spec, swarmArenaOnly: true });
  assert.deepEqual(requests[0], {
    places: [], ships: [{ type: 'ship', data: { defId: 'ship_hornet' } }], roster: [],
  });
  owner._prefetchEmbarkVisuals(spec);
  assert.ok(requests[1]?.places.some(place => place.data.packagedPropFile === 'pods/pod_47a_evidence_spindle.glb'),
    'a later ordinary embark still warms its Adventure props');
});

test('Swarm setup decodes the common geology after the starter and stops when the stage retires', async () => {
  const wakes = [], loads = [], work = [], starters = [];
  const prefetch = new Function('wallNowMs', 'FOUNDRY_ARENA_ID', 'survivalArenaById',
    'PART_LIBRARY_CONTRACT', 'planFoundryGeologyReserve', 'afterPresent', 'loadAuthoredPart',
    'observePipelineAdmission', `return ({${renderSystem._prefetchEmbarkVisuals}})._prefetchEmbarkVisuals`)(
    () => 0, FOUNDRY_ARENA_ID, survivalArenaById,
    PART_LIBRARY_CONTRACT, planFoundryGeologyReserve, () => new Promise(resolve => wakes.push(resolve)),
    async (url, options) => { loads.push({ url, options }); return { url }; }, promise => work.push(promise),
  );
  const owner = menuOwner({ _warmSectorRecipeStubs(_places, ships) { starters.push(ships[0].data.defId); } });
  owner.state.ui = { screenStack: ['crucible'], stageRequest: {} };
  const bus = { emit(type, payload) {
    assert.equal(type, 'game:embarkSpeculation');
    prefetch.call(owner, payload);
  } };
  const foundry = { arenaId: FOUNDRY_ARENA_ID, sectorId: 'sector_helios_prime', seed: 4242,
    shipId: 'ship_hornet', survivalRuleset: 'swarm' };
  const expected = planFoundryGeologyReserve().map(({ exemplar }) =>
    `${PART_LIBRARY_CONTRACT.releaseRoot}places/${exemplar.data.placeId}.glb`);
  const frame = async () => { wakes.shift()(); await new Promise(setImmediate); };

  emitSandboxEmbarkSpeculation(bus, foundry);
  emitSandboxEmbarkSpeculation(bus, { ...foundry, shipId: 'ship_kestrel' });
  assert.deepEqual(starters, ['ship_hornet', 'ship_kestrel']);
  assert.equal(loads.length, 0, 'the selected starter gets the first turn');
  assert.equal(work.length, 1, 'changing the setup pick shares the same staged geology warm');
  for (const _ of expected) await frame();
  await work[0];
  assert.deepEqual(loads.map(({ url }) => url), expected);
  assert.ok(loads.every(({ options }) => options.slot === 'place' && options.decodeOnly === true));

  owner.state.ui.stageRequest = {};
  emitSandboxEmbarkSpeculation(bus, { ...foundry, arenaId: 'lagrange_crucible' });
  assert.equal(work.length, 1, 'Lagrange shares Helios Prime with the Foundry but starts no geology work');
  emitSandboxEmbarkSpeculation(bus, { ...foundry, arenaId: undefined, survivalSetup: { arenaId: FOUNDRY_ARENA_ID } });
  await frame();
  assert.equal(loads.at(-1).url, expected[0], 'a fresh Foundry setup starts the same canonical geology');
  owner.state.ui.stageRequest = {};
  owner.state.ui.screenStack = ['mainMenu'];
  assert.equal(loads.at(-1).options.isResidencyOwnerActive(), false);
  await frame();
  await work[1];
  owner.state.mode = 'loading';
  emitSandboxEmbarkSpeculation(bus, { ...foundry, seed: 4243 });
  assert.equal(loads.length, expected.length + 1, 'exit and direct launch cannot mint more setup decode work');
  assert.equal(work.length, 2);
});

// LD03 harness: the same emitSandboxEmbarkSpeculation entry point and the same
// constant wall clock (() => 0, inside the 2 s latch window for every event) as
// the fixture above. loadImpl decides each decode's fate: a deferred promise, a
// null, or a real record.
function geologyHarness(loadImpl) {
  const wakes = [], loads = [], work = [], starters = [], deferreds = [];
  const prefetch = new Function('wallNowMs', 'FOUNDRY_ARENA_ID', 'survivalArenaById',
    'PART_LIBRARY_CONTRACT', 'planFoundryGeologyReserve', 'afterPresent', 'loadAuthoredPart',
    'observePipelineAdmission', `return ({${renderSystem._prefetchEmbarkVisuals}})._prefetchEmbarkVisuals`)(
    () => 0, FOUNDRY_ARENA_ID, survivalArenaById,
    PART_LIBRARY_CONTRACT, planFoundryGeologyReserve, () => new Promise(resolve => wakes.push(resolve)),
    (url, options) => { loads.push({ url, options }); return loadImpl(url, options, deferreds); },
    promise => work.push(promise),
  );
  const owner = menuOwner({
    _rendererGeneration: 3,
    _warmSectorRecipeStubs(_places, ships) { if (ships[0]) starters.push(ships[0].data.defId); },
  });
  owner.state = {
    mode: 'menu', contextRestoreSeq: 7,
    render: { admissionRunGeneration: 11 },
    ui: { screenStack: ['crucible'], stageRequest: {} },
  };
  const bus = { emit(type, payload) {
    assert.equal(type, 'game:embarkSpeculation');
    prefetch.call(owner, payload);
  } };
  const foundry = { arenaId: FOUNDRY_ARENA_ID, sectorId: 'sector_helios_prime', seed: 4242,
    shipId: 'ship_hornet', survivalRuleset: 'swarm' };
  const expected = planFoundryGeologyReserve().map(({ exemplar }) =>
    `${PART_LIBRARY_CONTRACT.releaseRoot}places/${exemplar.data.placeId}.glb`);
  const emit = () => emitSandboxEmbarkSpeculation(bus, foundry);
  const flush = async () => { await new Promise(setImmediate); await new Promise(setImmediate); };
  const drainWake = async () => {
    const wake = wakes.shift();
    assert.ok(wake, 'a geology attempt is waiting on afterPresent');
    wake();
    await flush();
  };
  return { owner, foundry, expected, wakes, loads, work, starters, deferreds, emit, flush, drainWake };
}

test('LD03 replacement stage/device/load reoffers geology in-window and stale settles cannot erase it', async () => {
  const h = geologyHarness((_url, _options, deferreds) =>
    new Promise(resolve => deferreds.push({ resolve })));
  const { owner, expected, loads, work, starters, deferreds, emit, flush, drainWake } = h;

  emit();
  assert.deepEqual(starters, ['ship_hornet']);
  assert.equal(work.length, 1);
  assert.equal(loads.length, 0, 'the selected starter gets the first turn');

  // Two identical events during the one in-flight warm join it.
  emit();
  emit();
  assert.equal(work.length, 1, 'identical events share the in-flight geology attempt');
  assert.deepEqual(starters, ['ship_hornet'], 'identical events do not duplicate starter decodes');
  assert.equal(loads.length, 0);

  await drainWake();
  assert.deepEqual(loads.map(({ url }) => url), [expected[0]]);
  emit();
  assert.equal(work.length, 1, 'an identical event during the decode still joins');
  assert.equal(loads.length, 1);

  // Replacing only one scope field at a time, inside the same 2 s window (the
  // wall clock never moves), must mint a fresh stage-owned attempt at once.
  const cycles = [
    ['stageRequest', () => { owner.state.ui.stageRequest = {}; }, 0],
    ['contextRestoreSeq', () => { owner.state.contextRestoreSeq += 1; }, 1],
    ['admissionRunGeneration', () => { owner.state.render.admissionRunGeneration += 1; }, 1],
    ['_rendererGeneration', () => { owner._rendererGeneration += 1; }, 1],
    ['renderer', () => { owner.renderer = {}; }, 1],
  ];
  for (const [label, mutate, starterDelta] of cycles) {
    const oldDeferred = deferreds.length - 1;
    const workBefore = work.length;
    const loadsBefore = loads.length;
    const startersBefore = starters.length;
    mutate();
    emit();
    assert.equal(work.length, workBefore + 1,
      `${label} replacement mints a fresh geology attempt inside the latch window`);
    assert.equal(starters.length, startersBefore + starterDelta, label === 'stageRequest'
      ? 'a new stage with the same selection does not duplicate resident starter decodes'
      : `${label} replacement re-prepares on the new device/load scope`);
    assert.equal(loads.length, loadsBefore, `${label} attempt still gives the starter the first turn`);
    await drainWake();
    assert.equal(loads.length, loadsBefore + 1);
    assert.equal(loads.at(-1).url, expected[0]);
    // The old callback settles after its replacement: it wakes, sees itself
    // stale, and must neither load more nor erase the replacement attempt.
    deferreds[oldDeferred].resolve({ record: 'stale' });
    await flush();
    await drainWake();
    assert.equal(loads.length, loadsBefore + 1, `${label} stale settle loads nothing more`);
    const settledWork = work.length;
    const settledLoads = loads.length;
    const settledStarters = starters.length;
    emit();
    assert.equal(work.length, settledWork, `${label} stale settle cannot erase the replacement attempt`);
    assert.equal(loads.length, settledLoads);
    assert.equal(starters.length, settledStarters);
  }

  // The surviving replacement completes the full reserve with real records.
  deferreds.at(-1).resolve({ record: 'live' });
  await flush();
  for (let i = 1; i < expected.length; i++) {
    await drainWake();
    assert.equal(loads.at(-1).url, expected[i]);
    deferreds.at(-1).resolve({ record: 'live' });
    await flush();
  }
  await work.at(-1);
  assert.deepEqual(loads.slice(-expected.length).map(({ url }) => url), expected,
    'the replacement attempt warms the full reserve');
  const doneWork = work.length;
  const doneLoads = loads.length;
  const doneStarters = starters.length;
  emit();
  assert.equal(work.length, doneWork, 'a completed successful attempt is joined, not reoffered');
  assert.equal(loads.length, doneLoads);
  assert.equal(starters.length, doneStarters);
});

test('LD03 a null geology decode stays retryable on the next same-selection event and a successful repeat joins', async () => {
  let calls = 0;
  const h = geologyHarness(async (url) => (++calls === 1 ? null : { url }));
  const { expected, loads, work, starters, emit, flush, drainWake } = h;

  emit();
  assert.deepEqual(starters, ['ship_hornet']);
  assert.equal(work.length, 1);
  assert.equal(loads.length, 0, 'the selected starter gets the first turn');
  // First file resolves null: the other independent files still warm, but the
  // attempt does not certify itself complete.
  for (const url of expected) {
    await drainWake();
    assert.equal(loads.at(-1).url, url);
    await flush();
  }
  await work[0];
  assert.deepEqual(loads.map(({ url }) => url), expected,
    'a null does not stop the other independent files');

  // The next same-selection external event (same wall clock, stage and scope)
  // reoffers geology instead of joining the released attempt.
  emit();
  assert.equal(work.length, 2, 'the null attempt was released for reoffer on the next external event');
  assert.deepEqual(starters, ['ship_hornet'], 'the reoffer does not duplicate the resident starter decode');
  emit();
  assert.equal(work.length, 2, 'an identical event during the successful repeat joins it');
  for (const url of expected) {
    await drainWake();
    assert.equal(loads.at(-1).url, url);
    await flush();
  }
  await work[1];
  assert.deepEqual(loads.map(({ url }) => url), [...expected, ...expected],
    'the successful repeat warms the full reserve again');

  emit();
  assert.equal(work.length, 2, 'the successful repeat is retained and joined, not reoffered');
  assert.equal(loads.length, expected.length * 2);
  assert.deepEqual(starters, ['ship_hornet']);
});

test('an Adventure selection cancels a live Swarm forecast even when the sector matches', () => {
  const owner = menuOwner({ _titleSwarmLoad: {}, _warmSectorRecipeStubs() {} });
  const spec = { sectorId: 'sector_helios_prime', seed: 7, shipDefId: 'ship_hornet' };
  owner._prefetchEmbarkVisuals({ ...spec, swarmArenaOnly: true });
  const warm = owner._menuSwarmSceneWarm;
  assert.ok(warm?.building);
  owner._prefetchEmbarkVisuals(spec);
  assert.equal(owner._menuSwarmSceneWarm, null);
  assert.equal(owner._menuSwarmSpec, null);
  assert.equal(warm.building, false);
  assert.equal(warm.root.parent, null);
  owner._prefetchEmbarkVisuals({ ...spec, seed: 8 });
  assert.equal(owner._menuSwarmSceneWarm, null);
});

test('Continue cancels a title forecast without a roster or a setup event', () => {
  let releases = 0;
  const owner = menuOwner({ _titleSwarmLoad: { cancel() { releases++; } } });
  const warm = owner._beginMenuSwarmSceneWarm({ sectorId: 'sector_helios_prime' });
  owner.state.mode = 'loading';
  owner._beginEarlyCrucibleRosterWarm();
  assert.equal(releases, 1);
  assert.equal(owner._menuSwarmSceneWarm, null);
  assert.equal(warm.building, false);
  assert.equal(warm.root.parent, null);
});

test('the scene cohort warms the same rows the first cook pays', () => {
  const beginDef = RENDERER_SOURCE.indexOf('async _runMenuSwarmSceneWarm(warm, spec) {');
  const endDef = RENDERER_SOURCE.indexOf('/**', beginDef + 1);
  const runBlock = RENDERER_SOURCE.slice(beginDef, endDef);
  assert.ok(beginDef > 0);
  assert.doesNotMatch(runBlock, /sectorLoadRequests/);
  assert.match(runBlock, /loadAuthoredPart\(request\.url, \{/);
  assert.match(runBlock, /instantiatePackagedPrimitives\(record, holder\)/);
  assert.match(runBlock, /canonicalizeObjectSurfaceProgramKeys\(holder\)/);
  // Rock pools: leaf/detail family, variant + keyed instanced chunks — the cook.rockPools
  // rows that shrank between doors.
  assert.match(runBlock, /buildAsteroidLeafWarmGroup\(\)/);
  assert.match(runBlock, /warmAsteroidInstanceVariants\(this\._asteroidInstancePool/);
  assert.match(runBlock, /warmAsteroidInstanceKeys\(this\._asteroidInstancePool, asteroidPoolWarmResources\(\)\)/);
  assert.match(runBlock, /collectInstancePoolCompileRoots\(scene\)/);
  // The authored debris-rock family rides along: every arena mints authored geology the
  // sector recipe cannot name.
  assert.match(runBlock, /ROCK_BODIES/);
  // Post resources: the cook's opening.postResources row.
  // PLAY joins the same in-flight work: pending promises register in _rosterPrewarmPending,
  // which the cook's settle hold covers — no duplicate compiles. One tracker owns that
  // registration for every warm (roster, door-staged top-up, menu scene).
  assert.match(runBlock, /this\._trackRosterPrewarm\(promise, label\)/);
  const trackDef = RENDERER_SOURCE.indexOf('_trackRosterPrewarm(promise, label = \'warm\') {');
  assert.ok(trackDef > 0, 'the shared tracker exists');
  assert.match(RENDERER_SOURCE.slice(trackDef, trackDef + 600), /this\._rosterPrewarmPending\.add\(settled\)/);
  // Pacing: the menu-dwell budget is the shared paced ledger + browser yields — no
  // synchronous waits anywhere in the cohort.
  assert.match(runBlock, /PACED_FRAME_BUDGET_MS/);
  assert.match(runBlock, /await yieldToBrowser\(\)/);
});

test('the debris-rock family request covers all authored geology bodies', () => {
  assert.equal(ROCK_BODIES.length, 24, '8 substances x 3 size classes');
  const subs = new Set(ROCK_BODIES.map((body) => body.substance));
  for (const sub of ['metallic_ore', 'silicate', 'ice', 'slag', 'crystal', 'reef_metal', 'cooked_rock', 'junk']) {
    assert.ok(subs.has(sub), `arena debris substance ${sub} stays covered`);
  }
});

test('ordinary Swarm adopts the roster warm and stops a still-building scene warm at the veil', () => {
  const roster = { root: new THREE.Group(), swarmScoped: true, waveBase: 1 };
  const room = { root: new THREE.Group(), sectorId: 'sector_helios_prime', building: true };
  const owner = menuOwner({
    state: { mode: 'loading', run: { kind: 'survival', ruleset: 'swarm', phase: 'draft', wave: 0 } },
    _earlyCrucibleWarm: roster,
    _menuSwarmSceneWarm: room,
    _rosterPrewarmRoots: [roster.root, room.root],
    _beginCrucibleBoundedRosterWarm() {},
    _topUpEarlyCrucibleWarmPlayerSpec() {},
  });
  owner.scene.add(roster.root, room.root);

  owner._beginEarlyCrucibleRosterWarm();

  assert.equal(owner._earlyCrucibleWarm, roster);
  // LOAD-2: a scene/rock warm still decoding when the veil takes the screen would ride into
  // the cook as hidden roots and pending admissions. Its finished programs are already in the
  // driver cache, so the launch stops the remainder instead of paying for it.
  assert.equal(owner._menuSwarmSceneWarm, null, 'the unfinished scene warm is stopped at the veil');
  assert.equal(room.building, false);
  assert.equal(room.root.parent, null);
});

test('a cooked Swarm sector restart does not rebuild the hidden roster', () => {
  const sectorId = 'sector_helios_prime';
  for (const [cooked, contextLost, expected] of [[sectorId, false, 0], [sectorId, true, 1], ['other', false, 1]]) {
    let starts = 0;
    const owner = menuOwner({
      state: { mode: 'loading', world: { currentSectorId: sectorId },
        run: { kind: 'survival', ruleset: 'swarm', arenaId: 'helios_core', phase: 'draft', wave: 0 } },
      _sessionLiveSectorCookedId: cooked,
      _contextLost: contextLost,
      _beginCrucibleBoundedRosterWarm() { starts += 1; return null; },
    });
    owner._beginEarlyCrucibleRosterWarm();
    assert.equal(starts, expected);
  }
});

test('a checkpoint armory keeps a warm scoped to the bought round', () => {
  const roster = { root: new THREE.Group(), swarmScoped: true, waveBase: 11 };
  const owner = menuOwner({
    state: {
      mode: 'loading',
      run: { kind: 'survival', ruleset: 'swarm', phase: 'draft', wave: 10, telemetry: { startWave: 11 } },
    },
    _earlyCrucibleWarm: roster,
    _rosterPrewarmRoots: [roster.root],
    _beginCrucibleBoundedRosterWarm() {},
    _topUpEarlyCrucibleWarmPlayerSpec() {},
  });
  owner.scene.add(roster.root);

  owner._beginEarlyCrucibleRosterWarm();

  assert.equal(owner._earlyCrucibleWarm, roster);
});

test('a door-staged warm tops up the player hull without a track of its own (release smoke 12-14)', async () => {
  // The title stages the warm object; it never carried warm.track, so the top-up threw
  // "e.track is not a function" and the player hull composed inside the first round.
  let upgradeCalls = 0;
  const shipGroup = new THREE.Group();
  shipGroup.userData.requestAuthoredUpgrade = () => { upgradeCalls += 1; return Promise.resolve({ status: 'ready' }); };
  const staged = {
    root: new THREE.Group(), playerSpecDefId: 'ship_kestrel', shipSpecs: [], boundaryKicks: [],
    pendingAttachments: [], launchHullFiles: new Set(), building: true,
  };
  const owner = menuOwner({
    vf: { build: () => shipGroup },
    state: {
      mode: 'loading', render: {}, entityList: [], world: { currentSectorId: 'sector_helios_prime' },
      player: { ownedShips: [{ defId: 'ship_wasp' }], activeShipIndex: 0 },
    },
  });
  assert.equal(typeof staged.track, 'undefined', 'the staged warm has no track of its own');
  assert.doesNotThrow(() => owner._topUpEarlyCrucibleWarmPlayerSpec(staged));
  assert.equal(staged.playerSpecDefId, 'ship_wasp', 'the resolved player hull joined the warm');
  assert.equal(staged.boundaryKicks.length, 1, 'its authored compose was kicked');
  assert.equal(upgradeCalls, 1);
  assert.equal(owner._rosterPrewarmPending.size, 1, 'the kick rides the shared settle hold');
  await Promise.all([...owner._rosterPrewarmPending]);
});
