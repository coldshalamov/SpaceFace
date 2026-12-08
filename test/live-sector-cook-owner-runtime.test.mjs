import { stageLoadSession } from '../src/core/loadSession.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setImmediate as nextTurn } from 'node:timers/promises';
import * as THREE from 'three';
import { revealSubjectWithAncestors } from '../src/render/compilePresentSlice.js';
import { touchSubjectOnExactTarget, retryPendingExactTouch } from '../src/render/openingGpuAdmission.js';
import { isRetiredRigidOpaqueBatch, retireDisposedRigidOpaqueBatchBeforeSceneDraw } from '../src/render/rigidOpaqueBatch.js';
import { createPhaseBlinkPresentation } from '../src/render/phaseBlinkPresentation.js';
import { PersistentCombatBeamPool } from '../src/render/combat/persistentBeams.js';
import { ArcadeStructuralFx } from '../src/render/combat/arcadeStructuralFx.js';
import { collectFirstFlightEffectRoots } from '../src/render/latePipelineAdmission.js';
import { clearStaleFlightStockReserve, isAdventureEntryGate, isFirstFlightCookEntity, isInitialAuthoredCompositionEntity, resumeAuthoredUpgradeQueueForLoadingHulls } from '../src/render/partsLibrary.js';
import { createFoundrySet, isFoundrySetEntry } from '../src/render/arenaSets/foundrySet.js';
import { arenaStageRunForEntry } from '../src/render/arenaSets/arenaStageSet.js';
import { adventureTrafficVisualReserveRows, FIRST_ADVENTURE_TRAFFIC_KEY } from '../src/runtime/adventureTrafficRecipes.js';
import { representativeCombatActorRecipe, representativeCombatRecipeForEntity } from '../src/runtime/representativeCombatActors.js';
import * as lifecycleHelpers from '../src/core/sectorEnterDefer.js';
import { isKeepGpuOpeningFoundryTap, openingLoadPolicy } from '../src/render/openingLoadPolicy.js';
import { collectStartupAdmissionResourcesSteps, collectStartupGeometries, collectUnresidentInstancedDrawablesSteps } from '../src/render/startupGpuResidency.js';
import { stampGeometryGpuResident } from '../src/render/residencyManager.js';
import { retainPackageGeometryCpu } from '../src/render/packageCpuDetach.js';
import { createOpeningLoadingAdmission, createSlicedYield, observePipelineAdmission, prepareMobileOpeningFirstPicture, renderWorkProgressMark, waitForOpeningFirstPicture } from '../src/render/pipelineReadiness.js';
import { createCatalogStationRestore } from '../src/save/catalogStationRestore.js';
import { createBus } from '../src/core/eventBus.js';
import { createRunState } from '../src/core/runState.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { createDomainDiffer } from '../scripts/lib/simReadModel.mjs';
import { beginBootWork } from '../src/core/bootWork.js';
import { FOUNDRY_ARENA_ID } from '../src/systems/swarmArena.js';
import { createSwarmFloorDirector } from '../src/systems/swarmFloor.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import {
  combineOpeningProducerCensuses,
  createOpeningProducerCensus,
  createOpeningSubmissionPlan,
} from '../src/render/openingSubmissionPlan.js';
import { getLoadSession } from '../src/core/loadSession.js';
// Source-slice tests evaluate renderer code with `new Function`; the slice reads this global.
globalThis.getLoadSession = getLoadSession;
const require = createRequire(import.meta.url);
const { parse } = require(require.resolve('@babel/parser', { paths: [process.env.SPACEFACE_DEPS_ROOT || process.cwd()] }));
const source = readFileSync(process.env.ENTRY_SOURCE_RENDERER || new URL('../src/render/renderer.js', import.meta.url), 'utf8');
const ast = parse(source, { sourceType: 'module' });
let onSectorEnteredNode;
let subjectCompileFacadeNode;
let cookNode, pipelineNode, enterNode, guardNode, preflightNode, gpuNode, compileNode, openingCaptureNode, loadingNode, pictureNode, ownerInactiveTouchNode, ownerInactiveTouchCheckNode, ownerActiveAdmissionNode, touchSubmitNode, touchFacadeNode, groupTouchNode, settleTouchManyNode, admitSubjectNode, unreadyPipelineNode;
const rendererMethodNodes = new Map();
const cookStretchNodes = new Map();
const ownerActiveAdmissionMatches = [];
let geometryLeaseNode;
let adventureEntryTrafficNode;
let requiredOpeningNode;
function containsOwnedExactTouch(node) {
  if (!node || typeof node !== 'object') return false;
  if (node.type === 'CallExpression' && node.callee?.name === 'submitExactSubjectTouch'
      && node.arguments?.[0]?.name === 'subject'
      && node.arguments?.[1]?.type === 'MemberExpression'
      && node.arguments[1].object?.name === 'admissionOptions'
      && node.arguments[1].property?.name === 'isActive') return true;
  return Object.values(node).some(value => Array.isArray(value)
    ? value.some(containsOwnedExactTouch) : value?.type && containsOwnedExactTouch(value));
}
function walk(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'VariableDeclarator' && ['restartCookStretchAfterFrame', 'yieldBufferFrame', 'paceCookStretch'].includes(node.id?.name)) {
    cookStretchNodes.set(node.id.name, node.init);
  }
  if (node.type === 'FunctionDeclaration' && node.id?.name === 'appearanceAdmissionHasUnreadyPipeline') unreadyPipelineNode = node;
  if (node.type === 'FunctionDeclaration' && node.id?.name === 'isAdventureEntryTraffic') adventureEntryTrafficNode = node;
  if (node.type === 'VariableDeclarator' && node.id?.name === 'admitSubjectPipelines') admitSubjectNode = node.init;
  if (node.type === 'VariableDeclarator' && node.id?.name === 'withSubjectGeometryCpuLease') geometryLeaseNode = node.init;
  if (node.type === 'ObjectMethod' && ['_shadowDepthLight', '_shadowDepthEnabled', 'prepareOpeningFirstPicture',
    '_admitAdventureFlightStock', '_syncFoundrySet', '_touchPostRoute'].includes(node.key?.name)) {
    rendererMethodNodes.set(node.key.name, node);
  }
  if (node.type === 'ArrowFunctionExpression' && node.async
      && containsOwnedExactTouch(node)
      && source.slice(node.start, node.end).includes('admissionOptions.isActive(subject) !== true')) {
    ownerActiveAdmissionMatches.push(node);
  }
  if (node.type === 'AssignmentExpression' && node.left?.property?.name === 'runArrivalMaterialization') cookNode = node.right;
  if (node.type === 'VariableDeclarator' && node.id?.name === 'pipelinePrecompile') pipelineNode = node.init;
  if (node.type === 'VariableDeclarator' && node.id?.name === 'captureLiveSectorCookStale') guardNode = node.init;
  if (node.type === 'AssignmentExpression' && node.left?.property?.name === 'prepareLiveSectorBeforeFlight') preflightNode = node.right;
  if (node.type === 'AssignmentExpression' && node.left?.property?.name === 'cookLiveSceneGpu') gpuNode = node.right;
  if (node.type === 'AssignmentExpression' && node.left?.property?.name === 'captureOpeningSubmissionPlanSteps') openingCaptureNode = node.right;
  if (node.type === 'AssignmentExpression' && node.left?.property?.name === 'beginOpeningLoadingAdmission') loadingNode = node.right;
  if (node.type === 'AssignmentExpression' && node.left?.property?.name === 'isRequiredOpeningEntity') requiredOpeningNode = node.right;
  if (node.type === 'AssignmentExpression' && node.left?.property?.name === 'prepareOpeningFirstPicture') pictureNode = node.right;
  if (node.type === 'AssignmentExpression' && node.left?.property?.name === 'compileObjectPipelines') subjectCompileFacadeNode = node.right;
  if (node.type === 'VariableDeclarator' && node.id?.name === 'submitExactSubjectTouch') touchSubmitNode = node.init;
  if (node.type === 'VariableDeclarator' && node.id?.name === 'ownerInactiveTouchError') ownerInactiveTouchNode = node.init;
  if (node.type === 'VariableDeclarator' && node.id?.name === 'isOwnerInactiveTouchError') ownerInactiveTouchCheckNode = node.init;
  if (node.type === 'VariableDeclarator' && node.id?.name === 'touchExactTargetSubjects') groupTouchNode = node.init;
  if (node.type === 'ObjectProperty' && node.key?.name === 'touchMany'
      && source.slice(node.value.start, node.value.end).includes('settleDrawableSession')) settleTouchManyNode = node.value;
  if (node.type === 'AssignmentExpression' && node.left?.property?.name === 'touchSubjectExactTarget') touchFacadeNode = node.right;
  if (node.type === 'CallExpression' && node.callee?.name === 'onBus' && node.arguments?.[0]?.value === 'sector:enter') enterNode = node.arguments[1];
  if (node.type === 'VariableDeclarator' && node.id?.name === 'onSectorEntered') onSectorEnteredNode = node.init;
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object' && value.type) walk(value);
  }
}
walk(ast);
assert.equal(ownerActiveAdmissionMatches.length, 1,
  'expected exactly one async admitted-owner continuation with an owned exact-target touch');
[ownerActiveAdmissionNode] = ownerActiveAdmissionMatches;
assert.ok(cookNode && pipelineNode);
const cookCode = source.slice(cookNode.start, cookNode.end);
const pipelineCode = source.slice(pipelineNode.start, pipelineNode.end);
// OVH-04: the renderer names its sector-enter listener (a Swarm arena entry reuses it), so an
// identifier argument resolves to that listener's own definition.
if (enterNode?.type === 'Identifier' && enterNode.name === 'onSectorEntered' && onSectorEnteredNode) enterNode = onSectorEnteredNode;
const enterCode = source.slice(enterNode.start, enterNode.end);
const preflightCode = source.slice(preflightNode.start, preflightNode.end);
const gpuCode = source.slice(gpuNode.start, gpuNode.end);
const guardCode = guardNode ? source.slice(guardNode.start, guardNode.end) : null;
const openingCaptureCode = source.slice(openingCaptureNode.start, openingCaptureNode.end);
const loadingCode = source.slice(loadingNode.start, loadingNode.end);
const pictureCode = source.slice(pictureNode.start, pictureNode.end);
const touchSubmitCode = source.slice(touchSubmitNode.start, touchSubmitNode.end);
const touchFacadeCode = source.slice(touchFacadeNode.start, touchFacadeNode.end);
const ownerInactiveTouchCode = source.slice(ownerInactiveTouchNode.start, ownerInactiveTouchNode.end);
const ownerInactiveTouchCheckCode = source.slice(ownerInactiveTouchCheckNode.start, ownerInactiveTouchCheckNode.end);
const ownerActiveAdmissionCode = source.slice(ownerActiveAdmissionNode.start, ownerActiveAdmissionNode.end);
const groupTouchCode = source.slice(groupTouchNode.start, groupTouchNode.end);
const settleTouchManyCode = source.slice(settleTouchManyNode.start, settleTouchManyNode.end);
const rendererMethods = Object.fromEntries([...rendererMethodNodes].map(([name, node]) => [
  name,
  new Function('return ({' + source.slice(node.start, node.end) + '}).' + name)(),
]));
for (const name of ['_shadowDepthLight', '_shadowDepthEnabled', 'prepareOpeningFirstPicture']) {
  assert.equal(typeof rendererMethods[name], 'function', `expected the actual renderer ${name} owner method`);
}
function bindRendererOwnerMethods(owner) {
  owner._shadowSettingOn = false;
  owner._keyLight = null;
  owner._nocturne = null;
  owner._shadowDepthLight = rendererMethods._shadowDepthLight.bind(owner);
  owner._shadowDepthEnabled = rendererMethods._shadowDepthEnabled.bind(owner);
  owner.prepareOpeningFirstPicture = rendererMethods.prepareOpeningFirstPicture.bind(owner);
  owner._runRigidOpaqueBatchSpecimenWarm = async () => {};
}
const withSubjectGeometryCpuLease = new Function('retainPackageGeometryCpu', 'collectStartupGeometries',
  `return (${source.slice(geometryLeaseNode.start, geometryLeaseNode.end)});`)(retainPackageGeometryCpu, collectStartupGeometries);
function evaluate(code, owner, values) {
  const env = new Proxy(values, {
    has: (target, key) => key === 'withSubjectGeometryCpuLease' || key in target || key in globalThis,
    get: (target, key) => key === Symbol.unscopables ? undefined
      : key in target ? target[key] : key === 'withSubjectGeometryCpuLease' ? withSubjectGeometryCpuLease : globalThis[key],
  });
  return new Function('env', 'with (env) { return (' + code + '); }').call(owner, env);
}
function evaluateRendererMethod(name, owner, values) {
  const node = rendererMethodNodes.get(name);
  assert.ok(node, `expected the actual renderer ${name} owner method`);
  return evaluate(`({${source.slice(node.start, node.end)}}).${name}`, owner, values);
}
function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}

test('cook stretch charges only the current frame across real and microtask yields', async () => {
  const expression = (name) => {
    const node = cookStretchNodes.get(name);
    assert.ok(node, `missing renderer owner ${name}`);
    return source.slice(node.start, node.end);
  };
  const make = new Function('env', `with (env) {
    let cookStretchSliceAt = 0, cookStretchDebitAt = 0;
    const restartCookStretchAfterFrame = ${expression('restartCookStretchAfterFrame')};
    const yieldBufferFrame = ${expression('yieldBufferFrame')};
    const paceCookStretch = ${expression('paceCookStretch')};
    return { yieldBufferFrame, paceCookStretch };
  }`);
  for (const advancesFrame of [true, false]) {
    let time = 0, epoch = 1;
    const debits = [];
    const env = {
      cookNow: () => time, paceEpochNow: () => epoch,
      yieldBufferBase: async () => { if (advancesFrame) { time += 20; epoch++; } },
      bufferYieldStats: { count: 0, ms: 0 },
      pacedFrameSpend: () => 0, PACED_FRAME_BUDGET_MS: 4,
      notePacedFrameSpend: (value) => debits.push(value),
    };
    const owner = make(env);
    time = 3;
    await owner.yieldBufferFrame();
    time += advancesFrame ? 5 : 3;
    await owner.paceCookStretch();
    assert.deepEqual(debits, [advancesFrame ? 5 : 6],
      advancesFrame ? 'prior-frame wait is not charged again' : 'a microtask does not forgive same-frame work');
  }
});

test('actual best-effort admission neither touches nor stamps a timed-out compile and retries when ready', async () => {
  const subject = { userData: {} }, calls = [];
  let ready = false;
  const owner = { scene: {} };
  const values = {
    state: { mode: 'loading', render: {} }, cam: { obj: {} }, renderer: {},
    isRetiredRigidOpaqueBatch: () => false,
    openingStillBlocking: () => false,
    laneWarn: (...args) => { throw args[3] || new Error('unexpected admission warning'); },
    inFlightSubjectAdmissions: new Map(), pipelineAdmissions: {}, gpuResidencyAdmissions: {},
    compilePipelineSubject: () => Promise.resolve(ready ? { skipped: false } : { incomplete: true, readinessTimedOut: true }),
    preparePipelineSubjectResidency: async () => { calls.push('residency'); return { skipped: false }; },
    markSubjectPipelinesPending: (_subject, pending) => { subject.userData.pipelinesPending = pending; },
    reattachDetachedSubjectTextures: async () => {}, reattachDetachedSubjectGeometries: async () => {},
    refillPresentedCompressedUploads: async () => {}, collectStartupTextures: () => [],
    submitExactSubjectTouch: async () => { calls.push('touch'); return { drawnLeafIds: ['leaf'] }; },
    markAuthoredGeologyFallbackAdmitted: () => {},
    rememberOpeningPreparedLeaves: (root, drawnIds) => {
      assert.equal(root, subject);
      assert.deepEqual([...drawnIds], ['leaf']);
      calls.push('stamp');
    },
    observePipelineAdmission: (promise) => promise,
  };
  values.appearanceAdmissionHasUnreadyPipeline = evaluate(source.slice(unreadyPipelineNode.start, unreadyPipelineNode.end), owner, values);
  const admit = evaluate(source.slice(admitSubjectNode.start, admitSubjectNode.end), owner, values);
  const options = { openingRequired: true };
  const pending = await admit(subject, options);
  assert.equal(pending.incomplete, true);
  assert.equal(subject.userData.sfAdmittedOnce, undefined);
  assert.equal(subject.userData.pipelinesPending, false);
  assert.deepEqual(calls, []);
  ready = true;
  await admit(subject, options);
  assert.equal(subject.userData.sfAdmittedOnce, true);
  assert.deepEqual(calls, ['residency', 'touch', 'stamp']);
});

