// Browser/Electron client for the loopback player save store.
// Absent, 404, or failed fetches must never break localStorage-only tests or a store-less server.
import STORAGE_KEYS from './storageKeys.json' with { type: 'json' };

export const SHARED_PLAYER_STORE_PATH = '/__spaceface_player_store';
export const SHARED_PLAYER_STORE_INDEX_KEY = STORAGE_KEYS.indexKey;

// Chromium caps a keepalive request body at 64 KiB of UTF-8 — measured in encoded BYTES, not
// string length — and fails anything larger without sending it. A real save envelope measures
// ~205-224 KB, so the page-outliving guarantee is only requested where the transport can
// actually honor it; larger mirrors go as a normal PUT, which still reaches the store — the
// property the two shells depend on to share saves.
const KEEPALIVE_BODY_BUDGET_BYTES = 60000;

// Every store call gets its own deadline: a store that accepts the connection but never answers
// must not pin isSharedStoreSyncPending() (Continue's "Checking saves…") forever. The boot fetch
// uses the short budget below so the title becomes usable even when the mirror never answers;
// the longer deadline is for the background retry and mirror PUTs.
export const SHARED_STORE_TIMEOUT_MS = 10000;
export const SHARED_STORE_BOOT_FETCH_MS = 1500;

// Mirror PUTs carry a wider deadline than the boot probe: the request can sit queued in
// Chromium's per-origin socket pool behind a scene-build asset storm (six-socket limit), and the
// abort signal keeps running while it waits — a short budget cancels a PUT that never even
// reached the wire and is recorded by probes as a page error. The runtime checks budget 90 s for
// the scene-build transition that produces the storm; a 60 s deadline was still observed firing
// mid-queue on software-GL CI (check-station-tabs, 2026-10-11). A mirror write never pins UI, so
// the only cost of a genuinely hung store here is the serialized write chain backing up —
// bounded either way, and far longer than any real queue drain.
const SHARED_STORE_PUT_TIMEOUT_MS = 150000;

const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SLOT_RE = `[${STORAGE_KEYS.slotChars}]+`;
const KEY_RE = new RegExp(`^(${escapeRe(STORAGE_KEYS.savePrefix)}${SLOT_RE}|${escapeRe(STORAGE_KEYS.recoveryPrefix)}${SLOT_RE}|${escapeRe(STORAGE_KEYS.profileKey)})$`);

// Deletion tombstones. Slot deletes and quota evictions remove keys locally and mirror a null
// patch to the store — but absence is not a durable signal: a stale copy still held by the other
// side (an offline delete, a second shell that never got the null) merges straight back in under
// last-writer-wins, and the deleted slot reappears in Continue. A null patch therefore also writes
// `sf.save.deleted.<slot>` / `sf.recovery.deleted.<slot>` = {slot, deletedAt} — locally first so a
// failed PUT still protects this shell, and into the same PUT so the other shells learn it.
// Tombstones are per-key on purpose: a quota eviction that deletes `sf.recovery.2` must not kill a
// live `sf.save.2` primary, so `sf.save.deleted.*` covers only the primary key and the matching
// `sf.recovery.deleted.*` covers only the recovery copy. A save written after the delete has a
// newer savedAt and wins over the tombstone, so re-using the slot stays clean.
const SAVE_PREFIX = STORAGE_KEYS.savePrefix;
const RECOVERY_PREFIX = STORAGE_KEYS.recoveryPrefix;
const SAVE_TOMBSTONE_PREFIX = SAVE_PREFIX + STORAGE_KEYS.tombstoneInfix;
const RECOVERY_TOMBSTONE_PREFIX = RECOVERY_PREFIX + STORAGE_KEYS.tombstoneInfix;

// A 404/405 identifies a server without a writable player-store route. Scope that fact to
// its origin and relay it with save:store-synced: worker boot probes and main-thread achievement
// mirrors have separate module instances. Network failures and other statuses stay retryable.
let storeCapability = { origin: null, status: 'unknown' };

export function sharedPlayerStoreCapability() {
  let origin = null;
  try {
    const loc = globalThis.location;
    if (loc && (loc.protocol === 'http:' || loc.protocol === 'https:')) {
      origin = loc.origin || `${loc.protocol}//${loc.host || ''}`;
    }
  } catch { /* no page origin */ }
  if (origin !== storeCapability.origin) storeCapability = { origin, status: 'unknown' };
  return { ...storeCapability };
}

