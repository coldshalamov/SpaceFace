// Shared immutable static batches have a cache owner and explicit object/temporary borrowers.
import { detachStashedStaleWebGlDisposeListeners } from './contextResourceLifecycle.js';

const DEFAULT_LIMIT = 48;
const cache = new Map();
const idleKeys = new Set();
let idleLimit = DEFAULT_LIMIT;
const records = new WeakMap();
const objectLeases = new WeakMap();
const stats = { admissions: 0, hits: 0, misses: 0, concurrentLosers: 0, evictions: 0 };

export function staticBatchGeometryCacheKey(bucket) {
  if (!bucket) return '';
  const urls = [...(bucket.urls || [])].sort().join('\n');
  const parts = (bucket.entries || []).map((entry) => {
    const elements = entry && entry.partMatrix && entry.partMatrix.elements;
    const name = entry && entry.primitive && entry.primitive.name || '';
    return `${name}:${elements ? Array.from(elements).join(',') : ''}`;
  }).join(';');
  const tags = bucket.tags || {};
  return `${urls}|${tags.lod || 'always'}|${tags.damageRole || ''}|${parts}`;
}
function finish(record) {
  if (record.keys.size !== 0 || record.refs !== 0 || record.disposed) return;
  record.disposed = true;
  try {
    detachStashedStaleWebGlDisposeListeners([record.geometry]);
    record.geometry.dispose?.();
  } catch { /* continue releasing other borrowers */ }
}
function retire(key, record) {
  cache.delete(key);
  idleKeys.delete(key);
  record.keys.delete(key);
  finish(record);
}
export function takeCachedStaticBatchGeometry(key) {
  const record = key && cache.get(key);
  const geometry = record && !record.disposed ? record.geometry : null;
  if (geometry) stats.hits++; else stats.misses++;
  return geometry;
}
// Cached batches are immutable after publication. Their first admission must still
// recompute bounds: a transformed clone may carry conservative source bounds.
export function ensureStaticBatchGeometryBounds(geometry) {
  const record = geometry && records.get(geometry);
  if (record?.boundsComputed) return;
  if (typeof geometry?.computeBoundingSphere === 'function') geometry.computeBoundingSphere();
  if (typeof geometry?.computeBoundingBox === 'function') geometry.computeBoundingBox();
  if (record) record.boundsComputed = true;
}
/**
 * Keep the bound on *idle* rebuilds, not on keys a live drawable still holds.
 *
 * A cached batch is leased by every object that draws it (`retainStaticBatchGeometryForObject`).
 * Evicting a leased record cannot free its buffers — the mesh still owns them — so it only drops
 * the content key. The next identical compose then clones, transforms and merges the same bytes
 * again and uploads a second copy while the first is still drawn. An Adventure capture measured
 * 435 admissions / 387 evictions with only 91 hits; the pressure window was the sector cook.
 * Evicting only unreferenced records frees exactly the memory the cache owns while a live
 * composition keeps its keys, so a recompose is a hit instead of another merge.
 */
function trimUnreferenced() {
  if (idleKeys.size <= idleLimit) return;
  // Idle insertion order follows the last borrower, so a returning wave can reuse recent work.
  for (const key of idleKeys) {
    stats.evictions++;
    retire(key, cache.get(key));
    if (idleKeys.size <= idleLimit) break;
  }
}

function registerGeometry(geometry) {
  let record = records.get(geometry);
  if (record?.disposed) throw new Error('Cannot cache a disposed static batch geometry');
  if (!record) {
    record = { geometry, refs: 0, keys: new Set(), disposed: false };
    records.set(geometry, record);
  }
  (geometry.userData || (geometry.userData = {})).spacefaceSharedAsset = true;
  return record;
}

/** Keep geometry alive for a cache that already owns its lookup key. */
export function holdStaticBatchGeometry(geometry) {
  registerGeometry(geometry);
  return retainStaticBatchGeometry(geometry);
}

export function rememberStaticBatchGeometry(key, geometry, limit = DEFAULT_LIMIT) {
  if (!key || !geometry) return geometry;
  const existing = cache.get(key);
  if (existing) {
    // Concurrent builds can finish the same key. The losing geometry was never published.
    if (existing.geometry !== geometry && !records.has(geometry)) {
      stats.concurrentLosers++;
      try { geometry.dispose?.(); } catch { /* the resident winner remains valid */ }
    }
    return existing.geometry;
  }
  stats.admissions++;
  const record = registerGeometry(geometry);
  // Claim the new cache key before trimming an older key that may alias this same geometry.
  record.keys.add(key);
  cache.set(key, record);
  if (record.refs === 0) idleKeys.add(key);
  idleLimit = Math.max(1, limit);
  trimUnreferenced();
  return geometry;
}
export function retainStaticBatchGeometry(geometry) {
  const record = geometry && records.get(geometry);
  if (!record || record.disposed) return null;
  if (record.refs === 0) for (const key of record.keys) idleKeys.delete(key);
  record.refs++;
  let released = false;
  return () => {
    if (released) return false;
    released = true;
    record.refs--;
    if (record.refs === 0) {
      for (const key of record.keys) idleKeys.add(key);
      trimUnreferenced();
      finish(record);
    }
    return true;
  };
}
export function retainStaticBatchGeometryForObject(object) {
  if (!object || objectLeases.has(object)) return false;
  const release = retainStaticBatchGeometry(object.geometry);
  if (!release) return false;
  objectLeases.set(object, release);
  return true;
}
export function releaseStaticBatchGeometryForObject(object) {
  // Both the live renderer and the detached asset teardown walk hit this
  // boundary. The per-owner instance buffer dies with the assembly, even
  // when its geometry is shared and only the outer hull gets 'removed'.
  object?.sfRigidGroup?.dispose();
  const release = object && objectLeases.get(object);
  if (!release) return false;
  objectLeases.delete(object);
  release();
  return true;
}
export function isManagedStaticBatchGeometry(geometry) {
  return !!geometry && records.has(geometry);
}
export function retainStaticBatchGeometryTree(root) {
  root?.traverse?.(retainStaticBatchGeometryForObject);
}
export function releaseStaticBatchGeometryTree(root) {
  root?.traverse?.(releaseStaticBatchGeometryForObject);
}
export function clearStaticBatchGeometryCacheForTests() {
  for (const [key, record] of cache) retire(key, record);
  idleLimit = DEFAULT_LIMIT;
}
export function staticBatchGeometryCacheSize() {
  return cache.size;
}
/** SIM-WASTE-1: who asked, who missed, who was evicted — the render-side geometry cache owner. */
export function staticBatchGeometryCacheStats() {
  return { ...stats, size: cache.size };
}
export function resetStaticBatchGeometryCacheStats() {
  stats.admissions = 0; stats.hits = 0; stats.misses = 0;
  stats.concurrentLosers = 0; stats.evictions = 0;
}
