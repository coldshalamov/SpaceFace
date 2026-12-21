// R015 (assetLoader async/trace/events sites) — census + parity pins, night run 20261219T000100Z.
//
// CENSUS (derived from live producers in src/render/assetLoader.js, pre-hunk lines):
//   async-1 acquire await entry.ready (:426) + prewarm await entry.ready (:446): ONE entry
//     exists per generation (`shared`, :404-420). entry.ready is created once in ensureEntry;
//     every acquire/prewarm awaits that same promise, so the factory is already one-in-flight
//     per equivalent request. acquire increments refs BEFORE the await (:423), so a release to
//     zero cannot dispose the loader under an in-flight acquire; the catch releases only its
//     own ref (:434). Producers: attachRuntimeDecoders (:1851, per runtime) and
//     acquireSharedKtx2Loader (:725; deepSkyPlates/paintedPlanets/rock libraries, session-held).
//   async-2 prewarm await loader.init() (:455): entry.prewarmed is assigned synchronously on
//     first call (:445-468), so concurrent prewarms share one promise; KTX2Loader.init itself
//     memoizes transcoderPending (configureCspSafeKtx2Loader :626-662). Supersede inside init
//     aborts its admission (:637-641); dispose aborts the lifetime signal (:664-676), which is
//     the abort-at-transfer path. After init, `shared !== entry` returns 0 (:457). On failure
//     the catch clears prewarmed and nulls shared ONLY when `!entry.loader && shared === entry`
//     (:460-465) — an old generation's failure cannot steal a new one. Retry is a fresh
//     entry.prewarmed / transcoderPending.
//   async-3 prewarmAuthoredAssetDecoders (:709-716): sole live caller is titleEntry's
//     warmDecoders (src/ui/titleEntry.js:381), once per title presentation; delegates to the
//     memoized owner prewarm; failure warns once and returns 0, lazy first decode retries.
//   async-4 listDecodedAuthoredParts Promise.race (:1466-1468): tasks are identity-keyed in
//     runtime.assets by admitAuthoredAssetTask (:266-308, one task per cacheKey, also tracked
//     in pendingAssetTasks). The race only SUBSCRIBES: settledOnly races each task against an
//     already-resolved sentinel (subscription order makes a settled task win, a pending task
//     lose), and race's internal handlers consume a later rejection. The sequential `await
//     task` path serializes nothing — tasks already run concurrently, so total latency is the
//     slowest task either way. No live src caller today (export retained for the sector census
//     its doc comment describes, :1440-1447).
//   trace collectAuthoredDetachTextures root.traverse (:2803-2822): called once per source-GLB
//     compileBlueprint with a sourceDetachRef (:2087) and once per rehydrate redecode via
//     collectResources (:2092-2094) — per decode, never per frame.
//   events-1 installWorkerFailureDrain worker error listener (:679-695, installed :646):
//     installed once per worker inside the pool's setWorkerCreator closure. The listener's
//     lifetime is the worker's; the pool owns worker lifetime (terminate on error, dispose at
//     pool.dispose). The closure retains only the worker and MessageEventImpl, and a terminated
//     worker fires no further events (Worker spec), so there is no reachable stale firing and
//     no external registry leak to disconnect.
//   events-2 waitForAuthoredConsumer signal abort listener (:810-831): with an asyncAdmission
//     the admission owns its own wait (:811); otherwise the listener is removed on abort
//     (:825) AND on task settle in both branches (:828-829); an already-aborted signal rejects
//     before any listener is added (:823). The underlying work is already shared (runtimeFor
//     registry memo :337-352, asset tasks deduped above); each consumer's abort race is
//     per-consumer by design. Producers: loadAuthoredPart runtime await (:843) and task awaits
//     (:1053, :1774), each with .catch -> warnOnce + null.
//
// LANDED (one hunk, at the same owner's release(), :470-478): the stale-handle guard required
// `shared.loader != null`, so during a new generation's creation window (entry exists, loader
// not yet landed) a stale release(oldLoader) fell through and decremented the NEW generation's
// refs — poisoning the in-flight acquire (refs->0, shared nulled, late loader disposed on
// settle under its holder). The guard's own comment states the intent ("double-release cannot
// poison a new loader"). Exact parity: a legitimate holder only releases after its acquire
// resolved, i.e. when shared.loader === its loader (entry.loader is set in the ready chain
// before any awaiter resumes, :411-415); every live release caller passes its acquired loader
// (attachRuntimeDecoders :1855/:1859, releaseSharedKtx2Loader :730 from holders that guard
// truthy and null after release). The identity-less release() path (loader == null) is
// unchanged. Only stale releases during the creation window change: ignored, as documented.
//
// STOP-COLD per remaining site (pins below encode the exact current semantics):
//   async-1/2/3: one-in-flight equivalence already holds at the entry/prewarmed/
//     transcoderPending identities; a new pending-map would be a second system for one fact,
//     and failure/supersede identity guards are already entry-scoped.
//   async-4: no duplicate decode exists to share (race subscribes only); parallelizing the
//     await loop buys no latency (tasks concurrent) and risks order/rejection drift.
//   trace: substituting the primitives list for the traverse is NOT exact — compileBlueprint
//     hides COLLISION_HULL/non-render-helper meshes from primitives (:1951-1955) while the
//     traverse still collects their materials' textures, and material-bearing non-mesh nodes
//     are likewise traverse-only; the redecode collectResources site (:2092) has no primitives
//     at all (raw decoded scene). Uncertainty is concrete, so STOP per packet rule.
//   events-1: disconnecting would need a pool/worker dispose hook this installer does not own;
//     the worker terminates itself in the handler and the pool drops it — no proven stale fire.
//   events-2: teardown already happens at every settlement; a (signal,task) identity map would
//     add eviction bookkeeping to save one listener per departed consumer wait.
//
// Seam limits: shared-owner and CSP-loader pins use hand-built fake loaders/workers through the
// LIVE public entries (createSharedKtx2LoaderOwner, configureCspSafeKtx2Loader) — the same
// fakes the existing ktx2-csp-worker tests use. Consumer/list/trace pins drive the LIVE
// loadAuthoredPart route with the consumer-liveness minimal GLB and a stubbed global fetch
// (real three GLTFLoader parse, fake renderer); the counting signal is stricter than a real
// AbortSignal (production signals are plain data + listener sets). collectAuthoredDetach-
// Textures walk counts are private and not publicly countable; trace is pinned at its
// observable surface (decode / reuse / invalidate-transition / new-renderer-runtime fetch
// counts and record identity), with detach-manifest pairing itself covered by
// test/source-glb-detach.test.mjs. No game boot.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  authoredPartCacheKey,
  configureCspSafeKtx2Loader,
  createSharedKtx2LoaderOwner,
  disposeAuthoredAssetRuntime,
  invalidateAuthoredAsset,
  listDecodedAuthoredParts,
  loadAuthoredPart,
} from '../src/render/assetLoader.js';