test('a keep-GPU restart gives required opening roots the strict deadline lane after release', () => {
  const owner = { _postOpeningPipelineAdmissionReleased: true };
  const compile = evaluate(source.slice(subjectCompileFacadeNode.start, subjectCompileFacadeNode.end), owner, {
    state: { mode: 'loading' },
    openingCohort: { frozen: false, extendBlocked() {} },
    openingSubjectIdentity: (subject) => subject.id,
    admitSubjectPipelines: (_subject, options) => options,
  });
  const required = { openingRequired: true, isActive: () => true };
  const stock = { foundryFlightReserve: true };
  assert.deepEqual(compile({ id: 'player' }, required), { ...required, urgent: true, strict: true });
  assert.strictEqual(compile({ id: 'reserve' }, stock), stock);
});

function queuedTouchFixture({ detached = false, failTouch = false, serialPacer = true } = {}) {
  const scene = new THREE.Scene(), root = new THREE.Group(); root.visible = false; scene.add(root);
  const leaf = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 2);
  leaf.visible = false; leaf.count = 0; leaf.geometry.setDrawRange(0, 0); root.add(leaf);
  const jobs = [], draws = [], warnings = [];
  const owner = { scene };
  const values = { renderer: {}, revealSubjectWithAncestors, cam: { obj: {} }, state: { mode: 'flight' },
    makeGpuQueuePacer: () => serialPacer ? ({ submit: (work, admission = {}) => new Promise((resolve, reject) => {
      jobs.push({
        work: () => typeof admission.isActive === 'function' && admission.isActive() !== true
          ? { skipped: true, reason: 'owner-inactive' }
          : work(),
        resolve,
        reject,
      });
    }) }) : null,
    postTaskAtBackgroundPriorityBounded() {},
    touchExactTargetSubject(subject) {
      assert.equal(root.visible, true); assert.equal(leaf.visible, true);
      assert.equal(leaf.count, 1); assert.ok(leaf.geometry.drawRange.count > 0);
      draws.push(subject);
      if (failTouch) throw new Error('injected-native-touch-failure');
      return { skipped: false };
    },
    detachedSubjectUploadsPendingAsync: async () => detached ? [{}] : [],
    detachedSubjectGeometriesPendingAsync: async () => [],
    rehydrateDetachedTextures: async () => {}, rehydrateDetachedGeometries: async () => {},
    admissionPaceYield: async () => {},
    refillPresentedCompressedUploads: async () => {}, collectStartupTextures: () => [],
    rememberOpeningPreparedLeaves() {}, laneWarn: (...args) => warnings.push(args), emptyCompressedTextureIdentity: () => null,
    retryPendingExactTouch, isRetiredRigidOpaqueBatch,
  };
  values.ownerInactiveTouchError = evaluate(ownerInactiveTouchCode, owner, values);
  values.isOwnerInactiveTouchError = evaluate(ownerInactiveTouchCheckCode, owner, values);
  const submit = evaluate(touchSubmitCode, owner, values);
  values.submitExactSubjectTouch = submit;
  const facade = evaluate(touchFacadeCode, owner, values);
  const assertRestored = () => {
    assert.equal(root.visible, false, 'hidden ancestor stays hidden outside the synchronous draw');
    assert.equal(leaf.visible, false, 'a hidden LOD/pool layer never leaks into live submission');
    assert.equal(leaf.count, 0); assert.equal(leaf.geometry.drawRange.count, 0);
  };
  const runNext = async () => {
    const job = jobs.shift(); assert.ok(job, 'one touch is waiting for its GPU reservation');
    try { job.resolve(await job.work()); } catch (error) { job.reject(error); }
    assertRestored();
    await nextTurn();
  };
  return { root, leaf, jobs, draws, warnings, facade, submit, assertRestored, runNext };
}

for (const detached of [false, true]) {
  test('actual queued publish touches restore overlapping root/descendant visibility; detached=' + detached, async () => {
    const f = queuedTouchFixture({ detached });
    const root = f.facade(f.root), leaf = f.facade(f.leaf);
    await nextTurn();
    assert.equal(f.jobs.length, 2);
    f.assertRestored();
    await f.runNext(); f.assertRestored();
    await f.runNext(); f.assertRestored();
    assert.deepEqual(await Promise.all([root, leaf]), [{ skipped: false }, { skipped: false }]);
    assert.deepEqual(f.draws, [f.root, f.leaf]);
  });
}

test('the actual submit callback restores visibility/count/range before a touch rejection escapes', async () => {
  const f = queuedTouchFixture({ failTouch: true });
  const touch = f.submit(f.root);
  const rejected = assert.rejects(touch, /injected-native-touch-failure/);
  f.assertRestored(); await f.runNext(); await rejected; f.assertRestored();
});

test('inactive exact-target owners cancel before draw without masquerading as a successful admission', async () => {
  const f = queuedTouchFixture();
  assert.deepEqual(await f.facade(f.root, { isActive: () => false }),
    { skipped: true, reason: 'owner-inactive' });
  assert.equal(f.jobs.length, 0, 'inactive before admission does no async texture scan or queue work');

  // The owner can retire while waiting for the serial GPU reservation. The pacer skip is a
  // cancellation, not a successful exact touch; the awaited submit remains rejected as AbortError.
  let active = true;
  const retiredWhileQueued = f.submit(f.root, () => active);
  active = false;
  const cancelled = assert.rejects(retiredWhileQueued, (error) => (
    error.name === 'AbortError' && error.code === 'SF_EXACT_TARGET_OWNER_INACTIVE'
  ));
  await f.runNext();
  await cancelled;
  assert.deepEqual(f.draws, [], 'an inactive owner never runs the native exact-target draw');
  assert.deepEqual(f.warnings, [], 'owner cancellation does not enter GPU failure diagnostics');

  // The no-pacer route reaches the same typed cancellation from the submission callback itself.
  const direct = queuedTouchFixture({ serialPacer: false });
  active = true;
  const retiredBeforeSubmit = direct.submit(direct.root, () => active);
  active = false;
  await assert.rejects(retiredBeforeSubmit, (error) => (
    error.name === 'AbortError' && error.code === 'SF_EXACT_TARGET_OWNER_INACTIVE'
  ));
  assert.deepEqual(direct.draws, []);
});

test('pipeline continuation rejects a retired owner instead of resolving stale readiness', async () => {
  const subject = {};
  const owner = { scene: {} };
  const errorFactory = evaluate(ownerInactiveTouchCode, owner, {});
  let exactTouches = 0;
  const continuation = evaluate(ownerActiveAdmissionCode, owner, {
    admissionOptions: { isActive: () => false },
    appearanceAdmissionHasUnreadyPipeline: evaluate(source.slice(unreadyPipelineNode.start, unreadyPipelineNode.end), owner, {}),
    cam: { obj: {} },
    ownerInactiveTouchError: errorFactory,
    state: { mode: 'flight', render: {} },
    subject,
    submitExactSubjectTouch: () => { exactTouches += 1; },
  });
  await assert.rejects(continuation({}), (error) => (
    error.name === 'AbortError' && error.code === 'SF_EXACT_TARGET_OWNER_INACTIVE'
  ));
  assert.equal(exactTouches, 0, 'retired owner is rejected before any exact-target draw');
});

test('live exact-target touches still draw; genuine touch failures remain warned failures', async () => {
  const live = queuedTouchFixture();
  const ready = live.facade(live.root, { isActive: () => true });
  await nextTurn();
  await live.runNext();
  assert.deepEqual(await ready, { skipped: false });
  assert.deepEqual(live.draws, [live.root]);
  assert.deepEqual(live.warnings, []);

  const failed = queuedTouchFixture({ failTouch: true });
  const rejectedTouch = failed.facade(failed.root, { isActive: () => true });
  await nextTurn();
  await failed.runNext();
  assert.deepEqual(await rejectedTouch, { skipped: true, reason: 'touch-failed' });
  assert.equal(failed.draws.length, 1, 'the live owner did attempt its exact-target draw');
  assert.equal(failed.warnings.length, 1, 'a real draw failure remains observable');
  assert.equal(failed.warnings[0][2], '[render] exact-target admission touch failed');
  assert.match(String(failed.warnings[0][3]), /injected-native-touch-failure/);
});

for (const failDraw of [false, true]) {
  test('actual grouped touches keep real idle Phase Blink and beam roots hidden across async preparation; rejection=' + failDraw, async () => {
    const scene = new THREE.Scene();
    let blinkEvent;
    const blink = createPhaseBlinkPresentation();
    blink.attach(scene, { on(_event, handler) { blinkEvent = handler; }, off() {} });
    const rifts = scene.children.filter(root => root.children.length === 3 && root.children[2].children.length === 6);
    assert.equal(rifts.length, 6, 'the production owner creates six idle rifts');
    const beams = new PersistentCombatBeamPool(THREE, { maxBeams: 2 });
    scene.add(beams.group);
    const roots = [...rifts, beams.group];
    const initial = [];
    scene.traverse(node => initial.push({ node, visible: node.visible, frustumCulled: node.frustumCulled,
      count: node.count, range: node.geometry?.drawRange ? { ...node.geometry.drawRange } : null }));
    const restored = () => {
      for (const prior of initial) {
        assert.equal(prior.node.visible, prior.visible, 'warm does not publish a temporary visibility bit');
        assert.equal(prior.node.frustumCulled, prior.frustumCulled);
        assert.equal(prior.node.count, prior.count);
        if (prior.range) assert.deepEqual(prior.node.geometry.drawRange, prior.range);
      }
    };
    const stamp = deferred(), draws = [];
    const renderer = { autoClear: true, getRenderTarget: () => null, setRenderTarget() {},
      render() { draws.push(roots.filter(root => root.visible)); if (failDraw) throw new Error('injected grouped draw failure'); } };
    const owner = { renderer, _selectPostRoute: () => 'straight' };
    const values = { renderer, scene, cam: { obj: new THREE.PerspectiveCamera() }, revealSubjectWithAncestors,
      stampSubjectEnvAsync: async () => stamp.promise, touchSubjectOnExactTarget, settleDrawableSession: null,
      state: { render: {} }, retireDisposedRigidOpaqueBatchBeforeSceneDraw,
      POST_PROCESS_ROUTE: { BLOOM: 'bloom', GRAPH: 'renderGraph' } };
    owner._touchPostRoute = evaluateRendererMethod('_touchPostRoute', owner, values);
    values.touchExactTargetSubjects = evaluate(groupTouchCode, owner, values);
    const touchMany = evaluate(settleTouchManyCode, owner, values);
    try {
      const first = touchMany([...rifts.map(root => root.children[0]), beams.core]);
      const second = touchMany([...rifts.map(root => root.children[2].children[0]), beams.halo]);
      const waitingVisibility = roots.map(root => root.visible);
      stamp.resolve();
      const results = await Promise.allSettled([first, second]);
      assert.deepEqual(waitingVisibility, roots.map(() => false), 'environment stamping never holds an idle ancestor revealed');
      assert.equal(draws.length, 2, 'each prepared group submits exactly once');
      assert.ok(draws.every(drawnRoots => drawnRoots.length === 7), 'each synchronous native draw sees all of its exact subjects');
      assert.ok(results.every(result => result.status === (failDraw ? 'rejected' : 'fulfilled')));
      if (failDraw) assert.ok(results.every(result => /injected grouped draw failure/.test(result.reason.message)));
      restored();
      // The repair owns warm state only: the real effect owners can still activate after loading.
      const liveState = { simTime: 0, entities: new Map(), settings: {} };
      blinkEvent({ from: { x: 0, z: 0 }, to: { x: 50, z: 0 }, rot: 0 });
      blink.sync(liveState, null, null, 0);
      assert.equal(rifts.filter(root => root.visible).length, 2, 'departure and arrival remain reachable');
      beams.upsert({ beamKey: 'ship:beam', ownerId: 'ship', weaponId: 'beam', phase: 'begin',
        from: { x: 0, z: 0 }, to: { x: 10, z: 0 } }, 1);
      beams.update(1, (x, z, out) => { out.x = x; out.z = z; return out; });
      assert.equal(beams.group.visible, true, 'a real beam still activates its pool');
      assert.equal(beams.activeCount, 1);
    } finally { blink.dispose(); beams.dispose(); }
  });
}

test('the actual first-picture facade forwards the readiness cancellation guard to its renderer owner', async () => {
  let active = true;
  const options = { isActive: () => active };
  const called = [];
  const owner = { prepareOpeningFirstPicture: async (...args) => { called.push(args); return args[0].isActive(); } };
  const facade = evaluate(pictureCode, owner, {});
  assert.equal(await facade(options), true);
  active = false;
  assert.equal(await facade(options), false);
  assert.deepEqual(called, [[options], [options]], 'the facade preserves the owning guard identity');
});

function loadingFixture() {
  const player = { id: 'player', alive: true, isPlayer: true };
  const state = { mode: 'loading', playerId: player.id, entities: new Map([[player.id, player]]), entityList: [player],
    world: { enterSerial: 1, currentSectorId: 'ceres' }, render: { admissionRunGeneration: 1 } };
  const cook = deferred(), calls = [];
  const owner = { _meshes: new Map(), _meshBuildQueuedIds: new Set(), _meshBuildQueue: [], _meshBuildQueueHead: 0 };
  state.render.prepareLiveSectorBeforeFlight = (options) => { calls.push(options); return cook.promise; };
  const begin = evaluate(loadingCode, owner, {
    state, THREE, createOpeningLoadingAdmission, observePipelineAdmission, isInitialAuthoredCompositionEntity,
    rendererGenerationIsActive: () => true, releaseOpeningGraphPublication() {},
    scene: {}, resumeAuthoredUpgradeQueueForLoadingHulls,
    cam: {}, openingSubmissionCamera: () => null,
    enqueueMissingMeshBuildsSteps: function* () { yield; },
    performance: { now: () => 0 }, yieldToBrowser: async () => {},
  });
  state.render.beginOpeningLoadingAdmission = begin;
  state.render.prepareOpeningFirstPicture = async () => true;
  state.render.captureOpeningSubmissionPlan = () => ({ complete: true, firstPlayablePipelineSet: { complete: true } });
  state.render.drainOpeningSubmissionPlan = async () => ({ ok: true });
  state.render.prepareOpeningGpuResources = async () => ({ skipped: false });
  return { state, owner, cook, calls, begin };
}

test('actual per-subject staging starts early and the broad cook starts once at the post-visual picture gate', async () => {
  const f = loadingFixture();
  const meshes = f.begin();
  assert.equal(f.begin(), meshes, 'duplicate callers share the finite mesh owner');
  assert.equal(await meshes, true, 'mesh preparation does not recursively join the sector cook');
  await nextTurn();
  assert.equal(f.calls.length, 0, 'library and visual staging cannot start a broad census/freeze');
  const ready = waitForOpeningFirstPicture(f.state);
  assert.equal(waitForOpeningFirstPicture(f.state), ready);
  await nextTurn();
  assert.equal(f.calls.length, 1, 'the post-visual gate starts the current-sector owner during loading');
  assert.equal(f.calls[0].isActive(), true);
  assert.equal(f.begin(), meshes);
  f.cook.resolve({ skipped: false });
  assert.equal(await ready, true);
});

test('the picture gate rejects a replaced world, generation, context or loading mode while the sector cook awaits', async () => {
  for (const replace of [
    f => { f.state.world = { ...f.state.world }; },
    f => { f.state.render.admissionRunGeneration++; },
    f => { f.state.contextRestoreSeq = 1; },
    f => { f.state.world.currentSectorId = 'helios'; },
    f => { f.state.render.renderer = {}; },
    f => { f.state.mode = 'menu'; },
  ]) {
    const f = loadingFixture();
    const ready = waitForOpeningFirstPicture(f.state);
    const rejected = assert.rejects(ready, /superseded/);
    await nextTurn();
    replace(f);
    assert.equal(f.calls[0].isActive(), false);
    f.cook.resolve({ skipped: false });
    await rejected;
  }
});

