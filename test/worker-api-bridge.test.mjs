import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { createSimCommandRing, pushLaneCommand } from '../src/sim/runtime/simCommandChannel.js';
import { installSimCommandSink } from '../src/core/simLaneCommands.js';
import { applyDomainPathUpdate, createDomainDiffer, DOMAIN_MIRROR_KEYS } from '../src/sim/runtime/simReadModel.js';
import { CRUCIBLE_ARENA_ID } from '../src/ui/crucibleLaunch.js';
import { save } from '../src/save/saveSystem.js';
import { resetSharedPlayerStoreMemoForTests } from '../src/save/sharedPlayerStore.js';

// The lean worker's side of the wire: the harness answers the init and turns each hand-written reply
// into ring records plus one durable message, the way the browser worker publishes a turn.
function leanPeer(posts, getReceive, getLane) {
  let harness = null;
  let acked = 0;
  const bind = () => { harness ??= createLeanWorkerHarness({ init: posts[0], host: null }); return harness; };
  return {
    ready: (msg) => getReceive()({ ...msg, leanTransport: bind().ready }),
    settle: (stateTick) => {
      for (let i = 0; i < 8; i++) {
        const last = posts.findLast(message => message.kind === 'clockCommand');
        if (!last || last.commandSequence <= acked) return;
        acked = last.commandSequence;
        bind().publish({ kind: 'clockTick', stateTick, simTime: stateTick / 60, domainUpdates: [], commandSequence: acked },
          { deliver: getReceive() });
        pumpLane(getLane());
      }
    },
    tick: (msg) => { bind().publish(msg, { deliver: getReceive() }); pumpLane(getLane()); },
  };
}

function memoryStorage() {
  const values = new Map();
  return {
    get length() { return values.size; },
    key(index) { return [...values.keys()][index] ?? null; },
    getItem(key) { return values.get(String(key)) ?? null; },
    setItem(key, value) { values.set(String(key), String(value)); },
    removeItem(key) { values.delete(String(key)); },
  };
}

function installStorage(storage) {
  const hadOwn = Object.prototype.hasOwnProperty.call(globalThis, 'localStorage');
  const previous = globalThis.localStorage;
  globalThis.localStorage = storage;
  return () => {
    if (hadOwn) globalThis.localStorage = previous;
    else delete globalThis.localStorage;
  };
}

test('worker career/site hydration preserves records and exposes the current read generation', async (t) => {
  for (const key of ['careers', 'sites.order', 'survivalResultsPublic']) assert.ok(DOMAIN_MIRROR_KEYS.includes(key));
  const state = { entities: new Map(), entityList: [], settings: {}, meta: { seed: 1 },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 0, ui: { screenStack: [] }, sites: { localPresentation: true } };
  const helpers = {};
  const bus = createBus();
  const resultReads = [];
  bus.on('run:resultsReady', () => resultReads.push(structuredClone(state.survivalResultsPublic)));
  const posts = [];
  let receive;
  const lean = leanPeer(posts, () => receive, () => lane);
  const lane = createSimLaneRuntime({ state, helpers, registry: {}, bus,
    flags: { lane: 'worker', sab: false, warnings: [] }, clockMode: 'worker-local',
    channelFactory: () => ({ post: (message) => posts.push(message), onMessage: (handler) => { receive = handler; }, terminate() {} }),
  });
  t.after(() => lane.close());
  lean.ready({ kind: 'ready', seq: posts[0].seq, stateTick: 0, domainUpdates: [
    { segs: ['careers'], v: { origins: { status: 'offered' }, ladders: { hauler: { stepId: 'first_delivery' } } } },
    { segs: ['sites.order'], v: ['site_a'] },
  ] });
  await lane.readyPromise;
  const careers = state.careers;
  const origins = careers.origins;
  const order = state.sites.order;
  assert.equal(helpers.workerReadGeneration(), 0);
  lane.runner.setLifecycleGeneration(7);
  assert.equal(helpers.workerReadGeneration(), 7, 'the bridge read epoch advances before the next worker reply');
  lean.tick({ kind: 'clockTick', stateTick: 1, simTime: 1 / 60, domainUpdates: [
    { segs: ['careers', 'origins', 'status'], v: 'active' },
    { segs: ['careers', 'ladders', 'hauler', 'stepId'], v: 'second_delivery' },
    { segs: ['sites.order'], v: ['site_a', 'site_b'] },
    { segs: ['survivalResultsPublic'], v: { result: { outcome: 'victory' }, revision: 2, generation: 7 } },
  ], events: [{ t: 'run:resultsReady', p: { outcome: 'victory' } }] });
  assert.equal(state.careers, careers);
  assert.equal(state.careers.origins, origins);
  assert.equal(state.careers.origins.status, 'active');
  assert.equal(state.careers.ladders.hauler.stepId, 'second_delivery');
  assert.equal(state.sites.order, order);
  assert.deepEqual(order, ['site_a', 'site_b']);
  assert.equal(state.sites.localPresentation, true);
  assert.deepEqual(resultReads, [{ result: { outcome: 'victory' }, revision: 2, generation: 7 }],
    'the fresh authority receipt must reach synchronous readers before its results event');
  lane.close();
  assert.equal(helpers.workerReadGeneration(), -1, 'closed bridges cannot authorize stale read receipts');
});

