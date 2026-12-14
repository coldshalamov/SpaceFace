// Save blob store: the worker-side IndexedDB home for save envelopes, plus the
// per-key generation stamp that arbitrates between the IndexedDB copy and the
// legacy localStorage bytes while both exist.
//
// Layering (fh2-perf-save-write-off-main-store):
// - Only the save worker accesses IndexedDB at runtime. Both realms share the
//   key classification, generation stamps, receipt rules and buffer codecs here.
// - Every synchronous blob writer routes through stampSaveBlobWrite: it bumps
//   the key's persisted generation BEFORE the bytes land, so a stored copy can
//   never outrank bytes written after it. A store receipt records the stamp it
//   was written under; reads accept the IndexedDB copy only when its stamp is
//   not older than the legacy bytes' stamp (receiptIsCurrent).
// - The stamp map lives under SAVE_STORE_GEN_KEY, deliberately outside the
//   save/recovery/settings prefixes: slot scans never mistake it for a slot,
//   the shared-store mirror never ships it (it is per-device arbitration, not
//   save data), and the tracked-generation patch ignores it (no bump loops).
import STORAGE_KEYS from './storageKeys.json' with { type: 'json' };
import { isSaveSlotId } from './saveSlotIdentity.js';

export const SAVE_STORE_GEN_KEY = 'sf.storegen.v1';
export const SAVE_BLOB_DB_NAME = 'spaceface-save-blobs';
export const SAVE_BLOB_DB_VERSION = 1;
const BLOB_STORE = 'blobs';
const RECEIPT_STORE = 'receipts';
// Mirrors SAVE_WRITE_MAX_BYTES in saveWorker.js (one import ceiling, both stores).
export const SAVE_BLOB_MAX_BYTES = 12 * 1024 * 1024;

const SAVE_PREFIX = STORAGE_KEYS.savePrefix;
const RECOVERY_PREFIX = STORAGE_KEYS.recoveryPrefix;
const TOMBSTONE_INFIX = STORAGE_KEYS.tombstoneInfix;

// Which blob-store family a storage key belongs to, or null when the key is not
// a save envelope at all (index, settings, side bags, tombstones, the stamp map).
export function classifySaveBlobKey(key) {
  if (typeof key !== 'string' || !key) return null;
  if (key === STORAGE_KEYS.olderAutosaveKey) return 'older';
  if (key.startsWith(RECOVERY_PREFIX)) {
    const slot = key.slice(RECOVERY_PREFIX.length);
    if (!slot || slot.startsWith(TOMBSTONE_INFIX) || !isSaveSlotId(slot)) return null;
    return 'recovery';
  }
  if (key.startsWith(SAVE_PREFIX)) {
    const slot = key.slice(SAVE_PREFIX.length);
    if (!slot || slot.startsWith(TOMBSTONE_INFIX) || !isSaveSlotId(slot)) return null;
    return 'primary';
  }
  return null;
}

