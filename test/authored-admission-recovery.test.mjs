import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { captureFittedLife } from '../src/render/appearanceAdmissionReceipt.js';
import { admitAuthoredAssetTask } from '../src/render/assetLoader.js';
import { adventureGateRecipe } from '../src/runtime/adventureGateRecipes.js';
import {
  admissionOwnerInactive,
  authoredUpgradePriority,
  bindAuthoredPartsRuntime,
  boundaryLiveEntity,
  AUTHORED_ADMISSION_RETRY_BASE_DELAY_MS,
  AUTHORED_ADMISSION_RETRY_MAX,
  createFoundryFlightPreparationEntity,
  isAdventureEntryGate,
  markAuthoredBoundaryForReadmission,
  promoteReadableAdmission,
  retryFailedAuthoredAdmission,
  residencyOptionsForBoundary,
} from '../src/render/partsLibrary.js';
import { createOpeningLoadingAdmission } from '../src/render/pipelineReadiness.js';
import { assertCompleteAppearanceAdmission } from '../src/render/renderer.js';
import { shouldSubmitEntityMesh } from '../src/render/entityMeshVisibility.js';

import { vfx } from '../src/render/vfx.js';

test('a title specimen can finish its upload during Adventure handover, but only in its original warm group', async t => {
  const scene = new THREE.Scene(), renderer = {};
  const stock = new THREE.Group(), specimen = new THREE.Group(), live = new THREE.Group();
  stock.userData.rosterPrewarm = 'opening-species-warm';
  stock.userData.warmBuilding = true;
  stock.add(specimen);
  scene.add(stock, live);
  const entity = { id: 'opening-warm:wreck:0', alive: true, type: 'wreck' };
  let pending;
  const state = { mode: 'menu', run: null, render: {
    renderer, admissionRunGeneration: 8,
    prepareAuthoredGpuResidency(_root, { isActive }) { pending = isActive; },
  } };
  t.after(bindAuthoredPartsRuntime(renderer, scene, () => state));
  const ordinary = residencyOptionsForBoundary({ ...entity, id: 12 }, live, renderer);
  const options = residencyOptionsForBoundary(entity, specimen, renderer);
  await options.prepareAuthoredGpuResidency(specimen);
  const detached = new THREE.Group();
  const { stockMounted } = pending.ownerKey;
  const packageLife = captureFittedLife(state, detached, null, null, stockMounted);
  const liveLife = captureFittedLife(state, live, null);
  assert.equal(pending(), true);
  state.mode = 'loading';
  state.run = { kind: 'adventure' };
  assert.equal(ordinary.isResidencyOwnerActive(), false);
  assert.equal(pending(), true, 'the title group still owns the queued upload');
  assert.equal(packageLife.current(), true, 'the inner upload shares the title handover');
  assert.equal(liveLife.current(), false, 'an ordinary live root still belongs to its run');
  scene.remove(stock);
  assert.equal(pending(), false);
  assert.equal(packageLife.current(), false);
  scene.add(stock);
  stock.userData.warmBuilding = false;
  assert.equal(pending(), false);
  assert.equal(packageLife.current(), false);
  stock.userData.warmBuilding = true;
  state.render.admissionRunGeneration++;
  assert.equal(pending(), false);
  assert.equal(packageLife.current(), false);
});