test('replacing the captured player retires the old loading cohort before starting its replacement', async () => {
  const f = loadingFixture();
  await f.begin(); await nextTurn();
  const old = getLoadSession(f.owner).opening.loadingAdmission;
  const player = { ...f.state.entities.get('player') };
  f.state.entities.set('player', player); f.state.entityList = [player];
  const replacement = f.begin();
  await replacement; await nextTurn();
  assert.equal(f.calls.length, 0, 'cohort replacement cannot start broad work before its prerequisites');
  assert.equal(old.owns(f.state.entities.get('player')), false);
  await assert.rejects(old.drain(), /superseded/);
  assert.equal(getLoadSession(f.owner).opening.loadingAdmission.owns(player), true);
  assert.equal(f.begin(), replacement, 'the replacement also deduplicates nested callers');
});

test('ordinary Foundry Taps born after the loading snapshot are required by a same-sector Again', async () => {
  const f = loadingFixture();
  const { state, owner } = f;
  state.world.currentSectorId = 'sector_helios_prime';
  state.render.sessionLiveSectorCookedId = state.world.currentSectorId;
  state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: 73311 });
  Object.assign(state.run, { arenaId: FOUNDRY_ARENA_ID, wave: 1, phase: 'wave_intro' });
  await f.begin();
  const cohort = getLoadSession(owner).opening.loadingAdmission;
  const captured = cohort.entities();
  let nextId = 300;
  const floor = createSwarmFloorDirector({ state, bus: createBus(), helpers: {
    spawnEntity(spec) {
      const id = nextId++;
      const entity = { ...spec, id, occupantGeneration: id, alive: true };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      return entity;
    },
  } });
  const required = evaluate(source.slice(requiredOpeningNode.start, requiredOpeningNode.end), owner,
    { state, isKeepGpuOpeningFoundryTap });
  try {
    floor.arm({ arenaId: state.run.arenaId, at: { x: -1900, z: -2400 }, wave: state.run.wave, seed: state.run.seed });
    const pads = state.entityList.filter(entity => entity.data?.swarmFloorPad);
    const taps = pads.filter(entity => entity.data.swarmFloorPad.kind === 'tap');
    assert.deepEqual(taps.map(entity => entity.data.swarmFloorPad.padId), ['foundry-tap-west', 'foundry-tap-east']);
    assert.deepEqual(taps.filter(required).map(entity => entity.id), taps.map(entity => entity.id));
    assert.ok(pads.filter(entity => !taps.includes(entity)).every(entity => !required(entity)));
    assert.deepEqual(cohort.entities(), captured, 'late fixed seats do not reopen the early cohort');
    assert.equal(required({ ...taps[0] }), false, 'retired references cannot reuse preparation');
    const otherTap = { ...taps[0], id: nextId++, data: { ...taps[0].data,
      swarmFloorPad: { ...taps[0].data.swarmFloorPad, padId: 'unplanned-tap' } } };
    state.entities.set(otherTap.id, otherTap);
    assert.equal(required(otherTap), false, 'sharing the tank asset does not make a pickup required');

    state.render.sessionLiveSectorCookedId = 'other-sector';
    assert.ok(taps.every(entity => !required(entity)), 'another sector has no covered opening obligation');
    state.render.sessionLiveSectorCookedId = state.world.currentSectorId;
    state.render.admissionRunGeneration++;
    assert.ok(taps.every(entity => !required(entity)), 'a stale cohort cannot cover the new admission');
  } finally { floor.destroy(); }
});

test('opening plan capture uses the renderer owner when invoked through the render facade', () => {
  const owner = { _meshes: new Map([[1, { name: 'player' }]]) };
  const state = { render: {} };
  const plan = { complete: true, compileSubjects: [...owner._meshes.values()] };
  const capture = evaluate(openingCaptureCode, owner, {
    state,
    captureLiveSectorCookStale: () => () => false,
    *buildOpeningSubmissionPlanSteps() {
      assert.equal(this._meshes, owner._meshes);
      yield;
      return plan;
    },
    stampProducerReceipt: () => {},
    openingSubjectIdentity: (subject) => subject.name,
    openingCohort: { capture: () => {}, snapshot: () => ({}) },
  });
  state.render.captureOpeningSubmissionPlanSteps = capture;
  const steps = state.render.captureOpeningSubmissionPlanSteps();
  assert.equal(steps.next().done, false);
  assert.equal(steps.next().value, plan);
  assert.equal(getLoadSession(state).picture.plan, plan);
});
test('opening capture retains bounded incomplete or stale identity diagnostics', () => {
  for (const scenario of ['current', 'replaced', 'stale']) {
    const stale = scenario === 'stale';
    const root = new THREE.Group();
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    leaf.visible = false; root.add(leaf);
    const scene = new THREE.Scene(); scene.add(root);
    const state = { world: { enterSerial: 4, currentSectorId: 'ceres' }, render: {},
      entities: new Map([[42, { type: 'ship', alive: true, data: { defId: 'ship_test' } }]]) };
    const owner = { state, _meshes: new Map([[42, root]]), _liveSectorCookGeneration: 7 };
    let captureBecameStale = false;
    const plan = { complete: false, firstPlayablePipelineSet: { complete: false, reason: 'missing-opening-program-census' },
      roots: [{ id: `uuid:${root.uuid}`, name: 'Hull', role: 'opening-entity-root', blocking: true, drawLeafCount: 0 }],
      drawLeaves: [], resourceIdentityCensusMatches: false,
      producerResourceIdentitySets: { geometryBufferIds: ['old'] },
      resourceIdentitySets: { geometryBufferIds: ['new'] },
      blockingReasons: [{ rootId: 'player', role: 'player', reason: 'no-leaves' },
        { role: 'productionBoundary', reason: 'missing-or-unverified-blocking-content-hash' }] };
    const capture = evaluate(openingCaptureCode, owner, {
      state, captureLiveSectorCookStale: () => () => captureBecameStale,
      *buildOpeningSubmissionPlanSteps(onCandidate) {
        onCandidate(root, { role: 'opening-entity-root', entityId: 42 },
          { layers: new THREE.Layers(), frustum: { intersectsObject: () => false, planes: [] } });
        if (scenario === 'replaced') owner._meshes.set(42, new THREE.Group());
        if (stale) {
          state.world.enterSerial = 5;
          captureBecameStale = true;
        }
        return plan;
      },
      scene, cam: { obj: { layers: new THREE.Layers() } }, isRetiredRigidOpaqueBatch: () => false,
      rendererGenerationIsActive: () => true, stampProducerReceipt: () => {},
      openingSubjectIdentity: () => null, openingCohort: { capture() {}, snapshot: () => ({}) },
    });
    const captureSteps = capture();
    let captureStep = captureSteps.next();
    while (!captureStep.done) captureStep = captureSteps.next();
    const detail = state.render.openingPlanCaptureFailure;
    assert.equal(detail.reason, stale ? 'stale-capture' : 'incomplete-plan');
    if (stale) assert.deepEqual([detail.expected.enterSerial, detail.actual.enterSerial], [4, 5]);
    else {
      assert.equal(detail.emptyBlockingRoots[0].rootId, `uuid:${root.uuid}`);
      assert.equal(detail.emptyBlockingRoots[0].entityId, 42);
      assert.equal(detail.emptyBlockingRoots[0].defId, 'ship_test');
      assert.equal(detail.emptyBlockingRoots[0].selectedStillCurrent, scenario !== 'replaced');
      assert.equal(detail.emptyBlockingRoots[0].descendants[1].visible, false);
      assert.equal(detail.emptyBlockingRoots[0].descendants[1].inFrustum, false);
      assert.deepEqual(detail.emptyBlockingRoots[0].descendants[1].exclusions, ['hidden', 'outside-frustum']);
      assert.equal(detail.unverifiedBlockingRoots[0].rootId, `uuid:${root.uuid}`);
      assert.equal(detail.failureReasons[0].role, 'productionBoundary');
      assert.equal(detail.drawLeafCount, 0);
      assert.equal(detail.resourceIdentityCensusMatches, false);
      assert.deepEqual(detail.resourceDifferences.geometryBufferIds.producerOnly, ['old']);
      assert.deepEqual(detail.resourceDifferences.geometryBufferIds.capturedOnly, ['new']);
    }
  }
});

function openingCapturePlanForRoot(root, scene, camera,
  producer = createOpeningProducerCensus(root, { includeOffscreen: true })) {
  const combined = combineOpeningProducerCensuses([producer]);
  return createOpeningSubmissionPlan({
    candidates: [{ root, role: 'opening-entity-root', entityId: 42, includeOffscreen: true }],
    globalProgramKeys: combined.globalProgramKeys,
    openingProgramKeys: combined.openingProgramKeys,
    requiredContentHashes: combined.requiredContentHashes,
    producerCensus: combined,
    producerResourceIdentitySets: combined.resourceIdentitySets,
    includeOffscreen: true,
    scene,
    camera,
  });
}

function openingCaptureFixture(root, { censusBeforeYield = false } = {}) {
  root.userData.flightRenderPackage = {
    schema: 'spaceface.flightRenderPackage.v1',
    assetId: 'test-opening-recaptured-wreck',
    contentHash: 'c'.repeat(64),
    contentHashVerified: true,
  };
  const scene = new THREE.Scene(); scene.add(root);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 10_000);
  const state = {
    world: { enterSerial: 4, currentSectorId: 'helios' }, render: {},
    entities: new Map([[42, { id: 42, type: 'wreck', alive: true, data: { defId: 'wreck_fixture' } }]]),
  };
  const owner = { state, _meshes: new Map([[42, root]]), _liveSectorCookGeneration: 7 };
  const stamped = [], cohortCaptures = [], selected = [], plans = [];
  let captureStale = false;
  const capture = evaluate(openingCaptureCode, owner, {
    state,
    scene,
    cam: { obj: camera },
    captureLiveSectorCookStale: () => () => captureStale,
    rendererGenerationIsActive: () => true,
    isRetiredRigidOpaqueBatch: () => false,
    stampProducerReceipt: (plan) => stamped.push(plan),
    openingSubjectIdentity: (subject) => subject.uuid,
    openingCohort: {
      capture: (identities) => cohortCaptures.push([...identities]),
      snapshot: () => ({ identities: cohortCaptures.at(-1) || [] }),
    },
    *buildOpeningSubmissionPlanSteps(onCandidate) {
      selected.push(root);
      onCandidate(root, { role: 'opening-entity-root', entityId: 42, includeOffscreen: true }, camera);
      const producer = censusBeforeYield
        ? createOpeningProducerCensus(root, { includeOffscreen: true }) : undefined;
      yield;
      const plan = openingCapturePlanForRoot(root, scene, camera, producer);
      plans.push(plan);
      return plan;
    },
  });
  state.render.captureOpeningSubmissionPlanSteps = capture;
  return { state, root, selected, stamped, cohortCaptures, plans, capture,
    setCaptureStale(value) { captureStale = value === true; } };
}

test('opening capture recenses the complete cohort when a selected root gains its first drawable leaf', () => {
  const root = new THREE.Group(); root.name = 'restored-wreck-root';
  const f = openingCaptureFixture(root);
  const steps = f.capture();

  assert.equal(steps.next().done, false, 'first candidate selection yields before producer census');
  const firstPlanYield = steps.next();
  assert.equal(firstPlanYield.done, false, 'an empty blocking candidate requests a fresh whole-cohort capture');
  const firstPlan = f.plans[0];
  assert.equal(f.selected.length, 1);
  assert.equal(firstPlan.complete, false);
  assert.equal(firstPlan.roots[0].drawLeafCount, 0);
  assert.equal(f.stamped.length, 0, 'the incomplete snapshot is never sealed');

  const restoredLeaf = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  restoredLeaf.name = 'restored-wreck-hull';
  root.add(restoredLeaf);
  assert.equal(steps.next().done, false, 'the retry selects candidates again after the leaf becomes available');
  const sealedStep = steps.next();

  assert.equal(sealedStep.done, true);
  const plan = sealedStep.value;
  assert.equal(f.selected.length, 2, 'whole candidate selection is repeated, not just the leaf walk');
  assert.strictEqual(plan, getLoadSession(f.state).picture.plan);
  assert.equal(plan.complete, true);
  assert.equal(plan.roots[0].drawLeafCount, 1);
  assert.equal(plan.drawLeaves.length, 1);
  assert.deepEqual(plan.compileSubjects, [restoredLeaf]);
  assert.equal(plan.producerCensus.drawLeafIds.length, 1);
  assert.equal(plan.producerCensus.drawLeafIds[0], plan.drawLeaves[0].id);
  assert.equal(plan.resourceIdentityCensusMatches, true, 'producer resources are recaptured with the new drawable');
  assert.equal(f.state.render.openingPlanCaptureFailure, null);
  assert.deepEqual(f.stamped, [plan], 'only the complete recaptured plan receives a producer receipt');
  assert.deepEqual(f.cohortCaptures, [[restoredLeaf.uuid]], 'the opening cohort records the recaptured leaf identity');
  assert.deepEqual(getLoadSession(f.state).picture.admissionCohort, { identities: [restoredLeaf.uuid] });
  assert.notStrictEqual(firstPlan, plan, 'the stale incomplete plan is never published as the final plan');
  assert.equal(f.plans.length, 2, 'the retry regenerates both plan and producer census');
});

test('opening capture remains failed when the selected blocking root stays empty through every bounded recapture', () => {
  const root = new THREE.Group(); root.name = 'persistently-empty-wreck-root';
  const f = openingCaptureFixture(root);
  const steps = f.capture();
  let step = steps.next();
  let yields = 0;
  while (!step.done) {
    yields++;
    step = steps.next();
  }

  const plan = step.value;
  assert.equal(f.selected.length, 3, 'capture makes only the bounded initial attempt plus two retries');
  assert.ok(yields > 0);
  assert.equal(plan.complete, false);
  assert.equal(plan.roots[0].drawLeafCount, 0);
  assert.strictEqual(plan, getLoadSession(f.state).picture.plan);
  assert.equal(f.state.render.openingPlanCaptureFailure.reason, 'incomplete-plan');
  assert.equal(f.state.render.openingPlanCaptureFailure.emptyBlockingRootCount, 1);
  assert.equal(f.state.render.openingPlanCaptureFailure.emptyBlockingRoots[0].entityId, 42);
  assert.equal(f.state.render.openingPlanCaptureFailure.emptyBlockingRoots[0].selectedStillCurrent, true);
  assert.deepEqual(f.stamped, [plan]);
  assert.deepEqual(f.cohortCaptures, [[]], 'an empty persistent root cannot publish a drawable cohort');
});

test('opening recapture does not start another producer walk after the selected owner becomes stale at its retry yield', () => {
  const root = new THREE.Group(); root.name = 'superseded-wreck-root';
  const f = openingCaptureFixture(root);
  const steps = f.capture();

  assert.equal(steps.next().done, false, 'initial candidate census yields');
  assert.equal(steps.next().done, false, 'empty blocking plan yields before bounded recapture');
  assert.equal(f.selected.length, 1);

  f.state.world.enterSerial = 5;
  f.setCaptureStale(true);
  const stale = steps.next();

  assert.equal(stale.done, true);
  assert.equal(stale.value, null, 'superseded capture cannot return an opening plan');
  assert.equal(f.selected.length, 1, 'stale ownership is checked before the retry producer walk begins');
  assert.equal(f.plans.length, 1);
  assert.equal(f.stamped.length, 0);
  assert.equal(f.cohortCaptures.length, 0);
  assert.equal(f.state.render.openingPlanCaptureFailure.reason, 'stale-capture');
  assert.deepEqual([f.state.render.openingPlanCaptureFailure.expected.enterSerial,
    f.state.render.openingPlanCaptureFailure.actual.enterSerial], [4, 5]);
});

function openingMaterialCaptureFixture() {
  const root = new THREE.Group();
  root.name = 'restored-wreck';
  const geometry = new THREE.BoxGeometry();
  const leaf = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
  leaf.name = 'restored-wreck-hull';
  root.add(leaf, new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()));
  return { ...openingCaptureFixture(root, { censusBeforeYield: true }), leaf };
}