test('worker save facade treats unknown shared-store status as pending and unhealthy', async () => {
  const { createGameState } = await import('../src/core/gameState.js');
  const { createPresentationRegistry } = await import('../src/runtime/presentationRegistry.js');
  const state = createGameState(8182);
  const registry = createPresentationRegistry({
    state,
    bus: createBus(),
    helpers: { workerReadGeneration: () => 0 },
    simLane: 'worker',
  });
  const save = registry.get('save');

  delete state.save.sharedStoreStatus;
  assert.equal(save.isSharedStoreSyncPending(), true, 'missing status cannot unblock Continue');
  assert.equal(save.isSharedStoreMirrorHealthy(), false, 'missing status cannot claim mirror health');

  state.save.sharedStoreStatus = { syncPending: true, mirrorHealthy: false };
  assert.equal(save.isSharedStoreSyncPending(), true);
  assert.equal(save.isSharedStoreMirrorHealthy(), false);

  state.save.sharedStoreStatus = { syncPending: false, mirrorHealthy: true };
  assert.equal(save.isSharedStoreSyncPending(), false, 'settled status unblocks Continue');
  assert.equal(save.isSharedStoreMirrorHealthy(), true, 'settled status reports the exact mirror state');
});

test('worker ready and tick storage relays precede synchronous save listeners', async (t) => {
  const storage = memoryStorage();
  storage.setItem('outside.key', 'keep');
  const restoreStorage = installStorage(storage);
  t.after(restoreStorage);

  const state = { entities: new Map(), entityList: [], settings: {}, meta: { seed: 1 },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 0, ui: { screenStack: [] },
    sites: { localPresentation: true } };
  const bus = createBus();
  const seen = [];
  bus.on('save:store-synced', () => seen.push({ event: 'synced', index: storage.getItem('sf.save.index') }));
  bus.on('save:completed', () => seen.push({ event: 'completed', index: storage.getItem('sf.save.index') }));
  const posts = [];
  let receive;
  const lean = leanPeer(posts, () => receive, () => lane);
  const lane = createSimLaneRuntime({ state, helpers: {}, registry: {}, bus,
    flags: { lane: 'worker', sab: false, warnings: [] }, clockMode: 'worker-local',
    channelFactory: () => ({ post: (message) => posts.push(message), onMessage: (handler) => { receive = handler; }, terminate() {} }),
  });
  t.after(() => lane.close());

  lean.ready({ kind: 'ready', seq: posts[0].seq, stateTick: 0, storageOps: [
    { op: 'set', key: 'sf.save.index', value: 'ready-index' },
  ], domainUpdates: [] });
  await lane.readyPromise;
  assert.equal(storage.getItem('sf.save.index'), 'ready-index', 'ready replies relay save bytes');

  lean.tick({ kind: 'clockTick', stateTick: 1, simTime: 1 / 60, storageOps: [
    { op: 'set', key: 'sf.save.index', value: 'fresh-index' },
  ], domainUpdates: [], events: [
    { t: 'save:store-synced', p: { ok: true } },
    { t: 'save:completed', p: { slot: 'quick' } },
  ] });
  assert.deepEqual(seen, [
    { event: 'synced', index: 'fresh-index' },
    { event: 'completed', index: 'fresh-index' },
  ], 'both synchronous listeners see storageOps before replayed events');

  lean.tick({ kind: 'clockTick', stateTick: 2, simTime: 2 / 60, storageOps: [
    { op: 'clear' },
  ], domainUpdates: [] });
  assert.equal(storage.getItem('sf.save.index'), null, 'scoped clear removes sf.* relay keys');
  assert.equal(storage.getItem('outside.key'), 'keep', 'scoped clear preserves unrelated localStorage');
});

