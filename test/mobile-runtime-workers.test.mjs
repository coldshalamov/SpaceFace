import test from 'node:test';
import assert from 'node:assert/strict';
import { createGlbPrepasser } from '../src/render/glbPrepass.js';
import { createDecodeTaskBudget } from '../src/render/decodeTasks.js';
import { createResourceGovernor } from '../src/render/resourceGovernor.js';
import { runtimeAssetUrl, runtimeWorkerUrl, RUNTIME_WORKERS } from '../src/core/runtimeWorkerUrls.js';
import { enhanceMobileTouch } from '../src/systems/mobile/bridge.js';

const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
function clock() {
  let id = 0; const timers = new Map();
  return { timers, setTimer(fn, ms) { timers.set(++id, { fn, ms }); return id; },
    clearTimer(key) { timers.delete(key); },
    fire(ms) { for (const [key, timer] of [...timers]) if (timer.ms === ms && timers.delete(key)) timer.fn(); },
    fireFirst(ms) { for (const [key, timer] of timers) if (timer.ms === ms && timers.delete(key)) { timer.fn(); return true; } return false; } };
}
function workers() {
  const all = [];
  class Worker {
    constructor(url, options) { this.url = url; this.options = options; this.handlers = {}; this.terminateCount = 0; all.push(this); }
    addEventListener(type, fn) { this.handlers[type] = fn; }
    postMessage(data, transfer) { this.sent = structuredClone(data, { transfer }); }
    emit(type, data) { this.handlers[type]?.({ data, preventDefault() {} }); }
    answer() {
      const data = structuredClone({ ...this.sent, ok: true, decoded: [], images: [] }, { transfer: [this.sent.glb] });
      this.emit('message', data);
    }
    terminate() { this.terminated = true; this.terminateCount += 1; }
  }
  return { all, Worker };
}
const bytes = () => Uint8Array.from([2, 4, 6, 8]).buffer;
function pool(options = {}) {
  const w = workers(), c = clock();
  const p = createGlbPrepasser({ WorkerImpl: w.Worker, workerUrl: 'prepass.js', cores: 4,
    timeoutMs: 20, queueTimeoutMs: 120, idleTrimMs: 0, setTimer: c.setTimer, clearTimer: c.clearTimer,
    budget: createDecodeTaskBudget(2), ...options });
  return { p, ...w, ...c };
}

test('workers resolve correctly in raw, split retail, path-prefix and Electron routes', () => {
  for (const spec of RUNTIME_WORKERS) {
    const raw = runtimeWorkerUrl(spec.id, 'https://game.test/src/render/host.js', { production: false });
    assert.equal(raw, `https://game.test/${spec.source}`);
    assert.equal(runtimeWorkerUrl(spec.id, 'https://game.test/chunks/a.js', {
      production: true, documentBase: 'https://game.test/demo/index.html',
    }), `https://game.test/demo/${spec.output}`);
    assert.equal(runtimeWorkerUrl(spec.id, 'file:///app/chunks/a.js', {
      production: true, documentBase: 'file:///app/index.html',
    }), `file:///app/${spec.output}`);
  }
  assert.throws(() => runtimeWorkerUrl('unknown', 'https://game.test/'), RangeError);
});

test('fetched runtime data uses the document or worker release root rather than shared chunks', () => {
  const path = 'src/data/modelTruthCensus.json';
  assert.equal(runtimeAssetUrl(path, 'http://localhost:4173/src/main.js', { production: false }),
    `http://localhost:4173/${path}`);
  assert.equal(runtimeAssetUrl(path, 'https://game.test/demo/chunks/shared.js', {
    production: true, documentBase: 'https://game.test/demo/index.html',
  }), `https://game.test/demo/${path}`);
  assert.equal(runtimeAssetUrl(path, 'https://game.test/demo/chunks/shared.js', {
    production: true, documentBase: null, workerEntry: 'https://game.test/demo/workers/sim.js',
  }), `https://game.test/demo/${path}`);
  assert.equal(runtimeAssetUrl(path, 'https://game.test/chunks/shared.js', {
    production: true, documentBase: 'https://game.test/', releaseBase: 'https://release.test/v42/',
  }), `https://release.test/v42/${path}`);
});