export function parseSaveStoreGenMap(raw) {
  try {
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function readSaveStoreGenMap(storage) {
  let raw = null;
  try { raw = storage && typeof storage.getItem === 'function' ? storage.getItem(SAVE_STORE_GEN_KEY) : null; }
  catch { /* an unreadable stamp map reads as generation zero everywhere */ }
  return { raw: typeof raw === 'string' ? raw : null, map: parseSaveStoreGenMap(raw) };
}

export function legacyGenForKey(map, key) {
  const value = map && typeof map === 'object' ? map[key] : null;
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

// Every synchronous blob write bumps the key's persisted generation first
// and returns it for the store receipt; deletes attempt the bump after removal. The
// read-modify-write goes to storage on every call so generations stay monotonic
// across realms/tabs that share the stamp key — never from a cached copy. A
// failed persist (full quota) throws with the storage error's own name, exactly
// like the blob write that follows it would have.
export function stampSaveBlobWrite(storage, key) {
  const { map } = readSaveStoreGenMap(storage);
  const gen = legacyGenForKey(map, key) + 1;
  map[key] = gen;
  const raw = JSON.stringify(map);
  storage.setItem(SAVE_STORE_GEN_KEY, raw);
  return { gen, raw };
}

// Free the legacy bytes before attempting a tombstone: a full store may not
// have room to add this key to the generation map until after deletion.
export function removeSaveBlobKey(storage, key) {
  storage.removeItem(key);
  try { return stampSaveBlobWrite(storage, key); }
  catch { return null; }
}

// Reads accept the IndexedDB copy only when its receipt stamp is not older than
// the legacy bytes' stamp. Equal stamps are the same generation (copy-forward
// writes the receipt under the legacy stamp itself).
export function receiptIsCurrent(receipt, legacyGen) {
  return !!receipt && Number.isSafeInteger(receipt.gen)
    && receipt.gen >= (Number.isSafeInteger(legacyGen) && legacyGen > 0 ? legacyGen : 0);
}

// FNV-1a over raw bytes — the store's integrity checksum, computed on the exact
// buffer IndexedDB holds so verify-after-write needs no decode.
export function fnv1aBytes(bytes) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function gzipAvailable() {
  return typeof CompressionStream === 'function' && typeof Blob === 'function';
}

// Raw envelope text -> the transferable buffer the store holds: gzipped when the
// platform compresses, plain UTF-8 otherwise (the receipt records which).
export async function textToStoredBuffer(text) {
  if (gzipAvailable()) {
    try {
      const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
      const buffer = await new Response(stream).arrayBuffer();
      if (buffer.byteLength > 0) return { buffer, gz: true };
    } catch { /* fall through to the plain buffer */ }
  }
  return { buffer: new TextEncoder().encode(text).buffer, gz: false };
}

export async function storedBufferToText(buffer, gz) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (!gz) return new TextDecoder().decode(bytes);
  if (typeof DecompressionStream !== 'function' || typeof Blob !== 'function') {
    const error = new Error('gz_unsupported');
    error.reason = 'gz_unsupported';
    throw error;
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const parts = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > SAVE_BLOB_MAX_BYTES) {
        try { await reader.cancel(); } catch { /* the size failure remains authoritative */ }
        const error = new Error('Decoded save exceeds the import byte ceiling');
        error.reason = 'import_too_large';
        throw error;
      }
      parts.push(decoder.decode(value, { stream: true }));
    }
    parts.push(decoder.decode());
    return parts.join('');
  } finally {
    reader.releaseLock();
  }
}

export const SAVE_POINTER_PREFIX = 'sf.savepointer.v1.';

export function parsePointer(raw) {
  try {
    const p = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!p || !isSaveSlotId(p.slot) || !Number.isSafeInteger(p.generation) || p.generation < 1
      || typeof p.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(p.sha256)
      || !Number.isSafeInteger(p.bytes) || p.bytes < 0 || p.bytes > SAVE_BLOB_MAX_BYTES) return null;
    return { generation: p.generation, sha256: p.sha256, bytes: p.bytes, slot: p.slot };
  } catch { return null; }
}

export function makePointer(receipt) {
  return receipt && receipt.ok ? parsePointer(receipt) : null;
}

// Keep only small verified receipts in the browser store. The existing v1
// pointer is still the primary. Optional history names the two committed bodies
// so a discarded rotation never becomes a recovery candidate after a restart.
export function autosavePointers(record) {
  const primary = parsePointer(record);
  if (primary?.slot !== 'auto') return [];
  const stored = typeof record === 'string' ? JSON.parse(record) : record;
  const rows = [primary];
  for (const value of [stored.recovery, stored.older]) {
    const entry = parsePointer(value);
    if (entry?.slot === 'auto' && entry.generation < rows.at(-1).generation) rows.push(entry);
  }
  return rows;
}

