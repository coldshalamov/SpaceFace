// L03 (LOAD-32) — unify duplicate in-flight and completed warm work for the exact same
// selected roster and device across title focus, Start and Again.
//
// Crucible roster residency (the live unit the renderer census drives via
// retainForInstance): before this packet every call re-retained or re-decoded on its own —
// concurrent duplicate calls for one stale package ran loadPart twice, sequential duplicates
// re-retained / re-decoded again, a reload settling after release() published its fresh record
// and flipped `retained` back on under a dead owner (leaking the late lease), and a
// post-release call resurrected the owner. These tests drive the helper with the same record /
// loadPart shapes the census sends (see d21-crucible-warm-package-residency) and pin one
// decode, one lease, identical handles, and no publish after release.
//
// Title pipeline warm (registerTitleWarmLanes behind the real parked lanes): a completed lane
// stays done for its exact device scope while a stale release settling after a device swap
// must not free the replacement renderer's keep-alive, and concurrent releases join one flight.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createCrucibleWarmPackageResidency } from '../src/render/crucibleWarmPackageResidency.js';
import { registerTitleWarmLanes } from '../src/render/titlePipelineWarm.js';

const flush = async () => { await new Promise(setImmediate); await new Promise(setImmediate); };

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function warmRig() {
  const released = [];
  const residency = { releaseOwner: (owner, reason) => released.push([owner, reason]) };
  return { warm: createCrucibleWarmPackageResidency({ residency, profile: 'crucible' }), released };
}

test('L03 concurrent duplicate retainForInstance share one reload and one completed handle', async () => {
  const { warm, released } = warmRig();
  const stale = { retain: () => false };
  const record = { renderPackage: stale, assetId: 'sf.render.kestrel' };
  const freshPkg = { retain: () => true };
  const freshRecord = { renderPackage: freshPkg, assetId: 'sf.render.kestrel' };
  const gate = deferred();
  const loads = [];
  const loadPart = (url, options) => { loads.push([url, options]); return gate.promise; };
  const call = () => warm.retainForInstance(
    { record, url: 'parts/kestrel.glb', slot: 'hull' },
    { loadPart, sectorId: 'sec' },
  );
  const first = call();
  const second = call();
  assert.equal(loads.length, 1, 'concurrent duplicates issue one decode, not one per caller');
  gate.resolve(freshRecord);
  assert.equal(await first, freshRecord);
  assert.equal(await second, freshRecord, 'both waiters receive the identical immutable handle');
  assert.equal(loads[0][1].residencyOwner, warm.owner);
  warm.release('roster-replaced');
  assert.equal(released.length, 1);
  assert.equal(released[0][1], 'roster-replaced');
});

test('L03 sequential duplicates reuse the completed handle without re-retain or re-decode', async () => {
  const { warm } = warmRig();
  let retains = 0;
  const pkg = { retain: () => { retains++; return true; } };
  const record = { renderPackage: pkg, assetId: 'sf.render.kestrel' };
  const loadPart = () => { throw new Error('completed handle must not reload'); };
  const opts = { loadPart, sectorId: 'sec' };
  assert.equal(await warm.retainForInstance({ record, url: 'u', slot: 'hull' }, opts), record);
  assert.equal(await warm.retainForInstance({ record, url: 'u', slot: 'hull' }, opts), record);
  assert.equal(retains, 1, 'the second call reuses the completed retain');
  warm.release();

  // Stale-package variant: after one successful reload the stale record resolves to the same
  // fresh handle with no second decode.
  const rig2 = warmRig();
  const stale = { retain: () => false };
  const staleRecord = { renderPackage: stale, assetId: 'sf.render.kestrel' };
  const freshRecord = { renderPackage: { retain: () => true }, assetId: 'sf.render.kestrel' };
  let loads = 0;
  const load2 = async () => { loads++; return freshRecord; };
  const arg = { record: staleRecord, url: 'u', slot: 'hull' };
  assert.equal(await rig2.warm.retainForInstance(arg, { loadPart: load2 }), freshRecord);
  assert.equal(await rig2.warm.retainForInstance(arg, { loadPart: load2 }), freshRecord);
  assert.equal(loads, 1, 'the completed reload is joined, not re-decoded');
});

