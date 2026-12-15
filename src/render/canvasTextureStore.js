// Persistent layer for the procedural canvas textures (campaign B5; see the dated readings in
// plans/first-hour/PERFORMANCE-PLAN.md). canvasTextures.js synthesises deterministic seeded
// textures on the main thread — its header measures ~49 MB + 12.3 MB of scratch allocations
// for one 1024px fbm pass — and visualFactory keeps every texture alive precisely because
// generation is the costly part. This module persists the built canvases as lossless PNG
// blobs in IndexedDB keyed by the texture key: the first boot
// builds and backfills, later boots preload the stored set while the loading screens play and
// the builders never run. Same pixels by construction (PNG is lossless and the builders are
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

function idbEvict(db) {
  const doomed = [];
  while (idbBytes > IDB_MAX_BYTES && idbMeta.size) {
    let oldestKey = null;
    let oldestT = Infinity;
    for (const [key, meta] of idbMeta) {
      if (meta.t < oldestT) { oldestT = meta.t; oldestKey = key; }
    }
    if (!oldestKey) break;
    idbBytes -= idbMeta.get(oldestKey).size;
    idbMeta.delete(oldestKey);
    doomed.push(oldestKey);
  }
  if (!doomed.length) return;
  try {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    for (const key of doomed) tx.objectStore(IDB_STORE).delete(key);
  } catch { /* eviction is best-effort */ }
}

function canvasToPngBlob(canvas) {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob || null), 'image/png');
    } catch { resolve(null); }
  });
}

// Backfill after a build: PNG-encode off the frame path and store. Lossless, best-effort,
// never blocks or fails the caller.
const pendingPuts = [];
function idbPut(db, record) {
  try {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(record, record.key);
    idbMeta.set(record.key, { t: record.t, size: record.blob.size });
    idbBytes += record.blob.size;
    storeStats.persisted += 1;
    storeStats.persistedBytes += record.blob.size;
    idbEvict(db);
  } catch { /* best-effort */ }
}

// The encode is deferred, not deleted. persistCanvasTexture only queues the built canvas: a
// boot's worth of textures PNG-encoded the moment each was built was a ~600 ms readback burst
// during loading and the first minutes of flight. One drain step (drainCanvasTextureStoreOne)
// encodes one texture per UI frame, and the main.js caller drains only where a player cannot
// feel it — canvasDrainAllowed is that gate, pure so tests pin it without importing main.js.
const encodeQueue = []; // oldest first; { record fields..., texture } with blob filled at drain time
const ENCODE_QUEUE_MAX = 256;

// The title dwell runner idles when nothing is queued, so a queued texture tells it to wake.
let queuedListener = null;
export function setCanvasTextureQueuedListener(fn) { queuedListener = typeof fn === 'function' ? fn : null; }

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
      srgb: texture.colorSpace === THREE.SRGBColorSpace,
      anisotropy: texture.anisotropy || ANISOTROPY_MAX,
      repeat: [texture.repeat.x, texture.repeat.y],
    },
    texture,
  });
  while (encodeQueue.length > ENCODE_QUEUE_MAX) encodeQueue.shift(); // a store that never opens must not leak
  if (queuedListener) { try { queuedListener(); } catch { /* a wake never fails a build */ } }
}

/** How many built textures still wait for their store encode. */
export function canvasTextureStorePending() {
  return encodeQueue.length;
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

let encodeInFlight = false;

/**
 * One runner step: encode at most one texture (the encode is async; an encode over budget is
 * deferred a tick, never split). Pure of the gate; the lane owns canvasDrainAllowed.
 */
export function drainStep() { return drainCanvasTextureStoreOne(); }

/**
 * Encode at most one queued texture into the store (one per UI frame from the caller). Does
 * nothing until hydrateCanvasTextures has opened the store, or while an encode is already in
 * flight. An entry whose texture lost its image (the cache dropped the canvas) is skipped, not
 * encoded. Returns whether an encode was started.
 */
export function drainCanvasTextureStoreOne() {
  if (!idbDb || encodeInFlight) return false;
  while (encodeQueue.length) {
    const entry = encodeQueue.shift();
    const image = entry.texture && entry.texture.image;
    if (!image || typeof image.toBlob !== 'function') continue;
    const db = idbDb;
    encodeInFlight = true;
    canvasToPngBlob(image).then((blob) => {
      encodeInFlight = false;
      if (blob) idbPut(db, { v: entry.v, key: entry.key, t: entry.t, blob, meta: entry.meta });
    }).catch(() => { encodeInFlight = false; });
    return true;
  }
  return false;
}

// Texture from a stored record matching canvasTextures.finalize() semantics. The canvas
// default orientation is flipY=true; ImageBitmap ignores UNPACK_FLIP_Y, so the flip is baked
// into the bitmap at decode and the texture keeps flipY=false.
function textureFromRecord(record) {
  return createImageBitmap(record.blob, { imageOrientation: 'flipY' }).then((bitmap) => {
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
  });
}

// Hydrate the stored set once at module load. Returns a promise of the key -> texture map
// (empty when storage is unavailable or a version bump cleared it); callers treat it as a
// race they may lose — any key that misses simply builds as before.
export async function hydrateCanvasTextures() {
  const db = await idbOpenDb();
  if (!db) return new Map();
  idbDb = db;
  while (pendingPuts.length) idbPut(db, pendingPuts.shift());
  const out = new Map();
  try {
    const records = await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
    const usable = records.filter((r) => r && r.v === CANVAS_TEXTURE_STORE_VERSION && r.blob instanceof Blob && r.meta);
    if (usable.length !== records.length) {
      // A version bump left stale rows behind: clear once so the store tracks reality.
      await idbClearAll(db);
      idbBytes = 0;
      idbMeta.clear();
    } else {
      await Promise.all(usable.map((record) => textureFromRecord(record)
        .then((texture) => {
          out.set(record.key, texture);
          idbMeta.set(record.key, { t: record.t || 0, size: record.blob.size });
          idbBytes += record.blob.size;
        })
        .catch(() => { /* one bad record never blocks the set */ })));
      storeStats.hydrated = out.size;
    }
  } catch { /* best-effort: an unreadable store behaves like an empty one */ }
  return out;
}
