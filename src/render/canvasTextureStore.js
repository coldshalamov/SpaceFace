// Persistent layer for the procedural canvas textures (campaign B5; see the dated readings in
// plans/first-hour/PERFORMANCE-PLAN.md). canvasTextures.js synthesises deterministic seeded
// textures on the main thread — its header measures ~49 MB + 12.3 MB of scratch allocations
// for one 1024px fbm pass — and visualFactory keeps every texture alive precisely because
// generation is the costly part. This module persists the built canvases as lossless PNG
// blobs in IndexedDB keyed by the texture key: the first boot
// builds and backfills, later boots prefetch a bounded selection while loading.
// Same pixels by construction (PNG is lossless and the builders are
// pure given their args and seed), so nothing visible changes.
//
// Stored pixels carry a builder stamp: bump CANVAS_TEXTURE_STORE_VERSION whenever a builder's
// output changes for the same key and every stored texture is invalidated at once.
import * as THREE from 'three';

export const CANVAS_TEXTURE_STORE_VERSION = 1;

// three.js clamps texture.anisotropy to the device maximum at upload, so this needs no capability query.
export const ANISOTROPY_MAX = 8;

const IDB_DB = 'spaceface-canvas-textures';
const IDB_STORE = 'textures';
const IDB_MAX_BYTES = 96 * 1024 * 1024; // PNG payloads; the RGBA VRAM they spare is ~4x larger
const idbMeta = new Map(); // key -> { t, size }
let idbBytes = 0;
let idbDb = null;

// Diagnostics surface (the __THREE_GAME_DIAGNOSTICS__ pattern): what the store did this boot.
export const storeStats = { hydrated: 0, built: 0, served: 0, persisted: 0, persistedBytes: 0 };
if (typeof globalThis.window !== 'undefined') {
  try { window.__SF_CANVAS_TEX_STORE__ = storeStats; } catch { /* inert off-main-thread */ }
}

function idbOpenDb() {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') { resolve(null); return; }
    let request;
    try { request = indexedDB.open(IDB_DB, CANVAS_TEXTURE_STORE_VERSION); } catch { resolve(null); return; }
    request.onupgradeneeded = () => {
      try { if (!request.result.objectStoreNames.contains(IDB_STORE)) request.result.createObjectStore(IDB_STORE); } catch { /* best-effort */ }
    };
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

async function idbClearAll(db) {
  try {
    await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).clear();
      tx.oncomplete = resolve;
      tx.onerror = resolve;
      tx.onabort = resolve;
    });
  } catch { /* best-effort */ }
}

// A replacement pays only its size delta. Most puts require no eviction or sort.
function idbVictimsFor(record, size, projected) {
  if (projected <= IDB_MAX_BYTES) return [];
  const candidates = [];
  for (const [key, meta] of idbMeta) {
    candidates.push(key === record.key
      ? { key, t: record.t, size }
      : { key, t: meta.t, size: meta.size });
  }
  if (!idbMeta.has(record.key)) candidates.push({ key: record.key, t: record.t, size });
  candidates.sort((a, b) => a.t - b.t);
  const doomed = [];
  let remaining = projected;
  for (const candidate of candidates) {
    if (remaining <= IDB_MAX_BYTES) break;
    doomed.push(candidate.key);
    remaining -= candidate.size;
  }
  return doomed;
}

function canvasToPngBlob(canvas) {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob || null), 'image/png');
    } catch { resolve(null); }
  });
}

// Publish accounting only when the put and all its oldest-first deletes commit.
function idbPut(db, record) {
  return new Promise((resolve) => {
    if (!db || !record || !record.blob) { resolve(false); return; }
    const size = record.blob.size || 0;
    const prevSize = idbMeta.get(record.key)?.size || 0;
    const projected = idbBytes - prevSize + size;
    const victims = idbVictimsFor(record, size, projected);
    const victimBytes = victims.reduce(
      (sum, key) => sum + (key === record.key ? size : (idbMeta.get(key)?.size || 0)), 0);
    const committedBytes = projected - victimBytes;
    const selfEvicted = victims.includes(record.key);
    // The ledger/stats publish below is computed from the context this put started in. If
    // the exposed context was replaced while the transaction was in flight, the new context
    // owns the ledger (its snapshot reseeded it by assignment): a stale settle publishing
    // its pre-replacement projection over that reseed would strand the byte accounting.
    const generationAtPut = storeGeneration;
    let tx = null;
    let settled = false;
    const settle = (committed) => {
      if (settled) return;
      settled = true;
      try {
        if (committed && generationAtPut === storeGeneration) {
          for (const key of victims) idbMeta.delete(key);
          if (!selfEvicted) idbMeta.set(record.key, { t: record.t, size });
          idbBytes = committedBytes;
          if (!selfEvicted) {
            storeStats.persisted += 1;
            storeStats.persistedBytes += size;
          }
        }
      } catch { /* publishing is map writes; a failure here never strands the queue */ }
      resolve(committed);
    };
    try {
      tx = db.transaction(IDB_STORE, 'readwrite');
      tx.oncomplete = () => settle(true);
      tx.onerror = () => settle(false);
      tx.onabort = () => settle(false);
      const store = tx.objectStore(IDB_STORE);
      store.put(record, record.key);
      for (const key of victims) store.delete(key);
    } catch {
      // A synchronous failure after staging writes: abort the transaction so no
      // partial put/delete lands, then settle unpublished.
      try { tx?.abort?.(); } catch { /* best-effort */ }
      settle(false);
    }
  });
}

