import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { save as definition } from '../src/save/saveSystem.js';
import { fnv1a } from '../src/save/checksum.js';
import { saveErrorText, shouldToastSaveError } from '../src/ui/saveFeedback.js';
import { wireSaveFeedback } from '../src/ui/uiRoot.js';
import { createBus } from '../src/core/eventBus.js';
import { installLaneStorage, stageLaneStorage, settleLaneStorageCheck } from '../src/sim/runtime/simRealm.js';

const old = JSON.parse(readFileSync(new URL('./fixtures/fb-save-v01.json', import.meta.url)));
function envelope(slot, size = 0) {
  const env = structuredClone(old);
  env.slot = slot;
  let n = 123456789, text = '';
  for (let i = 0; i < size; i++) { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; text += String.fromCharCode(33 + n % 90); }
  if (size) env.data.padding = text;
  env.checksum = fnv1a(JSON.stringify(env.data));
  return env;
}
function storage() {
  const values = new Map();
  return { values, limit: Infinity, get length() { return values.size; },
    key(i) { return [...values.keys()][i] ?? null; },
    getItem(k) { return values.get(k) ?? null; },
    setItem(k, v) { v = String(v); const total = [...values].reduce((n, [key, value]) => n + key.length + value.length, 0);
      if (total - (values.has(k) ? k.length + values.get(k).length : 0) + k.length + v.length > this.limit) throw new DOMException('full', 'QuotaExceededError');
      values.set(k, v); },
    removeItem(k) { values.delete(k); },
    size() { return [...values].reduce((n, [k, v]) => n + k.length + v.length, 0); } };
}
function harness(store) {
  const events = [];
  const sys = Object.assign(Object.create(definition), {
    state: { meta: { playtimeS: 1 }, save: {}, mode: 'flight' },
    bus: { emit(name, payload) { events.push({ name, payload }); } },
    _queueSharedStoreMirror() {}, _hasPlayerEntity: () => true,
  });
  return { sys, events };
}
function seed(sys, store, spareSize) {
  assert.equal(sys._writeSlot('a', envelope('a')).ok, true);
  assert.equal(sys._writeSlot('a', envelope('a')).ok, true);
  store.setItem('sf.save.a', '{broken');
  assert.equal(sys._writeSlot('b', envelope('b')).ok, true);
  assert.equal(sys._writeSlot('b', envelope('b')).ok, true);
  assert.equal(sys._writeSlot('c', envelope('c', spareSize)).ok, true);
  assert.equal(sys._writeSlot('c', envelope('c')).ok, true);
}

test('quota failure restores expendable copies and leaves a damaged slot recoverable', async () => {
  const previous = globalThis.localStorage, log = console.error; const store = storage(); globalThis.localStorage = store; console.error = () => {};
  try {
    const { sys, events } = harness(store); seed(sys, store, 500);
    const before = new Map(store.values); store.limit = store.size();
    sys.serialize = slot => envelope(slot, 12000);
    assert.equal(sys.save('b'), false);
    assert.equal(events.find(e => e.name === 'save:error')?.payload.reason, 'quota');
    assert.equal(saveErrorText(events.find(e => e.name === 'save:error').payload), 'Save storage is full; export a backup');
    assert.equal(shouldToastSaveError(events.find(e => e.name === 'save:error').payload), true);
    for (const [key, value] of before) if (key.startsWith('sf.save.') || key.startsWith('sf.recovery.')) assert.equal(store.getItem(key), value, key);
    sys._restore = () => {}; sys._hasPlayerEntity = () => false;
    assert.equal(await sys.load('a'), true);
  } finally { console.error = log; if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous; }
});

test('quota retry can spend a healthy slot backup while preserving the only valid recovery', () => {
  const previous = globalThis.localStorage; const store = storage(); globalThis.localStorage = store;
  try {
    const { sys } = harness(store); seed(sys, store, 12000);
    const recovery = store.getItem('sf.recovery.a'); store.limit = store.size();
    const result = sys._writeSlot('b', envelope('b', 5000));
    assert.equal(result.ok, true);
    assert.equal(store.getItem('sf.recovery.a'), recovery);
    assert.equal(store.getItem('sf.recovery.c'), null);
  } finally { if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous; }
});