const flush = () => new Promise((resolve) => setImmediate(resolve));

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function fakeKtx2Loader(label) {
  return {
    label,
    detectCalls: [],
    disposeCalls: 0,
    initCalls: 0,
    workerConfig: {},
    workerPool: {
      prewarmCalls: 0,
      prewarmWorkers() { this.prewarmCalls += 1; return 3; },
    },
    detectSupport(renderer) { this.detectCalls.push(renderer); },
    async init() { this.initCalls += 1; },
    dispose() { this.disposeCalls += 1; },
  };
}

// ---------------------------------------------------------------------------
// Shared KTX2 owner: async acquire/prewarm equivalence + the landed stale guard
// ---------------------------------------------------------------------------

test('shared owner: stale release during new-generation creation cannot steal the in-flight acquire', async () => {
  const gen1 = fakeKtx2Loader('gen1');
  const gen2 = fakeKtx2Loader('gen2');
  const gate = deferred();
  let factoryCalls = 0;
  const owner = createSharedKtx2LoaderOwner({
    createLoader: async () => {
      factoryCalls += 1;
      if (factoryCalls === 1) return gen1;
      await gate.promise;
      return gen2;
    },
  });

  const first = await owner.acquire({ id: 'r1' });
  assert.equal(first, gen1);
  owner.release(first);
  assert.equal(gen1.disposeCalls, 1);
  assert.equal(owner.peek(), null);

  const pending = owner.acquire({ id: 'r2' });
  assert.equal(owner.peek().refCount, 1, 'new generation holds the in-flight acquire ref');
  assert.equal(owner.peek().loader, null, 'new loader has not landed yet');

  owner.release(gen1);
  assert.equal(owner.peek().refCount, 1,
    'stale release during the creation window must not decrement the new generation');

  gate.resolve();
  assert.equal(await pending, gen2);
  assert.equal(gen2.disposeCalls, 0, 'the late loader is handed live to its acquire');
  owner.release(gen2);
  assert.equal(gen2.disposeCalls, 1);
  assert.equal(owner.peek(), null);

  owner.release(gen2);
  assert.equal(gen2.disposeCalls, 1, 'stale release after retirement stays a no-op');
});