test('an upload identifies its stale attachment even when the actor and run are still live', () => {
  const entity = { id: 531, occupantGeneration: 1, alive: true };
  const state = { render: {}, world: {}, entities: new Map([[entity.id, entity]]) };
  const root = new THREE.Group(), subject = new THREE.Group(), draw = new THREE.Group();
  root.userData.presentationEntityId = entity.id;
  root.userData.presentationOccupantGeneration = 1;
  root.add(subject);
  subject.add(draw);
  const life = captureFittedLife(state, subject);
  const check = (reason, item) => {
    assert.equal(life.current(item), reason === null);
    assert.equal(life.invalidatedBy(item), reason);
  };
  check(null, draw);
  subject.remove(draw);
  check('draw-detached', draw);
  check(null);
  root.remove(subject);
  check('attachment');
  root.add(subject);
  root.userData.presentationOccupantGeneration++;
  check('binding');
  root.userData.presentationOccupantGeneration--;
  root.userData.loadoutFingerprint = 'refit';
  check('outfit');
  delete root.userData.loadoutFingerprint;
  entity.appearanceRevision = 2;
  check('appearance');
  entity.occupantGeneration++;
  check('occupant');
  state.entities.set(entity.id, { ...entity });
  check('entity');
  state.world.enterSerial = 1;
  check('run-or-world');
});

function freshRuntime() {
  return { assets: new Map(), failures: new Map(), retiring: false };
}

