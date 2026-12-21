// X23 — native physics lifetime (R206/R156): initialization, solid contact
// records, world replacement and native retirement.
// Derivations from the live owners:
// - Sg02DynamicBodyOwner constructor (sg02DynamicBodyOwner.js:219-227) frees the
//   world and event queue through freeNativeHandles when _initializeWorld throws,
//   and freeNativeHandles (sg02NativeWorldLifecycle.js:17) nulls both slots before
//   freeing, so a failed init releases each handle exactly once and a retry with a
//   fresh owner is clean. Free failures are recorded, never masking the init error.
// - loadRapierCompatRuntime (rapierCompatRuntime.js:56-94) caches one in-flight
//   promise: concurrent callers share a single importer+init, a rejection clears
//   the slot for retry, and no world is ever created by the runtime itself.
// - sampleSolidContacts (sg02DynamicBodyOwner.js:1146) issues frozen rows stamped
//   with (owner, world, source/target records) in ISSUED_SOLID_CONTACTS;
//   isNativeSolidContact (:102) re-checks world identity, tick and record identity,
//   so a row issued before a world swap cannot act on the successor world.
// - rebuildWorldFromEntitiesSteps (physics/bodySave.js:106) stages a candidate
//   owner and publishes it through _commitNativeOwner; commitNativeOwner copies
//   the candidate's slots onto the live owner by value, so the candidate must be
//   detached from the adopted world/queue or its disposal frees the live world.
// - dispose() (:977) retires bodies then frees handles; retirement failure is
//   recorded on diagnostics and never escapes, and a second dispose is a no-op.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import test from 'node:test';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  createSg02DynamicBodyOwner, Sg02DynamicBodyOwner, isNativeSolidContact,
} from '../src/core/sg02DynamicBodyOwner.js';
import { loadRapierCompatRuntime } from '../src/core/rapierCompatRuntime.js';
import { orchardBodyPlugin } from '../src/core/anvilOrchardNative.js';

const execFileAsync = promisify(execFile);

const body = (id, x = 0, z = 0) => ({
  id, occupantGeneration: 1, type: 'wreck', alive: true, hull: 100, hullMax: 100,
  collides: true, radius: 6, mass: 24, pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0,
  angVel: 0, data: {},
  physicsBody: {
    schemaVersion: 1, dynamic: true, ccd: true, shape: 'ball', radius: 6, mass: 24,
    inertiaY: 48, revision: 0,
  },
});

function countFrees(RAPIER) {
  const counts = { world: 0, queue: 0 };
  const freedWorlds = [];
  const freedQueues = [];
  const worldFree = RAPIER.World.prototype.free;
  const queueFree = RAPIER.EventQueue.prototype.free;
  let active = true;
  const countedWorldFree = function () {
    if (active) { counts.world++; freedWorlds.push(this); }
    return worldFree.call(this);
  };
  const countedQueueFree = function () {
    if (active) { counts.queue++; freedQueues.push(this); }
    return queueFree.call(this);
  };
  RAPIER.World.prototype.free = countedWorldFree;
  RAPIER.EventQueue.prototype.free = countedQueueFree;
  return {
    counts,
    freedWorlds,
    freedQueues,
    restore() {
      // A restored wrapper must never count again, even if a newer wrapper's
      // restore later reinstates it as the prototype free: it stays in that
      // chain as a pass-through to the captured original.
      active = false;
      if (RAPIER.World.prototype.free === countedWorldFree) RAPIER.World.prototype.free = worldFree;
      if (RAPIER.EventQueue.prototype.free === countedQueueFree) RAPIER.EventQueue.prototype.free = queueFree;
    },
  };
}

const contactTuples = rows => rows.map(row => [
  row.sourceId, row.targetId, row.sourceColliderIndex, row.targetColliderIndex, row.contactIndex,
].join(':'));

test('failed init frees world and event queue exactly once; retry succeeds', async () => {
  const RAPIER = await loadRapierCompatRuntime();
  const frees = countFrees(RAPIER);
  class BadOwner extends Sg02DynamicBodyOwner {
    _initializeWorld(runtime, options) {
      super._initializeWorld(runtime, options);
      throw new Error('injected init failure');
    }
  }
  try {
    assert.throws(() => new BadOwner(RAPIER, {}), /injected init failure/);
    assert.equal(frees.counts.world, 1, 'the failed-init world is freed exactly once');
    assert.equal(frees.counts.queue, 1, 'the failed-init event queue is freed exactly once');
  } finally {
    frees.restore();
  }
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
    const entity = body(1);
    owner.syncFromEntities([entity]);
    assert.equal(owner.records.get(1)?.entity, entity, 'retry mints into a clean world');
    assert.equal(owner.world.bodies.len(), 1);
  } finally {
    owner.dispose();
  }
});

