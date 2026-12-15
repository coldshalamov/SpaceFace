// fh2-engine-boot-save-input-07-sim-init-at-title: the simulation is fully
// initialised under the title, so Launch only waits on the run itself.
// Through the live producers:
//  1. a subprocess importing ONLY simWorkerChannel builds the whole init
//     payload at spawn — no game graph — with census bytes supplied through
//     the spawn-time censusPromise, and posts it right after prepare;
//  2. a real lane built on that channel adopts the posted init and its
//     tables (no second init, no allocation), and a settings edit after
//     init reaches the worker exactly once through the bus forward;
//  3. the per-run boot carries its own completion mark around the rpc.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { writeBootMark } from '../src/core/loadSession.js';
import { buildSimInitParts, buildSimInitPayload, SimWorkerHost } from '../src/runtime/simWorkerChannel.js';
import { createLeanWorkerHarness } from '../scripts/test-kit/leanWorkerHarness.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const CENSUS_JSON = '{"rows":[]}';
const CENSUS_DIGEST = '1633902c6cbba5e7770dbed172df754a25078bb76efe1f23474edc87f1a47655';

function censusFixture() {
  const encoded = new TextEncoder().encode(CENSUS_JSON);
  const bytes = new SharedArrayBuffer(encoded.byteLength);
  new Uint8Array(bytes).set(encoded);
  return { bytes, digest: CENSUS_DIGEST };
}

function fakeWorkerRig(t) {
  const workers = [];
  class FakeWorker {
    constructor(url, options) {
      this.url = url;
      this.options = options;
      this.listenerReady = false;
      this.delivered = [];
      this.transfers = [];
      this.terminated = false;
      workers.push(this);
    }
    postMessage(message, transfer) {
      if (this.listenerReady) {
        this.delivered.push(message);
        this.transfers.push(Array.isArray(transfer) ? transfer : []);
      }
    }
    emit(data) {
      if (data?.kind === 'boot') this.listenerReady = true;
      this.onmessage?.({ data });
    }
    terminate() { this.terminated = true; }
  }
  const host = new SimWorkerHost();
  t.after(() => { host.dispose(); });
  return { workers, WorkerImpl: FakeWorker, host };
}

const waitFor = async (predicate, label) => {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail(`timed out waiting for ${label}`);
};

