import test from 'node:test';
import assert from 'node:assert/strict';
import { save } from '../src/save/saveSystem.js';
import { seedEnvelope } from '../scripts/fb-fuzz-save-envelope.mjs';
import { fnv1a } from '../src/save/checksum.js';

function storage(old, faultAt = Infinity, mode = 'throw') {
  const values = new Map([['sf.save.auto', old]]), snapshots = []; let n = 0, tripped = false;
  const fault = (op, key, value) => {
    n++;
    if (n !== faultAt) return false;
    tripped = true;
    if (mode === 'torn' && op === 'set') { values.set(key, String(value).slice(0, 50)); return true; }
    throw new DOMException('injected storage fault', 'QuotaExceededError');
  };
  return { values, snapshots, get count() { return n; }, get tripped() { return tripped; },
    get length() { return values.size; }, key: i => [...values.keys()][i] ?? null,
    getItem(k) { fault('get', k); return values.get(k) ?? null; },
    setItem(k, v) { if (!fault('set', k, v)) values.set(k, String(v)); snapshots.push(new Map(values)); },
    removeItem(k) { if (!fault('remove', k)) values.delete(k); snapshots.push(new Map(values)); } };
}
function owner(store, old) {
  const queue = [];
  const sys = { ...save, state: { meta: { playtimeS: 1 }, save: {}, mode: 'flight' }, bus: { emit() {} },
    _queueSharedStoreMirror() {}, _scheduleAutosaveWork: fn => queue.push(fn),
    _publishSaveResult: (slot, envelope, result) => result.ok,
    _autosaveHistoryCandidate: () => null,
    _cachedPreparedEnvelope: raw => raw === old ? { ok: true, env: JSON.parse(old), version: JSON.parse(old).version } : null,
    _rememberPreparedEnvelope() {} };
  return { sys, queue };
}
async function perform(kind, store, old, next) {
  const { sys, queue } = owner(store, old);
  if (kind === 'manual') return sys._writeSlot('auto', next);
  const job = { generation: 1, runEpoch: 0, restoreSequence: 0, reason: 'autosave', requestedAt: 0 };
  Object.assign(sys, { _autosaveInFlight: true, _autosaveGeneration: 1, _runEpoch: 0, _restoreSequence: 0, _activeAutosaveJob: job });
  sys._beginAutosaveTransaction(job, { envelope: next, json: JSON.stringify(next), blockingSlices: [] });
  while (queue.length) await queue.shift()();
}

test('storage faults and torn writes preserve a loadable primary or recovery in both write lanes', async () => {
  const oldEnv = seedEnvelope(); oldEnv.slot = 'auto';
  const old = JSON.stringify(oldEnv), next = structuredClone(oldEnv);
  next.data.player.credits++; next.checksum = fnv1a(JSON.stringify(next.data));
  const previous = globalThis.localStorage, log = console.error; console.error = () => {};
  try {
    for (const kind of ['manual', 'autosave']) {
      let baseline = storage(old); globalThis.localStorage = baseline; await perform(kind, baseline, old, next);
      const count = baseline.count;
      // A process can disappear immediately after any durable operation, before rollback.
      for (const snapshot of baseline.snapshots) {
        const cut = storage(old); cut.values.clear();
        for (const [key, value] of snapshot) cut.values.set(key, value);
        globalThis.localStorage = cut;
        const { sys } = owner(cut, old); let restored;
        sys._hasPlayerEntity = () => false; sys._restore = data => { restored = data; };
        assert.equal(await sys.load('auto'), true, `${kind} power cut`);
        assert.ok(restored);
      }
      for (const mode of ['throw', 'torn']) for (let i = 1; i <= count; i++) {
        const store = storage(old, i, mode); globalThis.localStorage = store;
        await perform(kind, store, old, next);
        const { sys } = owner(store, old); let restored;
        sys._hasPlayerEntity = () => false; sys._restore = data => { restored = data; };
        assert.equal(await sys.load('auto'), true, `${kind} ${mode} operation ${i}`);
        assert.ok(restored, `${kind} ${mode} operation ${i} restores a complete envelope`);
      }
    }
  } finally { console.error = log; if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous; }
});