// The encode is deferred, not deleted. persistCanvasTexture only queues the built canvas: a
// boot's worth of textures PNG-encoded the moment each was built was a ~600 ms readback burst
// during loading and the first minutes of flight. One drain step (drainCanvasTextureStoreOne)
// encodes one texture per UI frame, and the main.js caller drains only where a player cannot
// feel it — canvasDrainAllowed is that gate, pure so tests pin it without importing main.js.
const encodeQueue = []; // oldest first; { record fields..., texture } with blob filled at drain time
const ENCODE_QUEUE_MAX = 256;

// Pending versus runnable accounting is incremental, never rescanned: pending is
// encodeQueue.length and runnable is that length gated by an open store with no encode in
// flight. The writes that move those counters (push/splice/shift, idbDb and encodeInFlight
// assignments) maintain them in place, and each one ends in
// notifyCanvasTextureQueuedIfRunnable, which caches whether runnable was positive and wakes
// the listener only on the rising edge — the first runnable transition of an episode. A
// level wake per enqueue while work was already runnable only scheduled redundant owner
// frames; draining to idle re-arms the edge, so the next runnable entry wakes once again.
let encodeInFlight = false;
let runnablePositive = false;
// Bumped whenever the exposed store context is replaced or torn down. An encode captures the
// generation (and db handle) it started under; if the generation moves before its blob
// lands, or a write settles after it moved, the finalize is stale: it must neither put into
// the old context nor publish ledger/stats over the new context's accounting.
let storeGeneration = 0;

// The title dwell runner idles when nothing is queued, so a queued texture tells it to wake.
let queuedListener = null;
export function setCanvasTextureQueuedListener(fn) {
  queuedListener = typeof fn === 'function' ? fn : null;
  // A listener registered while work is already runnable missed the rising edge that fired
  // under its predecessor (or under no listener): hand it the wake once instead of stranding
  // it until the next transition.
  if (queuedListener && runnablePendingNow() > 0) notifyCanvasTextureQueued();
}

function notifyCanvasTextureQueued() {
  if (!queuedListener) return;
  try { queuedListener(); } catch { /* a wake never fails a build */ }
}

/** The runnable count right now: the queue length while the store is open and idle, else zero. */
function runnablePendingNow() {
  return idbDb && !encodeInFlight ? encodeQueue.length : 0;
}

/** Wake the title runner only on the rising edge into runnable-positive (see accounting above). */
function notifyCanvasTextureQueuedIfRunnable() {
  const positive = runnablePendingNow() > 0;
  const rising = positive && !runnablePositive;
  runnablePositive = positive;
  if (rising) notifyCanvasTextureQueued();
}

export function persistCanvasTexture(key, texture) {
  const image = texture && texture.image;
  if (!image || typeof image.toBlob !== 'function') return;
  const existing = encodeQueue.findIndex((entry) => entry.key === key);
  if (existing >= 0) encodeQueue.splice(existing, 1); // the latest build of a key wins
  encodeQueue.push({
    v: CANVAS_TEXTURE_STORE_VERSION,
    key,
    t: Date.now(),
    blob: null, // filled by the drain's encode
    meta: {
      rgba: (image.width || 0) * (image.height || 0) * 4,
      srgb: texture.colorSpace === THREE.SRGBColorSpace,
      anisotropy: texture.anisotropy || ANISOTROPY_MAX,
      repeat: [texture.repeat.x, texture.repeat.y],
    },
    texture,
  });
  while (encodeQueue.length > ENCODE_QUEUE_MAX) encodeQueue.shift(); // a store that never opens must not leak
  notifyCanvasTextureQueuedIfRunnable();
}

/** How many built textures still wait for their store encode. */
export function canvasTextureStorePending() {
  return encodeQueue.length;
}

/**
 * How many queued textures a drain step could encode right now: the raw queue length, or zero
 * while the store has not opened (or failed to) or an encode and its store write are already
 * in flight — exactly the conditions under which drainCanvasTextureStoreOne returns false. The title lane's pending
 * callback uses this so the runner sleeps instead of ticking against a drain that cannot start;
 * opening, a runnable enqueue and an encode's end wake it through queuedListener.
 */