test('opening capture recenses a live leaf whose material signature changed', () => {
  const f = openingMaterialCaptureFixture();
  const steps = f.capture();
  assert.equal(steps.next().done, false);
  f.leaf.material.fog = false;

  assert.equal(steps.next().done, false, 'missing program coverage yields before recapture');
  const [stalePlan] = f.plans;
  assert.equal(stalePlan.complete, false);
  assert.equal(stalePlan.firstPlayablePipelineSet.complete, true);
  assert.equal(stalePlan.resourceIdentityCensusMatches, true);
  assert.equal(stalePlan.uncoveredProgramLeaf.leafId, `uuid:${f.leaf.uuid}`);
  assert.equal(stalePlan.uncoveredProgramLeaf.producerSawLeaf, true);
  assert.deepEqual(f.stamped, []);

  assert.equal(steps.next().done, false, 'recapture takes a fresh producer census');
  const { done, value: plan } = steps.next();
  assert.equal(done, true);
  assert.equal(plan.complete, true);
  assert.deepEqual(f.stamped, [plan]);
  assert.equal(f.state.render.openingPlanCaptureFailure, null);
});

test('opening capture reports the exact leaf when material drift persists through one retry', () => {
  const f = openingMaterialCaptureFixture();
  const steps = f.capture();
  assert.equal(steps.next().done, false);
  f.leaf.material.fog = false;
  assert.equal(steps.next().done, false);
  assert.equal(steps.next().done, false);
  f.leaf.material.fog = true;

  const { done, value: plan } = steps.next();
  assert.equal(done, true);
  assert.equal(f.plans.length, 2);
  assert.equal(plan.complete, false);
  assert.deepEqual(f.stamped, []);
  assert.deepEqual(f.cohortCaptures, []);
  const failure = f.state.render.openingPlanCaptureFailure.uncoveredProgramLeaf;
  assert.equal(failure.leafId, `uuid:${f.leaf.uuid}`);
  assert.equal(failure.leafName, 'restored-wreck-hull');
  assert.equal(failure.materialId, `uuid:${f.leaf.material.uuid}`);
  assert.equal(failure.reason, 'missing-opening-program-key');
  assert.equal(failure.programSubjectKey, plan.programCompileSubjects[0].programSubjectKey);
});

test('a superseded material recapture cannot stamp the departed owner', () => {
  const f = openingMaterialCaptureFixture();
  const steps = f.capture();
  assert.equal(steps.next().done, false);
  f.leaf.material.fog = false;
  assert.equal(steps.next().done, false);
  f.state.world.enterSerial = 5;
  f.setCaptureStale(true);

  assert.deepEqual(steps.next(), { done: true, value: null });
  assert.equal(f.plans.length, 1);
  assert.deepEqual(f.stamped, []);
  assert.equal(f.state.render.openingPlanCaptureFailure.reason, 'stale-capture');
});

test('a replacement material with an already covered signature seals without recapture', () => {
  const f = openingMaterialCaptureFixture();
  const steps = f.capture();
  assert.equal(steps.next().done, false);
  f.leaf.material = f.leaf.material.clone();
  const { done, value: plan } = steps.next();
  assert.equal(done, true);
  assert.equal(f.plans.length, 1);
  assert.equal(plan.complete, true);
  assert.deepEqual(f.stamped, [plan]);
});

function fixture(providers = [], overrides = {}) {
  const frames = [], marks = [];
  let now = 0;
  const state = { mode: 'flight', enterSerialSeq: 7, simTime: 10,
    world: { currentSectorId: 'ceres', enterSerial: 7 }, entities: new Map(),
    render: stageLoadSession({ 'holds.sectorShellAdmission': true, 'holds.sectorShellAdmissionSerial': 7, cookLiveSceneGpu: async () => ({ ok: true }) }) };
  const owner = { state, _settleLeanManifestProof: async () => ({ ok: true }), _discardEarlyCrucibleWarm() {}, _rendererGeneration: 2, _liveSectorCookGeneration: 0, _simHelpers: { sectorCookProviders: providers },
    _meshes: new Map(), _meshBuildQueue: [], _meshBuildQueueHead: 0, _meshBuildQueuedIds: new Set(),
    _buildRunFlightReserve: async () => null };
  const noop = () => {};
  const values = { ...lifecycleHelpers, openingLoadPolicy, state, clearStaleFlightStockReserve, isAdventureEntryGate,
    adventureTrafficVisualReserveRows, FIRST_ADVENTURE_TRAFFIC_KEY, representativeCombatActorRecipe,
    representativeCombatRecipeForEntity, observePipelineAdmission, createFoundrySet, isFoundrySetEntry,
    isMobileRenderContext: () => false,
    rendererGenerationIsActive: () => owner._rendererGeneration === 2 && !owner._rendererResourcesDisposed, scene: { environment: {} },
    renderer: { getContext: () => ({ flush: noop, isContextLost: () => false }) },
    globalThis: { requestAnimationFrame: fn => frames.push(fn) },
    // The yield seams now resume through the bounded background post (the W119
    // post-present contract) — on this harness that rides the same frame pump.
    postTaskAtBackgroundPriorityBounded: (cb) => frames.push(cb),
    performance: { now: () => now += 10 }, yieldToBrowser: async () => {},
    beginOpeningCookLedger: () => ({}), bindEnvironmentToStandardMaterials: noop,
    bindEnvironmentToStandardMaterialsSteps: function* () {},
    collectFirstFlightCookEntities: () => [], enqueueMissingMeshBuilds: noop,
    enqueueMissingMeshBuildsSteps: function* () {},
    collectNeverLinkedSceneRootsSteps: function* () {},
    createSlicedYield: (fn) => fn,
    collectMeshPresentationEntitiesChunked: function* () {},
    collectStartupAdmissionResourcesSteps, detachedTextureUploadPending: () => false, detachedGeometryUploadPending: () => false,
    releaseOpeningGraphPublication: noop, resumeAuthoredUpgradeQueueAfterOpening: noop,
    pipelineAdmissions: { resumeAutoFlush: noop },
    recordOpeningCookStep: noop, stampProducerReceipt: noop, resumeAuthoredUpgradeQueueForLoadingHulls: noop,
    collectUnresidentInstancedDrawables: () => [],
    holdAuthoredUpgradeQueueForFirstFlight: () => marks.push('hold'),
    freezeOpeningGraphPublication: () => marks.push('freeze'),
    formatOpeningCookLedger: () => 'test', console: { info: noop, warn: noop, error: noop },
    armSectorArrivalPublishRelease: () => marks.push('release'),
    SECTOR_ARRIVAL_PUBLISH_HOLD_SECONDS: 2, FIRST_FLIGHT_DEFERRED_HOLD_SECONDS: 20,
    warmNearbyLedgerRows: noop, makeHoldExemptScanContext: () => ({}),
    collectPreparedAuthoredCompileRoots: () => [], renderResidencyRadius: () => 0,
    isEntityRenderRelevant: () => false, entityWithinPlayerRadiusScan: () => false,
    isHoldExemptMeshBuildCore: () => false, entityIsOnReadableGlassScan: () => false,
    resolveWorldPresentationEntity: () => null, stormWarn: noop,
    warmAsteroidInstanceKeys: () => 0, collectAsteroidInstancePoolLeafResources: () => [],
    requestAuthoredUpgrade: async () => ({ status: 'no-authored-upgrade' }),
    exactSectorId: 'ceres', sector: { id: 'ceres' }, continuous: false, enterEpoch: 7, arrivalLoad: null,
    // Ledger consults inside the cook's slice clocks: a never-spent wallet keeps
    // the fixture on the private-clock path it asserts (ordering, cancellation).
    notePacedFrameSpend: noop, pacedFrameSpend: () => 0, PACED_FRAME_BUDGET_MS: 8,
    ...overrides,
  };
  values.isAdventureEntryTraffic = evaluate(source.slice(adventureEntryTrafficNode.start, adventureEntryTrafficNode.end), owner, values);
  owner._syncFoundrySet = evaluateRendererMethod('_syncFoundrySet', owner, values);
  owner._admitAdventureFlightStock = evaluateRendererMethod('_admitAdventureFlightStock', owner, values);
  if (guardCode) values.captureLiveSectorCookStale = evaluate(guardCode, owner, values);
  const cook = evaluate(cookCode, owner, values);
  state.render.runArrivalMaterialization = cook;
  values.gpu = { software: false };
  values.beginSectorArrivalLoad = () => null;
  return { state, owner, frames, marks, values, cook };
}
function* provider(log) {
  try { for (let i = 1; i <= 3; i++) { log.push(i); yield; } }
  finally { log.push('closed'); }
}
async function flush(promise, frames) {
  let done = false, value, error;
  promise.then(v => { done = true; value = v; }, e => { done = true; error = e; });
  for (let i = 0; i < 30 && !done; i++) {
    await nextTurn();
    if (frames.length) frames.shift()();
  }
  assert.equal(done, true, 'bounded fixture should settle');
  if (error) throw error;
  return value;
}
test('actual complete renderer cook suspends, cancels on same-sector restore, and closes generator', async () => {
  const log = [], f = fixture([() => provider(log)]);
  const running = f.cook({ id: 'ceres' });
  assert.deepEqual(log, [1]);
  assert.equal(f.frames.length, 1);
  f.state.enterSerialSeq = f.state.world.enterSerial = 8;
  f.state.mode = 'loading';
  const newerIds = new Set(['new-owner']);
  getLoadSession(f.state).roster.liveSectorFirstFlightIds = newerIds;
  const result = await flush(running, f.frames);
  assert.equal(result.reason, 'sector-superseded');
  assert.deepEqual(log, [1, 'closed']);
  assert.equal(getLoadSession(f.state).roster.liveSectorFirstFlightIds, newerIds);
  assert.deepEqual(f.marks, []);
});
test('actual complete renderer cook cancels on different sector', async () => {
  const log = [], f = fixture([() => provider(log)]);
  const running = f.cook({ id: 'ceres' });
  f.state.world.currentSectorId = 'helios';
  assert.equal((await flush(running, f.frames)).reason, 'sector-superseded');
  assert.deepEqual(log, [1, 'closed']);
});
test('actual complete renderer normal completion retains order and publishes once', async () => {
  const log = [], f = fixture([() => provider(log)]);
  const result = await flush(f.cook({ id: 'ceres' }), f.frames);
  assert.equal(result.skipped, false);
  assert.deepEqual(log, [1, 2, 3, 'closed']);
  assert.deepEqual(f.marks, ['hold', 'freeze', 'release']);
  assert.equal(f.state.render.liveSectorGpuAdmission, false);
});

test('arrival pool census shares frames while its exact GPU upload keeps its own frame wait', async t => {
  t.mock.method(performance, 'now', () => 0);
  const scene = new THREE.Scene();
  scene.environment = {};
  const material = new THREE.MeshBasicMaterial();
  const active = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, 1);
  const resident = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, 1);
  stampGeometryGpuResident(resident.geometry);
  const dormant = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, 1);
  dormant.count = 0;
  scene.add(active, resident, dormant);
  for (let i = 3; i < 2048; i++) scene.add(new THREE.Group());

  async function run(shareFrame) {
    const frameWaits = { census: 0, upload: 0 };
    let phase;
    let elapsed = 0;
    let uploaded;
    const f = fixture([], {
      scene,
      renderer: { getContext: () => ({
        flush: () => { if (phase) frameWaits[phase] += 1; },
        isContextLost: () => false,
      }) },
      createSlicedYield: (yieldFrame, options) => shareFrame
        ? createSlicedYield(yieldFrame, { ...options, now: () => elapsed }) : yieldFrame,
      collectUnresidentInstancedDrawablesSteps: function* (root) {
        phase = 'census';
        const steps = collectUnresidentInstancedDrawablesSteps(root);
        let step;
        while (!(step = steps.next()).done) {
          elapsed += 2;
          yield;
        }
        return step.value;
      },
      prepareStartupGpuResidency: async (_renderer, subjects, { includeEmpty, yieldToMain }) => {
        phase = 'upload';
        assert.equal(includeEmpty, true);
        uploaded = subjects;
        await yieldToMain();
        phase = null;
        return { skipped: false };
      },
      recordAuthoredAdmissionBlockingSlice() {},
    });
    const result = await flush(f.cook({ id: 'ceres' }), f.frames);
    assert.equal(result.skipped, false);
    assert.deepEqual(f.marks, ['hold', 'freeze', 'release']);
    assert.deepEqual(uploaded, [active, dormant]);
    return frameWaits;
  }

  assert.deepEqual(await run(false), { census: 8, upload: 1 });
  assert.deepEqual(await run(true), { census: 2, upload: 1 });
});

test('actual complete renderer newer cook owns late finalization', async () => {
  const log = [], f = fixture([() => provider(log)]);
  const oldRun = f.cook({ id: 'ceres' });
  f.owner._simHelpers.sectorCookProviders = [];
  const newer = await flush(f.cook({ id: 'ceres' }), f.frames);
  assert.equal(newer.skipped, false);
  assert.equal((await flush(oldRun, f.frames)).reason, 'sector-superseded');
  assert.deepEqual(log, [1, 'closed']);
  assert.deepEqual(f.marks, ['hold', 'freeze', 'release']);
});
test('actual complete renderer rechecks epoch after awaited GPU stage', async () => {
  const f = fixture(), gpu = deferred();
  f.state.render.cookLiveSceneGpu = () => gpu.promise;
  const oldRun = f.cook({ id: 'ceres' });
  await nextTurn();
  while (f.frames.length) { f.frames.shift()(); await nextTurn(); }
  f.state.enterSerialSeq = f.state.world.enterSerial = 8;
  gpu.resolve({ ok: true });
  assert.equal((await oldRun).reason, 'sector-superseded');
  assert.deepEqual(f.marks, []);
});
test('actual pipeline expression prevents stale completion flags', async () => {
  const f = fixture(), pending = deferred();
  f.state.render.runArrivalMaterialization = (_sector, _epoch, receipt) => { f.owner._liveSectorCookGeneration++; if (receipt) receipt.generation = f.owner._liveSectorCookGeneration; return pending.promise; };
  const completion = evaluate(pipelineCode, f.owner, f.values);
  f.state.enterSerialSeq = f.state.world.enterSerial = 8;
  getLoadSession(f.state).holds.firstFlightResidencyUntil = 99;
  pending.resolve({ ok: true });
  await completion;
  assert.equal(getLoadSession(f.state.render).holds.sectorShellAdmission, true);
  assert.equal(getLoadSession(f.state).holds.firstFlightResidencyUntil, 99);
});
test('actual pipeline captures entry before a provider synchronously starts restore', async () => {
  const f = fixture();
  f.state.render.runArrivalMaterialization = (_sector, _epoch, receipt) => {
    f.owner._liveSectorCookGeneration++;
    if (receipt) receipt.generation = f.owner._liveSectorCookGeneration;
    f.state.enterSerialSeq = f.state.world.enterSerial = 8;
    return Promise.resolve({ skipped: true, reason: 'sector-superseded' });
  };
  await evaluate(pipelineCode, f.owner, f.values);
  assert.equal(getLoadSession(f.state.render).holds.sectorShellAdmission, true);
});
test('actual pipeline normal completion still releases admission', async () => {
  const f = fixture();
  f.state.render.runArrivalMaterialization = (_sector, _epoch, receipt) => { f.owner._liveSectorCookGeneration++; if (receipt) receipt.generation = f.owner._liveSectorCookGeneration; return Promise.resolve({ ok: true }); };
  await evaluate(pipelineCode, f.owner, f.values);
  assert.equal(getLoadSession(f.state.render).holds.sectorShellAdmission, false);
  assert.equal(getLoadSession(f.state).holds.firstFlightResidencyUntil, 12);
});