// The host owns the compare and publish in one synchronous turn. The worker
// already read back and verified the body in a completed IDB transaction.
export function publishAutosavePointer(storage, { record, previous, legacy }) {
  const key = SAVE_POINTER_PREFIX + 'auto';
  const pointer = parsePointer(record);
  if (!storage || typeof record !== 'string' || pointer?.slot !== 'auto') {
    return { ok: false, reason: 'invalid_pointer' };
  }
  try {
    if (storage.getItem(key) !== previous
        || (previous == null && storage.getItem(SAVE_PREFIX + 'auto') !== legacy)) {
      return { ok: false, reason: 'superseded' };
    }
    storage.setItem(key, record);
    if (storage.getItem(key) !== record) {
      if (previous == null) storage.removeItem(key);
      else storage.setItem(key, previous);
      return { ok: false, reason: 'write_verify_failed' };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err?.name === 'QuotaExceededError' ? 'quota' : 'write_failed' };
  }
}

// All writes and the read-back occur in one transaction. Hash before opening it.
export function createGenerationOperations(openDb, validSlot, maxBytes) {
  const key = (slot, suffix) => 'sf.generation.v1.' + slot + '.' + suffix;
  const digest = async (buffer) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)))
    .map((b) => b.toString(16).padStart(2, '0')).join('');
  const req = (request) => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('indexeddb_request_failed'));
  });
  function equalBytes(first, second) {
    if (!first || first.byteLength !== second.byteLength) return false;
    const a = new Uint8Array(first), b = new Uint8Array(second);
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  async function rotateGeneration(slot, bytes, prevGeneration) {
    if (!validSlot(slot) || !(bytes instanceof ArrayBuffer) || bytes.byteLength > maxBytes
      || (prevGeneration != null && (!Number.isSafeInteger(prevGeneration) || prevGeneration < 0))) {
      return { ok: false, reason: 'bad_rotate' };
    }
    try {
      const expectedHash = await digest(bytes);
      const db = await openDb();
      return await new Promise((resolve) => {
        const tx = db.transaction(['blobs'], 'readwrite');
        const store = tx.objectStore('blobs');
        let result = { ok: false, reason: 'transaction_aborted' };
        tx.oncomplete = () => resolve(result);
        tx.onabort = tx.onerror = () => resolve({ ok: false, reason: (tx.error && tx.error.message) || 'transaction_aborted' });
        const abort = (reason) => { result = { ok: false, reason }; try { tx.abort(); } catch {} };
        (async () => {
          try {
            const primary = await req(store.get(key(slot, 'primary')));
            // The caller's pointer can lag a completed or discarded rotation.
            // The transaction's stored generations, not that hint, own the sequence.
            if ((prevGeneration == null || prevGeneration === (primary ? primary.generation : 0))
              && primary && primary.sha256 === expectedHash && equalBytes(primary.buffer, bytes)) {
              result = { ok: true, unchanged: true, slot, generation: primary.generation,
                sha256: primary.sha256, bytes: primary.buffer.byteLength }; return;
            }
            const recovery = await req(store.get(key(slot, 'recovery')));
            const older = await req(store.get(key(slot, 'older')));
            const generation = Math.max(primary?.generation || 0, recovery?.generation || 0, older?.generation || 0) + 1;
            if (!Number.isSafeInteger(generation)) { abort('generation_overflow'); return; }
            // A crash or rejected pointer can leave a newer, uncommitted
            // primary. Pin the caller's committed generation through retries.
            const rows = [primary, recovery, older].filter(Boolean);
            const prior = rows.find(row => row.generation === prevGeneration) || primary;
            // Another tab may have published the newer primary already.
            // Preserve it until the host's compare-and-publish resolves.
            const backup = prior === primary ? recovery : primary;
            if (backup !== older) {
              if (backup) store.put(backup, key(slot, 'older')); else store.delete(key(slot, 'older'));
            }
            if (prior !== recovery) {
              if (prior) store.put(prior, key(slot, 'recovery')); else store.delete(key(slot, 'recovery'));
            }
            store.put({ generation, buffer: bytes, sha256: expectedHash }, key(slot, 'primary'));
            const readback = await req(store.get(key(slot, 'primary')));
            if (!readback || !equalBytes(readback.buffer, bytes)) {
              abort('verify_failed'); return;
            }
            result = { ok: true, slot, generation, sha256: expectedHash, bytes: bytes.byteLength };
          } catch (error) { abort(error.message || 'rotate_failed'); }
        })();
      });
    } catch (error) { return { ok: false, reason: error.message || 'rotate_failed' }; }
  }
  async function loadGeneration(slot, pointer) {
    if (!validSlot(slot) || !pointer || (pointer.slot != null && pointer.slot !== slot)
      || !Number.isSafeInteger(pointer.generation)
      || pointer.generation < 1 || typeof pointer.sha256 !== 'string') return { ok: false };
    try {
      const db = await openDb();
      const store = db.transaction(['blobs'], 'readonly').objectStore('blobs');
      let entry;
      for (const name of ['primary', 'recovery', 'older']) {
        entry = await req(store.get(key(slot, name)));
        if (entry?.generation === pointer.generation) break;
        entry = null;
      }
      if (!entry || await digest(entry.buffer) !== pointer.sha256) return { ok: false };
      return { ok: true, slot, generation: entry.generation, buffer: entry.buffer };
    } catch { return { ok: false }; }
  }
  async function deleteGenerations(slot, through) {
    if (!validSlot(slot) || !Number.isSafeInteger(through) || through < 1) return { ok: false };
    const db = await openDb();
    const tx = db.transaction(['blobs'], 'readwrite');
    const done = transactionToPromise(tx);
    const store = tx.objectStore('blobs');
    for (const name of ['primary', 'recovery', 'older']) {
      const k = key(slot, name);
      const row = await req(store.get(k));
      if (row && row.generation <= through) store.delete(k);
    }
    await done;
    return { ok: true };
  }
  return { rotateGeneration, loadGeneration, deleteGenerations };
}

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('indexeddb_request_failed'));
  });
}