test('impact replay keeps scalar receipts, synthetic references, and emit-time context in order', async (t) => {
  const state = { entities: new Map(), entityList: [], settings: {}, meta: { seed: 1 },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 1, mode: 'flight',
    ui: { screenStack: [] }, world: { enterSerial: 7 } };
  const bus = createBus();
  const seen = [];
  const observed = [];
  bus.on('physics:impact', payload => observed.push(payload), { presentation: true });
  bus.on('physics:impact', payload => {
    seen.push([payload, state.mode, state.world.enterSerial]);
    state.mode = 'paused';
    state.world.enterSerial++;
  });
  bus.on('save:completed', () => seen.push([null, state.mode, state.world.enterSerial]));
  const posts = [];
  let receive;
  const lean = leanPeer(posts, () => receive, () => lane);
  const lane = createSimLaneRuntime({ state, helpers: {}, registry: {}, bus,
    flags: { lane: 'worker', sab: false, warnings: [] }, clockMode: 'worker-local',
    channelFactory: () => ({ post: message => posts.push(message), onMessage: handler => { receive = handler; }, terminate() {} }),
  });
  t.after(() => lane.close());
  lean.ready({ kind: 'ready', seq: posts[0].seq, stateTick: 0, domainUpdates: [] });
  await lane.readyPromise;
  const physical = { tick: 1, aId: 1, bId: 2, dp: 4, pos: { x: 3, z: 8 }, normal: { x: 1, z: 0 } };
  const historical = { ...physical, aGeneration: 2, bGeneration: 1 };
  const synthetic = { source: { entityRef: 1, occupantGeneration: 1 } };
  lean.tick({ kind: 'clockTick', stateTick: 1, simTime: 1 / 60, lifecycleGeneration: 0, domainUpdates: [],
    spawnInfos: [{ entityId: 1, generation: 1, occupantGeneration: 1, type: 'ship', data: {} }], events: [
      { t: 'physics:impact', nativeImpact: true, p: physical, m: 'flight', es: 7 },
      { t: 'physics:impact', nativeImpact: true, presentationOnly: true, p: historical, m: 'flight', es: 7 },
      { t: 'save:completed', m: 'flight', es: 7 },
      { t: 'physics:impact', p: synthetic, m: 'loading', es: 6 },
    ] });
  assert.deepEqual(seen[0][0], physical); // the ring carries a decoded copy, not the worker's object
  assert.deepEqual(observed, [physical, historical, seen[2][0]]);
  assert.deepEqual(seen.map(([, mode, serial]) => [mode, serial]), [['flight', 7], ['flight', 7], ['loading', 6]]);
  assert.ok(state.entities.get(1));
  assert.equal(seen[2][0].source, state.entities.get(1));
  assert.equal(state.mode, 'flight');
  assert.equal(state.world.enterSerial, 7);
});

test('worker load keeps only validated supplied fallback keys beside the local snapshot', async (t) => {
  const storage = memoryStorage();
  storage.setItem('sf.save.index', 'local-index');
  const restoreStorage = installStorage(storage);
  t.after(restoreStorage);
  const state = { entities: new Map(), entityList: [], settings: {}, meta: { seed: 2 },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 0, ui: { screenStack: [] } };
  const bus = createBus();
  const posts = [];
  let receive;
  const lean = leanPeer(posts, () => receive, () => lane);
  const lane = createSimLaneRuntime({ state, helpers: {}, registry: {}, bus,
    flags: { lane: 'worker', sab: false, warnings: [] }, clockMode: 'worker-local',
    channelFactory: () => ({ post: message => posts.push(message),
      onMessage: handler => { receive = handler; }, terminate() {} }),
  });
  t.after(() => lane.close());
  lean.ready({ kind: 'ready', seq: posts[0].seq, stateTick: 0, domainUpdates: [] });
  await lane.readyPromise;

  bus.emit('game:load', { slot: 'quick', __laneStorageFallback: {
    'sf.save.quick': 'validated-remote-primary',
    'sf.recovery.quick': 'validated-remote-recovery',
    'sf.settings.profile.v1': 'validated-profile',
    'sf.not-allowed': 'must-not-forward',
    unrelated: 'must-not-forward',
  } });
  const wire = JSON.stringify(posts);
  assert.match(wire, /validated-remote-primary/);
  assert.match(wire, /validated-remote-recovery/);
  assert.match(wire, /validated-profile/);
  assert.match(wire, /local-index/, 'the local snapshot remains present beside fallback bytes');
  assert.doesNotMatch(wire, /must-not-forward/);
});