test('runtime init: concurrent callers share one attempt, failure retries, late completion creates no world', async () => {
  const runtimeUrl = pathToFileURL(fileURLToPath(new URL('../src/core/rapierCompatRuntime.js', import.meta.url))).href;
  const script = `
    import { loadRapierCompatRuntime } from ${JSON.stringify(runtimeUrl)};
    let importerCalls = 0, initCalls = 0, worldMade = 0, release;
    const gate = new Promise(resolve => { release = resolve; });
    class FakeWorld { constructor() { worldMade++; } }
    const fake = { World: FakeWorld, version: () => 'fake' };
    const mod = {
      init: async () => { initCalls++; if (initCalls === 1) throw new Error('injected init failure'); },
      default: fake,
    };
    const importModule = async () => { importerCalls++; await gate; return mod; };
    const first = loadRapierCompatRuntime({ importModule, compiledModule: {} });
    const second = loadRapierCompatRuntime({ importModule, compiledModule: {} });
    release();
    const settled = await Promise.allSettled([first, second]);
    const retry = await loadRapierCompatRuntime({ importModule, compiledModule: {} });
    const again = await loadRapierCompatRuntime({ importModule, compiledModule: {} });
    console.log(JSON.stringify({
      importerCalls, initCalls, worldMade,
      bothRejected: settled.every(s => s.status === 'rejected'),
      retryIsFake: retry === fake, againIsRetry: again === retry,
    }));
  `;
  const { stdout } = await execFileAsync(process.execPath, ['--input-type=module', '-e', script], { timeout: 60000 });
  const result = JSON.parse(stdout.trim().split('\n').at(-1));
  assert.equal(result.importerCalls, 2, 'one shared attempt plus one retry importer call');
  assert.equal(result.initCalls, 2, 'init runs once per attempt, never per caller');
  assert.equal(result.bothRejected, true, 'concurrent callers share the failed attempt');
  assert.equal(result.retryIsFake, true, 'retry after failure resolves the real runtime');
  assert.equal(result.againIsRetry, true, 'a later load returns the cached runtime');
  assert.equal(result.worldMade, 0, 'late runtime completion resurrects no world');
});

test('two world swaps preserve spawn and contact order; stale contact rows cannot act on the new world', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
    const entities = [body(3, 14), body(1, 0), body(4, 0), body(2, 7)];
    owner.syncFromEntities(entities);
    owner.step(owner.fixedDt);
    assert.deepEqual([...owner.records.keys()], [3, 1, 4, 2], 'mint order follows input order');
    const before = contactTuples(owner.sampleSolidContacts(1));
    assert.ok(before.length > 0, 'overlapping hulls issue solid contact rows');
    let staleRow = owner.sampleSolidContacts(1)[0];
    assert.equal(isNativeSolidContact(staleRow), true, 'a row is native to its issuing world and tick');

    for (let swap = 1; swap <= 2; swap++) {
      const previousWorld = owner.world;
      const preSwap = { x: entities[2].pos.x, z: entities[2].pos.z };
      entities.forEach(entity => { entity.vel.x = 0; entity.vel.z = 0; });
      owner.rebuildWorldFromEntities(entities);
      assert.notEqual(owner.world, previousWorld, `swap ${swap} installs a fresh world`);
      assert.deepEqual([...owner.records.keys()], [3, 1, 4, 2], `swap ${swap} preserves spawn order`);
      assert.equal(isNativeSolidContact(staleRow), false, `swap ${swap} retires the pre-swap contact row`);
      assert.ok(
        Math.abs(entities[2].pos.x - preSwap.x) < 1e-3
        && Math.abs(entities[2].pos.z - preSwap.z) < 1e-3,
        `swap ${swap} keeps the coincident-spawn resolution stable`,
      );
      owner.step(owner.fixedDt);
      const after = owner.sampleSolidContacts(1);
      assert.deepEqual(contactTuples(after), before, `swap ${swap} preserves contact order`);
      assert.equal(isNativeSolidContact(after[0]), true, `swap ${swap} rows bind the successor world`);
      staleRow = after[0];
    }
  } finally {
    owner.dispose();
  }
});

