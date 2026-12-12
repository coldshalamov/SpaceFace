// Canonical GPU-resident KTX2 Texture Bank.
//
// Across SpaceFace's 422 compiled render packages, 2,131 KTX2 image references collapse to
// ~219 unique KTX2 textures (9.4x duplication). Previously, each GLB cloned the cached
// THREE.Texture and packageCpuDetach emptied mipmaps[] after Package A uploaded to the GPU.
// When Package B arrived seconds later, imageSourceDedupe saw empty mipmaps, treated it as a
// cache miss, re-transcoded the exact same KTX2 bytes in Basis WASM workers, and uploaded a
// duplicate GPU copy.
//
// This bank keys canonical THREE.CompressedTexture handles by
//   (contentKey, samplerKey, colorSpace)
// and refcounts texture.dispose(). Once Package A proves GPU upload on the current WebGL
// context generation, Package B receives the EXACT SAME THREE.CompressedTexture instance:
// Three.js sees __webglInit === true and source.version === sourceProperties.__version, binds
// the existing WebGLTexture directly without reading mipmaps[], skips Basis transcoding, and
// avoids duplicate VRAM allocation — even after CPU mipmaps[] have been released.
//
// WebGL context loss increments currentResidencyContextGeneration(), automatically
// invalidating detached GPU-reuse eligibility until textures are refilled on the new context.

import * as THREE from 'three';
import { currentResidencyContextGeneration, prepareStartupGpuResidency } from './residencyManager.js';
import { onImageSourceDedupeReset, texturePayloadIntact } from './imageSourceDedupe.js';

// Opaque opening maps only. Transfer ownership without drawImage or readback.
// The canvas remains a valid upload source after context loss and Three applies
// its normal flipY when uploading it. No live texture owns a closed ImageBitmap.
async function loadOpeningRaster(url, signal) {
  if (typeof createImageBitmap === 'function' && typeof OffscreenCanvas === 'function'
      && typeof fetch === 'function' && globalThis.location?.protocol !== 'file:') {
    let bitmap;
    try {
      const canvas = new OffscreenCanvas(1, 1);
      const sink = canvas.getContext('bitmaprenderer');
      if (sink?.transferFromImageBitmap) {
        const response = await fetch(url, { signal });
        if (!response.ok) throw new Error('Opening image unavailable: ' + url);
        bitmap = await createImageBitmap(await response.blob(), {
          premultiplyAlpha: 'none', colorSpaceConversion: 'none',
        });
        signal?.throwIfAborted();
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        sink.transferFromImageBitmap(bitmap);
        const texture = new THREE.Texture(canvas);
        texture.name = url;
        return texture;
      }
    } catch {
      // Some WebKit versions expose the methods but reject bitmap options.
      signal?.throwIfAborted();
    } finally {
      bitmap?.close?.();
    }
  }
  return new THREE.TextureLoader().loadAsync(url);
}

// Dispatch all independent transcodes together. The same residency owner used
// by opening admission budgets and stamps each upload, so the later scene
// census can reuse its work. Failed packs never publish a partial library.
export async function decodeOpeningImages(renderer, jobs, configure, options = {}) {
  const { signal, loadTexture, loadCompressedTexture } = options;
  const properties = renderer?.properties;
  const gl = renderer?.getContext?.();
  const active = () => !signal?.aborted && renderer?.properties === properties
    && renderer?.getContext?.() === gl && !gl?.isContextLost?.();
  signal?.throwIfAborted();
  const results = await Promise.allSettled(jobs.map(async ({ url }) => {
    if (loadCompressedTexture) {
      try {
        const texture = await loadCompressedTexture(url + '.ktx2');
        if (texture) return texture;
      } catch { /* The raster ships alongside each compressed map. */ }
      signal?.throwIfAborted();
    }
    return loadTexture ? loadTexture(url) : loadOpeningRaster(url, signal);
  }));
  const textures = results.map(result => result.value);
  try {
    signal?.throwIfAborted();
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
    globalThis.performance?.mark?.('sf:boot:content-decoded');
    for (let i = 0; i < textures.length; i++) configure(textures[i], jobs[i]);
    await prepareStartupGpuResidency(renderer, [], {
      textures, includeGeometry: false, isActive: active,
      adoptCurrentTextureUploads: !!properties?.get && typeof gl?.isContextLost === 'function',
    });
    signal?.throwIfAborted();
    if (!active()) throw new Error('Opening image context changed');
    return textures;
  } catch (error) {
    for (const texture of new Set(textures)) texture?.dispose?.();
    throw error;
  }
}