test('worker Circuits storage keeps a prior best at boot and the newer result across Adventure saves', async (t) => {
  const storage = memoryStorage();
  const recordsKey = 'spaceface.raceRecords.v2';
  const ghostsKey = 'spaceface.racingGhosts.v1';
  const course = 'course_orchard@1:practice_level_textile_outbound:1L:fit5-abc';
  const priorBest = JSON.stringify({ [course]: 51.25 });
  const betterFinish = JSON.stringify({ [course]: 42.75 });
  const ghosts = JSON.stringify({ version: 1, tapes: [] });
  storage.setItem(recordsKey, priorBest);
  storage.setItem(ghostsKey, ghosts);
  storage.setItem('spaceface.unrelated-test', 'do not send');
  t.after(installStorage(storage));

  const state = { entities: new Map(), entityList: [], settings: {}, meta: { seed: 4242 },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 0, ui: { screenStack: [] } };
  const bus = createBus(), posts = [];
  let receive;
  const lean = leanPeer(posts, () => receive, () => lane);
  const lane = createSimLaneRuntime({ state, helpers: {}, registry: {}, bus,
    flags: { lane: 'worker', sab: false, warnings: [] }, clockMode: 'worker-local',
    channelFactory: () => ({ post: message => posts.push(message),
      onMessage: handler => { receive = handler; }, terminate() {} }),
  });
  t.after(() => lane.close());
  const init = posts[0];
  lean.ready({ kind: 'ready', seq: init.seq, stateTick: 0, domainUpdates: [] });
  await lane.readyPromise;
  assert.deepEqual(init.initialRacingStorage, { [recordsKey]: priorBest, [ghostsKey]: ghosts });
  assert.equal(init.initialSharedStoreKeys[recordsKey], undefined, 'racing stays local to the browser');

  // The lean clock keeps one command batch in flight; this reply acknowledges the boot batch so the
  // later game:load / game:save batches can post.
  lean.tick({ kind: 'clockTick', stateTick: 1, simTime: 1 / 60, domainUpdates: [],
    storageOps: [{ op: 'set', key: recordsKey, value: betterFinish }] });

  for (const [i, event] of ['game:load', 'game:save'].entries()) {
    lean.settle(i + 1); // the lean clock keeps one command batch in flight; acknowledge it so the next can post
    bus.emit(event, { slot: 'quick' });
    pumpLane(lane); // the lean frame pump posts the staged command batch
    const post = posts.findLast(message => message.kind === 'clockCommand');
    const snapshot = post?.commands.find(command => command.p?.emit === event)?.p?.payload?.__laneStorage;
    assert.equal(snapshot?.[recordsKey], betterFinish, `${event} stages the better finish`);
    assert.equal(snapshot?.[ghostsKey], ghosts, `${event} stages the ghost store`);
    assert.equal(snapshot['spaceface.unrelated-test'], undefined);
    lean.tick({ kind: 'clockTick', commandSequence: post.commandSequence, clockSequence: i + 2,
      stateTick: i + 2, simTime: (i + 2) / 60, domainUpdates: [] });
  }
});