test('an abandoned paced rebuild leaves the live world untouched', async () => {
  const RAPIER = await loadRapierCompatRuntime();
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  const frees = countFrees(RAPIER);
  try {
    const entities = [body(1, 0), body(2, 7)];
    owner.syncFromEntities(entities);
    owner.step(owner.fixedDt);
    const liveWorld = owner.world;
    const row = owner.sampleSolidContacts(1)[0];
    assert.equal(isNativeSolidContact(row), true);
    const drive = owner.rebuildWorldFromEntitiesSteps(entities, {}, 16);
    assert.equal(drive.next().value, 'native-rebuild-staged', 'staging yields before publication');
    drive.return();
    assert.equal(owner.world, liveWorld, 'abandoned staging never replaces the live world');
    assert.equal(frees.counts.world, 1, 'only the staged candidate world is freed');
    assert.equal(isNativeSolidContact(row), true, 'live contact rows survive an abandoned rebuild');
    assert.deepEqual([...owner.records.keys()], [1, 2]);
  } finally {
    frees.restore();
    owner.dispose();
  }
});

test('disposal twice is idempotent, and a retire failure still frees handles once and never throws', async () => {
  const RAPIER = await loadRapierCompatRuntime();
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  const entity = body(1);
  owner.syncFromEntities([entity]);
  // Fault injection: native body removal fails throughout retirement.
  owner.world.removeRigidBody = () => { throw new Error('injected retire failure'); };
  const frees = countFrees(RAPIER);
  try {
    assert.doesNotThrow(() => owner.dispose(), 'a retire failure must not escape disposal');
    assert.equal(owner.world, null);
    assert.equal(frees.counts.world, 1, 'world freed exactly once');
    assert.equal(frees.counts.queue, 1, 'event queue freed exactly once');
    assert.doesNotThrow(() => owner.dispose(), 'second disposal is a silent no-op');
    assert.equal(frees.counts.world, 1, 'second disposal frees nothing again');
    assert.equal(frees.counts.queue, 1, 'second disposal frees no queue again');
    assert.deepEqual(owner.sampleSolidContacts(1), [], 'sampling a retired owner is inert');
  } finally {
    frees.restore();
  }
});

test('a committed candidate is detached: disposing it cannot free the adopted live world', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  const proto = Object.getPrototypeOf(owner);
  const original = proto._commitNativeOwner;
  let captured = null;
  proto._commitNativeOwner = function (candidate, mirrors, options) {
    captured = candidate;
    return original.call(this, candidate, mirrors, options);
  };
  try {
    const entities = [body(1, 0), body(2, 7)];
    owner.syncFromEntities(entities);
    owner.rebuildWorldFromEntities(entities);
    assert.ok(captured, 'the rebuild staged a candidate');
    assert.equal(captured.world, null, 'candidate world handle is detached at commit');
    assert.equal(captured._eventQueue, null, 'candidate queue handle is detached at commit');
    assert.equal(owner.world.bodies.len(), 2, 'the adopted world serves the live owner');
    captured.dispose();
    assert.equal(owner.world.bodies.len(), 2, 'candidate disposal leaves the live world alive');
    owner.step(owner.fixedDt);
  } finally {
    proto._commitNativeOwner = original;
    owner.dispose();
  }
});

