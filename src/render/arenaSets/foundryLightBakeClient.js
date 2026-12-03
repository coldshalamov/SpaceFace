import { runtimeWorkerUrl } from '../runtimeWorkers.js';
import { buildFoundryLightBakeSpec, hashFoundryLightBakeSpec } from './foundryLightBake.js';

const BAKE_TIMEOUT_MS = 3000;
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

function isBakeResult(result, key, spec) {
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

function startBake(spec, key) {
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
      timeout = setTimeout(() => finish(null), BAKE_TIMEOUT_MS);
      worker.postMessage(spec);
    } catch {
      finish(null);
    }
  });
}

/**
 * Lazily run one bake worker at a time. A missing or stalled worker resolves
 * null so the caller can finish loading. Treat retained texture bytes as read-only.
 */
export function loadFoundryLightBake(spec) {
  if (typeof Worker !== 'function') return Promise.resolve(null);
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
      const bake = await startBake(input, key);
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