export const TEXTURE_BANK_KEY_FIELD = 'spacefaceTextureBankKey';
const TEXTURE_BANK_TRACKED = 'spacefaceTextureBankTracked';

const bankByKey = new Map(); // bankKey -> BankEntry
const entryByTexture = new WeakMap(); // THREE.Texture -> BankEntry
const sectorPinnedEntries = new Map(); // sectorId -> Set<BankEntry>

const stats = {
  hits: 0,
  detachedGpuHits: 0,
  misses: 0,
  registrations: 0,
  disposalsDeferred: 0,
  disposalsFinal: 0,
};

export function makeTextureBankKey(contentKey, samplerKey = 'default', colorSpace = '') {
  if (!contentKey) return null;
  return `${contentKey}|${samplerKey || 'default'}|${colorSpace || ''}`;
}

function entryUsable(entry, allowDetachedGpuReuse) {
  if (!entry || !entry.texture || entry.disposed) return false;
  if (texturePayloadIntact(entry.texture)) return true;
  if (allowDetachedGpuReuse === false) return false;
  return entry.gpuResidentGeneration >= 0
    && entry.gpuResidentGeneration === currentResidencyContextGeneration();
}

function finalizeEntryDispose(entry) {
  if (!entry || entry.disposed) return;
  if (entry.refCount > 0 || entry.sectorPinCount > 0) {
    stats.disposalsDeferred += 1;
    return;
  }
  entry.disposed = true;
  if (bankByKey.get(entry.bankKey) === entry) bankByKey.delete(entry.bankKey);
  stats.disposalsFinal += 1;
  if (typeof entry.originalDispose === 'function') {
    entry.originalDispose();
  }
}

function wrapBankTextureDispose(entry) {
  const texture = entry.texture;
  if (!texture || texture[TEXTURE_BANK_TRACKED] === true) return;
  Object.defineProperty(texture, TEXTURE_BANK_TRACKED, {
    configurable: true,
    enumerable: false,
    writable: true,
    value: true,
  });
  const originalDispose = typeof texture.dispose === 'function'
    ? texture.dispose.bind(texture)
    : null;
  entry.originalDispose = originalDispose;
  texture.dispose = function disposeCanonicalBankTexture() {
    if (entry.disposed) return undefined;
    if (entry.refCount > 0) entry.refCount -= 1;
    finalizeEntryDispose(entry);
    return undefined;
  };
}

/**
 * Look up a canonical bank texture for `(contentKey, samplerKey, colorSpace)`.
 * On a hit, increments the entry's refcount and returns the canonical texture directly.
 * Returns null on a miss or when the entry's CPU payload is detached and not proven
 * GPU-resident on the current WebGL context generation.
 */
export function acquireCanonicalBankTexture(
  contentKey,
  samplerKey = 'default',
  colorSpace = '',
  options = {},
) {
  const bankKey = makeTextureBankKey(contentKey, samplerKey, colorSpace);
  if (!bankKey) return null;
  const entry = bankByKey.get(bankKey);
  const allowDetachedGpuReuse = options.allowDetachedGpuReuse !== false;
  if (!entryUsable(entry, allowDetachedGpuReuse)) {
    stats.misses += 1;
    return null;
  }
  entry.refCount += 1;
  stats.hits += 1;
  if (!texturePayloadIntact(entry.texture)) stats.detachedGpuHits += 1;
  return entry.texture;
}

/**
 * Register a freshly decoded texture under `(contentKey, samplerKey, colorSpace)`.
 * If a usable canonical entry already exists (concurrent decode race), acquires the existing
 * canonical handle and disposes the duplicate decode unless `keepCandidateOnHit` is requested.
 */
export function registerCanonicalBankTexture(
  contentKey,
  samplerKey = 'default',
  colorSpace = '',
  texture,
  options = {},
) {
  if (!contentKey || !texture || texture.isTexture !== true) return texture;
  const bankKey = makeTextureBankKey(contentKey, samplerKey, colorSpace);
  const existing = bankByKey.get(bankKey);
  const allowDetachedGpuReuse = options.allowDetachedGpuReuse !== false;
  if (existing && existing.texture === texture && !existing.disposed) {
    existing.refCount += 1;
    return texture;
  }
  if (existing && entryUsable(existing, allowDetachedGpuReuse)) {
    existing.refCount += 1;
    stats.hits += 1;
    if (!texturePayloadIntact(existing.texture)) stats.detachedGpuHits += 1;
    if (options.keepCandidateOnHit !== true) {
      try { if (typeof texture.dispose === 'function') texture.dispose(); } catch (_) {}
    }
    return existing.texture;
  }
  // Previous entry for this key was dead/detached on an old context — detach it from lookup.
  if (existing && bankByKey.get(bankKey) === existing) {
    bankByKey.delete(bankKey);
  }
  const entry = {
    bankKey,
    contentKey,
    samplerKey: samplerKey || 'default',
    colorSpace: colorSpace || '',
    texture,
    refCount: 1,
    sectorPinCount: 0,
    gpuResidentGeneration: -1,
    disposed: false,
    originalDispose: null,
  };
  texture.userData = texture.userData || {};
  texture.userData[TEXTURE_BANK_KEY_FIELD] = bankKey;
  wrapBankTextureDispose(entry);
  bankByKey.set(bankKey, entry);
  entryByTexture.set(texture, entry);
  stats.registrations += 1;
  return texture;
}