test('a commit failure after publication cannot free the adopted world through candidate disposal', async () => {
  const RAPIER = await loadRapierCompatRuntime();
  const originalPrepareTransfer = orchardBodyPlugin.prepareTransfer;
  orchardBodyPlugin.prepareTransfer = (candidate, liveOwner, contracts, options) => ({
    ...originalPrepareTransfer(candidate, liveOwner, contracts, options),
    commit() { throw new Error('injected commit failure'); },
  });
  const frees = countFrees(RAPIER);
  let owner = null;
  try {
    owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
    const entities = [body(1, 0), body(2, 7)];
    owner.syncFromEntities(entities);
    const proto = Object.getPrototypeOf(owner);
    const originalCommit = proto._commitNativeOwner;
    let captured = null;
    proto._commitNativeOwner = function (candidate, mirrors, options) {
      captured = candidate;
      return originalCommit.call(this, candidate, mirrors, options);
    };
    // Scope the accounting to the synchronous rebuild window and track handle
    // identity: post-publication cleanup frees the superseded handles exactly
    // once even when commit throws, so a raw zero total conflates that
    // intended free with candidate disposal freeing the adopted live handles.
    const supersededWorld = owner.world;
    const supersededQueue = owner._eventQueue;
    const freedWorldsBefore = frees.freedWorlds.length;
    const freedQueuesBefore = frees.freedQueues.length;
    try {
      assert.throws(() => owner.rebuildWorldFromEntities(entities), /injected commit failure/);
    } finally {
      proto._commitNativeOwner = originalCommit;
    }
    assert.ok(captured, 'the failed rebuild staged a candidate');
    assert.equal(captured.world, null, 'adopted handles are detached from the candidate on failure');
    assert.equal(captured._eventQueue, null, 'adopted queue is detached from the candidate on failure');
    const freedWorlds = frees.freedWorlds.slice(freedWorldsBefore);
    const freedQueues = frees.freedQueues.slice(freedQueuesBefore);
    assert.equal(freedWorlds.includes(owner.world), false, 'candidate disposal in the rebuild finally freed no adopted live world');
    assert.equal(freedWorlds.length, 1, 'exactly one world is freed during the failed rebuild');
    assert.equal(freedWorlds[0], supersededWorld, 'the freed world is the superseded pre-publication world, not the adopted one');
    assert.equal(freedQueues.includes(owner._eventQueue), false, 'candidate disposal in the rebuild finally freed no adopted live queue');
    assert.equal(freedQueues.length, 1, 'exactly one event queue is freed during the failed rebuild');
    assert.equal(freedQueues[0], supersededQueue, 'the freed queue is the superseded pre-publication queue, not the adopted one');
    assert.equal(owner.world.bodies.len(), 2, 'the live owner keeps the adopted world');
    owner.step(owner.fixedDt);
  } finally {
    orchardBodyPlugin.prepareTransfer = originalPrepareTransfer;
    frees.restore();
    owner?.dispose();
  }
});

test('a pre-publication commit failure frees the staged handles once and leaves the live world untouched', async () => {
  const RAPIER = await loadRapierCompatRuntime();
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  const frees = countFrees(RAPIER);
  try {
    const entities = [body(1, 0), body(2, 7)];
    owner.syncFromEntities(entities);
    owner.step(owner.fixedDt);
    const liveWorld = owner.world;
    const liveQueue = owner._eventQueue;
    const row = owner.sampleSolidContacts(1)[0];
    assert.equal(isNativeSolidContact(row), true, 'live rows are native before the failed rebuild');
    // Pre-publication throw site (mirrors sg02-native-rebuild-lifetime.test.mjs:101):
    // a non-writable physicsSleeping mirror makes commitNativeOwner throw
    // entity_mirror_not_writable before any candidate slot is published onto
    // the live owner, so the candidate still owns its staged world/queue and
    // the rebuild finally (bodySave.js:168) must free them via dispose().
    Object.defineProperty(entities[1], 'physicsSleeping', {
      value: 'invalid', writable: false, configurable: true,
    });
    const proto = Object.getPrototypeOf(owner);
    const originalCommit = proto._commitNativeOwner;
    let captured = null;
    let stagedWorld = null;
    let stagedQueue = null;
    proto._commitNativeOwner = function (candidate, mirrors, options) {
      captured = candidate;
      stagedWorld = candidate.world;
      stagedQueue = candidate._eventQueue;
      return originalCommit.call(this, candidate, mirrors, options);
    };
    try {
      assert.throws(() => owner.rebuildWorldFromEntities(entities), /entity_mirror_not_writable/);
    } finally {
      proto._commitNativeOwner = originalCommit;
    }
    assert.ok(captured, 'the failed rebuild staged a candidate');
    assert.notEqual(stagedWorld, liveWorld, 'the staged world is distinct from the live world');
    assert.notEqual(stagedQueue, liveQueue, 'the staged queue is distinct from the live queue');
    assert.equal(frees.counts.world, 1, 'the staged world is freed exactly once by the rebuild finally');
    assert.equal(frees.counts.queue, 1, 'the staged event queue is freed exactly once by the rebuild finally');
    assert.equal(owner.world, liveWorld, 'the live world survives the pre-publication failure untrampled');
    assert.equal(owner._eventQueue, liveQueue, 'the live event queue survives untrampled');
    assert.deepEqual([...owner.records.keys()], [1, 2], 'live records survive the pre-publication failure');
    assert.equal(owner.world.bodies.len(), 2, 'the live world still serves both bodies');
    assert.equal(isNativeSolidContact(row), true, 'live contact rows survive the pre-publication failure');
    Object.defineProperty(entities[1], 'physicsSleeping', {
      value: false, writable: true, configurable: true, enumerable: true,
    });
    owner.step(owner.fixedDt);
    assert.equal(owner.world, liveWorld, 'the live world still steps after the failed rebuild');
  } finally {
    frees.restore();
    owner.dispose();
  }
});

