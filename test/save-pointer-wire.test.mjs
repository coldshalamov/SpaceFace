import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { applyLaneSaveStorageOps } from '../src/core/simLaneMain.js';
import { installLaneStorage, settleLaneStorageCheck, stageLaneStorage } from '../src/sim/runtime/simRealm.js';

// The real worker storage shim produces the check operation the main relay receives.
test('the save relay settles checks against a committed pointer or legacy body', async (t) => {
  const previous = globalThis.localStorage;
  t.after(() => { if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous; });
  const entries = new Map();
  globalThis.localStorage = { getItem: (key) => entries.get(key) ?? null };
  let operation;
  const worker = {};
  installLaneStorage(worker, { onWrite: (op, key, value) => { operation = { op, key, value }; } });
  const body = '{"save":"new ☄"}';
  const digest = createHash('sha256').update(body).digest('hex');
  const pointer = { slot: 'auto', generation: 2, sha256: digest, bytes: Buffer.byteLength(body) };
  entries.set('sf.save.auto', 'old body');
  entries.set('sf.savepointer.v1.auto', JSON.stringify(pointer));
  async function check(expected) {
    const pending = worker.localStorage.checkSaveCommit({ 'sf.save.auto': expected });
    applyLaneSaveStorageOps([operation], null, null, settleLaneStorageCheck);
    return pending;
  }
  assert.equal((await check(body)).ok, true);
  entries.set('sf.savepointer.v1.auto', JSON.stringify({ ...pointer, bytes: pointer.bytes + 1 }));
  assert.equal((await check(body)).ok, false, 'wrong byte count is not durable');
  entries.set('sf.save.auto', body);
  entries.set('sf.savepointer.v1.auto', JSON.stringify({ ...pointer, generation: 0 }));
  assert.equal((await check(body)).ok, false, 'invalid generation is not durable even when legacy matches');
  entries.set('sf.savepointer.v1.auto', JSON.stringify(pointer));
  entries.set('sf.save.auto', 'different body');
  assert.equal((await check('different body')).ok, false, 'pointer mode rejects a mismatched body even if legacy matches');
  entries.delete('sf.savepointer.v1.auto');
  assert.equal((await check('different body')).ok, true, 'legacy mode compares stored bytes');
});

test('sim storage publishes a durable pointer only after the host compare and read-back', async t => {
  const previous = globalThis.localStorage;
  const rows = new Map();
  const key = 'sf.savepointer.v1.auto';
  const worker = {};
  let op;
  stageLaneStorage({});
  installLaneStorage(worker, { onWrite: (name, token, payload) => { op = { op: name, key: token, value: payload }; } });
  globalThis.localStorage = {
    getItem: k => rows.get(k) ?? null, setItem: (k, v) => rows.set(k, v), removeItem: k => rows.delete(k),
  };
  t.after(() => {
    stageLaneStorage({});
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
  });
  const record = JSON.stringify({ generation: 1, slot: 'auto', bytes: 8388608, sha256: 'a'.repeat(64) });
  const pending = worker.localStorage.publishAutosavePointer({ record, previous: null, legacy: null });
  assert.equal(worker.localStorage.getItem(key), null);
  assert.ok(JSON.stringify(op).length < 512);
  applyLaneSaveStorageOps([op], null, null, settleLaneStorageCheck);
  assert.equal((await pending).ok, true);
  assert.equal(worker.localStorage.getItem(key), record);
  const stale = worker.localStorage.publishAutosavePointer({ record, previous: record });
  rows.delete(key);
  applyLaneSaveStorageOps([op], null, null, settleLaneStorageCheck);
  assert.equal((await stale).reason, 'superseded');
  assert.equal(rows.has(key), false);
  rows.set(key, record);
  globalThis.localStorage.setItem = () => { throw Object.assign(Error('full'), { name: 'QuotaExceededError' }); };
  const synchronous = [{ op: 'set', key: 'sf.save.auto', value: 'emergency fallback' }];
  applyLaneSaveStorageOps(synchronous);
  assert.equal(rows.get(key), record, 'a rejected legacy transfer preserves the prior pointer');
  globalThis.localStorage.setItem = (k, value) => rows.set(k, value);
  applyLaneSaveStorageOps(synchronous);
  assert.equal(rows.has(key), false, 'a verified synchronous replacement supersedes the old pointer');
  assert.equal(rows.get('sf.save.auto'), 'emergency fallback');
});
