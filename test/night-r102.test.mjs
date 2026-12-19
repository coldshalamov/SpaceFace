// R102: lane-core load ownership in src/core/crowdCore/loader.js.
// preloadLaneCore is the singleton owner: concurrent callers share one
// in-flight attempt, a failed attempt must release ownership so a retry
// reloads, and the original load error must reach the caller (identity).
// loadCrowdCore itself is per-call by design: independent instances, no
// shared state for a late settle to steal. WebAssembly.instantiate is
// stubbed with deferreds (same technique as
// test/helpers/physics-module-worker.mjs) so settle order is controlled.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCrowdCore, laneCore, preloadLaneCore, releaseLaneCore } from '../src/core/crowdCore/loader.js';
import { compilePhysicsAsset, PHYSICS_ASSETS } from '../src/core/physicsModules.js';

const realInstantiate = WebAssembly.instantiate;
let module_ = null;

async function crowdModule() {
  module_ ??= await compilePhysicsAsset(PHYSICS_ASSETS.crowd);
  return module_;
}

// Replace WebAssembly.instantiate with deferreds; returns the call log.
// Each entry resolves/rejects by hand. settle() completes it with a real
// instance built by the unstubbed instantiate.
function stubInstantiate() {
  const calls = [];
  WebAssembly.instantiate = (mod, imports) => {
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    calls.push({ mod, imports, resolve, reject });
    return promise;
  };
  return calls;
}

async function settle(call) {
  call.resolve(await realInstantiate(call.mod, call.imports));
}

function restoreInstantiate() {
  WebAssembly.instantiate = realInstantiate;
}

function releaseLane() {
  const core = laneCore();
  if (core) releaseLaneCore(core);
}

test('concurrent preloadLaneCore calls share one in-flight load', async () => {
  const mod = await crowdModule();
  releaseLane();
  const calls = stubInstantiate();
  try {
    const a = preloadLaneCore(mod);
    const b = preloadLaneCore(mod);
    assert.equal(a, b, 'same in-flight promise');
    assert.equal(calls.length, 1, 'one instantiate operation');
    assert.equal(laneCore(), null, 'not published while pending');
    await settle(calls[0]);
    const core = await a;
    assert.equal(await b, core, 'both callers get the one instance');
    assert.equal(laneCore(), core, 'owner published the settled instance');
  } finally {
    restoreInstantiate();
    releaseLane();
  }
  assert.equal(laneCore(), null, 'release discards the instance');
});

test('failed lane load rejects with the original error and releases ownership for retry', async () => {
  const mod = await crowdModule();
  releaseLane();
  const calls = stubInstantiate();
  const boom = new Error('instantiate boom');
  try {
    const attempt = preloadLaneCore(mod);
    assert.equal(calls.length, 1);
    calls[0].reject(boom);
    await assert.rejects(attempt, (e) => e === boom, 'error identity preserved');
    assert.equal(laneCore(), null, 'nothing published on failure');
  } finally {
    restoreInstantiate();
  }
  // Retry must start a fresh load, not replay the failed attempt.
  const core = await preloadLaneCore(mod);
  assert.ok(core, 'retry after failure loads a core');
  assert.equal(laneCore(), core);
  releaseLaneCore(core);
  assert.equal(laneCore(), null);
});

test('invalid compiled module rejects by identity and retry with a real module succeeds', async () => {
  releaseLane();
  const attempt = preloadLaneCore({});
  await assert.rejects(attempt, (e) => e instanceof TypeError && /Expected compiled crowd module/.test(e.message));
  assert.equal(laneCore(), null);
  const core = await preloadLaneCore(await crowdModule());
  assert.ok(core, 'retry after invalid module loads a core');
  assert.equal(laneCore(), core);
  releaseLaneCore(core);
});

test('stale release cannot clear a newer in-flight lane load', async () => {
  const mod = await crowdModule();
  releaseLane();
  const first = await preloadLaneCore(mod);
  releaseLaneCore(first);
  assert.equal(laneCore(), null);

  const calls = stubInstantiate();
  try {
    const newer = preloadLaneCore(mod);
    assert.equal(calls.length, 1, 'newer attempt started');
    // Stale/foreign releases aimed at the previous owner (or nothing).
    releaseLaneCore(first);
    releaseLaneCore(null);
    releaseLaneCore({});
    assert.equal(preloadLaneCore(mod), newer, 'newer attempt still owned');
    assert.equal(calls.length, 1, 'no duplicate load started');
    await settle(calls[0]);
    const core = await newer;
    assert.notEqual(core, first);
    assert.notEqual(core.memory, first.memory, 'fresh instance storage');
    assert.equal(laneCore(), core, 'newer attempt publishes on settle');
  } finally {
    restoreInstantiate();
    releaseLane();
  }
});

test('direct loadCrowdCore calls stay independent: late settle or rejection cannot affect the other', async () => {
  const mod = await crowdModule();
  releaseLane();
  const calls = stubInstantiate();
  try {
    const a = loadCrowdCore({ maxXf: 64 }, mod);
    const b = loadCrowdCore({ maxXf: 64 }, mod);
    assert.equal(calls.length, 2, 'each call instantiates its own core');
    await settle(calls[1]); // B settles first.
    const coreB = await b;
    await settle(calls[0]); // A settles late.
    const coreA = await a;
    assert.notEqual(coreA.memory, coreB.memory, 'independent instances');
    assert.equal(laneCore(), null, 'direct loads never publish the lane core');

    const boom = new Error('late reject boom');
    const c = loadCrowdCore({ maxXf: 64 }, mod);
    const d = loadCrowdCore({ maxXf: 64 }, mod);
    calls[2].reject(boom);
    await assert.rejects(c, (e) => e === boom, 'rejection identity preserved');
    await settle(calls[3]);
    const coreD = await d;
    assert.ok(coreD, 'sibling load unaffected by a late rejection');
    assert.equal(laneCore(), null);
  } finally {
    restoreInstantiate();
  }
});