test('shared owner: concurrent acquire/prewarm share one factory; failure retries clean', async () => {
  const loader = fakeKtx2Loader('shared');
  let attempts = 0;
  const owner = createSharedKtx2LoaderOwner({
    createLoader: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('factory down');
      return loader;
    },
  });

  await assert.rejects(owner.acquire(null), /factory down/);
  assert.equal(owner.peek(), null, 'failed creation leaves no live entry');

  const rendererA = { id: 'a' };
  const rendererB = { id: 'b' };
  const [a, b, workers] = await Promise.all([
    owner.acquire(rendererA),
    owner.acquire(rendererB),
    owner.prewarm(),
  ]);
  assert.equal(a, loader);
  assert.equal(b, loader);
  assert.equal(workers, 3);
  assert.equal(attempts, 2, 'the concurrent retry shares a single factory call');
  assert.equal(loader.initCalls, 1, 'transcoder init runs once for the shared attempt');
  assert.deepEqual(loader.detectCalls, [rendererA, rendererB],
    'each acquire stamps detectSupport for its own renderer');

  assert.equal(await owner.prewarm(), 3, 'a settled prewarm is reused, not re-run');
  assert.equal(loader.initCalls, 1);
  assert.equal(loader.workerPool.prewarmCalls, 1);

  owner.release(a);
  assert.equal(loader.disposeCalls, 0, 'one ref remains');
  owner.release(b);
  assert.equal(loader.disposeCalls, 1);
  assert.equal(owner.peek(), null);
});

test('shared owner: prewarm superseded by retirement settles 0 and does not warm the new generation', async () => {
  const gate = deferred();
  const gen1 = fakeKtx2Loader('gen1');
  gen1.init = async () => { gen1.initCalls += 1; await gate.promise; };
  const gen2 = fakeKtx2Loader('gen2');
  let factoryCalls = 0;
  const owner = createSharedKtx2LoaderOwner({
    createLoader: async () => {
      factoryCalls += 1;
      return factoryCalls === 1 ? gen1 : gen2;
    },
  });

  const held = await owner.acquire(null);
  const warming = owner.prewarm();
  await flush();
  assert.equal(gen1.initCalls, 1, 'prewarm reached the in-flight init');

  owner.release(held);
  assert.equal(gen1.disposeCalls, 1, 'retirement disposes the loader at the transfer');

  gate.resolve();
  assert.equal(await warming, 0, 'superseded prewarm reports no warmed workers');
  assert.equal(gen1.workerPool.prewarmCalls, 0, 'a retired generation is never warmed');

  const next = await owner.acquire(null);
  assert.equal(next, gen2, 'the next generation is unaffected by the old failure/success');
  assert.equal(factoryCalls, 2);
  owner.release(next);
  assert.equal(gen2.disposeCalls, 1);
});

test('shared owner: identity-less release during creation disposes the late loader once, next generation spared', async () => {
  const gate = deferred();
  const gen1 = fakeKtx2Loader('gen1');
  const gen2 = fakeKtx2Loader('gen2');
  let factoryCalls = 0;
  const owner = createSharedKtx2LoaderOwner({
    createLoader: async () => {
      factoryCalls += 1;
      if (factoryCalls === 1) { await gate.promise; return gen1; }
      return gen2;
    },
  });

  const pending = owner.acquire(null);
  owner.release();
  assert.equal(owner.peek(), null, 'current entry is retired synchronously');

  gate.resolve();
  assert.equal(await pending, gen1, 'the in-flight acquire still settles with its loader');
  await flush();
  assert.equal(gen1.disposeCalls, 1, 'the late result is released at settlement');

  const next = await owner.acquire(null);
  assert.equal(next, gen2);
  assert.equal(gen2.disposeCalls, 0);
  owner.release(next);
  assert.equal(gen2.disposeCalls, 1);
  assert.equal(factoryCalls, 2);
});

// ---------------------------------------------------------------------------
// CSP-safe KTX2 loader: init memoization, abort-at-transfer, worker drain
// ---------------------------------------------------------------------------