export function canvasTextureStoreRunnablePending() {
  return runnablePendingNow();
}

/**
 * The drain gate for the title dwell runner's canvas-drain lane (titleDwellLanes.js): never while a loading screen is up, and
 * never in flight; yes on a station/docked screen, in pause, and on the title menu once the
 * title is interactive. `docked` is state.ui.docked — the docked screens pause the sim while
 * mode itself still reads 'flight'.
 */
export function canvasDrainAllowed(mode, loading, docked = false, titleInteractive = true) {
  if (loading === true || mode === 'loading') return false;
  if (docked === true) return true;
  if (mode === 'paused') return true;
  if (mode === 'menu') return titleInteractive === true;
  return false;
}

/**
 * One runner step: encode at most one texture (the encode is async; an encode over budget is
 * deferred a tick, never split). Pure of the gate; the lane owns canvasDrainAllowed.
 */
export function drainStep() { return drainCanvasTextureStoreOne(); }

/**
 * Encode at most one queued texture into the store (one per UI frame from the caller). Does
 * nothing until hydrateCanvasTextures has exposed the store, or while an encode and its store
 * write are already in flight: the gate is held through the write transaction's outcome, so
 * the next encode starts only after the previous put has committed or failed. An entry whose
 * texture lost its image (the cache dropped the canvas) is skipped, not encoded. Returns
 * whether an encode was started.
 */
export function drainCanvasTextureStoreOne() {
  if (!idbDb || encodeInFlight) return false;
  while (encodeQueue.length) {
    const entry = encodeQueue.shift();
    const image = entry.texture && entry.texture.image;
    if (!image || typeof image.toBlob !== 'function') continue;
    const db = idbDb;
    const generation = storeGeneration;
    encodeInFlight = true;
    notifyCanvasTextureQueuedIfRunnable(); // runnable falls while encoding; sync the edge cache
    canvasToPngBlob(image).then((blob) => {
      // Stale finalize, inert either way (the finally still frees the in-flight slot for
      // the current context): the exposed store was replaced or torn down mid-encode, so
      // this blob belongs to a context that no longer owns the accounting; or the cache
      // cancelled this entry mid-encode by dropping/replacing its image, so the captured
      // canvas is no longer the texture's image.
      if (generation !== storeGeneration) return undefined;
      if (!entry.texture || entry.texture.image !== image) return undefined;
      if (blob) return idbPut(db, { v: entry.v, key: entry.key, t: entry.t, blob, meta: entry.meta });
      return undefined;
    }).catch(() => { /* best-effort store: a failed encode stores nothing */ })
      .finally(() => {
        encodeInFlight = false;
        notifyCanvasTextureQueuedIfRunnable();
      });
    return true;
  }
  // Every queued entry was dead and left the queue: runnable fell to zero here, so the
  // edge cache must sync or the next enqueue would look already-runnable and never wake.
  notifyCanvasTextureQueuedIfRunnable();
  return false;
}

function closeHydratedBitmap(bitmap) {
  try { bitmap?.close?.(); } catch { /* best-effort release */ }
}

// Texture from a stored record matching canvasTextures.finalize() semantics. The canvas
// default orientation is flipY=true; ImageBitmap ignores UNPACK_FLIP_Y, so the flip is baked
// into the bitmap at decode and the texture keeps flipY=false.
function textureFromRecord(record) {
  return createImageBitmap(record.blob, { imageOrientation: 'flipY' }).then((bitmap) => {
    try {
      const texture = new THREE.Texture(bitmap);
      texture.flipY = false;
      texture.colorSpace = record.meta.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      // Stored records carry the number their build used (often the old 4): a returning player's
      // cache must hydrate at the same one number as a fresh build, or the sharpening never reaches them.
      texture.anisotropy = ANISOTROPY_MAX;
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.repeat.set(record.meta.repeat[0] || 1, record.meta.repeat[1] || 1);
      texture.needsUpdate = true;
      return texture;
    } catch (error) {
      // The decoded bitmap has no owner if the stored metadata is malformed.
      closeHydratedBitmap(bitmap);
      throw error;
    }
  });
}