test('title stock joins the shared table and uploads only its own body', async () => {
  const previousWindow = globalThis.window;
  const entity = { id: 1, type: 'ship', alive: true };
  const stock = createFoundryFlightPreparationEntity(entity);
  const authored = new THREE.Group();
  const submissions = [];
  const calls = [];
  const state = { mode: 'menu', render: { renderer: {} } };
  Object.assign(state.render, {
    isRequiredOpeningEntity: () => state.mode === 'loading',
    compileObjectPipelines: (subject, options) => {
      calls.push({ leg: 'compile', ...options });
      if (subject !== authored) return { skipped: false };
      assert.equal(options.urgent, true);
      submissions.push({ subjects: [subject], options });
      return { skipped: false };
    },
    prepareAuthoredGpuResidency: (_subject, options) => {
      calls.push({ leg: 'upload', ...options });
      return { skipped: false };
    },
    touchSubjectExactTarget: (_subject, options) => {
      calls.push({ leg: 'touch', ...options });
      return { skipped: false };
    },
  });
  globalThis.window = { SF: { state } };
  try {
    const reserve = residencyOptionsForBoundary(stock, new THREE.Group(), state.render.renderer);
    await reserve.prepareAuthoredPipelines(authored);
    await reserve.prepareAuthoredGpuResidency(authored, { unSliced: true });
    await reserve.touchAuthoredExactTarget(authored);
    assert.equal(submissions.length, 1);
    assert.deepEqual(submissions[0].subjects, [authored]);
    assert.equal(submissions[0].options.menuSliced, true);
    assert.deepEqual(calls.map(({ leg, menuSliced }) => [leg, menuSliced]), [
      ['compile', true], ['upload', true], ['touch', true],
    ]);
    assert.equal(calls[1].unSliced, false);

    const other = residencyOptionsForBoundary(entity, new THREE.Group(), state.render.renderer);
    await other.prepareAuthoredPipelines(new THREE.Group());
    assert.equal(calls[3].urgent, false);
    assert.equal(calls[3].menuSliced, undefined);

    state.mode = 'loading';
    await reserve.prepareAuthoredPipelines(new THREE.Group());
    await reserve.touchAuthoredExactTarget(authored);
    assert.equal(calls[4].openingRequired, true);
    assert.equal(calls[4].menuSliced, undefined);
    assert.equal(calls[5].strict, true);
    assert.equal(calls[5].menuSliced, undefined);
  } finally {
    state.mode = 'loading';
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test('required loading admission tracks its timeout retry until the same owner is ready', async () => {
  const previousWindow = globalThis.window;
  const entity = { id: 1, type: 'ship', alive: true };
  const boundary = new THREE.Group(), authored = new THREE.Group();
  let releaseYield;
  const yielding = new Promise((resolve) => { releaseYield = resolve; });
  let calls = 0, tracks = 0;
  const cohort = createOpeningLoadingAdmission({ entities: [entity], isRequired: () => true });
  const state = { mode: 'loading', render: {
    renderer: {}, admissionRunGeneration: 1,
    isRequiredOpeningEntity: () => true,
    trackOpeningLoadingWork: (_entity, promise) => { tracks++; return cohort.track(promise); },
    yieldToNextPresent: () => yielding,
    compileObjectPipelines: async (root, options) => {
      assert.equal(root, authored);
      assert.equal(options.openingRequired, true);
      if (++calls === 1) assertCompleteAppearanceAdmission([{ readinessTimedOut: true }]);
      return { skipped: false };
    },
  } };
  globalThis.window = { SF: { state } };
  try {
    const options = residencyOptionsForBoundary(entity, boundary, state.render.renderer);
    const pending = options.prepareAuthoredPipelines(authored);
    const drain = cohort.drain();
    let settled = false;
    drain.then(() => { settled = true; });
    await Promise.resolve(); await Promise.resolve();
    assert.equal(calls, 1);
    assert.equal(settled, false);
    assert.equal(tracks, 1, 'the outer attempt chain is tracked once');
    releaseYield();
    assert.deepEqual(await pending, { skipped: false });
    await drain;
    assert.equal(calls, 2);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test('a loading timeout does not retry a replaced owner or an unrelated failure', async () => {
  const previousWindow = globalThis.window;
  const entity = { id: 1, type: 'ship', alive: true };
  const boundary = new THREE.Group();
  let releaseYield, calls = 0;
  const yielding = new Promise((resolve) => { releaseYield = resolve; });
  const state = { mode: 'loading', render: {
    renderer: {}, admissionRunGeneration: 1,
    isRequiredOpeningEntity: () => true,
    yieldToNextPresent: () => yielding,
    compileObjectPipelines: async () => {
      calls++;
      assertCompleteAppearanceAdmission({ readinessTimedOut: true });
    },
  } };
  globalThis.window = { SF: { state } };
  try {
    const options = residencyOptionsForBoundary(entity, boundary, state.render.renderer);
    const pending = options.prepareAuthoredPipelines(new THREE.Group());
    const rejected = assert.rejects(pending, { name: 'AbortError' });
    await Promise.resolve(); await Promise.resolve();
    state.render.admissionRunGeneration++;
    releaseYield();
    await rejected;
    assert.equal(calls, 1);
    state.render.compileObjectPipelines = async () => { calls++; throw new Error('compile broke'); };
    const next = residencyOptionsForBoundary(entity, boundary, state.render.renderer);
    await assert.rejects(next.prepareAuthoredPipelines(new THREE.Group()), /compile broke/);
    assert.equal(calls, 2);
    calls = 0;
    state.render.compileObjectPipelines = async () => {
      calls++;
      assertCompleteAppearanceAdmission({ readinessTimedOut: true });
    };
    const capped = residencyOptionsForBoundary(entity, boundary, state.render.renderer);
    await assert.rejects(capped.prepareAuthoredPipelines(new THREE.Group()), { code: 'SF_PIPELINE_READINESS_TIMEOUT' });
    assert.equal(calls, AUTHORED_ADMISSION_RETRY_MAX);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test('Adventure entry stages only the current sector’s canonical standard gate lives', () => {
  const recipe = adventureGateRecipe(1_130_000_001);
  const gate = { id: 123, type: recipe.type, radius: recipe.radius, factionId: recipe.factionId,
    occupantGeneration: 8, alive: true, data: { ...recipe.data } };
  const state = { world: { currentSectorId: recipe.data.homeSectorId } };
  assert.equal(isAdventureEntryGate(gate, state), true);
  assert.equal(isAdventureEntryGate({ ...gate, occupantGeneration: 0 }, state), false);
  assert.equal(isAdventureEntryGate({ ...gate, data: { ...gate.data, isWormhole: true } }, state), false);
  assert.equal(isAdventureEntryGate({ ...gate, data: { ...gate.data, placeScale: 1 } }, state), false);
  state.world.currentSectorId = gate.data.gateTo;
  assert.equal(isAdventureEntryGate(gate, state), false);
});

test('a loading gate admission takes readable priority from the packet that owns its exact boundary', () => {
  const previousWindow = globalThis.window;
  const boundary = new THREE.Group();
  const gate = { id: 123, type: 'station', occupantGeneration: 8, pos: { x: 2388, z: 1592 },
    data: { isGate: true, sectorId: 'helios' } };
  const actor = { ...gate, mesh: boundary, activity: { presentationTier: 'R0_GLASS' } };
  const view = { active: true, epoch: 1, entities: new Map([[gate.id, actor]]), owns: () => true };
  const state = { mode: 'flight', world: { currentSectorId: 'helios' },
    entities: new Map([[gate.id, gate]]), render: { combatActors: view } };
  Object.assign(boundary.userData, { presentationEntityId: gate.id,
    presentationOccupantGeneration: gate.occupantGeneration, combatActorEpoch: view.epoch,
    admissionEpoch: 3 });
  const job = { boundary, entity: actor, options: { admissionEpoch: 3 }, isAdmissionOwnerActive: () => true };
  globalThis.window = { SF: { state } };
  try {
    assert.equal(promoteReadableAdmission(job), true, 'packet-owned gates do not need structural object identity');
    job.entity = gate;
    job.options.admissionVisible = false;
    assert.equal(promoteReadableAdmission(job), true, 'the same in-flight job may predate packet binding');
    assert.equal(job.options.admissionVisible, true);
    const readablePriority = authoredUpgradePriority(job);

    const routeJob = { ...job, options: { admissionEpoch: 3 } };
    actor.activity = null;
    state.nav = { autopilot: { active: true, target: { ...gate.pos } } };
    const arrivalPriority = authoredUpgradePriority(routeJob);
    assert.equal(arrivalPriority, 1.25, 'an exact route target earns the arrival rank before first glass');
    assert.ok(readablePriority < arrivalPriority, 'a promoted visible gate takes precedence over an off-glass arrival');
    state.nav.autopilot.target.x++;
    assert.notEqual(authoredUpgradePriority(routeJob), 1.25, 'a nearby point does not claim this gate');
    state.nav.autopilot.target.x--;
    view.epoch++;
    assert.equal(promoteReadableAdmission(routeJob), false, 'an old boundary cannot borrow a new packet epoch');
    assert.notEqual(authoredUpgradePriority(routeJob), 1.25);
    boundary.userData.combatActorEpoch = view.epoch;
    actor.occupantGeneration++;
    assert.equal(promoteReadableAdmission(routeJob), false, 'a recycled id cannot borrow the new life');
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test('only the current packet ship can promote its own on-screen admission', t => {
  const scene = new THREE.Scene(), boundary = new THREE.Group(), renderer = {};
  scene.add(boundary);
  const mirror = { id: 343, type: 'ship', alive: true, occupantGeneration: 351, presentationAdmission: 'pending' };
  const actor = { ...mirror, worldEpoch: 7, mesh: boundary, activity: { presentationTier: 'R0_GLASS' } };
  const view = { active: true, epoch: 7, entities: new Map([[343, actor]]), owns: (id, life) => id === 343 && life === 351 };
  const state = { mode: 'flight', entities: new Map([[343, mirror]]), render: { renderer, scene, combatActors: view } };
  t.after(bindAuthoredPartsRuntime(renderer, scene, () => state));
  Object.assign(boundary.userData, { presentationEntityId: 343, presentationEntityType: 'ship',
    presentationOccupantGeneration: 351, combatActorEpoch: 7, admissionEpoch: 3 });
  const attempt = (epoch = 3) => promoteReadableAdmission({
    boundary, entity: actor, options: { admissionEpoch: epoch }, isAdmissionOwnerActive: () => true,
  });
  assert.equal(attempt(), true);
  assert.equal(actor.presentationAdmission, 'pending');
  assert.equal(mirror.presentationAdmission, 'pending');
  assert.equal(attempt(2), false);
  for (const [object, key, value] of [
    [actor, 'activity', null], [actor, 'alive', false], [actor, 'mesh', new THREE.Group()],
    [actor, 'occupantGeneration', 352], [view, 'epoch', 8], [view, 'owns', () => false],
    [view, 'entities', new Map([[343, { ...actor }]])], [state.render, 'scene', new THREE.Scene()],
  ]) {
    const original = object[key];
    object[key] = value;
    assert.equal(attempt(), false, key);
    object[key] = original;
  }
});

test('captured admission cannot resolve a recycled id into another native owner', () => {
  const previousWindow = globalThis.window;
  const old = { id: 343, type: 'ship', occupantGeneration: 1, alive: false };
  const next = { id: 343, type: 'ship', occupantGeneration: 2, alive: true };
  const boundary = new THREE.Group();
  Object.assign(boundary.userData, { presentationEntityId: 343,
    presentationEntityType: 'ship', presentationOccupantGeneration: 1 });
  globalThis.window = { SF: { state: { entities: new Map([[343, next]]) } } };
  try {
    assert.strictEqual(boundaryLiveEntity(boundary, old), old);
    assert.equal(admissionOwnerInactive({}, boundaryLiveEntity(boundary, old)), true);
    assert.equal(next.presentationAdmission, undefined, 'the successor receives no stale verdict');
    boundary.userData.presentationOccupantGeneration = 2; // Explicit renderer restore bind.
    assert.strictEqual(boundaryLiveEntity(boundary, old), next);
    next.type = 'asteroid';
    assert.strictEqual(boundaryLiveEntity(boundary, old), old,
      'a type-changing slot cannot borrow the captured ship callback');
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test('a settled-null authored task evicts itself so the next request refetches', async () => {
  const runtime = freshRuntime();
  let calls = 0;
  const first = admitAuthoredAssetTask(runtime, 'u::s', () => {
    calls++;
    runtime.failures.set('u::s', new Error('transient fetch'));
    return Promise.resolve(null);
  });
  assert.equal(await first, null);
  assert.equal(runtime.assets.has('u::s'), false,
    'a failed task must not stay cached — it would resolve null for every later owner');

  const second = admitAuthoredAssetTask(runtime, 'u::s', () => {
    calls++;
    return Promise.resolve({ ok: true });
  });
  assert.deepEqual(await second, { ok: true });
  assert.equal(calls, 2, 'the re-request runs a fresh task instead of inheriting the miss');
  assert.equal(runtime.assets.get('u::s'), second, 'a successful task stays cached');
  assert.equal(runtime.failures.has('u::s'), false,
    'a healed key clears its recorded failure diagnostic');
});

test('a late-settling stale task cannot evict a newer admission under the same key', async () => {
  const runtime = freshRuntime();
  let resolveA;
  const a = admitAuthoredAssetTask(runtime, 'k::*', () => new Promise((resolve) => {
    resolveA = resolve;
  }));
  await Promise.resolve(); // admit defers the factory one microtask so retirement owns it first
  runtime.assets.delete('k::*'); // invalidation re-admits under the same key
  const b = admitAuthoredAssetTask(runtime, 'k::*', () => Promise.resolve('fresh'));
  resolveA(null);
  await a;
  await Promise.resolve();
  assert.equal(runtime.assets.get('k::*'), b,
    'only the exact cached task may evict itself — a stale miss must not erase a re-admission');
});

function failedBoundary(status) {
  const boundary = new THREE.Group();
  boundary.userData.authoredAssetState = status;
  boundary.userData.authoredVisualRoot = 'none-build-failed';
  boundary.userData.authoredUpgradePromise = Promise.resolve({ status });
  return boundary;
}

test('an invisible terminal admission rearms once per backoff window', () => {
  const boundary = failedBoundary('unavailable');
  assert.equal(retryFailedAuthoredAdmission(boundary, 1000), true);
  assert.equal(boundary.userData.authoredAssetState, 'awaiting-authored-admission');
  assert.equal(boundary.userData.authoredUpgradePromise, undefined,
    'the settled promise must clear or requestAuthoredUpgrade would replay it verbatim');
  assert.equal(boundary.userData.authoredAdmissionRetryCount, 1);

  boundary.userData.authoredAssetState = 'unavailable';
  assert.equal(retryFailedAuthoredAdmission(boundary, 1500), false,
    'inside the backoff window the boundary stays terminal');
  assert.equal(
    retryFailedAuthoredAdmission(boundary, 1000 + AUTHORED_ADMISSION_RETRY_BASE_DELAY_MS + 1),
    true,
    'after the window the poll rearms it for another attempt',
  );
  assert.equal(boundary.userData.authoredAdmissionRetryCount, 2);
});

test('a "must be retained" instance throw classifies as the owner-lifecycle race, not unavailability', () => {
  // D72: place admission lost the boundary-owner retain between load and instancing, and the
  // "must be retained before creating a flight instance" guard landed the boundary at
  // 'unavailable' — an invisible Helios trade hub for the whole bounded retry window. The throw
  // is the owner-inactive race one step downstream; a live boundary must re-request, not strand.
  const live = { alive: true };
  assert.equal(admissionOwnerInactive({}, live,
    new Error('Render package sf.render.helios-trade-hub must be retained before creating a flight instance.')), true);
  assert.equal(admissionOwnerInactive({}, live,
    new Error('Render package sf.render.kestrel must be retained before creating an instance.')), true);
  assert.equal(admissionOwnerInactive({}, live,
    new Error('Render package sf.render.jump-ring residency owner has been released.')), true,
    'a warm jump ring can lose its external lease between Swarm and the Adventure opening');
  assert.equal(admissionOwnerInactive({}, live,
    new Error('Render package sf.render.kestrel could not retain flight instance residency.')), false,
    'a retain-refusal is a different verdict — it stays a real failure');
  assert.equal(admissionOwnerInactive({}, live, new Error('geometry exploded')), false);
});

test('admission retries are bounded and never churn a visible fallback', () => {
  const boundary = failedBoundary('unavailable');
  let t = 0;
  for (let i = 0; i < AUTHORED_ADMISSION_RETRY_MAX; i++) {
    assert.equal(retryFailedAuthoredAdmission(boundary, t), true, `attempt ${i + 1}`);
    boundary.userData.authoredAssetState = 'unavailable';
    t += AUTHORED_ADMISSION_RETRY_BASE_DELAY_MS * (2 ** i) + 1;
  }
  assert.equal(retryFailedAuthoredAdmission(boundary, t + 1e9), false,
    'after the cap the verdict stays terminal — a missing asset is not a spinner');

  const readable = failedBoundary('fallback-after-error');
  readable.userData.authoredReadableFallbackRetained = true;
  assert.equal(retryFailedAuthoredAdmission(readable, 0), false,
    'a procedural hull already on screen is never swapped in late by the retry path');

  const authored = failedBoundary('authored');
  assert.equal(retryFailedAuthoredAdmission(authored, 0), false);
});

test('a lifecycle readmission starts a new episode with a fresh retry budget', () => {
  const boundary = failedBoundary('unavailable');
  let t = 0;
  for (let i = 0; i < AUTHORED_ADMISSION_RETRY_MAX; i++) {
    assert.equal(retryFailedAuthoredAdmission(boundary, t), true, `attempt ${i + 1}`);
    boundary.userData.authoredAssetState = 'unavailable';
    t += AUTHORED_ADMISSION_RETRY_BASE_DELAY_MS * (2 ** i) + 1;
  }
  assert.equal(retryFailedAuthoredAdmission(boundary, t + 1e9), false,
    'the spent episode stays terminal — a missing asset is not a spinner');

  // An owner-inactive recook re-arms the same boundary for a NEW episode: the next failure
  // verdict must get the designed bounded budget again instead of inheriting the spent one.
  markAuthoredBoundaryForReadmission(boundary, 'owner-inactive');
  assert.equal(boundary.userData.authoredAdmissionRetryCount, undefined);
  assert.equal(boundary.userData.authoredAdmissionNextRetryAt, undefined);

  boundary.userData.authoredAssetState = 'unavailable';
  assert.equal(retryFailedAuthoredAdmission(boundary, t + 2e9), true,
    'the post-readmission failure retries instead of stranding the entity invisible');
  assert.equal(boundary.userData.authoredAdmissionRetryCount, 1);
});

test('the retry re-arm keeps its own count so the per-episode cap still bounds churn', () => {
  const boundary = failedBoundary('unavailable');
  assert.equal(retryFailedAuthoredAdmission(boundary, 1000), true);
  assert.equal(boundary.userData.authoredAdmissionRetryCount, 1,
    'a transient-admission-retry mark must not refund the attempt it just spent');
  assert.equal(boundary.userData.authoredReadmissionReason, 'transient-admission-retry');
});

test('authored work keeps a visible contact drawn until its replacement is ready', () => {
  assert.equal(shouldSubmitEntityMesh({ onLiveGlass: true, authoredPending: true }), true,
    'a pending upgrade cannot hide a visible hull');
  assert.equal(shouldSubmitEntityMesh({ onLiveGlass: false, authoredPending: true, resolvingMarker: true }), false,
    'the marker cannot override the actual camera');
  assert.equal(shouldSubmitEntityMesh({ onLiveGlass: true, authoredPending: true, resolvingMarker: true }), true);
  assert.equal(shouldSubmitEntityMesh({ authoredPending: true, resolvingMarker: true, isPlayer: true }), true);
});

const DT = 1 / 60;

function plumeFleetStub() {
  return {
    findShip: () => ({
      alive: true, isPlayer: true, socketCount: 1, entityId: 1, profileId: 'p',
      driveState: { plumeDrive: 1, boostBlend: 0 },
      sockets: [{}],
    }),
    familyPlume: () => ({
      eventLights: { updateMain: () => ({ lights: [{}] }) },
      pool: { _presentation: { eventLightScale: 1 } },
    }),
  };
}

function plumePlayer(visualRoot) {
  return {
    id: 1, type: 'ship', alive: true,
    view: { root: { userData: { authoredVisualRoot: visualRoot } } },
  };
}

test('the player plume event light only runs while a hull is published', () => {
  let released = 0;
  const fake = {
    _energy: { fleet: plumeFleetStub() },
    _releasePlayerPlumeEventLight() { released++; },
    _upsertPlayerPlumeEventLight: (light) => !!light,
  };
  // Pending and failed admissions publish no hull — the light must not burn at the entity pose.
  for (const root of ['none-pending-admission', 'none-build-failed']) {
    assert.equal(vfx._syncPlayerPlumeEventLight.call(fake, plumePlayer(root)), false, root);
  }
  assert.equal(released, 2, 'each unpublished frame releases the pooled light slot');
  // A committed hull drives the light normally.
  assert.equal(vfx._syncPlayerPlumeEventLight.call(fake, plumePlayer('authored-root')), true);
  assert.equal(released, 2, 'a published hull is not gated off');
});



test('a clockless retry (swarm warm re-kick) shares the poll clock, so the backoff holds', (t) => {
  // Mid-session clock: far past one backoff window from t=0.
  t.mock.method(performance, 'now', () => 1e6);
  const boundary = failedBoundary('unavailable');
  // Re-kick path passes no clock.
  assert.equal(retryFailedAuthoredAdmission(boundary), true);
  boundary.userData.authoredAssetState = 'unavailable';
  // The residency poll a frame later passes performance.now(); it must still be inside the window.
  assert.equal(retryFailedAuthoredAdmission(boundary, 1e6 + 300), false,
    'a clockless stamp near t=0 let every later poll bypass the backoff');
  assert.equal(boundary.userData.authoredAdmissionRetryCount, 1);
});