class FakeMessageEvent {
  constructor(type, init) { this.type = type; this.data = init.data; }
}

class FakeWorker {
  constructor(url) {
    this.url = url;
    this.listeners = new Map();
    this.posts = [];
    this.terminated = false;
  }

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) || [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  dispatchEvent(event) {
    for (const listener of this.listeners.get(event.type) || []) listener(event);
    return true;
  }

  postMessage(message, transfer) { this.posts.push({ message, transfer }); }

  terminate() { this.terminated = true; }
}

function transcoderSetup(fetchImpl) {
  let creator = null;
  let poolDisposed = 0;
  const loader = {
    transcoderPath: 'https://spaceface.test/transcoder/',
    workerConfig: {},
    workerPool: {
      setWorkerCreator(create) { creator = create; },
      dispose() { poolDisposed += 1; },
    },
  };
  configureCspSafeKtx2Loader(loader, {
    fetchImpl,
    WorkerImpl: FakeWorker,
    MessageEventImpl: FakeMessageEvent,
    workerUrl: 'https://spaceface.test/basis_transcoder.worker.js',
  });
  return { loader, getCreator: () => creator, poolDisposed: () => poolDisposed };
}

const WASM = Uint8Array.from([2, 4, 6, 8]).buffer;

test('csp loader init: concurrent calls share one fetch; failure clears for retry', async () => {
  let fetches = 0;
  let failFirst = true;
  const { loader, getCreator } = transcoderSetup(async () => {
    fetches += 1;
    if (failFirst) { failFirst = false; throw new Error('wasm down'); }
    return { ok: true, arrayBuffer: async () => WASM };
  });

  const p1 = loader.init();
  const p2 = loader.init();
  assert.equal(p1, p2, 'in-flight init is one shared promise');
  await assert.rejects(p1, /wasm down/);
  await assert.rejects(p2, /wasm down/);
  assert.equal(loader.transcoderPending, null, 'failed init clears the pending slot');

  const p3 = loader.init();
  await p3;
  assert.equal(fetches, 2, 'retry fetches exactly once more');
  assert.equal(loader.init(), p3, 'settled init stays memoized');
  assert.ok(getCreator(), 'worker creator installed after successful init');
});

test('csp loader init: dispose mid-fetch aborts at transfer; double dispose settles the pool once', async () => {
  const gate = deferred();
  const { loader, getCreator, poolDisposed } = transcoderSetup(async () => {
    await gate.promise;
    return { ok: true, arrayBuffer: async () => WASM };
  });

  const pending = loader.init();
  loader.dispose();
  loader.dispose();
  assert.equal(poolDisposed(), 1, 'second dispose is inert');

  gate.resolve();
  await assert.rejects(pending, 'late init success cannot resurrect a disposed loader');
  assert.equal(loader.transcoderPending, null);
  assert.equal(getCreator(), null, 'no worker creator is installed by the aborted init');
  await assert.rejects(loader.init(), /disposed/);
});

test('worker failure drain: error terminates and rejects current + queued work exactly once per post', async () => {
  const { loader, getCreator, poolDisposed } = transcoderSetup(async () => ({
    ok: true,
    arrayBuffer: async () => WASM,
  }));
  await loader.init();

  const worker = getCreator()();
  assert.equal(worker.posts.length, 1);
  assert.equal(worker.posts[0].message.type, 'init');

  const messages = [];
  worker.addEventListener('message', (event) => messages.push(event.data));
  let prevented = false;
  worker.dispatchEvent({
    type: 'error',
    message: 'worker CSP failure',
    preventDefault() { prevented = true; },
  });
  assert.equal(prevented, true);
  assert.equal(worker.terminated, true, 'the failed worker is terminated at the transfer');
  assert.deepEqual(messages.at(-1), { type: 'error', error: 'worker CSP failure', data: {} });

  worker.postMessage({ type: 'transcode' });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(messages.length, 2, 'queued work rejects instead of posting to the dead worker');
  assert.deepEqual(messages[1], messages[0]);

  loader.dispose();
  loader.dispose();
  assert.equal(poolDisposed(), 1);
});

// ---------------------------------------------------------------------------
// Live loadAuthoredPart route: consumer abort lifecycle + list race + trace surface
// ---------------------------------------------------------------------------

const URL_A = 'https://spaceface.test/assets/ships/source/r015-a.glb';
const URL_B = 'https://spaceface.test/assets/ships/source/r015-b.glb';