test('failed init with a throwing world free keeps the original error, frees the queue once, and flags the cleanup failure', async () => {
  const RAPIER = await loadRapierCompatRuntime();
  const counts = { world: 0, queue: 0 };
  const worldFree = RAPIER.World.prototype.free;
  const queueFree = RAPIER.EventQueue.prototype.free;
  const initError = new Error('injected init failure');
  const freeError = new Error('injected world free failure');
  // Fault injection: the native world free itself throws.
  RAPIER.World.prototype.free = function () { counts.world++; throw freeError; };
  RAPIER.EventQueue.prototype.free = function () { counts.queue++; return queueFree.call(this); };
  let captured = null;
  class BadOwner extends Sg02DynamicBodyOwner {
    _initializeWorld(runtime, options) {
      super._initializeWorld(runtime, options);
      captured = this;
      throw initError;
    }
  }
  let thrown = null;
  try {
    try { new BadOwner(RAPIER, {}); } catch (error) { thrown = error; }
    assert.equal(thrown, initError, 'the original init error propagates unmasked by the free failure');
    assert.equal(thrown?.message, 'injected init failure', 'the free failure does not replace the init error message');
    assert.equal(counts.world, 1, 'world free attempted exactly once');
    assert.equal(counts.queue, 1, 'queue free still attempted exactly once despite the world free throw');
    assert.equal(captured._diagnostics.nativeCleanupFailed, true, 'the cleanup failure is recorded on diagnostics');
    assert.equal(captured.world, null, 'world slot is nulled before the throwing free');
    assert.equal(captured._eventQueue, null, 'queue slot is nulled before the frees');
    assert.doesNotThrow(() => captured.dispose(), 'disposing the failed-init owner is a no-op');
    assert.equal(counts.world, 1, 'no second world free after the throwing free');
    assert.equal(counts.queue, 1, 'no second queue free after the throwing free');
  } finally {
    RAPIER.World.prototype.free = worldFree;
    RAPIER.EventQueue.prototype.free = queueFree;
  }
});

test('a throwing retire is flagged on diagnostics while disposal still frees both handles once', async () => {
  const RAPIER = await loadRapierCompatRuntime();
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  const frees = countFrees(RAPIER);
  try {
    owner.syncFromEntities([body(1, 0), body(2, 7)]);
    owner.step(owner.fixedDt);
    assert.ok(owner.sampleSolidContacts(1).length > 0, 'overlapping hulls issue rows before disposal, so the source record is sampleable');
    assert.equal(owner._diagnostics.disposeRetireFailed, undefined, 'retire flag starts unset');
    // Fault injection at the seam disposal wraps: retirement throws before
    // retireSg02Bodies can clear records, so records survive disposal. That
    // makes the retired-owner guard in sampleSolidContacts the only thing
    // between a surviving source record and the nulled world.
    owner._retireBodies = () => { throw new Error('injected retire failure'); };
    assert.doesNotThrow(() => owner.dispose(), 'a retire failure must not escape disposal');
    assert.equal(owner._diagnostics.disposeRetireFailed, true, 'the retire failure is recorded on diagnostics');
    assert.equal(owner.world, null, 'world slot nulled on the retire-failure path');
    assert.equal(owner._eventQueue, null, 'queue slot nulled on the retire-failure path');
    assert.deepEqual([...owner.records.keys()], [1, 2], 'records survive a retire throw before clearing, so sampling would reach the nulled world without the guard');
    let sampled;
    assert.doesNotThrow(() => { sampled = owner.sampleSolidContacts(1); }, 'sampling a retired owner with surviving records does not throw');
    assert.deepEqual(sampled, [], 'the retired-owner guard returns no rows on the nulled world despite surviving records');
    assert.equal(frees.counts.world, 1, 'world freed exactly once');
    assert.equal(frees.counts.queue, 1, 'event queue freed exactly once');
    assert.doesNotThrow(() => owner.dispose(), 'second disposal is a silent no-op');
    assert.equal(owner._diagnostics.disposeRetireFailed, true, 'retire flag survives the no-op second disposal');
    assert.equal(frees.counts.world, 1, 'second disposal frees no world');
    assert.equal(frees.counts.queue, 1, 'second disposal frees no queue');
    assert.doesNotThrow(() => owner.sampleSolidContacts(1), 'sampling stays inert after the no-op second disposal');
    assert.deepEqual(owner.sampleSolidContacts(1), [], 'sampling stays empty on the nulled world after the no-op second disposal');
  } finally {
    frees.restore();
  }
});