test('init is built at spawn with no game graph imported and carries promised census bytes', () => {
  const channelUrl = new URL('../src/runtime/simWorkerChannel.js', import.meta.url).href;
  const script = `
    const { SimWorkerHost } = await import(${JSON.stringify(channelUrl)});
    const host = new SimWorkerHost();
    const delivered = [];
    const transfers = [];
    const censusJson = ${JSON.stringify(CENSUS_JSON)};
    const censusDigest = ${JSON.stringify(CENSUS_DIGEST)};
    const censusEncoded = new TextEncoder().encode(censusJson);
    const censusBytes = new SharedArrayBuffer(censusEncoded.byteLength);
    new Uint8Array(censusBytes).set(censusEncoded);
    class FakeWorker {
      constructor() { this.listenerReady = false; }
      postMessage(message, transfer) {
        if (this.listenerReady) {
          delivered.push(message);
          transfers.push(Array.isArray(transfer) ? transfer : []);
        }
      }
      emit(data) {
        if (data?.kind === 'boot') this.listenerReady = true;
        this.onmessage?.({ data });
      }
      terminate() {}
    }
    const channel = host.start({
      WorkerImpl: FakeWorker, now: () => 0,
      contractPromise: Promise.resolve({ document: { scenario: 'contract-doc' }, path: 'p/47a.json', sha256: 'abc' }),
      censusPromise: Promise.resolve({ bytes: censusBytes, digest: censusDigest }),
      initFields: {
        seed: 42, settings: { gameplay: { physicsBackend: 'rapier-dynamic' } }, sab: true,
        initialRacingStorage: { 'spaceface.raceRecords.v2': 'records' },
      },
    });
    const worker = channel.raw;
    worker.emit({ kind: 'boot', workerDataPresent: false });
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline && !delivered.some((m) => m.kind === 'init')) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const init = delivered.find((m) => m.kind === 'init');
    const summary = {
      kinds: delivered.map((m) => m.kind),
      init: init ? {
        seq: init.seq, seed: init.seed, settings: init.settings,
        profile: init.profile,
        scenarioContract: init.scenarioContract,
        scenarioContractHash: init.scenarioContractHash,
        censusText: init.modelTruthCensusBytes ? new TextDecoder().decode(new Uint8Array(init.modelTruthCensusBytes)) : null,
        censusDigest: init.modelTruthCensusDigest,
        censusUrlPresent: 'modelTruthCensusUrl' in init,
        censusSameSab: init.modelTruthCensusBytes === censusBytes,
        censusTransferred: transfers.some((list) => list.includes(censusBytes)),
        hasPoseTable: !!init.poseTable, progressBytes: init.progressWord?.buffer.byteLength,
        hasRenderTable: !!init.renderTable, hasGameplayFactChannel: !!init.gameplayFactChannel,
        hasEventRing: !!init.eventRing, hasPosePort: !!init.posePort,
        initialRacingStorage: init.initialRacingStorage,
      } : null,
      sameChannel: host.current === channel,
    };
    console.log('RESULT ' + JSON.stringify(summary));
    host.dispose();
    process.exit(init ? 0 : 2);
  `;
  const run = spawnSync(process.execPath, ['--input-type=module', '--eval', script], {
    encoding: 'utf8', timeout: 30_000,
  });
  assert.equal(run.status, 0, `subprocess failed: ${run.stderr}`);
  const line = run.stdout.split('\n').find((l) => l.startsWith('RESULT '));
  assert.ok(line, `no RESULT line in subprocess output: ${run.stdout}${run.stderr}`);
  const { kinds, init, sameChannel } = JSON.parse(line.slice('RESULT '.length));
  assert.deepEqual(kinds, ['prepare', 'init'], 'init posts right after prepare at spawn');
  assert.equal(sameChannel, true);
  assert.equal(init.seed, 42);
  assert.deepEqual(init.settings, { gameplay: { physicsBackend: 'rapier-dynamic' } });
  assert.equal(init.profile, 'production');
  assert.deepEqual(init.scenarioContract, { scenario: 'contract-doc' });
  assert.equal(init.scenarioContractHash, 'abc');
  assert.equal(init.censusText, CENSUS_JSON,
    'init carries the census bytes supplied through the spawn-time censusPromise');
  assert.equal(init.censusDigest, CENSUS_DIGEST, 'init carries the census digest from censusPromise');
  assert.equal(init.censusUrlPresent, false, 'init carries no census URL on the promised-bytes path');
  assert.equal(init.censusSameSab, true, 'init carries the exact SharedArrayBuffer the promise resolved');
  assert.equal(init.censusTransferred, false, 'the census SharedArrayBuffer is never transferred');
  assert.equal(init.hasPoseTable, false, 'the shared roster already owns the poses');
  assert.equal(init.progressBytes, 4, 'the title worker shares a single progress word');
  assert.equal(init.hasRenderTable, true, 'render table allocated by the channel');
  assert.equal(init.hasGameplayFactChannel, false, 'the ordered event ring owns all gameplay facts');
  assert.equal(init.hasEventRing, true);
  assert.equal(init.hasPosePort, true);
  assert.deepEqual(init.initialRacingStorage, { 'spaceface.raceRecords.v2': 'records' });

  // The channel module itself stays free of the game graph, and the lane no
  // longer forwards the main thread's census copy on the init path.
  const channelSource = read('src/runtime/simWorkerChannel.js');
  assert.doesNotMatch(channelSource, /from\s+['"][^'"]*(?:\/systems\/|\/render\/|\/ui\/|registry\.js|gameState\.js)/,
    'simWorkerChannel imports no game-graph module');
  assert.doesNotMatch(read('src/core/simLaneMain.js'), /takeModelTruthCensusBytes/,
    'the main-side census forward is deleted from the lane');
});

test('a non-isolated page skips private copies of the shared tables and uses the compact transfer route', () => {
  const isolation = Object.getOwnPropertyDescriptor(globalThis, 'crossOriginIsolated');
  Object.defineProperty(globalThis, 'crossOriginIsolated', { value: false, configurable: true });
  try {
    const parts = buildSimInitParts({ withPoseChannel: false });
    const init = buildSimInitPayload({ parts, seq: 'hosted' });
    assert.equal(parts.renderTableDescriptor, null);
    assert.equal(parts.leanRingBuffer, null);
    assert.equal(init.renderTable, undefined);
    assert.equal(init.poseTable, undefined);
    assert.deepEqual(init.eventRing, { spillOnly: true });
    assert.equal(init.combatDrawTransport, 'transfer');
  } finally {
    if (isolation) Object.defineProperty(globalThis, 'crossOriginIsolated', isolation);
    else delete globalThis.crossOriginIsolated;
  }
});

test('a lane on the frame-zero channel adopts the posted init and tables; a post-init settings edit reaches the worker once', async (t) => {
  const rig = fakeWorkerRig(t);
  const census = censusFixture();
  const channel = rig.host.start({
    WorkerImpl: rig.WorkerImpl, now: () => 0,
    contractPromise: Promise.resolve({ document: { scenario: 'contract-doc' }, path: 'p', sha256: 'h' }),
    censusPromise: Promise.resolve({ bytes: census.bytes, digest: census.digest }),
    initFields: {
      seed: 7, settings: { video: { qualityPreset: 'low' } }, sab: false,
      initialRacingStorage: {},
    },
  });
  const worker = rig.workers[0];
  worker.emit({ kind: 'boot', workerDataPresent: false });
  await waitFor(() => worker.delivered.some((m) => m.kind === 'init'), 'channel init at spawn');
  const init = worker.delivered.find((m) => m.kind === 'init');
  assert.deepEqual(worker.delivered.map((m) => m.kind), ['prepare', 'init'],
    'init reached the worker before the lane exists');
  assert.ok(init.modelTruthCensusBytes instanceof SharedArrayBuffer,
    'the lane never loaded a census, yet init carries the promised census bytes');
  assert.equal(init.modelTruthCensusBytes, census.bytes,
    'init carries the exact SharedArrayBuffer identity resolved by censusPromise');
  assert.equal(init.modelTruthCensusDigest, CENSUS_DIGEST);
  assert.equal('modelTruthCensusUrl' in init, false, 'init carries no census URL');
  assert.ok(!worker.transfers.some((list) => list.includes(census.bytes)),
    'the census SharedArrayBuffer is shared by reference and never transferred');

  let lane = null;
  t.after(() => lane?.close());
  const bus = createBus();
  lane = createSimLaneRuntime({
    state: { entities: new Map(), entityList: [], settings: {}, meta: { seed: 1 },
      tick: 0, simTime: 0, accumulator: 0, timeScale: 1, ui: { screenStack: [] } },
    registry: {}, bus,
    flags: { lane: 'worker', warnings: [], sab: false },
    host: rig.host,
  });
  assert.ok(lane, 'the adopted channel builds the lane');
  assert.equal(worker.delivered.filter((m) => m.kind === 'init').length, 1,
    'the lane adopts the channel init instead of posting a second one');
  assert.equal(channel.simInitParts.renderTableDescriptor, init.renderTable,
    'the lane reads the very table the channel allocated and shipped');
  assert.equal(channel.simInitParts.progressWord, null, 'sab opt-out rides the spawn flags, not a lane rebuild');

  worker.emit({ kind: 'ready', seq: init.seq, stateTick: 0, spawnInfos: [], domainUpdates: [],
    modelTruthCensusDigest: init.modelTruthCensusDigest,
    leanTransport: createLeanWorkerHarness({ init, host: null }).ready });
  await lane.readyPromise;

  // A settings edit after init, on the way to Launch: the real emitter shape
  // (settings screen) through the lane's bus forward reaches the worker once.
  const payload = { section: 'controls', key: 'touch', value: { deck: 'hud' } };
  bus.emit('settings:changed', payload);
  // The forward rides the lane's clockCommand batch as one bus command.
  const settingsForwards = worker.delivered
    .filter((m) => m.kind === 'clockCommand')
    .flatMap((m) => m.commands ?? [])
    .filter((c) => c.t === 'bus' && c.p?.emit === 'settings:changed');
  assert.equal(settingsForwards.length, 1, 'the post-init settings edit reaches the worker exactly once');
  assert.deepEqual(settingsForwards[0].p.payload, payload);
  lane.close();
});

test('the new-game boot rpc carries the sf:boot:new-game-boot completion mark', () => {
  const marks = [];
  const previous = globalThis.performance;
  globalThis.performance = { ...previous, mark: (name, detail) => marks.push(name) };
  try {
    assert.equal(writeBootMark('sf:boot:new-game-boot'), true);
  } finally {
    globalThis.performance = previous;
  }
  assert.deepEqual(marks, ['sf:boot:new-game-boot']);

  const main = read('src/main.js');
  const rpcAt = main.indexOf("laneRpc('newGameBoot'");
  const markAt = main.indexOf("writeBootMark('sf:boot:new-game-boot')");
  const awaitAt = main.indexOf('const bootResult = (await physicsPrep)?.result;', rpcAt);
  assert.ok(rpcAt > -1 && awaitAt > rpcAt, 'the newGameBoot rpc is the awaited boot');
  assert.ok(markAt > awaitAt && markAt < awaitAt + 400,
    'the mark is written when the rpc completes, around the existing call');
});
