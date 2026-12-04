import { runtimeWorkerUrl } from '../runtimeWorkers.js';
import { buildFoundryLightBakeSpec, hashFoundryLightBakeSpec } from './foundryLightBake.js';

// The shipped hall bake (scripts/bake-foundry-light.mjs) is the normal path. The worker is the
// fallback for a hall changed without a rebake, so it gets a generous window: a cold first launch
// compiles shaders alongside it, and a missed window leaves the hall unlit for the whole session.
const BAKE_TIMEOUT_MS = 3000;
const DEFAULT_BAKE_TIMEOUT_MS = 20000;
export const FOUNDRY_LIGHT_BAKE_URL = '/assets/background/foundry-light-bake.bin';
export const FOUNDRY_LIGHT_BAKE_MANIFEST_URL = '/assets/background/foundry-light-bake.json';
const inFlight = new Map();
let queue = Promise.resolve();
let cached = null;
let defaultSpec = null;
let defaultKey = null;
const CACHE_STORE = 'layout';

function openBakeCache() {
  if (typeof indexedDB === 'undefined') return null;
  return new Promise(resolve => {
    const request = indexedDB.open('spaceface-foundry-light', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(CACHE_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = request.onblocked = () => resolve(null);
  }).catch(() => null);
}

function readBakeCache(database, key) {
  return new Promise(resolve => {
    const request = database.transaction(CACHE_STORE).objectStore(CACHE_STORE).get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  }).catch(() => null);
}

function writeBakeCache(database, key, bake) {
  try {
    const transaction = database.transaction(CACHE_STORE, 'readwrite');
    const entries = transaction.objectStore(CACHE_STORE);
    entries.clear();
    entries.put(bake, key);
  } catch { /* a storage restriction still leaves the worker's result usable */ }
}

function isPackedTexture(bytes, width, height) {
  return Number.isSafeInteger(width) && Number.isSafeInteger(height) && width > 0 && height > 0
    && bytes instanceof Uint8Array && bytes.byteLength === width * height * 4
    && bytes.byteOffset === 0 && bytes.buffer.byteLength === bytes.byteLength;
}

export function isBakeResult(result, key, spec) {
  if (!result || result.key !== key) return false;
  const { minX, maxX, minZ, maxZ } = spec;
  if (result.minX !== minX || result.maxX !== maxX || result.minZ !== minZ || result.maxZ !== maxZ) return false;
  const texel = spec.texelWu ?? 5;
  const directionTexel = spec.directionTexelWu ?? 20;
  return result.width === Math.ceil((maxX - minX) / texel)
    && result.height === Math.ceil((maxZ - minZ) / texel)
    && result.directionWidth === Math.ceil((maxX - minX) / directionTexel)
    && result.directionHeight === Math.ceil((maxZ - minZ) / directionTexel)
    && isPackedTexture(result.layers, result.width, result.height)
    && isPackedTexture(result.direction, result.directionWidth, result.directionHeight);
}

async function gunzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function copyRange(bytes, offset, length) {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0
    || offset + length > bytes.byteLength) return null;
  return bytes.slice(offset, offset + length); // own buffer, offset zero: what isPackedTexture asks for
}

/**
 * Turn the shipped manifest and its gzip payload into a bake result, or null when the pair does
 * not describe the current hall. The key is checked before the payload is touched.
 */
export async function decodeShippedFoundryLightBake(manifest, packed, key, spec) {
  if (!manifest || manifest.key !== key || manifest.encoding !== 'gzip') return null;
  const raw = await gunzip(packed);
  const result = {
    key: manifest.key,
    minX: manifest.minX, minZ: manifest.minZ, maxX: manifest.maxX, maxZ: manifest.maxZ,
    width: manifest.width, height: manifest.height,
    layers: copyRange(raw, manifest.layersOffset, manifest.layersBytes),
    directionWidth: manifest.directionWidth, directionHeight: manifest.directionHeight,
    direction: copyRange(raw, manifest.directionOffset, manifest.directionBytes),
    shipped: true,
  };
  return isBakeResult(result, key, spec) ? result : null;
}

async function fetchShippedBake(key, spec) {
  if (typeof fetch !== 'function' || typeof DecompressionStream !== 'function') return null;
  try {
    const manifestResponse = await fetch(FOUNDRY_LIGHT_BAKE_MANIFEST_URL);
    if (!manifestResponse.ok) return null;
    const manifest = await manifestResponse.json();
    if (manifest?.key !== key) return null; // a stale file: skip the download, the worker bakes
    const response = await fetch(FOUNDRY_LIGHT_BAKE_URL);
    if (!response.ok) return null;
    return await decodeShippedFoundryLightBake(manifest, new Uint8Array(await response.arrayBuffer()), key, spec);
  } catch {
    return null;
  }
}

function startBake(spec, key, timeoutMs = BAKE_TIMEOUT_MS) {
  if (typeof Worker !== 'function') return Promise.resolve(null);
  return new Promise(resolve => {
    let worker = null;
    let timeout;
    let settled = false;
    const finish = result => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (worker) {
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        try { worker.terminate(); } catch { /* a closed worker cannot block loading */ }
      }
      resolve(result);
    };
    try {
      const url = typeof __SPACEFACE_PRODUCTION__ !== 'undefined' && __SPACEFACE_PRODUCTION__ === true
        ? runtimeWorkerUrl('foundryLightBake', import.meta.url)
        : new URL('./foundryLightBakeWorker.js', import.meta.url);
      worker = new Worker(url, { type: 'module' });
      worker.onmessage = ({ data }) => finish(isBakeResult(data, key, spec) ? data : null);
      worker.onerror = worker.onmessageerror = () => finish(null);
      timeout = setTimeout(() => finish(null), timeoutMs);
      worker.postMessage(spec);
    } catch {
      finish(null);
    }
  });
}

/**
 * Load the hall bake, one load at a time. The default hall tries, in order: the IndexedDB copy,
 * the shipped file (accepted only when its key matches the current hall), then a worker bake with
 * a 20 s window; it resolves null only when all three fail. An explicit spec goes straight to the
 * worker. Nothing bakes on the main thread. Treat retained texture bytes as read-only.
 */
export function loadFoundryLightBake(spec) {
  if (spec !== undefined && typeof Worker !== 'function') return Promise.resolve(null);
  let key, input;
  try {
    if (spec === undefined) {
      defaultSpec ??= buildFoundryLightBakeSpec();
      defaultKey ??= hashFoundryLightBakeSpec(defaultSpec);
      input = defaultSpec;
      key = defaultKey;
    } else {
      input = structuredClone(spec);
      key = hashFoundryLightBakeSpec(input);
    }
  } catch {
    return Promise.resolve(null);
  }
  if (cached?.key === key) return Promise.resolve(cached);
  const pending = inFlight.get(key);
  if (pending) return pending;

  const result = queue.then(async () => {
    const database = spec === undefined ? await openBakeCache() : null;
    try {
      const stored = database && await readBakeCache(database, key);
      if (isBakeResult(stored, key, input)) return { ...stored, cacheHit: true };
      const shipped = spec === undefined ? await fetchShippedBake(key, input) : null;
      const bake = shipped ?? await startBake(input, key,
        spec === undefined ? DEFAULT_BAKE_TIMEOUT_MS : BAKE_TIMEOUT_MS);
      if (database && bake) writeBakeCache(database, key, bake);
      return bake;
    } finally {
      database?.close();
    }
  }).then(bake => {
    inFlight.delete(key);
    if (bake) cached = bake;
    return bake;
  });
  inFlight.set(key, result);
  queue = result;
  return result;
}