test('worker sector serial survives event replay until its current cook settles', async (t) => {
  const f = fixture(), posts = [], bus = createBus();
  let pending = deferred();
  let receive, pipeline;
  f.state.entities = new Map(); f.state.entityList = []; f.state.settings = {};
  f.state.meta = { seed: 1 }; f.state.tick = 0; f.state.accumulator = 0;
  f.state.timeScale = 0; f.state.ui = { screenStack: [] };
  // The main mirror begins without a serial; the worker's current snapshot owns it.
  delete f.state.world.enterSerial;
  f.state.render.runArrivalMaterialization = (_sector, _epoch, receipt) => {
    f.owner._liveSectorCookGeneration++;
    receipt.generation = f.owner._liveSectorCookGeneration;
    return pending.promise;
  };
  const lane = createSimLaneRuntime({ state: f.state, bus, registry: {}, helpers: {},
    flags: { lane: 'worker', sab: false, warnings: [] }, clockMode: 'worker-local',
    channelFactory: () => ({ post: m => posts.push(m), onMessage: fn => { receive = fn; }, terminate() {} }) });
  t.after(() => lane.close());
  const leanH = createLeanWorkerHarness({ init: posts[0], host: { pendingEvents: [] } });
  receive({ kind: 'ready', seq: posts[0].seq, stateTick: 0, domainUpdates: [], leanTransport: leanH.ready });
  await lane.readyPromise;
  bus.on('sector:enter', () => { pipeline = evaluate(pipelineCode, f.owner, f.values); });
  const worker = { world: { currentSectorId: 'ceres', enterSerial: 7 } };
  const differ = createDomainDiffer();
  const updates = differ.diff(worker, 1).updates;
  leanH.publish({ tick: 1, stateTick: 1, simTime: 1 / 60, domainUpdates: updates, commandSequence: 0,
    events: [{ t: 'sector:enter', p: { sectorId: 'ceres', enterEpoch: 7 }, m: 'flight', es: 7 }] }, { deliver: receive });
  pumpLane(lane);
  assert.ok(pipeline, 'the real replay delivered the enter');
  assert.equal(f.state.world.enterSerial, 7, 'the canonical serial remains after the temporary event shim');
  pending.resolve({ ok: true });
  await pipeline;
  assert.equal(getLoadSession(f.state.render).holds.sectorShellAdmission, false, 'the current cook releases its own admission');
  // An old replay still sees its own serial during dispatch, but must not release
  // the successor's admission after the authoritative mirror advances.
  pending = deferred();
  worker.world.enterSerial = 8;
  getLoadSession(f.state.render).holds.sectorShellAdmission = true;
  getLoadSession(f.state.render).holds.sectorShellAdmissionSerial = 8;
  leanH.publish({ tick: 2, stateTick: 2, simTime: 2 / 60, commandSequence: 0,
    domainUpdates: differ.diff(worker, 2).updates,
    events: [{ t: 'sector:enter', p: { sectorId: 'ceres', enterEpoch: 7 }, m: 'flight', es: 7 }] }, { deliver: receive });
  pumpLane(lane);
  assert.equal(f.state.world.enterSerial, 8, 'the successor serial survives old-event replay');
  pending.resolve({ ok: true });
  await pipeline;
  assert.equal(getLoadSession(f.state.render).holds.sectorShellAdmission, true, 'old completion cannot release the successor');
  assert.equal(getLoadSession(f.state.render).holds.sectorShellAdmissionSerial, 8);
});

for (const [label, supersede] of [
  ['renderer reinitialization', f => { f.owner._rendererGeneration++; }],
  ['renderer disposal', f => { f.owner._rendererResourcesDisposed = true; }],
  ['world replacement with same numeric serial', f => { f.state.world = { ...f.state.world }; }],
  ['render-state replacement', f => { f.state.render = { ...f.state.render }; }],
]) {
  test('actual cook honors ' + label + ' while suspended', async () => {
    const log = [], f = fixture([() => provider(log)]);
    const running = f.cook({ id: 'ceres' });
    supersede(f);
    assert.equal((await flush(running, f.frames)).reason, 'sector-superseded');
    assert.deepEqual(log, [1, 'closed']);
    assert.deepEqual(f.marks, []);
  });
}
test('New Game replacement uses existing monotonically advanced world serial', async () => {
  const log = [], f = fixture([() => provider(log)]);
  const running = f.cook({ id: 'ceres' });
  f.state.enterSerialSeq++;
  f.state.world = { currentSectorId: 'ceres', enterSerial: f.state.enterSerialSeq };
  f.state.mode = 'loading';
  assert.equal((await flush(running, f.frames)).reason, 'sector-superseded');
  assert.deepEqual(log, [1, 'closed']);
  assert.deepEqual(f.marks, []);
});
test('actual pipeline honors renderer reinitialization without a new cook', async () => {
  const f = fixture(), pending = deferred();
  f.state.render.runArrivalMaterialization = (_sector, _epoch, receipt) => { f.owner._liveSectorCookGeneration++; if (receipt) receipt.generation = f.owner._liveSectorCookGeneration; return pending.promise; };
  const completion = evaluate(pipelineCode, f.owner, f.values);
  f.owner._rendererGeneration++;
  pending.resolve({ ok: true });
  await completion;
  assert.equal(getLoadSession(f.state.render).holds.sectorShellAdmission, true);
});
test('current FIFO deferral and registered census twins execute exactly once', async () => {
  let calls = 0;
  const p = () => { calls++; };
  const f = fixture([p]);
  f.state.render.sectorEnterCookWillRun = () => true;
  lifecycleHelpers.deferSectorEnterMaterialization(f.state, { enterEpoch: 7 }, p);
  assert.equal((await flush(f.cook({ id: 'ceres' }), f.frames)).skipped, false);
  assert.equal(calls, 1);
});
test('current pause early-out drains live FIFO rather than stranding it', async () => {
  const log = [], f = fixture();
  f.state.render.sectorEnterCookWillRun = () => true;
  lifecycleHelpers.deferSectorEnterMaterialization(f.state, { enterEpoch: 7 }, () => provider(log));
  f.state.mode = 'pause';
  assert.equal((await f.cook({ id: 'ceres' })).reason, 'not-flight');
  assert.deepEqual(log, [1, 2, 3, 'closed']);
  assert.deepEqual(f.marks, []);
});
function enterFixture() {
  const f = fixture();
  getLoadSession(f.owner).keepGpu = true;
  f.owner._syncFoundrySet = () => false;
  f.owner._publishAssetResidencyDiagnostics = () => f.marks.push('diagnostics');
  f.owner._publishAssetResidencyDiagnosticsDeferred = () => f.marks.push('diagnostics');
  f.values.arenaStageRunForEntry = arenaStageRunForEntry;
  f.values.clearStaleFlightStockReserve = clearStaleFlightStockReserve;
  f.values.clearRendererMeshLatches = () => f.marks.push('clear');
  f.values.cam = { snapToPlayer() {} };
  f.values.reattachResidentGpuMeshes = () => f.marks.push('reattach');
  if (onSectorEnteredNode) {
    f.values.onSectorEntered = evaluate(source.slice(onSectorEnteredNode.start, onSectorEnteredNode.end), f.owner, f.values);
  }
  return { ...f, enter: evaluate(enterCode, f.owner, f.values) };
}
test('stale queued sector listener does not touch a newer same-sector run', () => {
  const f = enterFixture();
  f.state.world.enterSerial = f.state.enterSerialSeq = 8;
  f.enter({ sectorId: 'ceres', sector: { id: 'ceres' }, enterEpoch: 7 });
  assert.deepEqual(f.marks, []);
});
test('current queued sector listener keeps ordinary keep-GPU path', () => {
  const f = enterFixture();
  f.enter({ sectorId: 'ceres', sector: { id: 'ceres' }, enterEpoch: 7 });
  assert.deepEqual(f.marks, ['clear', 'reattach', 'diagnostics']);
});

const { deferSectorEnterMaterialization: defer, drainDeferredEnterMaterializers: drain } = lifecycleHelpers;
function state() { return { world: { enterSerial: 7 }, render: { sectorEnterCookWillRun: () => true } }; }
test('epochless entries bind the current serial', () => {
  const s = state(); defer(s, {}, () => {});
  assert.equal(s.render.deferredEnterMaterializers[0].epoch, 7);
});
test('same provider and epoch are deduplicated', () => {
  const s = state(), p = () => {}; defer(s, {}, p); defer(s, { enterEpoch: 7 }, p);
  assert.equal(s.render.deferredEnterMaterializers.length, 1);
});
test('not-yet-drained stale epoch is discarded and current FIFO order retained', () => {
  const s = state(), log = []; defer(s, {}, () => log.push('old'));
  s.world.enterSerial = 8;
  defer(s, {}, () => log.push('new-1')); defer(s, {}, function* () { log.push('new-2'); yield; });
  drain(s, { id: 'ceres' });
  assert.deepEqual(log, ['new-1', 'new-2']);
  assert.equal(s.render.deferredEnterMaterializers.length, 0);
});
test('loading remains inline when renderer predicate declines deferral', () => {
  const s = state(); s.render.sectorEnterCookWillRun = () => false;
  assert.equal(defer(s, {}, () => {}), false);
  assert.equal(s.render.deferredEnterMaterializers, undefined);
});

const saveSource = readFileSync(new URL('../src/save/saveSystem.js', import.meta.url), 'utf8');
const saveAst = parse(saveSource, { sourceType: 'module' });
const saveMethods = {};
function findSaveMethods(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'ObjectMethod' && ['_openRestoreSession', '_restoreAsync', '_beginRestoreSequence', '_restoreRequestStale',
    '_takePendingRunTransition', '_emitRestoreStarted',
    '_retainTemporaryCampaignState',
    '_cancelCeresEntityReferenceRestore', '_cancelCeresAttachmentRestore'].includes(node.key?.name)) {
    saveMethods[node.key.name] = (node.async ? 'async function ' : 'function ') + saveSource.slice(node.start, node.end).replace(/^async /, '');
  }
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(findSaveMethods);
    else if (value && typeof value === 'object' && value.type) findSaveMethods(value);
  }
}
findSaveMethods(saveAst);
function realRestoreFixture(f) {
  const boundary = deferred();
  const events = [];
  const owner = {
    state: f.state, helpers: {}, _restoreSequence: 0,
    bus: { emit: (...args) => events.push(args) },
    _cancelActiveAutosave() {},
    *_restoreChunks() { yield; }, // Deserialization chunks/GPU are outside this source-owner test.
    _restoreFrameYield: () => boundary.promise,
    _closeRestoreSession: () => ({ restored: true }),
  };
  const env = {
    createTimeEffects: () => ({ reset() {}, set() {} }),
    nowMs: () => 10, RESTORE_YIELD_SLICE_MS: 8,
    createCatalogStationRestore,
  };
  for (const [name, code] of Object.entries(saveMethods)) owner[name] = evaluate(code, owner, env);
  return { owner, boundary, events };
}

test('actual restore entry stops old jump without publishing against the replacement', async () => {
  const log = [], f = fixture([() => provider(log)]), restore = realRestoreFixture(f);
  const oldRun = f.cook({ id: 'ceres' }, 7);
  const generation = f.owner._liveSectorCookGeneration;
  const restoring = restore.owner._restoreAsync({}, 'latest');
  assert.equal(f.state.world.enterSerial, 8);
  assert.equal(f.owner._liveSectorCookGeneration, generation);
  assert.equal((await flush(oldRun, f.frames)).reason, 'sector-superseded');
  assert.deepEqual(log, [1, 'closed']);
  assert.deepEqual(f.marks, []);
  restore.boundary.resolve();
  await restoring;
});

test('actual restore plus keep-GPU preserves replacement hold from old pipeline', async () => {
  const f = fixture(), restore = realRestoreFixture(f), pending = deferred();
  f.state.render.runArrivalMaterialization = (_sector, _epoch, receipt) => { f.owner._liveSectorCookGeneration++; if (receipt) receipt.generation = f.owner._liveSectorCookGeneration; return pending.promise; };
  const pipeline = evaluate(pipelineCode, f.owner, f.values);
  const restoring = restore.owner._restoreAsync({}, 'latest');
  f.state.mode = 'loading';
  f.owner._sessionLiveSectorCookedId = 'ceres';
  f.values.POST_PROCESS_ROUTE = { BLOOM: 'bloom', GRAPH: 'graph' };
  f.values.reattachResidentGpuMeshes = () => {};
  f.values.prepareMobileOpeningFirstPicture = async () => ({ exactOpeningReceipt: null }); // the exact-picture census is the loading admission's own seam
  getLoadSession(f.state).holds.firstFlightResidencyUntil = null;
  getLoadSession(f.state.render).holds.sectorShellAdmissionSerial = 8;
  assert.equal((await evaluate(preflightCode, f.owner, f.values)()).reason, 'session-recook-keep-gpu');
  assert.equal(f.owner._liveSectorCookGeneration, 1);
  pending.resolve({ skipped: true });
  await pipeline;
  assert.equal(getLoadSession(f.state.render).holds.sectorShellAdmission, true);
  assert.equal(getLoadSession(f.state.render).holds.sectorShellAdmissionSerial, 8);
  assert.equal(getLoadSession(f.state).holds.firstFlightResidencyUntil, null);
  restore.boundary.resolve();
  await restoring;
});

test('actual provider-triggered restore cannot be adopted by the pipeline finalizer', async () => {
  const f = fixture(), restore = realRestoreFixture(f);
  f.owner._simHelpers.sectorCookProviders = [() => restore.owner._openRestoreSession({}, 'latest', {})];
  f.state.render.runArrivalMaterialization = (sector, epoch, receipt) => f.cook(sector, epoch, receipt);
  const pipeline = evaluate(pipelineCode, f.owner, f.values);
  assert.equal(f.state.world.enterSerial, 8);
  await flush(pipeline, f.frames);
  assert.deepEqual(f.marks, []);
  assert.equal(getLoadSession(f.state.render).holds.sectorShellAdmission, true);
});

function preflightFixture() {
  const f = fixture(), opening = deferred();
  f.state.mode = 'loading';
  f.owner._simHelpers = null;
  // This fixture isolates the sector-preflight owner after the exact first-picture
  // seal. Use the real renderer method's guarded idempotent path, not a fake success callback.
  bindRendererOwnerMethods(f.owner);
  getLoadSession(f.owner).picture.prepared = true;
  getLoadSession(f.state.render).holds.graphPublicationFrozen = true;
  f.owner._discardEarlyCrucibleWarm = f.owner._discardEarlyCrucibleWarm || (() => {});
  Object.assign(f.values, {
    // The survival first-picture lift is the only Swarm path; the broad-cook cancellation fixture
    // runs the ordinary (non-survival) full cook. swarmFixture below turns survival on.
    releaseOpeningGraphPublication() {}, survivalRunHoldsArena: () => true, SWARM_RULESET,
    shouldAwaitOpeningGpuCook: () => true,
    resumeAuthoredUpgradeQueueAfterOpening() {},
    pipelineAdmissions: { resumeAutoFlush() {}, pendingCount: 0 },
    indexedShipLikeScan: () => [], indexedTypeScan: () => [],
    createSlicedYield: () => async () => {},
    frameCostFixPending: () => false,
    beginBootWork,
    FOUNDRY_ARENA_ID,
    waitForOpeningCompositionSettled: () => opening.promise,
    waitForAuthoredUpgradeQueueIdle: async () => ({ idle: true }),
    observePipelineAdmission,
    renderWorkProgressMark,
  });
  // The broad whole-sector cook is the tail leg behind the survival first picture; it starts once
  // flight has painted. These fixtures drive that leg.
  const run = evaluate(preflightCode, f.owner, f.values);
  const preflight = (options = {}) => {
    if (options.deferredAfterFirstPicture === undefined) {
      f.state.mode = 'flight';
      getLoadSession(f.state).picture.ready = true;
      getLoadSession(f.state.render).paint.firstPlayableFrameAt = 10;
    }
    return run({ deferredAfterFirstPicture: true, ...options });
  };
  return { ...f, opening, preflight };
}

test('rock-pool yield keeps the GL flush and queue service after one loading present', async () => {
  const declaration = preflightNode.body.body.find((node) => node.type === 'TryStatement')?.block.body
    .find((node) => node.declarations?.some(({ id }) => id.name === 'yieldLiveSectorGpuSlice'));
  const { start, end } = declaration.declarations[0].init;
  const code = source.slice(start, end);
  for (const [reuse, mode, losesContext, usesTimeout, expected] of [
    [false, 'loading', false, false, ['flush', 'background', 'browser-yield', 'freeze', 'unfreeze', 'foundry-env']],
    [true, 'loading', false, false, ['flush', 'background', 'freeze', 'unfreeze', 'foundry-env']],
    [true, 'flight', false, false, ['flush', 'background', 'browser-yield', 'freeze', 'unfreeze', 'foundry-env']],
    [true, 'loading', false, true, ['flush', 'background', 'browser-yield', 'freeze', 'unfreeze', 'foundry-env']],
    [true, 'loading', true, false, ['flush', 'background']],
  ]) {
    const calls = [];
    const state = { mode: 'loading' };
    let present;
    let resume;
    let timeout;
    const yieldLive = evaluate(code, {
      _drainHiddenFreezeQueue: () => calls.push('freeze'),
      _drainHiddenUnfreezeQueue: () => calls.push('unfreeze'),
      _drainFoundryEnvPending: () => calls.push('foundry-env'),
    }, {
      state,
      renderer: { getContext: () => ({ flush: () => calls.push('flush'), isContextLost: () => losesContext }) },
      globalThis: { requestAnimationFrame: (callback) => { present = callback; } },
      setTimeout: (callback) => { timeout = callback; },
      postTaskAtBackgroundPriorityBounded: (callback) => { calls.push('background'); resume = callback; },
      yieldToBrowser: async () => { calls.push('browser-yield'); },
    });
    const pending = yieldLive(reuse);
    assert.deepEqual(calls, []);
    if (usesTimeout) timeout();
    present();
    assert.deepEqual(calls, ['flush', 'background']);
    state.mode = mode;
    resume();
    if (losesContext) await assert.rejects(pending, /webgl-context-lost-during-live-sector-cook/);
    else await pending;
    assert.deepEqual(calls, expected);
  }
});