// Index one row at a time. A Blob handle can pin its backing store, so keep
// only byte counts and keys until we actually want to prefetch that texture.
function readIndex(db) {
  return new Promise(resolve => {
    const fail = () => resolve(null);
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      tx.onabort = tx.onerror = fail;
      const store = tx.objectStore(IDB_STORE);
      const metadata = r => r?.v === CANVAS_TEXTURE_STORE_VERSION && r.blob instanceof Blob && r.meta
        ? { key: r.key, t: r.t || 0, size: r.blob.size || 0, rgba: r.meta.rgba || 0 } : null;
      if (!store.openCursor) {
        const req = store.getAll();
        req.onerror = fail;
        req.onsuccess = () => resolve((req.result || []).map(r => {
          const entry = metadata(r);
          return entry && { ...entry, record: r };
        }));
        return;
      }
      const req = store.openCursor();
      const rows = [];
      req.onerror = fail;
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return resolve(rows);
        rows.push(metadata(cursor.value));
        cursor.continue();
      };
    } catch { fail(); }
  });
}

function readTexture(db, entry) {
  if (entry.record) return entry.record;
  return new Promise((resolve, reject) => {
    const req = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(entry.key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = reject;
  });
}

// Builders are synchronous. Prefetch shared maps first, then the most recent
// palettes. A miss always builds the same full-resolution texture.
async function prefetch(db, records, out, shouldHydrate, budget) {
  const shared = key => /^(noise|hullnrm|wreck-surface-v2):/.test(key);
  records.sort((a, b) => shared(b.key) - shared(a.key) || b.t - a.t);
  let next = 0;
  async function decode() {
    while (next < records.length && budget > 0) {
      const entry = records[next++];
      if (entry.rgba > budget) continue;
      // Reserve before yielding: the other decoder must see the pending pixels.
      budget -= entry.rgba;
      try {
        if (shouldHydrate?.(entry.key) === false) continue;
        const record = await readTexture(db, entry);
        if (record?.v !== CANVAS_TEXTURE_STORE_VERSION || record.key !== entry.key) continue;
        const texture = await textureFromRecord(record);
        const bytes = (texture.image.width * texture.image.height * 4) || entry.rgba;
        if (bytes > budget + entry.rgba) {
          closeHydratedBitmap(texture.image);
          texture.dispose();
          budget = -entry.rgba;
        } else {
          budget -= bytes;
          out.set(entry.key, texture);
        }
      } catch { /* one corrupt row never blocks the set or uncounts stored bytes */ }
      finally { budget += entry.rgba; }
    }
  }
  await Promise.all([decode(), decode()]);
}

export async function hydrateCanvasTextures(shouldHydrate, budget = 24 * 1024 * 1024) {
  const db = await idbOpenDb();
  if (!db) return new Map();
  const out = new Map();
  // Snapshot first, expose later: the database reaches the drains (idbDb) only once
  // the stored rows have been read and the ledger seeded from them, or the stale-row
  // invalidation below has settled. A snapshot that fails to read exposes nothing
  // and leaves the ledger at zero, exactly like a store that never opened.
  const records = await readIndex(db);
  if (!records) {
    idbMeta.clear();
    idbBytes = 0;
    idbDb = null;
    storeGeneration += 1; // torn-down context: any in-flight finalize is now stale and inert
    notifyCanvasTextureQueuedIfRunnable(); // runnable fell to zero; sync the edge cache
    return new Map();
  }
  if (records.includes(null)) {
    // A version bump left stale rows behind: clear once so the store tracks reality.
    await idbClearAll(db);
    idbBytes = 0;
    idbMeta.clear();
    storeGeneration += 1; // ledger ownership transferred here (symmetry with the reseed below)
  } else {
    // Seed the ledger once from the snapshot itself (assignment, never a per-record
    // += onto whatever a previous hydrate left behind): every usable stored blob
    // counts toward the retained bytes, including one whose bitmap decode fails
    // below — the row still occupies the store and can still be evicted as oldest.
    idbMeta.clear();
    idbBytes = 0;
    for (const { key, t, size } of records) {
      idbMeta.set(key, { t, size });
      idbBytes += size;
    }
    storeGeneration += 1;
    await prefetch(db, records, out, shouldHydrate, budget);
    storeStats.hydrated = out.size;
  }
  idbDb = db;
  storeGeneration += 1; // exposed context replaced: encodes started under the old one are stale
  notifyCanvasTextureQueuedIfRunnable(); // work queued while storage opened can run now
  return out;
}

// A fresh build can win while a bitmap is decoding. Remove each losing entry
// from the incoming map before releasing it so no retry can install a dead image.
export function installHydratedTextures(stored, freshTextures, retainedTextures) {
  for (const [key, texture] of stored) {
    if (!freshTextures.has(key) && !retainedTextures.has(key)) {
      retainedTextures.set(key, texture);
      continue;
    }
    const fresh = freshTextures.get(key);
    const retained = retainedTextures.get(key);
    if (texture === fresh || texture === retained) continue;
    stored.delete(key);
    const bitmap = texture.image;
    try { texture.dispose(); } catch { /* best effort */ }
    if (bitmap !== fresh?.image && bitmap !== retained?.image) closeHydratedBitmap(bitmap);
  }
}
