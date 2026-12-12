import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { applyLaneSaveStorageOps } from '../src/core/simLaneMain.js';
import { installLaneStorage, settleLaneStorageCheck } from '../src/sim/runtime/simRealm.js';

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
