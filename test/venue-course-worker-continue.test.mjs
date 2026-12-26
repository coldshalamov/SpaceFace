import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { installRealmFs } from '../src/sim/runtime/simRealm.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { laneRpc } from '../src/core/simLaneCommands.js';
import { resolveGalaxyMapPrimaryAction, emitGalaxyMapPrimaryAction } from '../src/ui/chart/chartScreen.js';
import { VX_FREE_DRIVE_POI, VX_FREE_DRIVE_SECTOR_ID } from '../src/data/vxFreeDriveRing.js';
import { resolveWaypointPresentationPosition } from '../src/ui/navigationWaypoint.js';
import { campaignStore } from './helpers/campaignStore.mjs';
import { saveWriterHarness } from './helpers/save-worker-bundle.mjs';

const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8'));

function browserWorker() {
  const entry = new URL('../src/core/wholeSimBrowserWorker.js', import.meta.url).href;
  return new Worker(new URL(`data:text/javascript,${encodeURIComponent(`
    import { parentPort } from 'node:worker_threads';
    // Load Undici before Rapier temporarily replaces Function during boot (the save port needs it).
    void globalThis.MessageEvent;
    const pending = [];
    globalThis.self = globalThis;
    globalThis.postMessage = (message, transfer) => {
      parentPort.postMessage(message, Array.isArray(transfer) ? transfer : []);
      if (message.kind === 'bye') parentPort.close();
    };
    parentPort.on('message', data => typeof self.onmessage === 'function'
      ? self.onmessage({ data }) : pending.push(data));
    await import(${JSON.stringify(entry)});
    for (const data of pending.splice(0)) self.onmessage({ data });
  `)}`), { type: 'module' });
}

