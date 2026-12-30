// A sound that cannot play must leave its name behind, and one slow render must not cost another.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createAudioPcmWorkerClient } from '../src/audio/audioPcmWorkerClient.js';
import { audio } from '../src/audio/audioSystem.js';
import { createSampleRuntime } from '../src/audio/sampleLibrary.js';
import { createBus } from '../src/core/eventBus.js';
import { localFaults, resetFaults } from '../src/core/faultLog.js';

const settled = () => new Promise(resolve => setImmediate(resolve));
const sites = () => (localFaults() || []).map(row => [row.site, row.count]);

test.beforeEach((t) => {
  resetFaults();
  t.mock.method(console, 'warn', () => {});
});

/** Workers that answer when the test says so, and a clock the test turns. */
function workerRig() {
  const workers = [], timers = new Set();
  class FakeWorker {
    constructor(url, { name }) {
      Object.assign(this, { name, posted: [], heard: {}, dead: false });
      workers.push(this);
    }
    addEventListener(type, fn) { this.heard[type] = fn; }
    postMessage(message) { this.posted.push(message); }
    terminate() { this.dead = true; }
    answer(data) { const { id, kind } = this.posted.at(-1); this.heard.message({ data: { id, kind, ok: true, ...data } }); }
  }
  const client = createAudioPcmWorkerClient({
    WorkerImpl: FakeWorker, workerUrl: 'audio.js',
    setTimer: (fn) => { timers.add(fn); return fn; },
    clearTimer: (fn) => timers.delete(fn),
  });
  return {
    client, workers,
    live: (name) => workers.findLast(w => !w.dead && w.name.endsWith(name)),
    expire() { const due = [...timers]; timers.clear(); for (const fn of due) fn(); },
  };
}

test('a bark never waits behind a music part', async () => {
  const { client, live } = workerRig();
  const order = [];
  const part = client.requestOrbitPcm('helios', 'bed').then(() => order.push('orbit'));
  assert.ok(live('speech'), 'the first music part also loads the speech worker');
  const bark = client.requestBarkPcm({ hash: 1 }).then((pcm) => { order.push('bark'); return pcm; });
  live('speech').answer({ pcm: new Float64Array(4) });
  live('music').answer({ pcm: [new Float32Array(1), new Float32Array(1)] });
  assert.equal((await bark, await part, order.join()), 'bark,orbit');
});

test('a render that hangs costs only itself', async () => {
  const { client, live, expire } = workerRig();
  const hung = client.requestOrbitPcm('ceres', 'bed');
  const next = client.requestBedPcm('sector_dione_lane');
  const first = live('music');
  assert.equal(first.posted.length, 1, 'one at a time, so the clock is on the render and not the queue');
  expire();
  assert.equal(await hung, null);
  assert.ok(first.dead);
  const second = live('music');
  assert.notEqual(second, first);
  second.answer({ pcm: new Float32Array(3) });
  assert.equal((await next).length, 3);
  first.heard.message({ data: { id: first.posted[0].id, kind: 'orbit', ok: true, pcm: [] } });
  assert.deepEqual(sites(), [['audio worker orbit', 1]]);
});

test('a worker error is recorded with its reason, and a dead script fails its own lane only', async () => {
  const { client, live } = workerRig();
  const bad = client.requestBandPcm('nobody', 3);
  live('music').answer({ ok: false, error: 'unknown band voice: nobody' });
  assert.equal(await bad, null);
  assert.equal(localFaults()[0].message, 'unknown band voice: nobody');

  const lost = [client.requestBandPcm('bell', 1), client.requestBandPcm('bell', 2)];
  const bark = client.requestBarkPcm({ hash: 2 });
  live('music').heard.error({ message: 'syntax error' });
  assert.deepEqual(await Promise.all(lost), [null, null]);
  live('speech').answer({ pcm: new Float64Array(2) });
  assert.equal((await bark).length, 2);
  assert.deepEqual(sites(), [['audio worker band', 1], ['audio worker music', 1]]);
});

test('a host with no workers is not a fault', async () => {
  const client = createAudioPcmWorkerClient({ WorkerImpl: null });
  assert.equal(await client.requestBarkPcm({ hash: 1 }), null);
  assert.equal(await client.requestOrbitPcm('helios', 'bed'), null);
  assert.equal(localFaults(), null);
});

test('a missing sample, an unknown recipe and an unknown cue are each named', async () => {
  const samples = createSampleRuntime({
    ctx: { decodeAudioData: async () => ({}) }, fetchImpl: async () => ({ ok: false, status: 404 }),
  });
  samples.acquire('near_miss');
  await settled();
  samples.acquire('near_miss');
  samples.acquire('wpn_pulse');
  await settled();
  assert.deepEqual(sites(), [['audio sample near_miss', 1], ['audio sample wpn_pulse', 1]]);
  resetFaults();
  const dark = createSampleRuntime({
    ctx: { decodeAudioData: async () => ({}) }, fetchImpl: async () => { throw new TypeError('Failed to fetch'); },
  });
  dark.acquire('near_miss');
  dark.acquire('wpn_pulse');
  await settled();
  assert.deepEqual(sites(), [['audio sample host', 2]], 'a host that answers nothing is one fault');
  resetFaults();

  const bus = createBus(), host = Object.create(audio);
  host.init({ bus, state: { tick: 1, simTime: 1, playerId: 1, player: {}, entities: new Map(), entityList: [],
    settings: { audio: { muted: false } } } });
  try {
    assert.equal(host.play('sfx_no_such_thing'), null);
    bus.emit('audio:cue', { id: 'swarm.tallyTikc' });
    bus.emit('audio:cue', { id: 'massline.jettisonKick' }); // silent on purpose
    bus.flush();
    assert.deepEqual(sites(), [['audio recipe sfx_no_such_thing', 1], ['audio cue swarm.tallyTikc', 1]]);
  } finally { host.destroy(); }
});

test('a context that will not open and a bake that fails say so', async (t) => {
  const { window: oldWindow, OfflineAudioContext: oldOffline } = globalThis;
  t.after(() => { globalThis.window = oldWindow; globalThis.OfflineAudioContext = oldOffline; });
  globalThis.window = { AudioContext: class { constructor() { throw new Error('no device'); } } };
  const host = Object.create(audio);
  host.state = { settings: { audio: { muted: false } } };
  host.rt = {};
  assert.equal(host._ensureContext(), null);

  globalThis.OfflineAudioContext = class { constructor() { throw new Error('no memory'); } };
  host.rt = { ctx: { sampleRate: 48000 } };
  assert.equal(host._bakedBufferFor('sfx_wanted_alert', { id: 'sfx_wanted_alert', type: 'noise_filtered' }), null);
  assert.deepEqual(sites(), [['audio context', 1], ['audio bake sfx_wanted_alert', 1]]);
});
