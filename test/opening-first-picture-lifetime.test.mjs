import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { createSnapshotFence, packPresentationWorldToFenceSteps } from '../src/render/snapshotFence.js';
import { getLoadSession } from '../src/render/loadSession.js';
import { stageLoadSession } from '../src/render/loadSession.js';
// Source-slice tests evaluate renderer code with `new Function`; the slice reads this global.
globalThis.getLoadSession = getLoadSession;

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const canonicalRendererPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)), '../src/render/renderer.js',
);

// Resolve the copied module's direct imports from the checkout, including bare packages:
// a clean CI temp directory has no repository node_modules ancestor. Imported production
// modules retain their own imports and execute the actual renderer driver.
const runtimeRoot = await mkdtemp(path.join(tmpdir(), 'spaceface-opening-owner-'));
const runtimeRendererPath = path.join(runtimeRoot, 'renderer.mjs');
const rendererSource = await readFile(canonicalRendererPath, 'utf8');
const productionRendererDir = path.join(repoRoot, 'src/render');
const absoluteImport = (specifier) => specifier.startsWith('.')
  ? pathToFileURL(path.resolve(productionRendererDir, specifier)).href
  : import.meta.resolve(specifier);
const runtimeSource = rendererSource.replace(
  /((?:\bfrom\s+|\bimport\s*\(\s*))(['"])(\.\.?\/[^'"]+|[^\s'"]+)\2/g,
  (_match, prefix, quote, specifier) => `${prefix}${quote}${absoluteImport(specifier)}${quote}`,
);
await writeFile(runtimeRendererPath, runtimeSource, 'utf8');
const { render: renderSystem } = await import(`${pathToFileURL(runtimeRendererPath).href}?opening-owner`);
test.after(async () => { await rm(runtimeRoot, { recursive: true, force: true }); });

function deferred() {
  let resolve;
  const promise = new Promise((yes) => { resolve = yes; });
  return { promise, resolve };
}

function ownerFixture() {
  const nativeRenderer = { name: 'opening-owner-renderer' };
  const renderState = stageLoadSession({
    admissionRunGeneration: 4,
    renderer: nativeRenderer,
    'holds.deferMeshStreaming': false,
    'holds.graphPublicationFrozen': false,
    'holds.vfxFrozen': false,
  });
  const state = {
    mode: 'loading',
    render: renderState,
    world: { enterSerial: 9 },
    contextRestoreSeq: 2,
  };
  const owner = Object.create(renderSystem);
  Object.assign(owner, stageLoadSession({
    state,
    renderer: nativeRenderer,
    scene: {},
    _rendererGeneration: 6,
    _contextRecovery: { generation: 3 },
    _rendererResourcesDisposed: false,
    _contextLost: false,
    _shipAuxPool: { pendingGrowth: null },
    _envMap: {},
    _envMapSource: 'reflection-cards',
    _foundryEnvTexture: null,
    'holds.graphPublicationGate': null,
    'opening.loadingAdmission': null,
    'picture.prepared': false,
    'holds.deferMeshStreaming': false,
    _activityFrame: { prior: true },
    _activityFrameTick: 17,
  }));
  return { owner, state, renderState, nativeRenderer };
}

function parkOnPublishYield(owner, counters) {
  owner._publishOpeningFirstPictureSteps = function* publishSteps() {
    counters.started += 1;
    try {
      yield;
      counters.resumed += 1;
      return true;
    } finally {
      counters.closed += 1;
    }
  };
  owner._openingFirstPictureUpgradePromisesSteps = function* upgradeSteps() {
    return [];
  };
}

async function flush() {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
}

test('disposed opening owner closes a parked publish iterator without retry, fallback, or successor writes', async () => {
  const fixture = ownerFixture();
  const counters = { started: 0, resumed: 0, closed: 0 };
  let syncFallbackCalls = 0;
  parkOnPublishYield(fixture.owner, counters);
  fixture.owner._publishOpeningFirstPicture = () => {
    syncFallbackCalls += 1;
    return true;
  };
  const priorScheduler = globalThis.scheduler;
  const parked = deferred();
  globalThis.scheduler = { yield: () => parked.promise };
  try {
    const pending = fixture.owner.prepareOpeningFirstPicture();
    await flush();
    assert.equal(counters.started, 1, 'the real publish driver reached its first yield');
    // The current loading owner freezes publication only at the final census. Stamp retirement
    // sentinels here so the stale-finally check still detects a write after disposal.
    getLoadSession(fixture.owner).picture.prepared = true;
    getLoadSession(fixture.renderState).holds.deferMeshStreaming = true;
    fixture.owner._rendererResourcesDisposed = true;
    fixture.owner.state = null;
    parked.resolve();
    await assert.rejects(pending, /owner became inactive/);
    assert.equal(counters.resumed, 0, 'a disposed owner never resumes the generator body');
    assert.equal(counters.closed, 1, 'the parked iterator is closed exactly once');
    assert.equal(syncFallbackCalls, 0, 'cancellation never runs the permissive sync fallback');
    assert.equal(getLoadSession(fixture.owner).picture.prepared, true,
      'stale cleanup does not rewrite the disposed owner latch');
    assert.equal(getLoadSession(fixture.renderState).holds.deferMeshStreaming, true,
      'stale cleanup does not write through the disposed state');
  } finally {
    globalThis.scheduler = priorScheduler;
  }
});

test('replacement owner generation cancels publish and upgrade waits without touching successor flags', async () => {
  const fixture = ownerFixture();
  const counters = { started: 0, resumed: 0, closed: 0 };
  let syncFallbackCalls = 0;
  parkOnPublishYield(fixture.owner, counters);
  fixture.owner._publishOpeningFirstPicture = () => {
    syncFallbackCalls += 1;
    return true;
  };
  const successorRenderer = { name: 'successor-renderer' };
  const successorRender = stageLoadSession({
    admissionRunGeneration: 5,
    renderer: successorRenderer,
    'holds.deferMeshStreaming': false,
    'holds.graphPublicationFrozen': false,
    'holds.vfxFrozen': false,
  });
  const successorState = {
    mode: 'loading',
    render: successorRender,
    world: { enterSerial: 10 },
    contextRestoreSeq: 3,
  };
  const priorScheduler = globalThis.scheduler;
  const parked = deferred();
  globalThis.scheduler = { yield: () => parked.promise };
  try {
    const pending = fixture.owner.prepareOpeningFirstPicture();
    await flush();
    assert.equal(counters.started, 1);
    fixture.owner.state = successorState;
    fixture.owner.renderer = successorRenderer;
    fixture.owner._rendererGeneration = 7;
    fixture.owner._contextRecovery = { generation: 4 };
    getLoadSession(fixture.owner).picture.prepared = true;
    fixture.owner._openingPublishDegradeEpoch = 91;
    fixture.owner._openingPublishDegradeVerdict = 'successor-cache';
    parked.resolve();
    await assert.rejects(pending, /owner became inactive/);
    assert.equal(counters.resumed, 0);
    assert.equal(counters.closed, 1);
    assert.equal(syncFallbackCalls, 0, 'replacement cancellation skips sync fallback');
    assert.equal(getLoadSession(fixture.owner).picture.prepared, true,
      'the old call does not clear the replacement owner readiness latch');
    assert.equal(fixture.owner._openingPublishDegradeEpoch, 91);
    assert.equal(fixture.owner._openingPublishDegradeVerdict, 'successor-cache');
    assert.equal(getLoadSession(successorRender).holds.deferMeshStreaming, false,
      'the stale finally path leaves successor defer state untouched');
    assert.equal(getLoadSession(successorRender).holds.graphPublicationFrozen, false,
      'the stale path cannot publish the old graph gate into the successor');
    assert.equal(getLoadSession(successorRender).holds.vfxFrozen, false);
  } finally {
    globalThis.scheduler = priorScheduler;
  }
});

test('live owner preserves one TypeError re-mint and successful second publish', async () => {
  const fixture = ownerFixture();
  let publishCalls = 0;
  let syncFallbackCalls = 0;
  fixture.owner._publishOpeningFirstPictureSteps = function* publishSteps() {
    publishCalls += 1;
    if (publishCalls === 1) throw new TypeError('transient publish fault');
    return true;
  };
  fixture.owner._openingFirstPictureUpgradePromisesSteps = function* upgradeSteps() {
    return [];
  };
  fixture.owner._publishOpeningFirstPicture = () => {
    syncFallbackCalls += 1;
    return true;
  };
  const result = await fixture.owner.prepareOpeningFirstPicture();
  assert.equal(result, true);
  assert.equal(publishCalls, 3, 'initial fault remints once, then final publication runs once');
  assert.equal(syncFallbackCalls, 0, 'a live owner still succeeds before the sync fallback');
  assert.equal(getLoadSession(fixture.owner).picture.prepared, true);
});

test('opening snapshot pack retires the parked frame writer and owns the fence through commit', () => {
  const rows = Array.from({ length: 600 }, (_, index) => ({
    id: index + 1,
    type: 'ship',
    alive: true,
    pos: { x: index, y: 0, z: 0 },
    prevPos: { x: index, y: 0, z: 0 },
    rot: 0,
    radius: 1,
  }));
  const world = createPresentationWorld();
  world.rebuildFromEntities(rows);
  const fence = createSnapshotFence({ capacity: rows.length });
  const parkedFramePack = packPresentationWorldToFenceSteps(world, fence, 1, 0);
  const firstFrameStep = parkedFramePack.next();
  assert.equal(firstFrameStep.done, false, 'the regular loading-frame pack parks after beginning its write');

  const owner = Object.create(renderSystem);
  owner._presentationWorld = world;
  owner._snapshotFence = fence;
  owner._fencePackPending = { iter: parkedFramePack };
  const openingPack = owner._packOpeningSnapshotFenceSteps(2, 0);
  let step = openingPack.next();
  assert.equal(step.done, false, 'the opening pack remains paced');
  assert.equal(owner._fencePackPending, null, 'the old frame iterator is closed before opening takes the writer');
  assert.ok(owner._openingFencePackOwner, 'frame packing is gated while opening owns the single writer');
  while (!step.done) step = openingPack.next();

  assert.equal(fence.packCount, 1, 'the abandoned frame write never commits');
  assert.equal(fence.latestSnapshot().count, rows.length, 'the opening commit publishes the complete resident set');
  assert.equal(owner._openingFencePackOwner, null, 'ownership releases after the opening commit');
});

test('upgrade-owner cancellation closes its parked iterator before the skipped-settle fallback', async () => {
  const fixture = ownerFixture();
  let publishCalls = 0;
  const counters = { started: 0, resumed: 0, closed: 0 };
  fixture.owner._publishOpeningFirstPictureSteps = function* publishSteps() {
    publishCalls += 1;
    return true;
  };
  fixture.owner._openingFirstPictureUpgradePromisesSteps = function* upgradeSteps() {
    counters.started += 1;
    try {
      yield;
      counters.resumed += 1;
      return [];
    } finally {
      counters.closed += 1;
    }
  };
  const priorScheduler = globalThis.scheduler;
  const parked = deferred();
  globalThis.scheduler = { yield: () => parked.promise };
  try {
    const pending = fixture.owner.prepareOpeningFirstPicture();
    await flush();
    assert.equal(publishCalls, 1);
    assert.equal(counters.started, 1, 'the upgrade driver reached its parked iterator');
    fixture.owner._rendererResourcesDisposed = true;
    fixture.owner.state = null;
    parked.resolve();
    await assert.rejects(pending, /owner became inactive/);
    assert.equal(counters.resumed, 0);
    assert.equal(counters.closed, 1);
  } finally {
    globalThis.scheduler = priorScheduler;
  }
});