function minimalHullGlb() {
  const metadata = {
    assetId: 'test_r015_hull',
    category: 'hulls',
    forward: '+X',
    up: '+Y',
    starboard: '+Z',
    unit: 'metre',
    textureCompression: 'PNG-source',
  };
  const document = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0], extras: { spacefaceAsset: metadata } }],
    nodes: [{ name: 'HullBody', mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 } }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [-1, 0, 0], max: [1, 1, 0] },
      { bufferView: 1, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: 3, type: 'VEC2' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 36 },
      { buffer: 0, byteOffset: 72, byteLength: 24 },
    ],
    buffers: [{ byteLength: 96 }],
  };
  const json = new TextEncoder().encode(JSON.stringify(document));
  const jsonLength = Math.ceil(json.length / 4) * 4;
  const binaryLength = 96;
  const totalLength = 12 + 8 + jsonLength + 8 + binaryLength;
  const buffer = new ArrayBuffer(totalLength);
  const view = new DataView(buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, totalLength, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(buffer, 20, jsonLength).fill(0x20);
  new Uint8Array(buffer, 20, json.length).set(json);
  view.setUint32(20 + jsonLength, binaryLength, true);
  view.setUint32(24 + jsonLength, 0x004e4942, true);
  const binary = new Float32Array(buffer, 28 + jsonLength, 24);
  binary.set([
    -1, 0, 0, 1, 0, 0, 0, 1, 0,
    0, 0, 1, 0, 0, 1, 0, 0, 1,
    0, 0, 1, 0, 0, 1,
  ]);
  return buffer;
}

function countingSignal() {
  const listeners = new Set();
  return {
    aborted: false,
    reason: new Error('consumer departed'),
    adds: 0,
    removes: 0,
    listeners,
    addEventListener(type, fn) { this.adds += 1; listeners.add(fn); },
    removeEventListener(type, fn) { this.removes += 1; listeners.delete(fn); },
    fireAbort() {
      this.aborted = true;
      for (const fn of [...listeners]) fn();
    },
  };
}

function fakeRenderer() {
  return { capabilities: { isWebGL2: false }, extensions: { has: () => false } };
}

// Installs a global fetch stub: URL_A immediate, URL_B gated until releaseB(),
// non-force-cache requests counted per URL. Returns restore + counters.
function installFetchStub() {
  const buffer = minimalHullGlb();
  const gateB = deferred();
  const counts = new Map();
  let startedBResolve;
  const startedB = new Promise((resolve) => { startedBResolve = resolve; });
  const originalFetch = globalThis.fetch;
  const originalProgressEvent = globalThis.ProgressEvent;
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : (input?.url || input?.href || String(input));
    const cache = init.cache || input?.cache || 'default';
    if (cache !== 'force-cache') counts.set(url, (counts.get(url) || 0) + 1);
    if (url === URL_B && cache !== 'force-cache') {
      startedBResolve();
      await gateB.promise;
    }
    if (url !== URL_A && url !== URL_B) return new Response(null, { status: 404 });
    return new Response(buffer, { headers: { 'Content-Type': 'model/gltf-binary' } });
  };
  globalThis.ProgressEvent ||= class ProgressEvent {
    constructor(type, init = {}) { this.type = type; Object.assign(this, init); }
  };
  return {
    startedB,
    releaseB: () => gateB.resolve(),
    count: (url) => counts.get(url) || 0,
    restore() {
      globalThis.fetch = originalFetch;
      if (originalProgressEvent === undefined) delete globalThis.ProgressEvent;
      else globalThis.ProgressEvent = originalProgressEvent;
    },
  };
}