test('autosave reports a full store and preserves its older last good generation', async () => {
  const previous = globalThis.localStorage, log = console.error; const store = storage(); globalThis.localStorage = store; console.error = () => {};
  try {
    const { sys, events } = harness(store);
    assert.equal(sys._writeSlot('auto', envelope('auto')).ok, true);
    assert.equal(sys._writeSlot('auto', envelope('auto', 10)).ok, true);
    assert.equal(sys._writeSlot('auto', envelope('auto', 20)).ok, true);
    const older = store.getItem('sf.recovery.index'); assert.ok(older);
    store.setItem('sf.save.auto', '{broken'); store.setItem('sf.recovery.auto', '{broken');
    store.limit = store.size();
    const queue = []; sys._scheduleAutosaveWork = fn => queue.push(fn);
    const job = { generation: 1, runEpoch: 0, restoreSequence: 0, reason: 'autosave', requestedAt: 0 };
    Object.assign(sys, { _autosaveInFlight: true, _autosaveGeneration: 1, _runEpoch: 0, _restoreSequence: 0, _activeAutosaveJob: job });
    const next = envelope('auto', 12000);
    sys._beginAutosaveTransaction(job, { envelope: next, json: JSON.stringify(next), blockingSlices: [] });
    while (queue.length) await queue.shift()();
    assert.equal(store.getItem('sf.recovery.index'), older);
    const failure = events.find(e => e.name === 'save:error');
    assert.equal(failure?.payload.reason, 'quota');
    assert.equal(saveErrorText(failure.payload), 'Save storage is full; export a backup');
  } finally { console.error = log; if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous; }
});

test('a failed retry restores every byte at an exact quota boundary', () => {
  const previous = globalThis.localStorage, log = console.error; const store = storage(); globalThis.localStorage = store; console.error = () => {};
  try {
    const { sys } = harness(store); seed(sys, store, 500);
    for (let i = 0; i < 7; i++) assert.equal(sys._writeSlot('b', envelope('b')).ok, true);
    const before = new Map(store.values); store.limit = store.size();
    assert.equal(sys._writeSlot('b', envelope('b', 12000)).reason, 'quota');
    assert.deepEqual(store.values, before);
  } finally { console.error = log; if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous; }
});

test('read-back failure restores evictions without mirroring tombstones', () => {
  const previous = globalThis.localStorage; const store = storage(); globalThis.localStorage = store;
  try {
    const { sys } = harness(store); seed(sys, store, 12000);
    const backup = store.getItem('sf.recovery.c'); const patches = [];
    sys._queueSharedStoreMirror = patch => patches.push(patch);
    store.limit = store.size();
    const set = store.setItem;
    store.setItem = function (key, value) {
      if (key === 'sf.save.b' && !this.getItem('sf.recovery.c')) value = String(value).slice(0, 100);
      return set.call(this, key, value);
    };
    const result = sys._writeSlot('b', envelope('b', 5000));
    assert.equal(result.ok, false);
    assert.equal(store.getItem('sf.recovery.c'), backup);
    assert.deepEqual(patches, []);
  } finally { if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous; }
});

test('worker host quota rejection reaches the save feedback for every save route', async () => {
  const previous = globalThis.localStorage, log = console.error; console.error = () => {};
  try {
    delete globalThis.localStorage;
    const host = storage(); const failures = new Map();
    installLaneStorage(globalThis, { onWrite(op, key, value) {
      if (op === 'check') {
        const snapshot = Object.fromEntries(Object.keys(value).map(k => [k, host.getItem(k)]));
        const quotaKeys = Object.keys(value).filter(k => snapshot[k] !== value[k] && failures.get(k));
        queueMicrotask(() => settleLaneStorageCheck(key, { ok: Object.keys(value).every(k => snapshot[k] === value[k]), quota: !!quotaKeys.length, quotaKeys, snapshot }));
      } else if (op === 'set') {
        if (key.startsWith('sf.save.') && key !== 'sf.save.index') failures.set(key, true);
        else host.setItem(key, value);
      } else if (op === 'remove') host.removeItem(key);
    } });
    for (const [slot, reason] of [['b', 'manual'], ['quick', 'quick'], ['auto', 'autosave']]) {
      stageLaneStorage({}); failures.clear();
      const { sys } = harness(globalThis.localStorage); const bus = createBus(); const toasts = [];
      wireSaveFeedback(bus); bus.on('toast', toast => toasts.push(toast));
      sys.bus = bus; sys.serialize = () => envelope(slot); sys._queueSharedStoreMirror = async () => false;
      assert.equal(sys.save(slot, { reason, autosave: slot === 'auto' }), true);
      assert.equal(await sys._lastSaveDurability, false);
      assert.equal(toasts.at(-1)?.text, 'Save storage is full; export a backup');
    }
  } finally { console.error = log; if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous; }
});