test('captured public venue course survives tracked-mission Continue and reaches main in the restore reply', async (t) => {
  installRealmFs({ readFileSync, resolve });
  // Saves live in campaign folders on disk: the first realm writes through the
  // store, the flight worker through the save-writer port the page hands it.
  const disk = await campaignStore(t);
  const { host: saveHost } = saveWriterHarness(t, { transport: disk.request });
  const source = createSimHost();
  let json, expected, native, savedSeed;
  try {
    await source.init({ profile: 'production', seed: 4242, scenarioContract });
    await source.tick({ steps: 0, commands: [{ t: 'rpc', seq: 1, p: {
      id: 'boot', op: 'newGameBoot', payload: { opts: { seed: 4242 } },
    } }] });
    const { state, bus, registry } = source.host;
    assert.ok(state.missions.active.some(m => m.status === 'active'), 'ordinary boot retains the starter mission');
    // Bounded public catalog selection, independent of ignored pilot artifacts and
    // the host's realm-scoped mutable Atlas. No pilot/world position is imported.
    const target = { id: VX_FREE_DRIVE_POI.id, name: VX_FREE_DRIVE_POI.name, kind: 'poi',
      sectorId: VX_FREE_DRIVE_SECTOR_ID, x: VX_FREE_DRIVE_POI.pos.x, z: VX_FREE_DRIVE_POI.pos.z };
    const action = resolveGalaxyMapPrimaryAction(state, target);
    assert.equal(action.kind, 'waypoint');
    // A manually flown course remains selected after its burn stops, as in the report.
    action.coursePayload.autopilot = false;
    assert.equal(emitGalaxyMapPrimaryAction(bus, action), true);
    const saver = registry.get('save');
    saver.helpers.saveFileStore = disk.store;
    const envelope = saver.serialize('venue-course');
    expected = structuredClone(envelope.data.nav);
    savedSeed = envelope.data.meta.seed;
    assert.equal(expected.waypoint.kind, 'local');
    assert.equal(expected.waypoint.label, 'Cracker Run');
    assert.deepEqual(expected.waypoint.pos, resolveWaypointPresentationPosition(state, state.nav.waypoint),
      'canonical capture retains the selected public fix');
    json = JSON.stringify({ fmt: 'spaceface-save-gz', gz: 1, version: envelope.version,
      savedAt: envelope.savedAt, checksum: envelope.checksum,
      payload: gzipSync(JSON.stringify(envelope)).toString('base64') });
    assert.equal(await saver.importString(json, 'venue-course'), true);
    native = saver._serializeNav();
  } finally { source.shutdown(); }

  const previousStorage = globalThis.localStorage, rows = new Map();
  globalThis.localStorage = {
    get length() { return rows.size; }, key: i => [...rows.keys()][i] ?? null,
    getItem: key => rows.get(String(key)) ?? null,
    setItem: (key, value) => rows.set(String(key), String(value)), removeItem: key => rows.delete(String(key)),
  };
  const worker = browserWorker(), state = createGameState(123), bus = createBus(), receipts = [];
  state.timeScale = 0;
  const snapshot = () => ({ nav: structuredClone(state.nav),
    target: structuredClone(resolveWaypointPresentationPosition(state, state.nav?.waypoint)), seed: state.meta.seed });
  bus.on('save:loaded', () => receipts.push(snapshot()));
  let receive, lane;
  const exit = new Promise((done, reject) => {
    worker.once('exit', code => code === 0 ? done() : reject(new Error(`test worker exited ${code}`)));
    worker.once('error', reject);
  });
  try {
    worker.on('message', message => receive?.(message));
    // Ask the worker directly so even slices coalesced between progress
    // messages count. No flight steps run during these paused save RPCs.
    const progress = id => new Promise(resolve => {
      function answer(message) {
        if (message.kind !== 'lanePong' || message.id !== id) return;
        worker.off('message', answer);
        resolve(message.progress);
      }
      worker.on('message', answer);
      worker.postMessage({ kind: 'lanePing', id });
    });
    lane = createSimLaneRuntime({ state, registry: {}, bus,
      flags: { lane: 'worker', warnings: [], sab: false }, clockMode: 'worker-local', helpers: { scenarioContract },
      channelFactory: () => ({
        post(message) {
          if (message.kind !== 'init') return worker.postMessage(message);
          const link = saveHost.connect({ kind: 'campaigns' });
          t.after(() => link.close());
          return worker.postMessage({ ...message, savePort: link.port }, [link.port]);
        },
        onMessage: handler => { receive = handler; }, terminate() {} }),
    });
    await lane.readyPromise;
    assert.equal((await laneRpc('newGameBoot', { opts: { seed: 123 } })).ok, true);
    assert.equal((await laneRpc('saveImport', { json, slot: 'venue-course' })).ok, true);
    const imported = snapshot();
    // Import applies the envelope. Continue must read an actual saved slot.
    const write = await laneRpc('saveWrite', { slot: 'quick' });
    assert.equal(write.result.ok, true, JSON.stringify(write.result));
    const beforeRestore = await progress(1);
    const load = await laneRpc('saveLoad', { slot: 'quick' });
    assert.equal(load.result.ok, true, JSON.stringify(load.result));
    const continued = snapshot();
    assert.ok(await progress(2) > beforeRestore + 1, 'the restore publishes slices before the final RPC acknowledgement');
    assert.ok(lane.getDiagnostics().supervisor.progress > 0, 'the transfer lane received worker progress');
    assert.ok(receipts.length > 0, 'a restored-save receipt crosses the actual browser-worker transport');
    t.diagnostic(JSON.stringify({ captured: expected.waypoint?.label, native: native.waypoint?.label,
      imported: imported.nav?.waypoint?.label, continued: continued.nav?.waypoint?.label,
      receiptLabels: receipts.map(r => r.nav?.waypoint?.label) }));
    const wanted = { nav: expected, target: expected.waypoint.pos, seed: savedSeed };
    assert.deepEqual({ native, imported, continued, receipts }, {
      native: expected, imported: wanted, continued: wanted, receipts: receipts.map(() => wanted),
    }, 'capture, native restore and same-reply main readers must agree without a new navigation action or later tick');
  } finally {
    lane?.close();
    await exit;
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
  }
});