test('one requested GLB creates one worker, even on a high-core host', async () => {
  const f = pool({ cores: 32 }), input = bytes(), result = f.p.prepass(input);
  await flush(); assert.equal(f.all.length, 1); assert.equal(input.byteLength, 0);
  f.all[0].answer(); assert.deepEqual(new Uint8Array((await result).glb), new Uint8Array([2, 4, 6, 8]));
  assert.equal(f.timers.size, 0); f.p.dispose();
});

test('waiting for a decoder token does not start the worker execution timeout', async () => {
  const budget = createDecodeTaskBudget(1), release = await budget.acquire();
  const f = pool({ budget }), input = bytes(), pending = f.p.prepass(input);
  await flush(); assert.equal(f.all[0].sent, undefined);
  assert.deepEqual([...f.timers.values()].map(t => t.ms), [120]);
  f.fire(20); assert.equal(input.byteLength, 4); assert.equal(f.all[0].terminated, undefined);
  release(); await flush(); assert.deepEqual([...f.timers.values()].map(t => t.ms), [20]);
  f.all[0].answer(); await pending; assert.equal(budget.inFlight, 0); f.p.dispose();
});

test('queue expiry returns intact bytes without retiring unrelated in-flight work', async () => {
  const budget = createDecodeTaskBudget(1), f = pool({ budget });
  const first = f.p.prepass(bytes()); await flush();
  const waitingBytes = bytes(), second = f.p.prepass(waitingBytes); await flush();
  f.fire(120); assert.equal((await second).glb, waitingBytes);
  assert.equal(waitingBytes.byteLength, 4); assert.equal(f.all[0].terminated, undefined);
  f.all[0].answer(); await first; await flush();
  assert.equal(budget.inFlight, 0); assert.equal(budget.queued, 0); f.p.dispose();
});

test('silent worker retirement releases all callers and transferred ownership once', async () => {
  const budget = createDecodeTaskBudget(1), f = pool({ budget });
  const input = bytes(), first = f.p.prepass(input); await flush();
  const queued = bytes(), second = f.p.prepass(queued); await flush();
  f.fire(20); assert.equal(await first, null); assert.equal((await second).glb, queued);
  await flush(); assert.ok(f.all.every(w => w.terminated));
  assert.equal(budget.inFlight, 0); assert.equal(budget.queued, 0); assert.equal(f.timers.size, 0);
  const last = bytes(); assert.equal((await f.p.prepass(last)).glb, last);
  f.p.dispose(); assert.equal(budget.inFlight, 0);
});