function transactionToPromise(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('indexeddb_transaction_failed'));
    tx.onabort = () => reject(tx.error || new Error('indexeddb_transaction_aborted'));
  });
}

// The store itself. put() is verify-after-write with the receipt written LAST:
// blob first, read-back checksum second, receipt record only after the bytes in
// IndexedDB provably match what was handed in — a crash anywhere before the
// receipt leaves an orphan blob that reads reject (get requires the receipt).
export function createSaveBlobStore({ indexedDB } = {}) {
  const idb = indexedDB || (typeof globalThis !== 'undefined' ? globalThis.indexedDB : undefined);
  let dbPromise = null;
  function openDb() {
    if (!idb) return Promise.reject(new Error('idb_unavailable'));
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const request = idb.open(SAVE_BLOB_DB_NAME, SAVE_BLOB_DB_VERSION);
        request.onupgradeneeded = (event) => {
          const db = event.target.result;
          if (!db.objectStoreNames.contains(BLOB_STORE)) db.createObjectStore(BLOB_STORE);
          if (!db.objectStoreNames.contains(RECEIPT_STORE)) db.createObjectStore(RECEIPT_STORE);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('idb_open_failed'));
      });
    }
    return dbPromise;
  }

  async function putBlob({ key, gen, buffer, gz } = {}) {
    if (classifySaveBlobKey(key) === null || !Number.isSafeInteger(gen) || gen < 0
      || !buffer || typeof buffer.byteLength !== 'number') {
      return { ok: false, reason: 'bad_store_put' };
    }
    const bytes = new Uint8Array(buffer);
    if (bytes.byteLength > SAVE_BLOB_MAX_BYTES) return { ok: false, reason: 'import_too_large' };
    const checksum = fnv1aBytes(bytes);
    const db = await openDb();
    {
      const tx = db.transaction([BLOB_STORE], 'readwrite');
      tx.objectStore(BLOB_STORE).put({ key, buffer: bytes.buffer, gz: !!gz }, key);
      await transactionToPromise(tx);
    }
    // Verify-after-write: read the stored bytes back and checksum them before
    // any receipt exists for this generation.
    const stored = await new Promise((resolve, reject) => {
      const tx = db.transaction([BLOB_STORE], 'readonly');
      requestToPromise(tx.objectStore(BLOB_STORE).get(key)).then(resolve, reject);
    });
    if (!stored || fnv1aBytes(new Uint8Array(stored.buffer)) !== checksum) {
      const tx = db.transaction([BLOB_STORE], 'readwrite');
      tx.objectStore(BLOB_STORE).delete(key);
      await transactionToPromise(tx).catch(() => {});
      return { ok: false, reason: 'verify_failed' };
    }
    const receipt = {
      key, gen, bytes: bytes.byteLength, checksum, gz: !!gz, verified: true,
    };
    {
      const tx = db.transaction([RECEIPT_STORE], 'readwrite');
      tx.objectStore(RECEIPT_STORE).put(receipt, key);
      await transactionToPromise(tx);
    }
    return { ok: true, key, gen, receipt };
  }

  async function getBlob(key) {
    if (classifySaveBlobKey(key) === null) return { ok: false, reason: 'bad_store_key' };
    const db = await openDb();
    const tx = db.transaction([BLOB_STORE, RECEIPT_STORE], 'readonly');
    const blobPromise = requestToPromise(tx.objectStore(BLOB_STORE).get(key));
    const receiptPromise = requestToPromise(tx.objectStore(RECEIPT_STORE).get(key));
    const [blob, receipt] = await Promise.all([blobPromise, receiptPromise]);
    if (!blob || !receipt) return { ok: false, reason: 'missing', key };
    const bytes = new Uint8Array(blob.buffer);
    if (fnv1aBytes(bytes) !== receipt.checksum) return { ok: false, reason: 'verify_failed', key };
    return {
      ok: true, key, buffer: blob.buffer, gz: !!blob.gz, receipt,
    };
  }

  async function deleteBlobs(keys, allAdventure = false) {
    if (!Array.isArray(keys) || keys.some(key => !classifySaveBlobKey(key))) return { ok: false, reason: 'bad_store_key' };
    const db = await openDb();
    const tx = db.transaction([BLOB_STORE, RECEIPT_STORE], 'readwrite');
    const done = transactionToPromise(tx);
    const receipts = tx.objectStore(RECEIPT_STORE);
    const blobs = tx.objectStore(BLOB_STORE);
    const doomed = new Set(keys);
    if (allAdventure) {
      for (const row of await requestToPromise(receipts.getAll())) {
        if (classifySaveBlobKey(row?.key)) doomed.add(row.key);
      }
    }
    for (const key of doomed) {
      blobs.delete(key);
      receipts.delete(key);
    }
    await done;
    return { ok: true, deleted: true };
  }

  async function deleteBlob(key) {
    return { ...await deleteBlobs([key]), key };
  }

  async function listReceipts() {
    const db = await openDb();
    const tx = db.transaction([RECEIPT_STORE], 'readonly');
    const receipts = await requestToPromise(tx.objectStore(RECEIPT_STORE).getAll());
    return {
      ok: true,
      receipts: (Array.isArray(receipts) ? receipts : [])
        .filter((receipt) => receipt && classifySaveBlobKey(receipt.key) !== null
          && Number.isSafeInteger(receipt.gen)),
    };
  }

  return {
    put: putBlob,
    get: getBlob,
    delete: deleteBlob,
    deleteBlobs,
    list: listReceipts,
    ...createGenerationOperations(openDb, isSaveSlotId, SAVE_BLOB_MAX_BYTES),
  };
}