export function applySharedPlayerStoreCapability(capability) {
  const current = sharedPlayerStoreCapability();
  if (!current.origin || capability?.origin !== current.origin
    || (capability.status !== 'absent' && capability.status !== 'available')) return false;
  storeCapability = { origin: current.origin, status: capability.status };
  return true;
}

export function resetSharedPlayerStoreMemoForTests() {
  storeCapability = { origin: null, status: 'unknown' };
  _lastAcceptedStoreWrite = null;
  _sharedStoreWriteChain = Promise.resolve();
  _sharedStoreWriteInFlight = false;
}

// ── Accepted-generation ledger (NXI-236) ─────────────────────────────────────────────────────
// Regular pushes settle in request order. The accepted-generation ledger names the newest
// envelope stamp this module has seen the store accept, monotonically.
//
// A keepalive-eligible push (a dying page's page-outliving guarantee) still fires immediately —
// it cannot wait behind an in-flight mirror flush. The live store refuses stale generations;
// the monotonic ledger also protects the label when connected to an older store server.
let _sharedStoreWriteChain = Promise.resolve();
let _sharedStoreWriteInFlight = false;
let _lastAcceptedStoreWrite = null;

export function sharedPlayerStoreLastAcceptedWrite() {
  return _lastAcceptedStoreWrite ? { ..._lastAcceptedStoreWrite } : null;
}

function noteAcceptedStoreWrite(patch) {
  let acceptedAt = 0;
  for (const value of Object.values(patch || {})) {
    if (typeof value !== 'string') continue;
    const time = envelopeTime(value);
    if (time > acceptedAt) acceptedAt = time;
  }
  if (!_lastAcceptedStoreWrite || acceptedAt >= _lastAcceptedStoreWrite.acceptedAt) {
    _lastAcceptedStoreWrite = { ok: true, acceptedAt };
  }
  return _lastAcceptedStoreWrite;
}

export function isSharedPlayerStoreKey(key) {
  return typeof key === 'string' && KEY_RE.test(key);
}

// Throwaway work in this realm (the sim worker's boot rehearsal: a scripted fight in its own host
// before the real game exists) must never touch the player's store. Its storage writes land in the
// lane shim, which the worker clears afterwards, but a store mirror is a network write that
// nothing clears: the rehearsal's checkpoint opening reached the drawer as "Resume round 3" on a
// brand-new profile. While a hold is open the store reads as absent in this realm, so nothing is
// fetched from or mirrored to it. Holds nest; each release is idempotent.
let _storeHolds = 0;
export function holdSharedPlayerStore() {
  _storeHolds += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    _storeHolds = Math.max(0, _storeHolds - 1);
  };
}

export function sharedPlayerStoreAvailable() {
  if (_storeHolds > 0) return false;
  try {
    const loc = globalThis.location;
    return !!(loc && (loc.protocol === 'http:' || loc.protocol === 'https:'));
  } catch {
    return false;
  }
}

export function collectLocalSharedStoreKeys(storage = globalThis.localStorage) {
  const keys = {};
  if (!storage || typeof storage.key !== 'function' || typeof storage.getItem !== 'function') {
    return keys;
  }
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!isSharedPlayerStoreKey(key)) continue;
      keys[key] = storage.getItem(key);
    }
  } catch {
    // localStorage scans are best-effort
  }
  return keys;
}

// Same collect, chunked: on a mature profile the getItem materialization is a multi-MB
// main-thread stretch, so the boot-window collect yields the task queue every `chunkKeys`
// shared keys instead of holding one uninterruptible task.
export async function collectLocalSharedStoreKeysChunked(storage = globalThis.localStorage, options = {}) {
  const keys = {};
  if (!storage || typeof storage.key !== 'function' || typeof storage.getItem !== 'function') {
    return keys;
  }
  const chunkKeys = Number.isFinite(options.chunkKeys) && options.chunkKeys > 0
    ? Math.floor(options.chunkKeys) : 16;
  const yieldQueue = typeof options.yieldQueue === 'function' ? options.yieldQueue : null;
  try {
    let sinceYield = 0;
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!isSharedPlayerStoreKey(key)) continue;
      keys[key] = storage.getItem(key);
      if (yieldQueue && ++sinceYield >= chunkKeys) {
        sinceYield = 0;
        await yieldQueue();
      }
    }
  } catch {
    // localStorage scans are best-effort
  }
  return keys;
}