test('the actual preflight owner stops at its next await after loading admission is cancelled', async () => {
  const f = preflightFixture();
  let active = true;
  const run = f.preflight({ isActive: () => active });
  await nextTurn(); active = false;
  f.opening.resolve({ settled: true });
  assert.equal((await run).reason, 'sector-superseded');
  assert.equal(f.state.render.openingCompositionSettle, undefined);
  assert.deepEqual(f.marks, [], 'cancelled work cannot hold/freeze a replacement presentation');
});

function mobilePreflightFixture() {
  const f = preflightFixture();
  f.values.survivalRunHoldsArena = () => false;
  f.values.isMobileRenderContext = () => true;
  f.values.prepareMobileOpeningFirstPicture = prepareMobileOpeningFirstPicture;
  f.values.isFirstFlightCookEntity = isFirstFlightCookEntity;
  f.values.isInitialAuthoredCompositionEntity = isInitialAuthoredCompositionEntity;
  f.values.collectFirstFlightEffectRoots = collectFirstFlightEffectRoots;
  f.owner._discardEarlyCrucibleWarm = () => f.marks.push('discard-speculative-warm');
  f.owner._openingAdmissionPendingCount = () => {
    assert.equal(f.state.mode, 'loading', 'the loading shell still owns the first picture');
    f.marks.push('watch-opening-admissions');
    return 0;
  };
  const plan = { complete: true, firstPlayablePipelineSet: { complete: true }, drawLeaves: [{ id: 'player' }] };
  Object.assign(f.state.render, {
    prepareOpeningFirstPicture: async () => true,
    *captureOpeningSubmissionPlanSteps() { return plan; },
    drainOpeningSubmissionPlan: async (candidate) => { assert.equal(candidate, plan); return { materials: 1 }; },
    prepareOpeningGpuResources: async () => ({ skipped: false, openingSubmissionPlan: plan }),
  });
  return { ...f, plan, preflight: evaluate(preflightCode, f.owner, f.values) };
}

test('mobile preflight admits the exact picture and cleans up its publication guards once', async () => {
  const f = mobilePreflightFixture();
  const result = await f.preflight();
  assert.equal(result.mobileFirstPicture, true);
  assert.equal(result.plan, f.plan);
  assert.equal(f.state.render.sessionLiveSectorCookedId, 'ceres');
  assert.equal(f.state.render.liveSectorGpuAdmission, false);
  assert.deepEqual(f.marks, ['discard-speculative-warm', 'watch-opening-admissions', 'hold', 'freeze']);
});

test('ordinary desktop preflight admits required picture resources without a future-roster cook', async () => {
  const f = mobilePreflightFixture();
  f.values.isMobileRenderContext = () => false;
  f.values.waitForOpeningCompositionSettled = () => { throw new Error('broad composition cook ran'); };
  const result = await evaluate(preflightCode, f.owner, f.values)();
  assert.equal(result.exactFirstPicture, true);
  assert.equal(result.mobileFirstPicture, false);
  assert.equal(result.plan, f.plan);
  assert.equal(f.state.render.sessionLiveSectorCookedId, 'ceres');
  assert.deepEqual(f.marks, ['discard-speculative-warm', 'watch-opening-admissions', 'hold', 'freeze']);
});

test('finite opening waits for its real player plasma admission and rests it before the picture seal', async () => {
  const f = mobilePreflightFixture(), gate = deferred();
  const root = { parent: f.values.scene };
  let picture = false, released = 0;
  f.state.render.warmupOpeningEffectSubset = options => {
    assert.deepEqual(options, { playerPlasmaOnly: true });
    return { plasma: true, plasmaRoot: root, isActive: () => released === 0,
      releaseWarmSamples() { released++; } };
  };
  f.values.admitSubjectPipelines = (subject, options) => {
    assert.equal(subject, root);
    assert.equal(options.openingRequired, true); assert.equal(options.strict, true);
    assert.equal(options.isActive(), true);
    return gate.promise;
  };
  f.state.render.prepareOpeningFirstPicture = async () => {
    assert.equal(released, 1); picture = true; return true;
  };
  const run = evaluate(preflightCode, f.owner, f.values)();
  await nextTurn(); assert.equal(picture, false);
  gate.resolve({ ok: true });
  assert.equal((await run).exactFirstPicture, true);
  assert.equal(picture, true); assert.equal(released, 1);
});

test('failed or superseded player plasma admission always releases its captured warm', async () => {
  for (const cancel of [false, true]) {
    const f = mobilePreflightFixture(), gate = deferred(), root = { parent: f.values.scene };
    let released = 0, active = true;
    f.state.render.warmupOpeningEffectSubset = () => ({ plasma: true, plasmaRoot: root,
      isActive: () => active, releaseWarmSamples() { released++; } });
    f.values.admitSubjectPipelines = async () => {
      await gate.promise;
      if (!cancel) throw new Error('plasma admission failed');
      return { ok: true };
    };
    const run = evaluate(preflightCode, f.owner, f.values)({ isActive: () => active });
    await nextTurn(); if (cancel) active = false;
    gate.resolve();
    if (cancel) assert.equal((await run).reason, 'sector-superseded');
    else await assert.rejects(run, /plasma admission failed/);
    assert.equal(released, 1);
    assert.equal(f.state.render.sessionLiveSectorCookedId, undefined);
    assert.equal(f.marks.includes('watch-opening-admissions'), false);
  }
});

test('ordinary desktop preflight refuses incomplete required GPU admission', async () => {
  const f = mobilePreflightFixture();
  f.values.isMobileRenderContext = () => false;
  f.values.waitForOpeningCompositionSettled = () => { throw new Error('broad composition cook ran'); };
  f.state.render.prepareOpeningGpuResources = async () => ({ skipped: false, partial: true });
  await assert.rejects(evaluate(preflightCode, f.owner, f.values)(), /GPU resources were not admitted/);
  assert.equal(f.state.render.sessionLiveSectorCookedId, undefined);
  assert.deepEqual(f.marks, ['discard-speculative-warm', 'hold', 'freeze']);
});

function spindlePreflightFixture() {
  const f = mobilePreflightFixture();
  f.values.isMobileRenderContext = () => false;
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {} };
  const spindle = { id: 2, type: 'payload', alive: true, pos: { x: 92, z: 0 },
    data: { scenarioActorId: 'evidence_spindle_47a', assetRef: 'asset.slice.47a_spindle' } };
  const distant = { ...spindle, id: 3, pos: { x: 10000, z: 0 } };
  f.state.playerId = player.id;
  f.state.entityList = [player, spindle, distant];
  f.state.entities = new Map(f.state.entityList.map(entity => [entity.id, entity]));
  f.values.enqueueMissingMeshBuildsSteps = function* (entities, meshes, queued, queue) {
    for (const entity of entities) if (!meshes.has(entity.id)) { queued.add(entity.id); queue.push(entity.id); }
  };
  f.owner._drainMeshBuildQueueSteps = function* () {
    const id = this._meshBuildQueue[this._meshBuildQueueHead++];
    this._meshBuildQueuedIds.delete(id);
    this._meshes.set(id, { userData: { authoredAssetState: 'loading' } });
    f.marks.push(`build:${id}`);
  };
  f.values.requestAuthoredUpgrade = async (root) => {
    f.marks.push('authored-spindle'); root.userData.authoredAssetState = 'authored';
  };
  f.values.admitSubjectPipelines = async (root, options) => {
    assert.equal(root, f.owner._meshes.get(spindle.id));
    assert.equal(options.strict, true); assert.equal(options.openingRequired, true);
    assert.equal(options.isActive(), true);
    f.marks.push('admit-spindle'); return { ok: true };
  };
  const prepare = f.state.render.prepareOpeningFirstPicture;
  f.state.render.prepareOpeningFirstPicture = async (...args) => {
    assert.equal(f.owner._meshes.get(spindle.id)?.userData.authoredAssetState, 'authored',
      'the explicit on-table first-flight actor must exist before the exact picture is frozen');
    assert.equal(f.marks.includes('admit-spindle'), true, 'its actual GPU admission must have completed');
    assert.equal(f.owner._meshes.has(distant.id), false, 'distant scenario work stays on the streaming runway');
    return prepare(...args);
  };
  return { ...f, spindle };
}

test('finite preflight preserves the on-table spindle exception without a future-sector cook', async () => {
  const f = spindlePreflightFixture();
  assert.equal(isInitialAuthoredCompositionEntity(f.spindle, f.state), false);
  assert.equal(isFirstFlightCookEntity(f.spindle, f.state), true);
  const result = await evaluate(preflightCode, f.owner, f.values)();
  assert.equal(result.exactFirstPicture, true);
  assert.ok(f.marks.indexOf('admit-spindle') < f.marks.indexOf('watch-opening-admissions'));
});

test('finite preflight refuses an unavailable explicit first-flight actor', async () => {
  const f = spindlePreflightFixture();
  f.values.requestAuthoredUpgrade = async root => { root.userData.authoredAssetState = 'unavailable'; };
  await assert.rejects(evaluate(preflightCode, f.owner, f.values)(), /first-flight authored actor/);
  assert.equal(f.state.render.sessionLiveSectorCookedId, undefined);
  assert.equal(f.marks.includes('admit-spindle'), false);
});

test('a cancelled first-flight actor cannot admit or stamp the replacement world', async () => {
  const f = spindlePreflightFixture();
  let active = true;
  f.values.requestAuthoredUpgrade = async root => {
    root.userData.authoredAssetState = 'authored'; active = false;
  };
  const result = await evaluate(preflightCode, f.owner, f.values)({ isActive: () => active });
  assert.equal(result.reason, 'sector-superseded');
  assert.equal(f.marks.includes('admit-spindle'), false);
  assert.equal(f.state.render.sessionLiveSectorCookedId, undefined);
  assert.equal(f.marks.includes('hold'), false, 'a retired owner cannot freeze the new publication');
});

test('mobile preflight admits the real dormant structural pools before first input', async () => {
  const f = mobilePreflightFixture();
  const scene = new THREE.Scene(), fx = new ArcadeStructuralFx(scene);
  f.values.scene = scene;
  let admitted = false;
  f.values.admitSubjectPipelines = async (root, options) => {
    assert.equal(root, fx.group);
    assert.equal(options.strict, true); assert.equal(options.openingRequired, true);
    assert.equal(options.isActive(), true);
    assert.equal(fx.getMeshes().every(mesh => mesh.visible === false), true,
      'warming cannot invent active impacts');
    admitted = true; return { ok: true };
  };
  f.state.render.prepareOpeningFirstPicture = async () => {
    assert.equal(admitted, true, 'the first synchronous impact must not own initial GPU preparation');
    return true;
  };
  try { assert.equal((await evaluate(preflightCode, f.owner, f.values)()).mobileFirstPicture, true); }
  finally { fx.dispose(); }
});

test('mobile preflight rejects a required admission failure and restores the current guards', async () => {
  const f = mobilePreflightFixture();
  const error = new Error('required GPU admission failed');
  f.state.render.drainOpeningSubmissionPlan = async () => { throw error; };
  await assert.rejects(f.preflight(), (failure) => failure === error);
  assert.equal(f.state.render.sessionLiveSectorCookedId, undefined);
  assert.equal(f.state.render.liveSectorGpuAdmission, false);
  assert.deepEqual(f.marks, ['discard-speculative-warm', 'hold', 'freeze']);
});

test('superseded mobile preflight preserves the replacement publication guards', async () => {
  const f = mobilePreflightFixture();
  const pending = deferred();
  f.state.render.prepareOpeningFirstPicture = () => pending.promise;
  const run = f.preflight();
  f.state.world.enterSerial = 8;
  pending.resolve(true);
  assert.equal((await run).reason, 'sector-superseded');
  assert.deepEqual(f.marks, ['discard-speculative-warm']);
});

test('preflight same-sector cancellation returns cleanly without stale finalizer writes', async () => {
  const f = preflightFixture();
  const run = f.preflight();
  await nextTurn();
  const newerIds = new Set(['replacement']);
  f.state.world.enterSerial = 8;
  getLoadSession(f.state).roster.liveSectorFirstFlightIds = newerIds;
  f.opening.resolve({ settled: true });
  assert.equal((await run).reason, 'sector-superseded');
  assert.equal(getLoadSession(f.state).roster.liveSectorFirstFlightIds, newerIds);
  assert.deepEqual(f.marks, []);
});

test('survival preflight prefix error keeps original error and performs current-owner cleanup once', async () => {
  const f = preflightFixture();
  const error = new Error('controlled-prefix-failure');
  f.values.bindEnvironmentToStandardMaterialsSteps = function* () { throw error; };
  await assert.rejects(f.preflight(), actual => actual === error);
  assert.deepEqual(f.marks, ['hold'], 'survival retains its existing unfrozen publication policy');
  assert.equal(f.state.render.liveSectorGpuAdmission, false);
});

function gpuFixture() {
  const f = fixture();
  bindRendererOwnerMethods(f.owner);
  f.owner._selectPostRoute = () => 'test-route';
  f.owner._compilePostRoute = async () => {};
  f.owner._startDeferredWarmDecodes = () => {};
  f.owner._beginCrucibleBoundedRosterWarm = () => null;
  f.owner._rosterPrewarmRoots = [];
  f.values.scene.remove = root => { root.parent = null; f.marks.push('remove-warm-root'); };
  f.values.scene.add = root => { root.parent = f.values.scene; };
  f.state.render.restLiveFlightEffectsAfterCook = () => f.marks.push('rest-effects');
  Object.assign(f.values, {
    cam: { obj: {} }, collectFirstFlightEffectRoots: () => [],
    collectFirstFlightEffectRootsSteps: function* () { return []; },
    collectPreparedAuthoredCompileRoots: () => [], syncVisiblePointLightBudget() {},
    // Steps-name stubs must be function-valued generators or the typeof guards
    // route every drive site to its sync fallback and the paced bodies (the code
    // that actually runs in production) stay dead under the harness.
    syncVisiblePointLightBudgetSteps: function* () { yield; },
    collectInstancePoolCompileRootsAndSubjectsSteps: function* () { yield; return { roots: [], subjects: [] }; },
    armAdmissionShadows: () => () => f.marks.push('restore-shadows'),
    revealSubjectForCompile: () => () => f.marks.push('restore-reveal'),
    survivalRunHoldsArena: () => false, createSlicedYield: fn => fn,
    createCookQueuePaceDebt: () => ({ note() {}, due: () => true, clear() {} }),
    shouldAwaitOpeningGpuCook: () => true,
    prepareStartupGpuResidency: async () => ({ ok: true }),
    collectFirstFlightLayerDrawables: () => [], collectInstancePoolCompileRoots: () => [],
    buildOpeningSubmissionPlan: () => ({ compileSubjects: [] }),
    buildOpeningSubmissionPlanSteps: function* () { return { compileSubjects: [] }; },
    uniqueAdmissionUnits: () => ({ programSubjects: [] }),
    collectCompileSubjects: () => [],
  });
  return { ...f, gpu: evaluate(gpuCode, f.owner, f.values) };
}

test('the nested GPU cook honors cancellation from its loading owner after an awaited upload', async () => {
  const f = gpuFixture(), upload = deferred();
  f.state.mode = 'loading';
  let active = true;
  f.values.buildAsteroidLeafWarmGroup = () => ({});
  f.values.prepareStartupGpuResidency = () => upload.promise;
  const run = f.gpu({ isActive: () => active, holdLeftoverFx: true, warmFirstFlightFx: true, skipBuffers: true });
  await nextTurn(); active = false; upload.resolve({ ok: true });
  assert.equal((await run).reason, 'sector-superseded');
  assert.equal(f.marks.includes('rest-effects'), false, 'cancelled nested work cannot rest a replacement effect owner');
});