test('newer local or authoritative shared bytes retire a stale failed worker relay', async () => {
  const captureLoad = async ({ localValue = null, authoritativeValue = null }) => {
    const storage = memoryStorage();
    storage.setItem('sf.save.quick', 'baseline-primary');
    const setItem = storage.setItem.bind(storage);
    storage.setItem = (key, value) => {
      if (String(key) === 'sf.save.quick' && String(value) === 'worker-primary-that-failed') {
        throw Object.assign(new Error('fixture quota exceeded'), { name: 'QuotaExceededError' });
      }
      setItem(key, value);
    };
    const restoreStorage = installStorage(storage);
    const state = { entities: new Map(), entityList: [], settings: {}, meta: { seed: 3 },
      tick: 0, simTime: 0, accumulator: 0, timeScale: 0, ui: { screenStack: [] } };
    const bus = createBus();
    const posts = [];
    let receive;
    const lean = leanPeer(posts, () => receive, () => lane);
    const lane = createSimLaneRuntime({ state, helpers: {}, registry: {}, bus,
      flags: { lane: 'worker', sab: false, warnings: [] }, clockMode: 'worker-local',
      channelFactory: () => ({ post: message => posts.push(message),
        onMessage: handler => { receive = handler; }, terminate() {} }),
    });
    try {
      lean.ready({ kind: 'ready', seq: posts[0].seq, stateTick: 0, domainUpdates: [] });
      await lane.readyPromise;
      lean.tick({ kind: 'clockTick', stateTick: 1, simTime: 1 / 60, domainUpdates: [],
        storageOps: [{ op: 'set', key: 'sf.save.quick', value: 'worker-primary-that-failed' }] });
      if (localValue != null) storage.setItem('sf.save.quick', localValue);
      const __laneStorageFallback = authoritativeValue == null ? undefined
        : { 'sf.save.quick': authoritativeValue };
      lean.settle(1);
      bus.emit('game:load', { slot: 'quick', __laneStorageFallback });
      pumpLane(lane);
      return JSON.stringify(posts);
    } finally {
      lane.close();
      restoreStorage();
    }
  };

  const newerLocalWire = await captureLoad({ localValue: 'main-newer-primary' });
  assert.match(newerLocalWire, /main-newer-primary/);
  assert.doesNotMatch(newerLocalWire, /worker-primary-that-failed/,
    'a changed local key retires the failed worker value');

  const newerSharedWire = await captureLoad({ authoritativeValue: 'shared-newer-primary' });
  assert.match(newerSharedWire, /shared-newer-primary/);
  assert.doesNotMatch(newerSharedWire, /worker-primary-that-failed/,
    'the freshly reconciled shared-store value retires the failed worker value');
});

test('blocked storage access cannot quarantine otherwise healthy worker replies', async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, get() { throw new Error('storage blocked'); },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  let receive;
  const posts = [];
  const state = { entities: new Map(), entityList: [], settings: {}, meta: { seed: 1 },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 0, ui: { screenStack: [] } };
  const lean = leanPeer(posts, () => receive, () => lane);
  const lane = createSimLaneRuntime({ state, helpers: {}, registry: {}, bus: createBus(),
    flags: { lane: 'worker', sab: false, warnings: [] }, clockMode: 'worker-local',
    channelFactory: () => ({ post: message => posts.push(message), onMessage: handler => { receive = handler; }, terminate() {} }),
  });
  t.after(() => lane.close());
  lean.ready({ kind: 'ready', seq: posts[0].seq, stateTick: 0,
    storageOps: [{ op: 'set', key: 'sf.save.index', value: 'index' }], domainUpdates: [] });
  await lane.readyPromise;
  lean.tick({ kind: 'clockTick', stateTick: 1, simTime: 1 / 60,
    storageOps: [{ op: 'set', key: 'sf.save.index', value: 'new-index' }], domainUpdates: [] });
  assert.equal(state.tick, 1, 'the reply still publishes when persistence access is blocked');
});