test('L03 a reload settling after release publishes nothing and drops its late lease', async () => {
  const { warm, released } = warmRig();
  const stale = { retain: () => false };
  const record = { renderPackage: stale, assetId: 'sf.render.kestrel' };
  const freshRecord = { renderPackage: { retain: () => true }, assetId: 'sf.render.kestrel' };
  const gate = deferred();
  let loads = 0;
  const pending = warm.retainForInstance(
    { record, url: 'u', slot: 'hull' },
    { loadPart: () => { loads++; return gate.promise; }, sectorId: 'sec' },
  );
  await flush();
  assert.equal(loads, 1);
  warm.release('roster-replaced');
  assert.equal(warm.retained, false);
  gate.resolve(freshRecord);
  assert.equal(await pending, record, 'the late settle returns the caller record, never the fresh one');
  assert.equal(warm.retained, false, 'ownership is not resurrected by the late settle');
  assert.equal(released.length, 2, 'the late lease retained under the dead owner is drained');
  assert.ok(released.every(([, reason]) => reason === 'roster-replaced'));
  // Release is idempotent: a second teardown call adds no further drain.
  warm.release('roster-replaced');
  assert.equal(released.length, 2);
});

test('L03 post-release retainForInstance neither retains nor decodes', async () => {
  const { warm } = warmRig();
  let retains = 0;
  let loads = 0;
  const record = { renderPackage: { retain: () => { retains++; return true; } }, assetId: 'sf.render.kestrel' };
  warm.release();
  const kept = await warm.retainForInstance(
    { record, url: 'u', slot: 'hull' },
    { loadPart: async () => { loads++; return record; } },
  );
  assert.equal(kept, record);
  assert.equal(retains, 0);
  assert.equal(loads, 0);
  assert.equal(warm.retained, false);
});

test('L03 a rejecting reload shares one decode and evicts so the next call retries', async () => {
  const { warm } = warmRig();
  const record = { renderPackage: { retain: () => false }, assetId: 'sf.render.kestrel' };
  const boom = new Error('decode failed');
  const gate = deferred();
  let loads = 0;
  const loadPart = () => { loads++; return gate.promise; };
  const call = () => warm.retainForInstance({ record, url: 'u', slot: 'hull' }, { loadPart });
  const first = call();
  const second = call();
  assert.equal(loads, 1, 'concurrent duplicates share the one failing decode');
  gate.reject(boom);
  const settled = await Promise.allSettled([first, second]);
  assert.deepEqual(settled.map((s) => s.status), ['rejected', 'rejected']);
  assert.equal(settled[0].reason, boom, 'each waiter sees the original terminal error');
  assert.equal(settled[1].reason, boom);
  assert.equal(warm.retained, false);
  // Evicted, not pinned: the next call retries through the loader and can succeed.
  const freshRecord = { renderPackage: { retain: () => true }, assetId: 'sf.render.kestrel' };
  const retried = await warm.retainForInstance(
    { record, url: 'u', slot: 'hull' },
    { loadPart: async () => { loads++; return freshRecord; } },
  );
  assert.equal(retried, freshRecord);
  assert.equal(loads, 2);
});

test('L03 parity pin: a null reload returns the stale record unretained and retries next call', async () => {
  const { warm } = warmRig();
  const record = { renderPackage: { retain: () => false }, assetId: 'sf.render.kestrel' };
  let loads = 0;
  const loadPart = async () => { loads++; return null; };
  assert.equal(await warm.retainForInstance({ record, url: 'u', slot: '*' }, { loadPart }), record);
  assert.equal(warm.retained, false);
  assert.equal(await warm.retainForInstance({ record, url: 'u', slot: '*' }, { loadPart }), record);
  assert.equal(loads, 2, 'null is not cached as a completed handle (pre-existing retry parity)');
});

// ---- title lanes ----

