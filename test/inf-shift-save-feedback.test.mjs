// SHIFT-53: a failed write promises "previous save kept" only when a previous
// generation survives for the slot. Goes through the live producer: a forced
// read-back failure -> save:error receipt -> saveErrorText.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { save as definition } from '../src/save/saveSystem.js';
import { fnv1a } from '../src/save/checksum.js';
import { saveErrorText } from '../src/ui/saveFeedback.js';
const old = JSON.parse(readFileSync(new URL('./fixtures/fb-save-v01.json', import.meta.url)));
function envelope(slot, size = 0) {
  const env = structuredClone(old);
  env.slot = slot;
  if (size) env.data.padding = 'x'.repeat(size);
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
function harness() {
  const events = [];
  const sys = Object.assign(Object.create(definition), {
    state: { meta: { playtimeS: 1 }, save: {}, mode: 'flight' },
    bus: { emit(name, payload) { events.push({ name, payload }); } },
    _queueSharedStoreMirror() {}, _hasPlayerEntity: () => true,
  });
  return { sys, events };
}
// Truncate exactly the next primary write for slot 'b' so the read-back verify
// fails the way a torn storage write does; later writes (the rollback restore
// of the previous bytes) go through intact.
function truncateNextPrimaryWrite(store) {
  const set = store.setItem;
  let sliced = false;
  store.setItem = function (key, value) {
    if (key === 'sf.save.b' && !sliced) { sliced = true; value = String(value).slice(0, 100); }
    return set.call(this, key, value);
  };
}
function forcedVerifyFailure(store, sys, events) {
  truncateNextPrimaryWrite(store);
  sys.serialize = slot => envelope(slot, 5000);
  assert.equal(sys.save('b'), false);
  const failure = events.find(e => e.name === 'save:error');
  assert.ok(failure, 'a save:error receipt was emitted');
  assert.match(String(failure.payload.reason), /^write_verify_/);
  return failure.payload;
}

test('SHIFT-53: verify failure with a previous generation keeps the previous-save wording', () => {
  const previous = globalThis.localStorage; const store = storage(); globalThis.localStorage = store;
  try {
    const { sys, events } = harness();
    assert.equal(sys._writeSlot('b', envelope('b')).ok, true);
    assert.equal(sys._writeSlot('b', envelope('b')).ok, true);
    assert.ok(store.getItem('sf.save.b'), 'previous primary exists');
    const payload = forcedVerifyFailure(store, sys, events);
    assert.equal(payload.hadPrevious, true);
    assert.match(saveErrorText(payload), /previous save kept/);
  } finally { if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous; }
});

test('SHIFT-53: first-save verify failure warns without promising a kept backup', () => {
  const previous = globalThis.localStorage; const store = storage(); globalThis.localStorage = store;
  try {
    const { sys, events } = harness();
    assert.equal(store.getItem('sf.save.b'), null);
    assert.equal(store.getItem('sf.recovery.b'), null);
    const payload = forcedVerifyFailure(store, sys, events);
    assert.equal(payload.hadPrevious, false);
    const text = saveErrorText(payload);
    assert.match(text, /Could not verify the Slot b write/);
    assert.doesNotMatch(text, /previous save kept/);
    assert.equal(store.getItem('sf.save.b'), null, 'no generation was left behind by the failed first write');
    assert.equal(store.getItem('sf.recovery.b'), null);
  } finally { if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous; }
});

test('SHIFT-53: the shared gate covers the other previous-save wordings', () => {
  const base = { slot: '2', reason: 'save_failed', trigger: 'manual' };
  assert.match(saveErrorText({ ...base, hadPrevious: true }), /Could not finish saving Slot 2 — previous save kept/);
  assert.equal(saveErrorText({ ...base, hadPrevious: false }), 'Could not finish saving Slot 2');
  // A receipt with no stamp at all (every producer that bypasses the save
  // owner) never promises a kept backup either.
  assert.equal(saveErrorText(base), 'Could not finish saving Slot 2');
});