for (const mode of ['loading', 'flight']) {
  test('admitted actual GPU cook completes in ' + mode + ' without minting a generation', async () => {
    const f = gpuFixture();
    f.state.mode = mode;
    assert.equal((await f.gpu({ holdLeftoverFx: true, skipBuffers: true })).skipped, false);
    assert.equal(f.owner._liveSectorCookGeneration, 0);
    assert.deepEqual(f.marks, ['restore-shadows', 'rest-effects']);
  });
}

test('actual normal jump composed with actual GPU cook completes once', async () => {
  const f = gpuFixture();
  f.state.render.cookLiveSceneGpu = f.gpu;
  const result = await flush(f.cook({ id: 'ceres' }, 7), f.frames);
  assert.equal(result.skipped, false);
  assert.equal(f.owner._liveSectorCookGeneration, 1);
  assert.deepEqual(f.marks, ['restore-shadows', 'restore-shadows', 'rest-effects', 'hold', 'freeze', 'release']);
});

test('actual GPU non-admitted early-out remains unchanged', async () => {
  const f = gpuFixture();
  getLoadSession(f.state.render).holds.sectorShellAdmission = false;
  assert.equal((await f.gpu()).reason, 'not-loading');
  assert.deepEqual(f.marks, []);
});

test('actual GPU cancellation after buffer await preserves new effects and still restores temporary roots', async () => {
  const f = gpuFixture(), buffers = deferred();
  const root = {};
  f.values.buildAsteroidLeafWarmGroup = () => root;
  f.values.prepareStartupGpuResidency = () => buffers.promise;
  const run = f.gpu({ holdLeftoverFx: true, warmFirstFlightFx: true, skipBuffers: true });
  await nextTurn();
  f.state.world.enterSerial = 8;
  buffers.resolve({ ok: true });
  assert.equal((await run).reason, 'sector-superseded');
  assert.equal(root.parent, null);
  assert.equal(f.marks.includes('rest-effects'), false);
  assert.equal(f.marks.filter(x => x === 'remove-warm-root').length, 1);
});

test('deferred clock and tick belong only to actual synchronous provider steps', async () => {
  const f = fixture(), seen = [];
  f.state.render._deferredEnterClock = 99;
  f.state.render._deferredEnterTick = 101;
  f.state.render.sectorEnterCookWillRun = () => true;
  lifecycleHelpers.deferSectorEnterMaterialization(f.state, { enterEpoch: 7, enterSimTime: 10, enterTick: 12 }, function* () {
    for (let i = 0; i < 2; i++) {
      seen.push([f.state.render._deferredEnterClock, f.state.render._deferredEnterTick]);
      yield;
    }
  });
  const run = f.cook({ id: 'ceres' }, 7);
  assert.deepEqual(seen, [[10, 12]]);
  assert.equal(f.state.render._deferredEnterClock, 99);
  assert.equal(f.state.render._deferredEnterTick, 101);
  assert.equal((await flush(run, f.frames)).skipped, false);
  assert.deepEqual(seen, [[10, 12], [10, 12]]);
  assert.equal(f.state.render._deferredEnterClock, 99);
  assert.equal(f.state.render._deferredEnterTick, 101);
});

test('canceled deferred provider cannot clear replacement render clock or tick', async () => {
  const f = fixture(), log = [];
  f.state.render.sectorEnterCookWillRun = () => true;
  lifecycleHelpers.deferSectorEnterMaterialization(f.state, { enterEpoch: 7, enterSimTime: 10, enterTick: 12 }, () => provider(log));
  const run = f.cook({ id: 'ceres' }, 7);
  f.state.render = { ...f.state.render, _deferredEnterClock: 99, _deferredEnterTick: 101 };
  f.state.world.enterSerial = 8;
  assert.equal((await flush(run, f.frames)).reason, 'sector-superseded');
  assert.deepEqual(log, [1, 'closed']);
  assert.equal(f.state.render._deferredEnterClock, 99);
  assert.equal(f.state.render._deferredEnterTick, 101);
});

test('normal pipeline skip without generation mint still releases its own latch', async () => {
  const f = fixture();
  f.values.gpu.software = true;
  await evaluate(pipelineCode, f.owner, f.values);
  assert.equal(getLoadSession(f.state.render).holds.sectorShellAdmission, false);
  assert.equal(getLoadSession(f.state).holds.firstFlightResidencyUntil, 12);
});

test('actual compile receipt prevents same-entry nested cook from lending its generation to old pipeline', async () => {
  const f = fixture(), gpu = deferred();
  let started = false, newer;
  f.state.render.cookLiveSceneGpu = () => gpu.promise;
  f.owner._simHelpers.sectorCookProviders = [() => {
    if (!started) {
      started = true;
      newer = f.cook({ id: 'ceres' }, 7);
    }
  }];
  const oldPipeline = evaluate(pipelineCode, f.owner, f.values);
  await flush(oldPipeline, f.frames);
  assert.equal(f.owner._liveSectorCookGeneration, 2);
  assert.equal(getLoadSession(f.state.render).holds.sectorShellAdmission, true);
  gpu.resolve({ ok: true });
  assert.equal((await flush(newer, f.frames)).skipped, false);
});

for (const [mode, shell] of [['loading', true], ['pause', true], ['flight', false]]) {
  test('stale jump early-out preserves current FIFO in ' + mode + ' shell=' + shell, async () => {
    const f = fixture(), calls = [];
    f.state.world.currentSectorId = 'helios';
    f.state.world.enterSerial = 8;
    f.state.render.sectorEnterCookWillRun = () => true;
    lifecycleHelpers.deferSectorEnterMaterialization(f.state, { enterEpoch: 8 }, sector => calls.push(sector.id));
    f.state.mode = mode;
    getLoadSession(f.state.render).holds.sectorShellAdmission = shell;
    assert.equal((await f.cook({ id: 'ceres' }, 7)).reason, 'stale-enter-superseded');
    assert.deepEqual(calls, []);
    assert.equal(f.state.render.deferredEnterMaterializers.length, 1);
  });
}

test('keep-GPU drain cancellation skips replacement ledger and route work', async () => {
  const f = fixture(), boundary = deferred(), steps = [];
  f.state.mode = 'loading';
  f.owner._sessionLiveSectorCookedId = 'ceres';
  f.owner._meshBuildQueue = [1];
  f.owner._drainPendingMeshBuilds = () => { f.owner._meshBuildQueueHead = 1; };
  f.owner._drainMeshBuildQueue = () => { f.owner._meshBuildQueueHead = 1; return 1; };
  f.owner._selectPostRoute = () => { steps.push('route'); return null; };
  f.values.reattachResidentGpuMeshes = () => {};
  f.values.yieldToBrowser = () => boundary.promise;
  f.values.recordOpeningCookStep = (_render, name) => steps.push(name);
  const run = evaluate(preflightCode, f.owner, f.values)();
  await nextTurn();
  f.state.world.enterSerial = 8;
  boundary.resolve();
  assert.equal((await run).reason, 'sector-superseded');
  assert.deepEqual(steps, ['live.sessionRecook']);
});

test('keep-GPU rehearsal skips a resident census and rescans geometry only after texture refill', async () => {
  for (const pending of [null, 'geometry', 'texture']) {
    const calls = [];
    const f = fixture();
    const scene = new THREE.Scene();
    const texture = new THREE.Texture();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map: texture }));
    scene.add(mesh);
    f.state.mode = 'loading';
    f.owner._sessionLiveSectorCookedId = 'ceres';
    f.owner.scene = scene;
    f.owner.cam = { obj: {} };
    f.values.reattachResidentGpuMeshes = () => {};
    f.values.POST_PROCESS_ROUTE = { BLOOM: 'bloom', GRAPH: 'graph' };
    f.values.admissionPaceYield = async () => {};
    f.values.console.warn = (_message, error) => assert.fail(error);
    f.values.presentedDetachDrawsArmed = renderer => {
      assert.equal(renderer, f.values.renderer);
      return pending !== null;
    };
    f.values.collectStartupAdmissionResourcesSteps = root => {
      calls.push('census');
      return collectStartupAdmissionResourcesSteps(root);
    };
    f.values.detachedTextureUploadPending = candidate => pending === 'texture' && candidate === texture;
    f.values.detachedGeometryUploadPending = geometry => pending === 'geometry' && geometry === mesh.geometry;
    f.values.rehydrateDetachedTextures = async textures => {
      assert.deepEqual(textures, [texture]);
      const previous = mesh.geometry;
      mesh.geometry = new THREE.SphereGeometry();
      previous.dispose();
      calls.push('texture-refill');
    };
    f.values.reattachDetachedSubjectGeometries = async root => {
      assert.deepEqual(collectStartupGeometries(root), [mesh.geometry]);
      calls.push('geometry-rescan');
    };
    f.values.rehydrateDetachedGeometries = async geometries => {
      assert.deepEqual(geometries, [mesh.geometry]);
      calls.push('geometry-refill');
    };
    f.values.assertPackageGeometryRefillReady = () => {};
    f.values.prepareMobileOpeningFirstPicture = async () => ({ exactOpeningReceipt: null }); // the exact-picture census is the loading admission's own seam
    f.values.renderer.render = () => calls.push('rehearsal');
    f.values.renderer.getContext = () => ({ finish: () => calls.push('finish') });
    try {
      const receipt = await evaluate(preflightCode, f.owner, f.values)();
      assert.equal(receipt.reason, 'session-recook-keep-gpu');
      const payloadWork = pending === 'texture' ? ['census', 'texture-refill', 'geometry-rescan']
        : pending === 'geometry' ? ['census', 'geometry-refill'] : [];
      assert.deepEqual(calls, [...payloadWork, 'rehearsal', 'finish']);
    } finally {
      texture.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
});

test('preflight pending-admission completion cannot invoke replacement providers or stamp its composition', async () => {
  const f = preflightFixture(), pending = deferred(), calls = [];
  let draining = false;
  f.state.render.drainPendingPipelineAdmissions = () => {
    draining = true;
    return pending.promise;
  };
  const run = f.preflight();
  // An unsettled composition keeps the pipeline drain on the preflight path.
  f.opening.resolve({ settled: false, reason: 'timeout' });
  await nextTurn();
  assert.equal(draining, true);
  const replacement = { sentinel: true };
  f.state.world.enterSerial = 8;
  f.state.render.openingCompositionSettle = replacement;
  f.owner._simHelpers = { sectorCookProviders: [() => calls.push('replacement-provider')] };
  pending.resolve({ ok: true });
  assert.equal((await run).reason, 'sector-superseded');
  assert.equal(f.state.render.openingCompositionSettle, replacement);
  assert.deepEqual(calls, []);
  assert.deepEqual(f.marks, []);
});

test('provider iterator closes when the yielded frame reports context loss', async () => {
  const log = [], f = fixture([() => provider(log)]);
  f.values.renderer.getContext = () => ({ flush() {}, isContextLost: () => true });
  await assert.rejects(flush(f.cook({ id: 'ceres' }, 7), f.frames), /webgl-context-lost-during-live-sector-cook/);
  assert.deepEqual(log, [1, 'closed']);
});

test('presentation iterator closes when the yielded frame reports context loss', async () => {
  const log = [], f = fixture();
  let frames = 0;
  f.values.collectMeshPresentationEntitiesChunked = () => provider(log);
  f.values.renderer.getContext = () => ({ flush() {}, isContextLost: () => ++frames > 1 });
  await assert.rejects(flush(f.cook({ id: 'ceres' }, 7), f.frames), /webgl-context-lost-during-live-sector-cook/);
  assert.deepEqual(log, [1, 'closed']);
});

test('full cold survival preflight completes and publishes captured sector', async()=>{
 const f=preflightFixture();
 f.values.scene.traverse=()=>{};
 f.values.collectMeshPresentationEntities=()=>{};
 f.values.shouldAwaitOpeningGpuCook=()=>false;
 f.values.prepareStartupGpuResidency=async()=>({ok:true});
 f.values.recordAuthoredAdmissionBlockingSlice=()=>{};
 f.owner._parkBoundedWarmRoots=()=>({roots:0,nodes:0});
 f.state.render.drainPendingPipelineAdmissions=async()=>({pendingCount:0});
 f.opening.resolve({settled:true});
 const result=await f.preflight();
 assert.equal(result.skipped,false);
 assert.equal(f.owner._liveSectorCookGeneration,1);
 assert.equal(f.owner._sessionLiveSectorCookedId,'ceres');
 assert.equal(f.state.render.sessionLiveSectorCookedId,'ceres');
 assert.deepEqual(f.marks,['hold']);
});
test('GPU buffer error removes temporary root and preserves original rejection',async()=>{
 const f=gpuFixture(), err=new Error('buffer-failure'), root={};
 f.values.buildAsteroidLeafWarmGroup=()=>root;
 f.values.prepareStartupGpuResidency=async()=>{throw err;};
 await assert.rejects(f.gpu({holdLeftoverFx:true,warmFirstFlightFx:true,skipBuffers:true}),e=>e===err);
 assert.equal(root.parent,null);
 assert.equal(f.marks.filter(x=>x==='remove-warm-root').length,1);
 assert.equal(f.marks.includes('rest-effects'),false);
});
test('ordinary provider failure preserves later provider order and finalization',async()=>{
 const calls=[], f=fixture([()=>{calls.push('fails');throw new Error('isolated-provider');},()=>calls.push('next')]);
 const result=await flush(f.cook({id:'ceres'},7),f.frames);
 assert.equal(result.skipped,false);
 assert.deepEqual(calls,['fails','next']);
 assert.deepEqual(f.marks,['hold','freeze','release']);
});
test('stale census teardown stops before disposing remaining/new live mesh',async()=>{
 const f=fixture(), disposed=[];
 const oldMesh={name:'old'},liveMesh={name:'new-live'};
 f.owner._meshes=new Map([['old',oldMesh],['new-live',liveMesh]]);
 f.owner.scene=f.values.scene;
 f.owner.scene.remove=()=>{};
 f.owner._unbindPresentationMesh=()=>{};
 Object.assign(f.values,{
  resolveWorldPresentationEntity:()=>null,isEntityRenderRelevant:()=>false,
  releaseAsteroidInstancesForEntity(){},disposeObject:mesh=>disposed.push(mesh.name),
  disposeObjectSteps:(mesh)=>{disposed.push(mesh.name);return{next:()=>({done:true})};},
  noteShadowMeshRemoved(){},clearEntityMeshReference(){},
 });
 const running=f.cook({id:'ceres'},7);
 for(let n=0;n<10 && !disposed.length;n++){await nextTurn();if(f.frames.length)f.frames.shift()();}
 assert.deepEqual(disposed,['old']);
 f.state.world.enterSerial=8;
 const result=await flush(running,f.frames);
 assert.equal(result.reason,'sector-superseded');
 assert.deepEqual(disposed,['old']);
 assert.equal(f.owner._meshes.get('new-live'),liveMesh);
 assert.deepEqual(f.marks,[]);
});
for(const stage of ['gpu','preflight','pipeline']) test('state identity replacement cancels '+stage,async()=>{
 const f=stage==='gpu'?gpuFixture():stage==='preflight'?preflightFixture():fixture(), pending=deferred();
 let run;
 if(stage==='gpu'){
  f.owner._compilePostRoute=()=>pending.promise;
  run=f.gpu();
 }else if(stage==='preflight'){
  run=f.preflight();
  await nextTurn();
 }else{
  f.state.render.runArrivalMaterialization=()=>pending.promise;
  run=evaluate(pipelineCode,f.owner,f.values);
 }
 f.owner.state={...f.state};
 if(stage==='preflight')f.opening.resolve({settled:true});else pending.resolve({ok:true});
 const result=await run;
 if(stage!=='pipeline')assert.equal(result.reason,'sector-superseded');
 assert.equal(f.marks.includes('hold'),false);
 assert.equal(f.marks.includes('rest-effects'),false);
 assert.equal(getLoadSession(f.state.render).holds.sectorShellAdmission,true);
});