for (const mode of ['timeout', 'error', 'messageerror']) {
  test(`one failing worker (${mode}) loses only its job; sibling, queued and future work survive`, async () => {
    const governor = createResourceGovernor({ maxDecodeBytes: 1024 });
    const budget = createDecodeTaskBudget(2, governor), f = pool({ budget });
    const first = f.p.prepass(bytes(), { holdBytes: true });
    const second = f.p.prepass(bytes(), { holdBytes: true });
    await flush();
    assert.equal(f.all.length, 2); assert.equal(budget.inFlight, 2); assert.equal(governor.reservedDecodeBytes, 8);
    const firstId = f.all[0].sent.id, secondId = f.all[1].sent.id;
    assert.notEqual(firstId, secondId);
    const third = f.p.prepass(bytes(), { holdBytes: true });
    await flush();
    assert.equal(f.all.length, 2); assert.equal(budget.queued, 1); assert.equal(governor.reservedDecodeBytes, 8);
    // Fail only the first worker: its dispatch timeout, or its error event.
    if (mode === 'timeout') assert.equal(f.fireFirst(20), true);
    else f.all[0].emit(mode);
    // Late events from the removed isolate must not retire the survivor.
    f.all[0].emit('message', { id: firstId, ok: true, glb: bytes(), decoded: [], images: [] });
    f.all[0].emit('error');
    assert.equal(f.all[0].terminateCount, 1); assert.equal(f.all[1].terminateCount, 0);
    assert.equal(f.all[1].terminated, undefined); assert.equal(f.p.usingWorker, true);
    // The freed seat granted the queued job synchronously; dispatch spawns for it on flush.
    assert.equal(budget.inFlight, 2); assert.equal(budget.queued, 0); assert.equal(governor.reservedDecodeBytes, 8);
    await flush();
    assert.equal(await first, null, 'detached input settles lost for the loader recovery path');
    assert.equal(f.all.length, 3); assert.ok(f.all[2].sent, 'queued work drains after the loss');
    assert.notEqual(f.all[2].sent.id, firstId); assert.equal(f.all[2].terminateCount, 0);
    f.all[1].answer();
    const secondResult = await second;
    assert.deepEqual(new Uint8Array(secondResult.glb), new Uint8Array([2, 4, 6, 8]), 'sibling result intact');
    assert.equal(budget.inFlight, 1); assert.equal(governor.reservedDecodeBytes, 8, 'seat returned, bytes held by caller');
    f.all[2].answer();
    const thirdResult = await third;
    assert.deepEqual(new Uint8Array(thirdResult.glb), new Uint8Array([2, 4, 6, 8]), 'queued result intact');
    assert.equal(budget.inFlight, 0); assert.equal(governor.reservedDecodeBytes, 8);
    // Held bytes free exactly once, however many times the caller releases them.
    secondResult.releaseBytes();
    assert.equal(governor.reservedDecodeBytes, 4);
    secondResult.releaseBytes(); thirdResult.releaseBytes();
    assert.equal(governor.reservedDecodeBytes, 0);
    thirdResult.releaseBytes();
    assert.equal(governor.reservedDecodeBytes, 0); assert.equal(budget.inFlight, 0); assert.equal(budget.queued, 0);
    // Future requests still dispatch, reusing a surviving idle worker.
    const fourth = f.p.prepass(bytes(), { holdBytes: true });
    await flush();
    assert.equal(f.all.length, 3);
    assert.notEqual(f.all[1].sent.id, secondId); assert.equal(f.all[1].terminateCount, 0);
    f.all[1].answer();
    const fourthResult = await fourth;
    assert.deepEqual(new Uint8Array(fourthResult.glb), new Uint8Array([2, 4, 6, 8]));
    assert.equal(governor.reservedDecodeBytes, 4);
    fourthResult.releaseBytes(); fourthResult.releaseBytes();
    assert.equal(governor.reservedDecodeBytes, 0); assert.equal(budget.inFlight, 0); assert.equal(f.timers.size, 0);
    f.p.dispose();
    assert.deepEqual(f.all.map(w => w.terminateCount), [1, 1, 1]);
    assert.equal(governor.reservedDecodeBytes, 0); assert.equal(budget.inFlight, 0);
  });
}

test('stale dispatch timeout does not retire a worker now serving another job', async () => {
  const f = pool();
  const first = f.p.prepass(bytes());
  await flush();
  const stale = [...f.timers.values()].find(t => t.ms === 20);
  assert.ok(stale, 'first dispatch arms a timeout');
  const firstId = f.all[0].sent.id;
  f.all[0].answer(); await first;
  const second = f.p.prepass(bytes());
  await flush();
  assert.equal(f.all.length, 1); assert.notEqual(f.all[0].sent.id, firstId, 'idle worker reused for the next job');
  stale.fn();
  assert.equal(f.all[0].terminateCount, 0); assert.equal(f.p.usingWorker, true);
  f.all[0].answer();
  assert.deepEqual(new Uint8Array((await second).glb), new Uint8Array([2, 4, 6, 8]));
  assert.equal(f.timers.size, 0); f.p.dispose(); assert.equal(f.all[0].terminateCount, 1);
});