test('consumer signal: listener added once per wait and removed at every settlement; late abort cannot steal', async () => {
  const stub = installFetchStub();
  const renderer = fakeRenderer();
  try {
    const signal = countingSignal();
    const recordA = await loadAuthoredPart(URL_A, { renderer, slot: 'hull', optional: true, signal });
    assert.ok(recordA, 'counting-signal consumer receives the blueprint');
    assert.ok(signal.adds >= 1, 'waits registered abort listeners');
    assert.equal(signal.adds, signal.removes, 'every registered listener is removed at settlement');
    assert.equal(signal.listeners.size, 0);

    const abortedBefore = countingSignal();
    abortedBefore.fireAbort();
    assert.equal(
      await loadAuthoredPart(URL_A, { renderer, slot: 'hull', optional: true, signal: abortedBefore }),
      null,
      'an already-aborted consumer departs immediately',
    );
    assert.equal(abortedBefore.adds, 0, 'no listener is installed for a pre-aborted signal');

    const creator = loadAuthoredPart(URL_B, { renderer, slot: 'hull', optional: true });
    await stub.startedB;
    const joinerSignal = countingSignal();
    const joiner = loadAuthoredPart(URL_B, { renderer, slot: 'hull', optional: true, signal: joinerSignal });
    await flush();
    await flush();
    joinerSignal.fireAbort();
    assert.equal(await joiner, null, 'aborted joiner departs without cancelling the shared decode');
    assert.equal(joinerSignal.adds, joinerSignal.removes);
    assert.equal(joinerSignal.listeners.size, 0);

    stub.releaseB();
    const recordB = await creator;
    assert.ok(recordB, 'the live creator still receives the blueprint');

    signal.fireAbort();
    const again = await loadAuthoredPart(URL_A, { renderer, slot: 'hull', optional: true });
    assert.equal(again, recordA, 'late abort after settlement cannot steal the settled record');
  } finally {
    stub.releaseB();
    await disposeAuthoredAssetRuntime(renderer);
    stub.restore();
  }
});

test('listDecodedAuthoredParts race + decode reuse/transition/replacement surface', async () => {
  const stub = installFetchStub();
  const rendererA = fakeRenderer();
  const rendererB = fakeRenderer();
  const keyA = authoredPartCacheKey(URL_A, 'hull');
  const keyB = authoredPartCacheKey(URL_B, 'hull');
  try {
    assert.deepEqual(await listDecodedAuthoredParts(rendererA, { settledOnly: true }), [],
      'no runtime yet: empty census');

    const recordA = await loadAuthoredPart(URL_A, { renderer: rendererA, slot: 'hull', optional: true });
    assert.ok(recordA);

    const pendingB = loadAuthoredPart(URL_B, { renderer: rendererA, slot: 'hull', optional: true });
    await stub.startedB;

    const settledDuring = await listDecodedAuthoredParts(rendererA, { settledOnly: true });
    assert.deepEqual(settledDuring.map((e) => e.cacheKey), [keyA],
      'settledOnly skips the in-flight decode instead of waiting it out');
    assert.equal(settledDuring[0].record, recordA);

    stub.releaseB();
    const recordB = await pendingB;
    assert.ok(recordB);

    const all = await listDecodedAuthoredParts(rendererA);
    assert.deepEqual(all.map((e) => e.cacheKey), [keyA, keyB],
      'census follows runtime.assets admission order');
    assert.equal(all[0].record, recordA);
    assert.equal(all[1].record, recordB);
    assert.deepEqual(
      (await listDecodedAuthoredParts(rendererA, { settledOnly: true })).map((e) => e.cacheKey),
      [keyA, keyB],
      'settledOnly includes both once settled',
    );

    // Reuse: unchanged cache returns the identical record with no new decode fetch.
    const aFetches = stub.count(URL_A);
    assert.equal(
      await loadAuthoredPart(URL_A, { renderer: rendererA, slot: 'hull', optional: true }),
      recordA,
    );
    assert.equal(stub.count(URL_A), aFetches, 'reuse does not re-decode');

    // Transition: invalidation drops the generation; the next load decodes fresh.
    assert.equal(await invalidateAuthoredAsset(rendererA, URL_A), true);
    const recordA2 = await loadAuthoredPart(URL_A, { renderer: rendererA, slot: 'hull', optional: true });
    assert.ok(recordA2);
    assert.notEqual(recordA2, recordA);
    assert.equal(stub.count(URL_A), aFetches + 1, 'transition re-decodes exactly once');

    // Replacement: a new renderer owns a new runtime; its census/decode is independent.
    const bFetches = stub.count(URL_A);
    const recordOther = await loadAuthoredPart(URL_A, { renderer: rendererB, slot: 'hull', optional: true });
    assert.ok(recordOther);
    assert.notEqual(recordOther, recordA2);
    assert.equal(stub.count(URL_A), bFetches + 1);
    assert.deepEqual(
      (await listDecodedAuthoredParts(rendererB, { settledOnly: true })).map((e) => e.cacheKey),
      [keyA],
    );
  } finally {
    stub.releaseB();
    await disposeAuthoredAssetRuntime(rendererA);
    await disposeAuthoredAssetRuntime(rendererB);
    stub.restore();
  }
});