function titleRig() {
  const lanes = [];
  const runner = {
    registerLane: (lane) => lanes.push(lane),
    focusedDoor: () => runner.door,
    door: 'adventure',
    isAborted: () => false,
    wake() {},
    charge() {},
  };
  const rendererA = { extensions: { get: () => ({}) } };
  const rendererB = { extensions: { get: () => ({}) } };
  const gpu = { renderer: rendererA, scene: {}, camera: {} };
  const renderOwner = {
    _rendererGeneration: 1,
    state: { contextRestoreSeq: 0 },
    _compilePostRoute: async () => {},
  };
  const loadGate = deferred();
  const counts = { loads: 0, adventureLaunches: 0, globalLaunches: 0, releases: [] };
  const adventureGate = deferred();
  const fakePrecompile = {
    precompileGlobalPipelines: async () => { counts.globalLaunches++; return { programs: 0 }; },
    precompileAdventureOpeningPipelines: async () => {
      counts.adventureLaunches++;
      await adventureGate.promise;
      return { programs: 1 };
    },
    releaseAdventureOpeningWarm: (renderer) => { counts.releases.push(renderer); return true; },
  };
  const lanesHandle = registerTitleWarmLanes({
    runner,
    now: () => 0,
    isLive: () => true,
    gpu,
    registry: new Map([['render', renderOwner]]),
    loadPrecompile: () => { counts.loads++; return loadGate.promise; },
    bootMark: () => {},
  });
  const laneById = (id) => lanes.find((lane) => lane.id === id);
  return { runner, lanesHandle, laneById, gpu, rendererA, rendererB, counts, loadGate, adventureGate };
}

const resolveLoad = async (rig, module) => {
  rig.loadGate.resolve(module ?? {
    precompileGlobalPipelines: async () => { rig.counts.globalLaunches++; return { programs: 0 }; },
    precompileAdventureOpeningPipelines: async () => { rig.counts.adventureLaunches++; return { programs: 1 }; },
    releaseAdventureOpeningWarm: (renderer) => { rig.counts.releases.push(renderer); return true; },
  });
  await flush();
};

test('L03 title focus twice joins one adventure flight and same-scope reoffer does not rerun it', async () => {
  const rig = titleRig();
  const lane = rig.laneById('adventure-compile');
  lane.step(4, {});
  lane.step(4, {}); // second focus/step while parked in flight: no second launch
  await flush();
  rig.loadGate.resolve({
    precompileGlobalPipelines: async () => ({ programs: 0 }),
    precompileAdventureOpeningPipelines: async () => {
      rig.counts.adventureLaunches++;
      await rig.adventureGate.promise;
      return { programs: 1 };
    },
    releaseAdventureOpeningWarm: (renderer) => { rig.counts.releases.push(renderer); return true; },
  });
  await flush();
  assert.equal(rig.counts.adventureLaunches, 1, 'one flight serves both focuses');
  rig.adventureGate.resolve();
  await flush();
  await flush();
  rig.lanesHandle.reoffer();
  lane.step(4, {});
  await flush();
  assert.equal(rig.counts.adventureLaunches, 1, 'completed same-scope work is not rerun on reoffer');
});

test('L03 concurrent title releases join one flight; a device swap during the load voids the release', async () => {
  const rig = titleRig();
  const first = rig.lanesHandle.release();
  const second = rig.lanesHandle.release();
  assert.equal(first, second, 'concurrent releases return the one in-flight release');
  // Device replaced while the precompile load is in flight (change arena / invalidate device).
  rig.gpu.renderer = rig.rendererB;
  await resolveLoad(rig);
  await Promise.all([first, second]);
  assert.deepEqual(rig.counts.releases, [], 'the stale release frees nothing on the replacement device');

  // Same-scope concurrent releases still free exactly once, on the captured renderer.
  const rig2 = titleRig();
  const a = rig2.lanesHandle.release();
  const b = rig2.lanesHandle.release();
  await resolveLoad(rig2);
  await Promise.all([a, b]);
  assert.deepEqual(rig2.counts.releases, [rig2.rendererA]);
  assert.equal(rig2.counts.loads, 1, 'one shared precompile load serves both releases');
});