test('shared-store bytes rejected by local quota are staged for the worker load owner', async (t) => {
  const localStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const locationDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'location');
  const fetchDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
  const saveKeys = ['state', 'bus', '_restoreFrameYield', '_sharedStoreReady',
    '_sharedStoreMirrorHealthy', '_sharedStoreUnavailableKeys', '_sharedStoreCollectCache'];
  const saveDescriptors = new Map(saveKeys.map(key => [key, Object.getOwnPropertyDescriptor(save, key)]));
  const rows = new Map();
  const storage = {
    get length() { return rows.size; },
    key(index) { return [...rows.keys()][index] ?? null; },
    getItem(key) { return rows.get(String(key)) ?? null; },
    setItem(key, value) {
      const stringKey = String(key), stringValue = String(value);
      if (stringKey === 'sf.save.quick' && stringValue.length > 20_000) {
        throw Object.assign(new Error('fixture origin quota exceeded'), { name: 'QuotaExceededError' });
      }
      rows.set(stringKey, stringValue);
    },
    removeItem(key) { rows.delete(String(key)); },
  };
  const remoteQuick = JSON.stringify({ slot: 'quick', payload: 'Q'.repeat(30_000) });
  const remoteKeys = {
    'sf.save.quick': remoteQuick,
    'sf.save.index': JSON.stringify({ quick: { slot: 'quick', savedAt: '2026-10-31T00:00:00.000Z' } }),
    'sf.not-a-shared-key': 'must not be forwarded',
    unrelated: 'must not be forwarded',
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  Object.defineProperty(globalThis, 'location', {
    configurable: true, value: { protocol: 'http:', origin: 'http://save-fallback.test' },
  });
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true, value: async () => ({
      ok: true, status: 200, json: async () => ({ keys: remoteKeys }),
    }),
  });
  resetSharedPlayerStoreMemoForTests();
  save.state = { save: {} };
  save.bus = createBus();
  save._restoreFrameYield = async () => {};
  save._sharedStoreReady = false;
  save._sharedStoreMirrorHealthy = false;
  save._sharedStoreUnavailableKeys = new Map();
  save._sharedStoreCollectCache = null;
  const restoreGlobals = () => {
    for (const [key, descriptor] of saveDescriptors) {
      if (descriptor) Object.defineProperty(save, key, descriptor);
      else delete save[key];
    }
    for (const [key, descriptor] of [['localStorage', localStorageDescriptor],
      ['location', locationDescriptor], ['fetch', fetchDescriptor]]) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
    resetSharedPlayerStoreMemoForTests();
  };
  t.after(restoreGlobals);

  await save._syncSharedPlayerStore();
  assert.equal(rows.has('sf.save.quick'), false, 'local quota rejects the large remote primary');
  assert.ok(rows.has('sf.save.index'), 'the small Continue index is present locally');
  assert.equal(save._sharedStoreUnavailableKeys.get('sf.save.quick'), remoteQuick,
    'the save owner retains the exact merged primary that did not fit locally');

  const descriptors = [];
  const uninstall = installSimCommandSink(descriptor => { descriptors.push(descriptor); return true; });
  try {
    assert.equal(save.load('quick'), true);
  } finally { uninstall(); }
  const load = descriptors.find(descriptor => descriptor.kind === 'busEmit' && descriptor.emit === 'game:load');
  assert.ok(load, 'the public load owner forwards to the sim lane');
  assert.equal(load.payload.__laneStorageFallback['sf.save.quick'], remoteQuick,
    'worker load receives the exact slot bytes from the validated durable-store merge');
  assert.equal(load.payload.__laneStorageFallback['sf.not-a-shared-key'], undefined);
  assert.equal(load.payload.__laneStorageFallback.unrelated, undefined);
});

test('large replacement result receipts bypass cold signing on their own reply', () => {
  const differ = createDomainDiffer();
  const domains = new Map();
  const state = { survivalResultsPublic: { result: { title: 'first', history: 'x'.repeat(300_000) }, revision: 1, generation: 2 } };
  const apply = (tick) => {
    for (const update of differ.diff(state, tick).updates) applyDomainPathUpdate(domains, update, new WeakSet());
  };
  apply(0);
  state.survivalResultsPublic = { result: { title: 'fresh', history: 'y'.repeat(300_000) }, revision: 2, generation: 2 };
  apply(1);
  assert.equal(domains.get('survivalResultsPublic').result.title, 'fresh');
  assert.equal(domains.get('survivalResultsPublic').result.history[0], 'y');
  assert.equal(domains.get('survivalResultsPublic').revision, 2);
});