// Both stamp fields serialize within the envelope head (fmt, version, then savedAt), so a
// bounded scan over the first bytes answers the merge's only question without materializing a
// multi-MB parse per blob. Anything the head doesn't explain falls back to the full parse.
const ENVELOPE_HEAD_SCAN = 4096;
const ENVELOPE_SAVEDAT_RE = /"savedAt"\s*:\s*"([^"]*)"/;
const ENVELOPE_UPDATEDAT_RE = /"updatedAt"\s*:\s*"([^"]*)"/;

export function envelopeTime(raw) {
  if (typeof raw !== 'string' || !raw) return 0;
  const head = raw.length > ENVELOPE_HEAD_SCAN ? raw.slice(0, ENVELOPE_HEAD_SCAN) : raw;
  // Same preference as the parsed path: savedAt beats updatedAt regardless of key order.
  const quick = ENVELOPE_SAVEDAT_RE.exec(head) || ENVELOPE_UPDATEDAT_RE.exec(head);
  if (quick) {
    const time = Date.parse(quick[1]);
    if (Number.isFinite(time)) return time;
  }
  try {
    const parsed = JSON.parse(raw);
    const stamp = parsed && (parsed.savedAt || parsed.updatedAt || parsed.deletedAt);
    const time = Date.parse(stamp);
    return Number.isFinite(time) ? time : 0;
  } catch {
    return 0;
  }
}

// Map a storage key to the slot a tombstone would use: 'sf.save.2' -> '2' under
// SAVE_TOMBSTONE_PREFIX, 'sf.recovery.2' -> '2' under RECOVERY_TOMBSTONE_PREFIX. The slot index,
// side-channel records (achievements, crucible meta), and tombstone keys themselves are not
// envelopes — they have no tombstone coverage and return null.
function deletableKey(key) {
  if (typeof key !== 'string') return null;
  if (key.startsWith(SAVE_TOMBSTONE_PREFIX) || key.startsWith(RECOVERY_TOMBSTONE_PREFIX)) return null;
  if (key === SHARED_PLAYER_STORE_INDEX_KEY) return null;
  if (key.startsWith(SAVE_PREFIX)) return { slot: key.slice(SAVE_PREFIX.length), tombstone: SAVE_TOMBSTONE_PREFIX };
  if (key.startsWith(RECOVERY_PREFIX)) return { slot: key.slice(RECOVERY_PREFIX.length), tombstone: RECOVERY_TOMBSTONE_PREFIX };
  return null;
}

// Newest deletedAt per tombstone key across one or more key sets. A tombstone arriving from either
// side is authoritative for both — the whole point is that a delete on one shell binds the other.
function collectTombstones(...keySets) {
  const out = new Map();
  for (const keys of keySets) {
    for (const [key, value] of Object.entries(keys || {})) {
      const isSave = key.startsWith(SAVE_TOMBSTONE_PREFIX);
      const isRecovery = !isSave && key.startsWith(RECOVERY_TOMBSTONE_PREFIX);
      if (!isSave && !isRecovery) continue;
      if (typeof value !== 'string') continue;
      const tombstoneKey = (isSave ? SAVE_TOMBSTONE_PREFIX : RECOVERY_TOMBSTONE_PREFIX)
        + key.slice(isSave ? SAVE_TOMBSTONE_PREFIX.length : RECOVERY_TOMBSTONE_PREFIX.length);
      const time = envelopeTime(value);
      if (time > 0 && (out.get(tombstoneKey) || 0) < time) out.set(tombstoneKey, time);
    }
  }
  return out;
}