test('Ceres appearance owner survives a stale same-sector enter epoch', () => {
  const f = enterFixture(), canceled = [];
  const newOwner = { cancel: reason => canceled.push(reason) };
  f.owner._appearanceReplacements = new Map([['new-ceres-owner', newOwner]]);
  f.state.world.enterSerial = f.state.enterSerialSeq = 8;
  f.enter({ sectorId: 'ceres', sector: { id: 'ceres' }, enterEpoch: 7 });
  assert.deepEqual(canceled, []);
  assert.strictEqual(f.owner._appearanceReplacements.get('new-ceres-owner'), newOwner);
  assert.deepEqual(f.marks, []);
});

test('Ceres appearance owner survives an epochless event for a departed sector', () => {
  const f = enterFixture(), canceled = [];
  const newOwner = { cancel: reason => canceled.push(reason) };
  f.owner._appearanceReplacements = new Map([['new-ceres-owner', newOwner]]);
  f.state.world.currentSectorId = 'new-sector';
  f.enter({ sectorId: 'ceres', sector: { id: 'ceres' } });
  assert.deepEqual(canceled, []);
  assert.strictEqual(f.owner._appearanceReplacements.get('new-ceres-owner'), newOwner);
  assert.deepEqual(f.marks, []);
});

test('Ceres appearance owner is canceled once by its current sector enter', () => {
  const f = enterFixture(), canceled = [];
  f.owner._appearanceReplacements = new Map([['old-ceres-owner', {
    cancel: reason => canceled.push(reason),
  }]]);
  f.enter({ sectorId: 'ceres', sector: { id: 'ceres' }, enterEpoch: 7 });
  assert.deepEqual(canceled, ['appearance-sector-changed']);
  assert.deepEqual(f.marks, ['clear', 'reattach', 'diagnostics']);
});

test('throwing provider return preserves supersession and both captured clock owners', async () => {
  const f = fixture(), closed = [], capturedRender = f.state.render;
  capturedRender._deferredEnterClock = 40;
  capturedRender._deferredEnterTick = 41;
  capturedRender.sectorEnterCookWillRun = () => true;
  lifecycleHelpers.deferSectorEnterMaterialization(f.state, {
    enterEpoch: 7, enterSimTime: 10, enterTick: 12,
  }, () => ({
    next: () => ({ done: false }),
    return() {
      closed.push([capturedRender._deferredEnterClock, capturedRender._deferredEnterTick]);
      throw new Error('controlled-finalizer-failure');
    },
  }));
  const run = f.cook({ id: 'ceres' }, 7);
  const replacementRender = { ...capturedRender, _deferredEnterClock: 99, _deferredEnterTick: 101 };
  f.state.render = replacementRender;
  f.state.world.enterSerial = 8;
  assert.equal((await flush(run, f.frames)).reason, 'sector-superseded');
  assert.deepEqual(closed, [[10, 12]], 'cleanup closes once under the captured emit clock');
  assert.equal(capturedRender._deferredEnterClock, 40);
  assert.equal(capturedRender._deferredEnterTick, 41);
  assert.equal(replacementRender._deferredEnterClock, 99);
  assert.equal(replacementRender._deferredEnterTick, 101);
  assert.deepEqual(f.marks, []);
});

test('throwing provider step and return isolate failure without skipping its sibling', async () => {
  const calls = [];
  const f = fixture([() => ({
    next() { calls.push('failed-step'); throw new Error('controlled-step-failure'); },
    return() { calls.push('closed'); throw new Error('controlled-finalizer-failure'); },
  }), () => calls.push('sibling')]);
  const result = await flush(f.cook({ id: 'ceres' }, 7), f.frames);
  assert.equal(result.skipped, false);
  assert.deepEqual(calls, ['failed-step', 'closed', 'sibling']);
  assert.deepEqual(f.marks, ['hold', 'freeze', 'release']);
});

test('throwing presentation finalizer preserves the original context-loss rejection', async () => {
  const f = fixture();
  let contextReads = 0, closed = 0;
  f.values.collectMeshPresentationEntitiesChunked = () => ({
    next: () => ({ done: false }),
    return() { closed++; throw new Error('controlled-collect-finalizer-failure'); },
  });
  f.values.renderer.getContext = () => ({ flush() {}, isContextLost: () => ++contextReads > 1 });
  await assert.rejects(flush(f.cook({ id: 'ceres' }, 7), f.frames), /webgl-context-lost-during-live-sector-cook/);
  assert.equal(closed, 1);
});

for (const timing of ['early-sibling', 'late-sibling', 'superseded']) {
  test(`fanned preflight admissions retain rejection ownership: ${timing}`, async () => {
    const f = preflightFixture();
    const opening = Promise.withResolvers(), upgrades = Promise.withResolvers();
    const openingError = new Error('webgl-context-lost-during-live-sector-cook');
    const upgradeError = new Error('sibling-upgrade-context-loss');
    let issued = 0, active = true;
    f.values.waitForOpeningCompositionSettled = () => { issued++; return opening.promise; };
    f.values.waitForAuthoredUpgradeQueueIdle = () => { issued++; return upgrades.promise; };
    const running = f.preflight({ isActive: () => active });
    const result = timing === 'superseded'
      ? running
      : assert.rejects(running, error => error === openingError);
    await nextTurn();
    assert.equal(issued, 2, 'both real admission siblings start before either is awaited');
    if (timing === 'early-sibling') {
      upgrades.reject(upgradeError);
      await nextTurn();
      opening.reject(openingError);
    } else if (timing === 'superseded') {
      active = false;
      opening.resolve({ settled: true });
      assert.equal((await result).reason, 'sector-superseded');
      upgrades.reject(upgradeError);
    } else {
      opening.reject(openingError);
      await result;
      upgrades.reject(upgradeError);
    }
    await result;
    // A detached sibling used to become a global unhandled rejection here.
    await nextTurn();
    assert.equal(f.state.render.openingCompositionSettle, undefined);
  });
}

// ===== LOAD-02 — swarm first-picture lift gate =====

function swarmFixture() {
  const f = preflightFixture();
  const player = { id: 1, type: 'ship', isPlayer: true, alive: true, pos: { x: 0, z: 0 }, data: {} };
  const wasp = { id: 2, type: 'ship', alive: true, pos: { x: 30, z: 10 }, data: { archetypeId: 'wasp' } };
  const pad = { id: 3, type: 'pickup', alive: true, pos: { x: 5, z: 5 }, data: {} };
  const debris = { id: 4, type: 'asteroid', alive: true, pos: { x: 20, z: 0 },
    data: { swarmArenaDebris: true, typeId: 'ast_common_rock', tint: null, poolKeys: ['k1'] } };
  const farStation = { id: 5, type: 'station', alive: true, pos: { x: 90000, z: 0 }, data: {} };
  f.state.playerId = player.id;
  f.state.entityList = [player, wasp, pad, debris, farStation];
  f.state.entities = new Map(f.state.entityList.map(e => [e.id, e]));
  f.state.world.asteroidField = { rocks: [] };
  for (const e of f.state.entityList) {
    f.owner._meshes.set(e.id, { userData: { entity: e }, name: `mesh${e.id}` });
  }
  f.owner._asteroidInstancePool = {
    variants: [null, null, { mesh: { name: 'chunk_v2' } }, null, null],
    keyed: new Map(), disposed: false,
  };
  f.owner._shadowDepthEnabled = () => true;
  f.owner._shadowDepthLight = () => null;
  f.owner._depthCollectLightSig = () => null;
  f.owner._livingHullPresentation = {
    root: { name: 'living-hull' },
    beginGpuWarmup: () => { f.marks.push('lh-warm'); return () => f.marks.push('lh-restore'); },
  };
  f.owner._openingAdmissionPendingCount = () => 0;
  f.owner._settleLeanManifestProof = async () => ({ ok: true });
  f.owner._parkBoundedWarmRoots = () => ({ roots: 0, nodes: 0 });
  const admitted = [];
  const tailCalls = [];
  Object.assign(f.values, {
    // The deferred-tail wait loop spins on this seam: a microtask yield starves
    // the test's own nextTurn so openingFirstPictureReady could never flip.
    yieldToBrowser: () => new Promise(r => setImmediate(r)),
    resolveWorldPresentationEntity: (state, id) => state.entities.get(id),
    survivalRunHoldsArena: () => true,
    isEntityRenderRelevant: (e) => e.alive !== false,
    makeHoldExemptScanContext: () => ({ player: { pos: { x: 0, z: 0 } }, glass: { halfX: 100, halfZ: 60 } }),
    entityIsOnReadableGlassScan: (entity) => entity.pos && Math.abs(entity.pos.x) < 1000,
    laneCommandSink: () => false,
    firstFlightRockCookRadiusWu: () => 400,
    queryAsteroidFieldNearestSteps: function* () {},
    FIRST_FLIGHT_ROCK_COOK_CAP: 25,
    asteroidFirstFlightCookKey: () => 'ast_common_rock||2',
    asteroidPoolCensusKeys: (e) => (e.data && e.data.poolKeys) || [],
    asteroidLeafResources: (t, v) => ({ variant: v, geometry: { uuid: 'g' + v }, material: { uuid: 'm' + v } }),
    asteroidPoolWarmResources: () => [],
    warmAsteroidInstanceVariants: (pool, resources) => { f.marks.push(`pool-warm-v${resources.length}`); },
    warmAsteroidInstanceKeys: () => {},
    requestAuthoredUpgrade: async () => {},
    admitSubjectPipelines: async (root) => { admitted.push(root && root.name || String(root)); return { ok: true }; },
    authoredReadmissionStatus: (status) => status == null || status === 'missing'
      || status === 'awaiting-authored-admission' || status === 'cancelled-before-load'
      || status === 'orphaned-before-swap' || status === 'orphaned-after-pipeline-compile',
    isOwnerInactiveTouchError: (error) => !!(error && error.code === 'SF_EXACT_TARGET_OWNER_INACTIVE'),
    prepareMobileOpeningFirstPicture: async () => {
      f.marks.push('exact-picture');
      return { plan: { drawLeaves: [1] }, submission: { materials: 3 }, resources: {} };
    },
    driveCompileShadowDepthPipelines: async (opts) => {
      f.marks.push('depth:' + (opts.subjects || []).map(s => s.name || '?').join('+'));
      return { subjects: opts.subjects.length };
    },
    captureObjectHome: () => {}, restoreObjectHome: () => {},
    THREE, survivalDefersArenaDressingJob: () => false,
    stormWarn: () => {}, laneWarn: () => {}, noteLaneFault: () => {},
    runCookSyncTwin: (name, fn, fallback) => { try { return fn(); } catch { return fallback; } },
    closeCookStepsIter: () => {},
    collectInstancePoolCompileRootsAndSubjectsSteps: function* () { return { roots: [], subjects: [] }; },
    collectCompileSubjectsPaced: async () => [],
    uniqueAdmissionUnits: () => ({ programSubjects: [], geometrySubjects: [] }),
    admitOpeningUnitsAcrossSlices: async () => ({ ok: true }),
    materialHasCompiledProgram: () => true,
    openingCompileIssueKey: () => null,
    beginScenePipelineReadinessBatch: () => ({ close() {} }),
    stampSubjectEnvAsync: async () => {},
    revealSubjectForCompile: () => () => {},
    revealSubjectWithAncestors: () => () => {},
    touchExactTargetSubject: async () => ({}),
    touchExactTargetSubjects: async () => ({}),
    mintTouchDrawableSession: async () => null,
    armAdmissionShadows: () => () => {},
    flushPipelinesBehindShell: () => {},
    collectOpeningResidencySubjects: () => [],
    isBoundedWarmRoot: () => false,
    residencyPolicy: () => ({ geometryBatchDrawables: [], textureBatch: {} }),
    recordAuthoredAdmissionBlockingSlice: () => {},
    collectFirstFlightCookEntities: () => [player, wasp],
  });
  f.state.render.prepareLiveSectorBeforeFlight = async (opts) => {
    tailCalls.push(opts);
    return { skipped: false };
  };
  f.state.render.cookLiveSceneGpu = async () => {
    f.marks.push('gpu-cook');
    f.state.render.idsAtCook = getLoadSession(f.state).roster.liveSectorFirstFlightIds
      ? [...getLoadSession(f.state).roster.liveSectorFirstFlightIds] : null;
    return { ok: true };
  };
  f.state.render.preparePostOpeningPipelines = async () => { f.marks.push('post-opening'); };
  return { ...f, admitted, tailCalls, player, wasp, pad, debris, farStation };
}

test('LOAD-02: survival preflight seals the exact in-view picture and returns early', async () => {
  const f = swarmFixture();
  getLoadSession(f.state).picture.ready = true;
  f.opening.resolve({ settled: true });
  const result = await flush(f.preflight({ deferredAfterFirstPicture: false }), f.frames);
  assert.equal(result.swarmFirstPicture, true);
  assert.equal(result.exactFirstPicture, true);
  assert.equal(f.marks.includes('gpu-cook'), false, 'the broad sector cook must not run inside the barrier');
  assert.equal(f.marks.includes('exact-picture'), true, 'the exact first-picture seal must run');
  // In-view roots admitted: player, wasp, pad, debris — plus the in-view pool chunk.
  // The far Helios-class station stays on the deferred tail, never in the barrier.
  assert.ok(f.admitted.includes('mesh1'), 'player hull admitted');
  assert.ok(f.admitted.includes('mesh2'), 'round-1 wasp admitted');
  assert.ok(f.admitted.includes('mesh3'), 'floor pad admitted');
  assert.ok(f.admitted.includes('mesh4'), 'arena debris admitted');
  assert.ok(f.admitted.includes('chunk_v2'), 'in-view rock pool chunk admitted');
  assert.equal(f.admitted.includes('mesh5'), false, 'off-glass station must not enter the barrier');
  assert.ok(f.marks.some(m => m.startsWith('depth:')), 'shadow-depth sweep ran for the picture subjects');
  assert.ok(f.marks.includes('lh-warm'), 'living-hull depth variant warmed');
  // The deferred tail leg was kicked with its marker option.
  assert.equal(f.tailCalls.length, 1);
  assert.equal(f.tailCalls[0].deferredAfterFirstPicture, true);
  assert.equal(getLoadSession(f.state.render).holds.vfxFrozen, true, 'survival finally arms the VFX hold');
});

test('LOAD-02 deferred leg waits for the first flight paint, then runs the full cook', async () => {
  const f = swarmFixture();
  getLoadSession(f.state).picture.ready = false;
  f.opening.resolve({ settled: true });
  let done = false;
  const run = f.preflight({ deferredAfterFirstPicture: true }).then(r => { done = true; return r; });
  await nextTurn();
  assert.equal(done, false, 'the tail leg must hold until the outer gate commits the picture');
  getLoadSession(f.state).picture.ready = true;
  f.state.mode = 'flight';
  await nextTurn();
  assert.equal(done, false, 'admission and flight mode alone do not release the broad cook');
  f.state.mode = 'paused';
  await nextTurn();
  assert.equal(done, false, 'pause parks the tail for the same flight');
  getLoadSession(f.state.render).paint.firstPlayableFrameAt = 10;
  f.state.mode = 'flight';
  const result = await flush(run, f.frames);
  assert.equal(result.skipped, false);
  assert.equal(f.marks.includes('gpu-cook'), true, 'the released tail leg runs the ordinary full cook');
  assert.equal(f.tailCalls.length, 0, 'the tail leg must not re-arm the barrier (no self-recursion)');
});

test('LOAD-02 deferred leg retires when its admission is replaced', async () => {
  const f = swarmFixture();
  f.state.render.admissionRunGeneration = 2;
  const run = f.preflight({ deferredAfterFirstPicture: true, admissionGeneration: 2 });
  await nextTurn();
  f.state.render.admissionRunGeneration = 3;
  const result = await flush(run, f.frames);
  assert.deepEqual(result, { skipped: true, reason: 'sector-superseded' });
  assert.equal(f.marks.includes('gpu-cook'), false);
});

test('LOAD-02 deferred leg after an admitted flight paint proceeds without waiting', async () => {
  const f = swarmFixture();
  f.state.mode = 'flight';
  getLoadSession(f.state).picture.ready = true;
  getLoadSession(f.state.render).paint.firstPlayableFrameAt = 10;
  f.opening.resolve({ settled: true });
  const result = await flush(f.preflight({ deferredAfterFirstPicture: true }), f.frames);
  assert.equal(result.skipped, false);
  assert.equal(f.marks.includes('gpu-cook'), true);
});