test('dispose during a pending token grant neither posts late work nor leaks the token', async () => {
  const budget = createDecodeTaskBudget(1), release = await budget.acquire(), f = pool({ budget });
  const input = bytes(), result = f.p.prepass(input); await flush();
  release(); f.p.dispose(); await flush(); assert.equal((await result).glb, input);
  assert.equal(f.all[0].sent, undefined); assert.equal(budget.inFlight, 0); assert.equal(budget.queued, 0);
});

test('error reply gives the original GLB back for stock parse; corrupt replies retire safely', async () => {
  const f = pool(), p = f.p.prepass(bytes()); await flush();
  const returned = f.all[0].sent.glb;
  f.all[0].emit('message', { id: f.all[0].sent.id, ok: false, glb: returned });
  assert.equal((await p).glb, returned);
  const lost = f.p.prepass(bytes()); await flush(); f.all[0].emit('messageerror');
  assert.equal(await lost, null); assert.equal(f.timers.size, 0);
});

function touchHost({ coarse = false, points = 0, legacy = false, enabled = null } = {}) {
  const handlers = new Map();
  const win = { innerWidth: 390, innerHeight: 844, navigator: { maxTouchPoints: points },
    matchMedia: () => ({ matches: coarse }),
    addEventListener(type, fn) { handlers.set(type, fn); },
    removeEventListener(type, fn) { if (handlers.get(type) === fn) handlers.delete(type); } };
  if (legacy) win.ontouchstart = null;
  const config = { enabled }, state = { settings: { controls: { touch: config } } };
  const doc = { body: {}, documentElement: { dataset: {} } };
  const touch = { active: false, axes: {}, _btnHeld: {}, tick() {}, _clearTouchState() {} };
  enhanceMobileTouch(touch, { state }, { win, doc, mountView: () => ({ root: {}, destroy() {} }) });
  touch.autoDetect(); return { touch, config, handlers, win, doc };
}

test('coarse WebKit Touch Events hosts do not require a nonzero maxTouchPoints', () => {
  const f = touchHost({ coarse: true, legacy: true });
  assert.equal(f.touch.active, true); assert.equal(f.doc.documentElement.dataset.sfMobile, '1'); f.touch.destroy();
});

test('actual touch discovers controls despite incomplete hints, and survives rotation', () => {
  const f = touchHost(); assert.equal(f.touch.active, false);
  f.handlers.get('pointerdown')({ pointerType: 'mouse' }); assert.equal(f.touch.active, false);
  f.handlers.get('pointerdown')({ pointerType: 'touch' }); assert.equal(f.touch.active, true);
  assert.equal(f.handlers.size, 0); f.win.innerWidth = 844; f.win.innerHeight = 390;
  f.touch.autoDetect(); assert.equal(f.touch.active, true); f.touch.destroy();
});

test('fine-pointer desktops stay desktop; touch discovery respects explicit opt-out and disposal', () => {
  const f = touchHost({ legacy: true, points: 5 }); assert.equal(f.touch.active, false);
  f.touch.persistEnabled(false); assert.equal(f.handlers.size, 0); assert.equal(f.touch.active, false);
  f.touch.persistEnabled(null); assert.equal(f.handlers.size, 2);
  f.touch.setEnabled(false); assert.equal(f.handlers.size, 0);
  const optedOut = touchHost({ coarse: true, points: 5, enabled: false });
  assert.equal(optedOut.touch.active, false); assert.equal(optedOut.handlers.size, 0);
});

test('Touch Events discovery is passive, scoped to an actual contact, and installed only once', () => {
  const f = touchHost(); f.touch.autoDetect(); assert.equal(f.handlers.size, 2);
  f.handlers.get('touchstart')({ type: 'touchstart', touches: [] }); assert.equal(f.touch.active, false);
  f.handlers.get('touchstart')({ type: 'touchstart', touches: [{}] }); assert.equal(f.touch.active, true);
  assert.equal(f.handlers.size, 0); f.touch.destroy();
});
