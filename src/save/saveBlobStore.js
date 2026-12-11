// Save blob store: the worker-side IndexedDB home for save envelopes, plus the
// per-key generation stamp that arbitrates between the IndexedDB copy and the
// legacy localStorage bytes while both exist.
//
// Layering (fh2-perf-save-write-off-main-store):
// - This module is the host-side twin of the store that lives in the embedded
//   save worker (SAVE_WORKER_SOURCE in saveWorker.js). The worker is the only
//   realm that touches IndexedDB at runtime; this twin carries the pure logic
//   (key classification, generation stamps, receipt rules, buffer codecs) and
//   the store factory for harnesses that run the worker protocol inline.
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

// THE generation stamp: every synchronous blob write (and delete) bumps the
// key's persisted generation first and returns it for the store receipt. The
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

// A delete that cannot reach the save system (bare-storage fallbacks) still owes
// the stamp bump: bump first, then remove, so a stale IndexedDB copy can never
// outrank the tombstone generation and resurrect the slot.
export function removeSaveBlobKey(storage, key) {
  const stamped = stampSaveBlobWrite(storage, key);
  storage.removeItem(key);
  return stamped;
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

  async function deleteBlob(key) {
    if (classifySaveBlobKey(key) === null) return { ok: false, reason: 'bad_store_key' };
    const db = await openDb();
    const tx = db.transaction([BLOB_STORE, RECEIPT_STORE], 'readwrite');
    tx.objectStore(BLOB_STORE).delete(key);
    tx.objectStore(RECEIPT_STORE).delete(key);
    await transactionToPromise(tx);
    return { ok: true, key, deleted: true };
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
    list: listReceipts,
  };
}