/**
 * Record that this canonical bank texture is proven uploaded on the current WebGL context
 * generation. Called right before CPU payload detachment so subsequent GLBs reuse the live
 * GPU handle instead of re-transcoding.
 */
export function markBankTextureGpuResident(texture) {
  const entry = texture && entryByTexture.get(texture);
  if (!entry || entry.disposed) return false;
  entry.gpuResidentGeneration = currentResidencyContextGeneration();
  return true;
}

/** Clear GPU-resident proof when a texture is refilled/re-marked dirty for re-upload. */
export function clearBankTextureGpuResident(texture) {
  const entry = texture && entryByTexture.get(texture);
  if (!entry) return false;
  entry.gpuResidentGeneration = -1;
  return true;
}

/** True when this texture is a bank-managed canonical texture proven resident on the live context. */
export function isBankTextureGpuResident(texture) {
  const entry = texture && entryByTexture.get(texture);
  if (!entry || entry.disposed) return false;
  return entry.gpuResidentGeneration >= 0
    && entry.gpuResidentGeneration === currentResidencyContextGeneration();
}

/** True when this texture is owned by the canonical texture bank. */
export function isCanonicalBankTexture(texture) {
  const entry = texture && entryByTexture.get(texture);
  return !!entry && !entry.disposed;
}

/** Current live refcount for a bank texture (0 if not bank-tracked). */
export function bankTextureRefCount(texture) {
  const entry = texture && entryByTexture.get(texture);
  return entry && !entry.disposed ? entry.refCount : 0;
}

/**
 * Pin a set of canonical bank textures for an active sector so individual package disposals
 * cannot delete shared GPU textures while the player remains in that sector.
 */
export function pinTextureBankForSector(sectorId, textures = []) {
  if (!sectorId) return 0;
  const sid = String(sectorId);
  let set = sectorPinnedEntries.get(sid);
  if (!set) {
    set = new Set();
    sectorPinnedEntries.set(sid, set);
  }
  let added = 0;
  for (const tex of textures) {
    const entry = tex && entryByTexture.get(tex);
    if (!entry || entry.disposed || set.has(entry)) continue;
    set.add(entry);
    entry.sectorPinCount += 1;
    added += 1;
  }
  return added;
}

/** Release all sector pins held for `sectorId`, finalizing any unreferenced textures. */
export function unpinTextureBankSector(sectorId) {
  if (!sectorId) return 0;
  const sid = String(sectorId);
  const set = sectorPinnedEntries.get(sid);
  if (!set) return 0;
  sectorPinnedEntries.delete(sid);
  let released = 0;
  for (const entry of set) {
    if (entry.sectorPinCount > 0) entry.sectorPinCount -= 1;
    released += 1;
    finalizeEntryDispose(entry);
  }
  return released;
}

export function textureBankStats() {
  let gpuResident = 0;
  let pinned = 0;
  const gen = currentResidencyContextGeneration();
  for (const entry of bankByKey.values()) {
    if (entry.gpuResidentGeneration >= 0 && entry.gpuResidentGeneration === gen) gpuResident += 1;
    if (entry.sectorPinCount > 0) pinned += 1;
  }
  return Object.freeze({
    entries: bankByKey.size,
    gpuResident,
    pinned,
    pinnedSectors: sectorPinnedEntries.size,
    ...stats,
  });
}

export function resetTextureBankForTests() {
  for (const set of sectorPinnedEntries.values()) {
    for (const entry of set) entry.sectorPinCount = 0;
  }
  sectorPinnedEntries.clear();
  bankByKey.clear();
  stats.hits = 0;
  stats.detachedGpuHits = 0;
  stats.misses = 0;
  stats.registrations = 0;
  stats.disposalsDeferred = 0;
  stats.disposalsFinal = 0;
}

onImageSourceDedupeReset(resetTextureBankForTests);