test('native result receipts and asteroid commits cross the bridge without exposing private methods', async () => {
  const lane = createSimHost();
  try {
    const init = await lane.init({ profile: 'production', seed: 7, bridgeAll: true,
      scenarioContract: JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url))) });
    const state = lane.host.state;
    const native = lane.host.registry.get('survivalResults');
    const domains = new Map();
    const apply = (reply) => { for (const update of reply.domainUpdates) applyDomainPathUpdate(domains, update, new WeakSet()); };
    apply(init);
    assert.equal(domains.get('survivalResultsPublic').result, null);
    let tick = 0;
    const send = async (descriptors = [], generation = 0) => {
      const ring = createSimCommandRing();
      for (const descriptor of descriptors) pushLaneCommand(ring, descriptor);
      const reply = await lane.tick({ tick: ++tick, steps: 0, generation,
        ackEnd: init.initRebuild?.end ?? 0, commands: structuredClone(ring.drain()) });
      apply(reply);
      return reply;
    };
    lane.host.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'scored', seed: 7, arenaId: CRUCIBLE_ARENA_ID });
    lane.host.bus.emit('run:ended', { outcome: 'defeat' });
    const historical = { aId: 81, bId: 94, aGeneration: 2, bGeneration: 1, playerInvolved: true };
    let workerGameplayImpacts = 0;
    const unsubscribe = lane.host.bus.on('physics:impact', () => { workerGameplayImpacts++; });
    lane.host.bus.emitPresentationOnly('physics:impact', historical);
    unsubscribe();
    const ended = await send();
    assert.ok(ended.events.some((event) => event.t === 'run:resultsReady'));
    assert.equal(workerGameplayImpacts, 0);
    const bridgedImpact = ended.events.find(event => event.t === 'physics:impact');
    assert.equal(bridgedImpact?.presentationOnly, true);
    assert.deepEqual(bridgedImpact.p, historical);
    assert.deepEqual(domains.get('survivalResultsPublic').result, native.lastResult());
    assert.equal(domains.get('survivalResultsPublic').revision, native.resultRevision());
    assert.equal(domains.get('survivalResultsPublic').result.outcome, 'defeat');
    const published = state.survivalResultsPublic;
    await send();
    assert.equal(state.survivalResultsPublic, published, 'unchanged frames do not clone the native receipt again');
    await send([], 4);
    assert.equal(domains.get('survivalResultsPublic').generation, 4);
    lane.host.bus.emit('run:started', {});
    await send([], 5);
    assert.equal(domains.get('survivalResultsPublic').result, null, 'a new run clears the previous native receipt');
    assert.equal(domains.get('survivalResultsPublic').generation, 5);

    const site = { id: 'bridge_site', exportOff: {}, fleet: { podTarget: 1 } };
    state.sites.byId[site.id] = site;
    state.sites.order.push(site.id);
    const call = (id, method, args) => ({ kind: 'rpc', id, op: 'asteroidSitesCall', args: { method, args } });
    const reply = await send([
      call('export', 'setExportFlag', [site.id, 'cmdty_silicate', false]),
      call('missing', 'setExportFlag', ['missing_site', 'cmdty_silicate', false]),
      call('private', '_consumeMaterials', [site, {}]),
      call('prototype', 'constructor', []),
      call('bad-args', 'setExportFlag', 'not-an-array'),
    ], 5);
    const result = (id) => reply.rpcAcks.find((ack) => ack.id === id).result;
    assert.equal(site.exportOff.cmdty_silicate, true, 'the native site owner committed the requested write');
    assert.deepEqual(result('export'), { ok: true, result: { ok: true, reason: null } });
    assert.deepEqual(result('missing'), { ok: true, result: { ok: false, reason: 'no-site' } });
    assert.deepEqual(result('private'), { ok: false, reason: 'unknown-asteroid-sites-method' });
    assert.deepEqual(result('prototype'), { ok: false, reason: 'unknown-asteroid-sites-method' });
    assert.deepEqual(result('bad-args'), { ok: false, reason: 'bad-asteroid-sites-args' });
  } finally {
    lane.shutdown();
  }
});