function parseIndex(raw) {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function mergeIndexes(localIndex, remoteIndex) {
  const out = { ...remoteIndex };
  for (const [slot, meta] of Object.entries(localIndex || {})) {
    const remote = out[slot];
    if (!remote) {
      out[slot] = meta;
      continue;
    }
    const localTime = Date.parse(meta && meta.savedAt) || 0;
    const remoteTime = Date.parse(remote && remote.savedAt) || 0;
    if (localTime >= remoteTime) out[slot] = meta;
  }
  return out;
}

export function mergeSharedStoreKeys(localKeys = {}, remoteKeys = {}) {
  const tombstones = collectTombstones(localKeys, remoteKeys);
  const names = new Set([...Object.keys(localKeys || {}), ...Object.keys(remoteKeys || {})]);
  const out = {};
  for (const key of names) {
    if (!isSharedPlayerStoreKey(key)) continue;
    const local = localKeys[key];
    const remote = remoteKeys[key];
    if (local == null && remote == null) continue;
    const deletable = deletableKey(key);
    const winner = local == null ? remote : remote == null ? local
      : (envelopeTime(local) >= envelopeTime(remote) ? local : remote);
    // A tombstone at-or-after the surviving copy's stamp means the delete is newer than the save:
    // the copy is a stale mirror survivor, not a save — drop it instead of resurrecting the slot.
    if (deletable && tombstones.size) {
      const deletedAt = tombstones.get(deletable.tombstone + deletable.slot);
      if (deletedAt != null && deletedAt >= envelopeTime(winner)) continue;
    }
    if (local == null) {
      out[key] = remote;
      continue;
    }
    if (remote == null || local === remote) {
      out[key] = local;
      continue;
    }
    if (key === SHARED_PLAYER_STORE_INDEX_KEY) {
      out[key] = JSON.stringify(mergeIndexes(parseIndex(local), parseIndex(remote)));
      continue;
    }
    out[key] = winner;
  }
  // Scrub tombstoned slots out of the merged index or Continue re-advertises a deleted save
  // (the other side's index can outlive its envelope). Only a primary-side tombstone clears the
  // index row — a quota-evicted recovery copy must not hide a live primary.
  if (tombstones.size && typeof out[SHARED_PLAYER_STORE_INDEX_KEY] === 'string') {
    const index = parseIndex(out[SHARED_PLAYER_STORE_INDEX_KEY]);
    let changed = false;
    for (const slot of Object.keys(index)) {
      const deletedAt = tombstones.get(SAVE_TOMBSTONE_PREFIX + slot);
      if (deletedAt == null) continue;
      if (!(Date.parse(index[slot] && index[slot].savedAt) > deletedAt)) {
        delete index[slot];
        changed = true;
      }
    }
    if (changed) out[SHARED_PLAYER_STORE_INDEX_KEY] = JSON.stringify(index);
  }
  return out;
}

export function applySharedStoreKeys(keys, storage = globalThis.localStorage) {
  if (!storage || typeof storage.setItem !== 'function') return 0;
  let written = 0;
  for (const [key, value] of Object.entries(keys || {})) {
    if (!isSharedPlayerStoreKey(key) || typeof value !== 'string') continue;
    try {
      // A storage write of an identical ~220 KB envelope still pays the synchronous commit;
      // the read+compare is the cheap side of the same string.
      if (typeof storage.getItem === 'function' && storage.getItem(key) === value) continue;
      storage.setItem(key, value);
      written += 1;
    } catch {
      // quota / disabled storage: keep going
    }
  }
  // Prune local bytes a tombstone-covered delete left behind. The merge omits them, so without
  // this pass a stale sf.save.<slot>/sf.recovery.<slot> still sitting in storage would be pushed
  // straight back to the store on the next mirror flush — resurrecting the slot it just lost.
  const tombstones = collectTombstones(keys);
  if (tombstones.size && typeof storage.key === 'function' && typeof storage.removeItem === 'function') {
    for (let i = (storage.length || 0) - 1; i >= 0; i--) {
      let key = null;
      try { key = storage.key(i); } catch { break; }
      const deletable = deletableKey(key);
      if (!deletable || Object.hasOwn(keys, key)) continue;
      const deletedAt = tombstones.get(deletable.tombstone + deletable.slot);
      if (deletedAt == null) continue;
      let stale = null;
      try { stale = storage.getItem(key); } catch { continue; }
      if (deletedAt >= envelopeTime(stale)) {
        try { storage.removeItem(key); } catch { /* best effort */ }
      }
    }
  }
  return written;
}

// Chunked twin for the boot sync: identical write/prune semantics, but the
// getItem-compare + setItem pass and the tombstone sweep yield the task queue
// between batches — the unyielded variant was the last multi-MB atomic leg in
// the boot store reconcile.
const APPLY_SHARED_STORE_BATCH = 8;

export async function applySharedStoreKeysChunked(keys, storage = globalThis.localStorage, { yieldQueue, baseKeys } = {}) {
  if (!storage || typeof storage.setItem !== 'function') return 0;
  const yieldNow = typeof yieldQueue === 'function' ? yieldQueue : null;
  let written = 0;
  let sinceYield = 0;
  const tick = async () => {
    if (yieldNow && ++sinceYield >= APPLY_SHARED_STORE_BATCH) {
      sinceYield = 0;
      await yieldNow();
    }
  };
  for (const [key, value] of Object.entries(keys || {})) {
    if (isSharedPlayerStoreKey(key) && typeof value === 'string') {
      try {
        const current = typeof storage.getItem === 'function' ? storage.getItem(key) : null;
        // The boot merge was captured before these yields. A save, delete, or settings write
        // since that capture owns its key; never roll it back with an older boot snapshot.
        const changed = baseKeys && typeof storage.getItem === 'function'
          && current !== (baseKeys[key] ?? null);
        const deletable = baseKeys && deletableKey(key);
        const deletedAt = deletable && typeof storage.getItem === 'function'
          ? envelopeTime(storage.getItem(deletable.tombstone + deletable.slot)) : 0;
        const deleted = deletedAt > 0 && deletedAt >= envelopeTime(value);
        if (!changed && !deleted && current !== value) {
          storage.setItem(key, value);
          written += 1;
        }
      } catch {
        // quota / disabled storage: keep going
      }
    }
    await tick();
  }
  const tombstones = collectTombstones(keys);
  if (tombstones.size && typeof storage.key === 'function' && typeof storage.removeItem === 'function') {
    for (let i = (storage.length || 0) - 1; i >= 0; i--) {
      let key = null;
      try { key = storage.key(i); } catch { break; }
      const deletable = deletableKey(key);
      if (deletable && !Object.hasOwn(keys, key)) {
        const deletedAt = tombstones.get(deletable.tombstone + deletable.slot);
        if (deletedAt != null) {
          let stale = null;
          let ok = true;
          try { stale = storage.getItem(key); } catch { ok = false; }
          const changed = baseKeys && stale !== (baseKeys[key] ?? null);
          if (ok && !changed && deletedAt >= envelopeTime(stale)) {
            try { storage.removeItem(key); } catch { /* best effort */ }
          }
        }
      }
      await tick();
    }
  }
  return written;
}

export async function fetchSharedPlayerStore({ timeoutMs = SHARED_STORE_TIMEOUT_MS } = {}) {
  if (!sharedPlayerStoreAvailable() || typeof fetch !== 'function') return { keys: null, status: 'absent' };
  const capability = sharedPlayerStoreCapability();
  if (capability.status === 'absent') return { keys: null, status: 'absent' };
  try {
    const response = await fetch(SHARED_PLAYER_STORE_PATH, { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
    if (response.status === 404 || response.status === 405) {
      applySharedPlayerStoreCapability({ origin: capability.origin, status: 'absent' });
      return { keys: null, status: 'absent' };
    }
    if (!response.ok) return { keys: null, status: 'error' };
    const body = await response.json();
    if (!body || typeof body.keys !== 'object' || body.keys == null) return { keys: null, status: 'error' };
    const keys = {};
    for (const [key, value] of Object.entries(body.keys)) {
      if (isSharedPlayerStoreKey(key) && typeof value === 'string') keys[key] = value;
    }
    applySharedPlayerStoreCapability({ origin: capability.origin, status: 'available' });
    return { keys, status: 'ok' };
  } catch (err) {
    const status = err && (err.name === 'TimeoutError' || err.name === 'AbortError') ? 'timeout' : 'error';
    return { keys: null, status };
  }
}

export function pushSharedPlayerStore(keys, { keepalive = false, serialize = false,
  timeoutMs = SHARED_STORE_PUT_TIMEOUT_MS, expectedPrimary = null } = {}) {
  if (!sharedPlayerStoreAvailable() || typeof fetch !== 'function') return Promise.resolve(false);
  const patch = {};
  const deletions = new Map();
  let count = 0;
  for (const [key, value] of Object.entries(keys || {})) {
    if (!isSharedPlayerStoreKey(key)) continue;
    patch[key] = value == null ? null : String(value);
    count += 1;
    if (value == null) {
      const deletable = deletableKey(key);
      if (deletable) deletions.set(deletable.tombstone + deletable.slot, deletable.slot);
    }
  }
  // Record the deletion durably BEFORE the PUT: the tombstone lands in localStorage even if this
  // push never reaches the store, so a stale remote copy loses the next merge instead of
  // resurrecting the slot. The same tombstones ride this PUT so the other shells honor the delete.
  if (deletions.size) {
    const deletedAt = new Date().toISOString();
    for (const [tombstoneKey, slot] of deletions) {
      const value = JSON.stringify({ slot, deletedAt });
      patch[tombstoneKey] = value;
      count += 1;
      try {
        const storage = globalThis.localStorage;
        if (storage && typeof storage.setItem === 'function') storage.setItem(tombstoneKey, value);
      } catch {
        // localStorage disabled/full — the PUT still carries the tombstone for other shells
      }
    }
  }
  if (count === 0) return Promise.resolve(true);
  const capability = sharedPlayerStoreCapability();
  if (capability.status === 'absent') return Promise.resolve(false);
  const body = JSON.stringify(expectedPrimary && Object.keys(expectedPrimary).length
    ? { keys: patch, expectedPrimary } : { keys: patch });
  // The budget is measured in UTF-8 bytes (non-ASCII names encode wider than .length), and the
  // encoder only runs when the guarantee was actually requested.
  let byteLength = 0;
  if (keepalive === true) {
    try { byteLength = new TextEncoder().encode(body).byteLength; } catch { byteLength = body.length; }
  }
  const carriesKeepalive = keepalive === true && byteLength <= KEEPALIVE_BODY_BUDGET_BYTES;
  const putTimeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0
    ? timeoutMs : SHARED_STORE_PUT_TIMEOUT_MS;
  const attempt = async () => {
    // A queued mirror may have been admitted before the worker's boot result reached main.
    const current = sharedPlayerStoreCapability();
    if (current.origin !== capability.origin || current.status === 'absent') return false;
    try {
      const response = await fetch(SHARED_PLAYER_STORE_PATH, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body,
        signal: AbortSignal.timeout(putTimeoutMs),
        keepalive: carriesKeepalive,
      });
      if (response.status === 404 || response.status === 405) {
        applySharedPlayerStoreCapability({ origin: capability.origin, status: 'absent' });
      }
      // Older stores may ignore the minimal preference and return their full key bag.
      // Drain without retaining/parsing that unused payload before releasing this write's queue
      // ownership. An unread body otherwise keeps network work and its deadline alive after a
      // reported success, so a later timeout can abort an apparently completed mirror.
      if (response.body) {
        const reader = response.body.getReader();
        try {
          while (!(await reader.read()).done) { /* Discard each bounded transport chunk. */ }
        } finally { reader.releaseLock(); }
      }
      if (response.ok) {
        applySharedPlayerStoreCapability({ origin: capability.origin, status: 'available' });
        noteAcceptedStoreWrite(patch);
      }
      return response.ok;
    } catch {
      return false;
    }
  };
  if (carriesKeepalive && !serialize) {
    // A dying page cannot wait behind an in-flight mirror flush.
    return attempt();
  }
  // Serialized: one in-flight PUT at a time, settled in request order. An uncontended
  // push still starts synchronously (the deadline request must be visible to the caller before
  // the first await — the hung-store pin in player-save-store.test.mjs).
  let run;
  if (!_sharedStoreWriteInFlight) {
    _sharedStoreWriteInFlight = true;
    run = attempt();
  } else {
    run = _sharedStoreWriteChain.then(attempt, attempt);
  }
  // Only the current tail may release queue ownership. The first request can settle
  // while its queued successor is still writing; clearing the flag then lets a new
  // caller bypass that successor and publish regular mirrors out of order.
  const release = () => {
    if (_sharedStoreWriteChain === tail) _sharedStoreWriteInFlight = false;
  };
  const tail = run.then(release, release);
  _sharedStoreWriteChain = tail;
  return run;
}