test('presentation registry facades guard generations and unwrap native asteroid reads and actions', async () => {
  const { createGameState } = await import('../src/core/gameState.js');
  const { createPresentationRegistry } = await import('../src/runtime/presentationRegistry.js');
  const { makeSiteRecord } = await import('../src/systems/asteroidSites.js');
  const { installSimCommandSink } = await import('../src/core/simLaneCommands.js');

  const state = createGameState(8181);
  state.sites = { schemaVersion: 1, nextSiteNum: 2, order: [], byId: {}, worldOrder: [], worldById: {}, meta: { rngSeed: 0 } };
  let generation = 3;
  const registry = createPresentationRegistry({
    state,
    bus: createBus(),
    helpers: { workerReadGeneration: () => generation },
    simLane: 'worker',
  });

  const ladders = registry.get('careerLadders');
  const careersBeforeRead = JSON.stringify(state.careers);
  assert.equal(ladders.name, 'careerLadders');
  const definitions = ladders.listLadderDefinitions();
  assert.ok(definitions.length > 0, 'the presentation facade exposes registered career data');
  assert.equal(ladders.getDefinition(definitions[0].careerId), definitions[0]);
  assert.equal(ladders.getDefinition('missing-career'), null);
  assert.equal(ladders.getOfferView, undefined, 'native hydrating getters remain on the worker');
  assert.equal(JSON.stringify(state.careers), careersBeforeRead, 'definition reads do not hydrate mirrored leaves');

  state.survivalResultsPublic = {
    result: { outcome: 'victory', score: 900 },
    revision: 12,
    generation: 3,
  };
  const results = registry.get('survivalResults');
  assert.deepEqual(results.lastResult(), { outcome: 'victory', score: 900 });
  const detachedResult = results.lastResult();
  detachedResult.score = 0;
  assert.equal(state.survivalResultsPublic.result.score, 900, 'result reads are detached');
  generation = 4;
  assert.equal(results.lastResult(), null, 'an old worker epoch cannot feed the current plate');
  assert.equal(results.resultRevision(), 0);
  generation = 3;

  const site = makeSiteRecord({ id: 'bridge_site', asteroidId: 17, sectorId: 'sec_core_alpha', fieldId: 'field_1', createdT: 1 });
  state.sites.byId[site.id] = site;
  state.sites.order.push(site.id);
  state.entities.set(17, { id: 17, alive: true, data: { siteId: site.id } });
  const sites = registry.get('asteroidSites');
  const readSite = sites.getSite(site.id);
  assert.equal(readSite, site, 'identity reads stay cheap for the screen dirty probe');
  assert.equal(sites.siteForAsteroid(17), site, 'asteroid lookup remains an identity read');
  const siteBeforeRead = JSON.stringify(site);
  assert.ok(sites.projection(site.id), 'projection reads from the mirrored site');
  assert.deepEqual(sites.previewMachineRemoval(site.id, 'missing-machine'), {
    spilledTotal: 0, spilled: [], placed: [],
  });
  assert.equal(JSON.stringify(site), siteBeforeRead, 'projection and preview reads do not mutate the mirror');

  const commands = [];
  const restoreSink = installSimCommandSink((descriptor) => {
    commands.push(descriptor);
    if (descriptor.args?.method === 'tickWorkbench') {
      return Promise.resolve({ ok: true, result: { ok: true, result: {
        productionStep: site.productionStep,
        byMachine: { bridge_extractor: { state: 'running', limit: null, ratePerMin: { cmdty_silicate: 2 } } },
      } } });
    }
    if (descriptor.args && descriptor.args.method === 'setExportFlag') {
      const native = descriptor.args.args[2] === false
        ? { ok: true, result: { ok: true, reason: null } }
        : { ok: true, result: { ok: false, reason: 'insufficient-stock' } };
      return Promise.resolve({ ok: true, result: native });
    }
    return Promise.resolve({ ok: false, reason: 'unexpected-method' });
  });
  try {
    const accepted = await sites.setExportFlag(site.id, 'cmdty_regocrete', false);
    assert.deepEqual(accepted, { ok: true, reason: null }, 'native success is unwrapped for the caller');
    assert.equal(commands[0].op, 'asteroidSitesCall');
    assert.deepEqual(commands[0].args, {
      method: 'setExportFlag', args: [site.id, 'cmdty_regocrete', false],
    });
    const denied = await sites.setExportFlag(site.id, 'cmdty_regocrete', true);
    assert.deepEqual(denied, { ok: false, reason: 'insufficient-stock' }, 'native denial survives the bridge');
    state.drill = { active: true, asteroidId: 17, requestId: 'workbench-1' };
    site.machines.push({ id: 'bridge_extractor', defId: 'sm_extractor', col: 14, row: 1 });
    site.productionStep = 3;
    assert.equal(await sites.tickWorkbench(0.25, site.id), true);
    assert.deepEqual(commands.at(-1).args.args, [0.25, site.id, true]);
    const readStatus = () => registry.get('asteroidSites').projection(site.id).machines[0].status;
    assert.equal(readStatus().ratePerMin.cmdty_silicate, 2, 'the UI reads the worker’s settled production');
    state.drill.requestId = 'workbench-2';
    assert.equal(readStatus().state, 'idle', 'a new drill session drops the previous report');
  } finally {
    restoreSink();
  }
});
