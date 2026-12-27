// Canonical GPU-resident texture bank and shared image lifetime owner.
//
// Across SpaceFace's 422 compiled render packages, 2,131 KTX2 image references collapse to
// ~219 unique KTX2 textures (9.4x duplication). The bank keys canonical texture views by
//   (immutable contentKey, samplerKey, colorSpace)
// and groups views that share one immutable image/payload source under a source record.
//
// The bank is also the single owner of shared image release, upload proof and recovery:
//  - package manifests and static image sources register their live textures here;
//  - package manifests only retain geometry duties and hand the bank fresh donors;
//  - shared decodes and sampler views retire together on the final disposal event;
//  - one source refills once after device loss, accepting only work produced for the live
//    device generation and never letting stale upload/detach work clear a newer refill;
//  - distinct sampler/colour views stay distinct entries even when they share one source;
//  - sector pins keep their registered entries alive across release and recovery.

import { currentResidencyContextGeneration } from './gpuResidency.js';
const TEXTURE_BANK_TRACKED = 'spacefaceTextureBankTracked';

// The view registry and the source registry.
const bankByKey = new Map(); // canonical bankKey -> BankEntry (acquire/register path)
const entriesByLogicalKey = new Map(); // bankKey -> Set<BankEntry> (all live views)
let entryByTexture = new WeakMap(); // THREE.Texture -> BankEntry
const sourceByKey = new Map(); // sourceKey -> SourceRecord
const sectorPinnedEntries = new Map(); // sectorId -> Set<BankEntry>
const ordinalEntries = new Map(); // `${manifestId}:${ordinal}` -> BankEntry
const manifestTextures = new Map(); // manifestId -> { restores, restoredTextures, restoredBytes, mismatches }

const stats = {
  hits: 0,
  joins: 0,
  detachedGpuHits: 0,
  misses: 0,
  registrations: 0,
  disposalsDeferred: 0,
  disposalsFinal: 0,
  detached: 0,
  restored: 0,
  sourceRefills: 0,
  staleUploads: 0,
  staleRefills: 0,
};

// Exact device identity: a renderer's GL context + Three property store identify one device
// lifetime. A context loss/restore replaces properties (or loses the GL object), so a stale
// upload callback from the old device cannot publish proof over the restored device.
const deviceRecords = new WeakMap();
let deviceSequence = 0;

function deviceRecord(renderer) {
  if (!renderer || (typeof renderer !== 'object' && typeof renderer !== 'function')) return null;
  let gl = null;
  try { gl = typeof renderer.getContext === 'function' ? renderer.getContext() : null; } catch (_) { return null; }
  if (!gl) return null;
  const properties = renderer.properties || null;
  const generation = currentResidencyContextGeneration();
  let record = deviceRecords.get(renderer);
  if (!record || record.gl !== gl || record.properties !== properties) {
    record = { id: ++deviceSequence, gl, properties, generation };
    deviceRecords.set(renderer, record);
  }
  return record;
}

function deviceRecordCurrent(renderer, record) {
  if (!record) return false;
  try {
    if (record.gl && typeof record.gl.isContextLost === 'function' && record.gl.isContextLost()) return false;
  } catch (_) { return false; }
  if (record.generation !== currentResidencyContextGeneration()) return false;
  if (record.properties && renderer.properties !== record.properties) return false;
  if (record.gl && typeof renderer.getContext === 'function' && renderer.getContext() !== record.gl) return false;
  return true;
}

function currentCompressedUpload(texture, renderer) {
  if (texture.isCompressedTexture !== true || !(texture.version > 0)) return null;
  try {
    const gl = renderer?.getContext?.();
    if (!gl || typeof gl.isContextLost !== 'function' || gl.isContextLost()) return null;
    const properties = renderer.properties;
    const upload = properties?.get?.(texture);
    return upload?.__webglTexture && upload.__version === texture.version ? { gl, properties, upload } : null;
  } catch { return null; }
}

function captureCompressedUploadProof(texture, renderer, entry) {
  if (typeof WeakRef !== 'function') return null;
  const current = currentCompressedUpload(texture, renderer);
  if (!current || typeof current.upload.__webglTexture !== 'object') return null;
  return {
    renderer: new WeakRef(renderer),
    gl: new WeakRef(current.gl),
    properties: new WeakRef(current.properties),
    native: new WeakRef(current.upload.__webglTexture),
    source: texture.source,
    sourceVersion: texture.source?.version,
    version: texture.version,
    generation: currentResidencyContextGeneration(),
    proofEpoch: entry.proofEpoch,
  };
}

export function bankUploadProofStillCurrent(texture, proof) {
  if (!proof || proof.source !== texture.source || proof.sourceVersion !== texture.source?.version
      || proof.version !== texture.version) return false;
  if (proof.generation !== currentResidencyContextGeneration()) return false;
  const renderer = proof.renderer?.deref?.();
  const current = currentCompressedUpload(texture, renderer);
  return !!current && proof.gl?.deref?.() === current.gl
    && proof.properties?.deref?.() === current.properties
    && proof.native?.deref?.() === current.upload.__webglTexture;
}

export function currentBankDeviceGeneration() {
  return currentResidencyContextGeneration();
}

export function makeTextureBankKey(contentKey, samplerKey = 'default', colorSpace = '') {
  if (!contentKey) return null;
  return `${contentKey}|${samplerKey || 'default'}|${colorSpace || ''}`;
}

function textureSamplerKey(texture) {
  return `${texture.magFilter ?? ''}:${texture.minFilter ?? ''}:${texture.wrapS ?? ''}:${texture.wrapT ?? ''}`
    + `:${texture.flipY === true ? 1 : 0}:${texture.generateMipmaps === false ? 0 : 1}:${texture.anisotropy ?? 1}`;
}

const SHARED_SOURCE_KEY = 'spacefaceSharedImageSourceKey';
// packageCpuDetach releases a resident package texture's CPU payload (CompressedTexture.mipmaps,
// Texture.source.data) right after the residency pass proves the GPU upload. A texture whose
// payload is gone still LOOKS complete — dims survive on the compressed image stub — but
// Texture.clone() copies the emptied mipmaps, three's upload reads mipmaps[0].width, and any
// uploader that touches the clone (preview initTexture, a residency re-upload, the frame's own
// texture bind) throws instead of drawing. It also covers the shared-Source case: detaching one
// package's texture nulls source.data for every texture that adopted the same Source object.
export function texturePayloadIntact(texture) {
  if (!texture || !texture.isTexture) return false;
  if (texture.isCompressedTexture) {
    const mipmaps = texture.mipmaps;
    return Array.isArray(mipmaps) && mipmaps.length > 0 && mipmaps.every((mip) => {
      const payload = mip && (mip.data ?? mip);
      return Number(mip?.width) > 0 && Number(mip?.height) > 0
        && Number(payload?.byteLength) > 0;
    });
  }
  const data = texture.source && texture.source.data;
  if (!data) return false;
  const width = Number(data.width) || Number(data.naturalWidth) || Number(data.videoWidth) || 0;
  const height = Number(data.height) || Number(data.naturalHeight) || Number(data.videoHeight) || 0;
  // A closed ImageBitmap remains truthy but browsers set its dimensions to zero. Do not adopt
  // that source over the fresh pixels from the current GLB parse.
  const hasDimensions = ['width', 'height', 'naturalWidth', 'naturalHeight', 'videoWidth', 'videoHeight']
    .some((key) => Number.isFinite(Number(data[key])));
  if (hasDimensions && (width <= 0 || height <= 0)) return false;
  const pixels = data.data;
  if ((ArrayBuffer.isView(pixels) || pixels instanceof ArrayBuffer) && pixels.byteLength === 0) {
    return false;
  }
  return true;
}


// Admission draws retain a texture's CPU chain across the bind. Detach and the
// shared-source release both empty mipmaps after a proven upload; a bind that
// still has to upload (copied mark, fresh properties, version bump) must keep
// the bytes until that draw returns.
const textureUploadLeases = new WeakMap();

export function retainTextureUploadLease(texture) {
  if (!texture || texture.isTexture !== true) return () => {};
  textureUploadLeases.set(texture, (textureUploadLeases.get(texture) || 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = (textureUploadLeases.get(texture) || 1) - 1;
    if (next <= 0) textureUploadLeases.delete(texture);
    else textureUploadLeases.set(texture, next);
  };
}

export function textureUploadLeased(texture) {
  return (textureUploadLeases.get(texture) || 0) > 0;
}

const userBindings = new WeakMap();
let hits = 0;
let misses = 0;
let sharedDecodesSaved = 0;
// Detach serial: bumped on every CPU-payload release the package-detach pending/rehydrate gates
// can see — this module's shared-source and per-user releases below, plus packageCpuDetach's
// manifest detaches (it imports the bump). A restore/admission consult captures the serial at
// collect time: if it moved during the await window a release landed outside the collected
// pendings, so the consult must re-collect rather than present a bind on emptied payloads
// (W143-H1). Monotonic-only — consumers compare values, never the count itself.
let packageDetachSerial = 0;

/** Record one covered CPU-payload release. Bump once per emptied user/record — never on
 * rehydrate or no-op paths, or a consult's own refills would re-arm its race check. */
export function bumpPackageDetachSerial() {
  packageDetachSerial += 1;
}

/** The current detach serial — strictly greater after any covered payload release. */
export function packageDetachSerialNow() {
  return packageDetachSerial;
}

// One content record owns the shared decode and every registered sampler view.
// A reset can reuse a key. The old texture must never release the new owner.
function sharedFor(key) {
  return sourceByKey.get(`content:${key}`)?.sharedEntry;
}

function beginSharing(key, texture) {
  const source = ensureSource(`content:${key}`, key, 'shared');
  return source.sharedEntry = { key, owner: texture, users: new Set(), releasedUsers: new Set() };
}

function pruneSource(source) {
  // Restore providers serve live views. An in-flight refill retains its own source
  // until it finishes and must not take ownership of future views of this key.
  if (!source || source.entries.size || source.sharedEntry) return;
  if (sourceByKey.get(source.sourceKey) === source) sourceByKey.delete(source.sourceKey);
}

function releaseUser(texture) {
  const entry = userBindings.get(texture);
  if (!entry) return;
  userBindings.delete(texture);
  entry.users.delete(texture);
  entry.releasedUsers.delete(texture);
  if (entry.users.size) {
    if (entry.owner === texture) entry.owner = entry.users.values().next().value;
    return;
  }
  const source = sourceByKey.get(`content:${entry.key}`);
  if (source?.sharedEntry !== entry) return;
  source.sharedEntry = null;
  pruneSource(source);
}

function onTextureDisposed({ target }) {
  target.removeEventListener('dispose', onTextureDisposed);
  releaseUser(target);
  noteBankTextureDisposed(target);
}

function adoptUser(entry, key, texture) {
  if (userBindings.get(texture) !== entry) releaseUser(texture);
  entry.users.add(texture);
  (texture.userData ??= {})[SHARED_SOURCE_KEY] = key;
  userBindings.set(texture, entry);
  texture.addEventListener('dispose', onTextureDisposed);
  return texture;
}

export function sharedImageSourceEntry(texture) {
  const entry = userBindings.get(texture);
  return entry && sharedFor(entry.key) === entry ? entry : null;
}

/**
 * Register a freshly decoded texture as the content owner for `key`. When an entry already
 * exists the decode was redundant — callers should prefer `sharedImageTextureFor` first — but a
 * race between two parsers can still deliver one, in which case the redundant texture is adopted
 * as an ordinary user and a tracked clone is returned.
 */
export function claimSharedImageTexture(key, texture) {
  if (!key || !texture) return texture;
  let entry = sharedFor(key);
  if (!entry) {
    misses++;
    entry = beginSharing(key, texture);
    return adoptUser(entry, key, texture);
  }
  hits++;
  // Two parsers can decode identical bytes concurrently: the first claim owns the entry, the
  // second's decode is redundant. Adopt a clone of the OWNER — sharing the first decode's
  // THREE.Source is the whole point — and retire the duplicate so it can never upload a second
  // copy of the same pixels.
  if (!texturePayloadIntact(entry.owner)) {
    // The owner's CPU payload was released by the package-detach residency pass (or its shared
    // Source was): cloning it now would mint an uploadable-looking texture with empty mips that
    // crashes the first uploader. Keep this decode — it has real bytes — instead of retiring it,
    // and promote it to owner so later hits share its source again instead of re-decoding.
    entry.owner = texture;
    entry.source = texture.source;
    return adoptUser(entry, key, texture);
  }
  const clone = entry.owner.clone();
  try { texture.dispose(); } catch { /* a never-rendered decode has no GPU entry to remove */ }
  return adoptUser(entry, key, clone);
}

/**
 * Post-parse adoption for textures the official loader already decoded: point `texture` at the
 * entry's canonical THREE.Source instead of its own duplicate image. Source is the only
 * GPU-identity key (three caches uploads per Source), so the swap dedupes the upload while every
 * document keeps its own Texture — its own colorSpace, wrap, filter, flipY — untouched. The
 * orphaned per-parse source was never rendered, so it uploads nothing.
 */
export function adoptTextureImageSource(key, texture) {
  if (!key || !texture || !texture.isTexture) return texture;
  let entry = sharedFor(key);
  if (!entry) {
    misses++;
    entry = beginSharing(key, texture);
    return adoptUser(entry, key, texture);
  }
  hits++;
  if (!entry.source) entry.source = entry.owner.source;
  // Adopting a detached source hands the texture a null payload; keep the freshly decoded source
  // this document already holds. Once rehydrate refills the owner the swap is safe again.
  if (texture.source !== entry.source && texturePayloadIntact(entry.owner)) texture.source = entry.source;
  return adoptUser(entry, key, texture);
}

/** Returns a tracked clone of the cached decode for `key`, or null when no entry exists. */
export function sharedImageTextureFor(key) {
  const entry = key && sharedFor(key);
  if (!entry) return null;
  // A detached owner clones to empty mips/source — treat the dead payload as a miss so the
  // caller decodes real bytes instead of handing a crash to the next uploader.
  if (!texturePayloadIntact(entry.owner)) return null;
  hits++;
  const clone = entry.owner.clone();
  // This lookup happens before decode in both runtime callers. Other hits can arrive after a
  // duplicate image was already decoded, so counting every hit as a saved decode overstates it.
  sharedDecodesSaved++;
  return adoptUser(entry, key, clone);
}

/**
 * Parser `sourceCache` hits arrive as `texture.clone()` of an already-tracked texture — the
 * cloned userData carries SHARED_SOURCE_KEY. Re-adopting keeps the refcount honest for documents
 * that reference one image from several texture slots.
 */
export function adoptSharedImageSourceClone(texture) {
  const key = texture && texture.userData && texture.userData[SHARED_SOURCE_KEY];
  const entry = key && sharedFor(key);
  if (!entry) return texture;
  const entrySource = entry.source || entry.owner?.source;
  if (texture.source !== entrySource) return texture;
  return adoptUser(entry, key, texture);
}

export function sharedImageSourceUserCount(texture) {
  return sharedImageSourceEntry(texture)?.users.size ?? 0;
}

/**
 * Diagnostic row per live user of a texture's dedupe entry — the fields that feed three's
 * WebGLTextures upload cache key (a different key on a shared source forces a fresh upload).
 * Used by the admission-touch failure diagnostics; not on a hot path.
 */
export function sharedImageSourceUsers(texture) {
  const entry = sharedImageSourceEntry(texture);
  if (!entry) return null;
  return [...entry.users].map((user) => ({
    uuid: user.uuid && user.uuid.slice(0, 8),
    name: user.name || '',
    owner: user === entry.owner,
    colorSpace: user.colorSpace,
    flipY: user.flipY,
    wrapS: user.wrapS,
    wrapT: user.wrapT,
    magFilter: user.magFilter,
    minFilter: user.minFilter,
    anisotropy: user.anisotropy,
    internalFormat: user.internalFormat ?? null,
    format: user.format ?? null,
    type: user.type,
    generateMipmaps: user.generateMipmaps,
    premultiplyAlpha: user.premultiplyAlpha,
    unpackAlignment: user.unpackAlignment,
    mipmaps: Array.isArray(user.mipmaps) ? user.mipmaps.length : -1,
    version: user.version,
  }));
}

export function sharedImageStats() {
  let users = 0, entries = 0;
  for (const { sharedEntry } of sourceByKey.values()) {
    if (!sharedEntry) continue;
    entries++;
    users += sharedEntry.users.size;
  }
  return { entries, users, hits, misses, sharedDecodesSaved };
}

function ensureSource(sourceKey, contentKey, kind = 'texture') {
  let source = sourceByKey.get(sourceKey);
  if (!source) {
    source = {
      sourceKey,
      contentKey,
      kind,
      entries: new Set(),
      providers: new Map(),
      refilling: null,
      refreshEpoch: 0,
      freedPayloads: new WeakSet(),
      closedPayloads: new WeakSet(),
      stats: { refills: 0, restoredTextures: 0, restoredBytes: 0, mismatches: 0 },
      sharedEntry: null,
    };
    sourceByKey.set(sourceKey, source);
  }
  return source;
}

function entryUsable(entry, allowDetachedGpuReuse) {
  if (!entry || !entry.texture || entry.disposed) return false;
  if (texturePayloadIntact(entry.texture)) return true;
  if (allowDetachedGpuReuse === false) return false;
  return entry.gpuResidentGeneration >= 0
    && entry.gpuResidentGeneration === currentResidencyContextGeneration();
}

function removeEntryFromMaps(entry) {
  if (!entry) return;
  const set = entriesByLogicalKey.get(entry.bankKey);
  if (set) {
    set.delete(entry);
    if (set.size === 0) entriesByLogicalKey.delete(entry.bankKey);
  }
  if (entry.source) {
    entry.source.entries.delete(entry);
    pruneSource(entry.source);
  }
  if (bankByKey.get(entry.bankKey) === entry) bankByKey.delete(entry.bankKey);
  if (entry.manifestRef && Number.isInteger(entry.manifestRef.manifestId) && Number.isInteger(entry.ordinal)) {
    const key = `${entry.manifestRef.manifestId}:${entry.ordinal}`;
    if (ordinalEntries.get(key) === entry) ordinalEntries.delete(key);
  }
}

function finalizeEntryDispose(entry) {
  if (!entry || entry.disposed) return;
  if (entry.refCount > 0 || entry.sectorPinCount > 0) {
    stats.disposalsDeferred += 1;
    return;
  }
  // Attached package/static/shared views are disposed by their owning resource, not by the
  // bank's canonical reference count. Pins simply release them back to their owner.
  if (!entry.canonical) return;
  entry.disposed = true;
  removeEntryFromMaps(entry);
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

function registerEntryInMaps(entry) {
  entryByTexture.set(entry.texture, entry);
  entry.texture.addEventListener?.('dispose', onTextureDisposed);
  let set = entriesByLogicalKey.get(entry.bankKey);
  if (!set) {
    set = new Set();
    entriesByLogicalKey.set(entry.bankKey, set);
  }
  set.add(entry);
  entry.source.entries.add(entry);
  if (entry.manifestRef && Number.isInteger(entry.manifestRef.manifestId) && Number.isInteger(entry.ordinal)) {
    ordinalEntries.set(`${entry.manifestRef.manifestId}:${entry.ordinal}`, entry);
  }
}

function createEntry(texture, options, sharedKey) {
  const contentKey = options.contentKey || sharedKey || `texture:${texture.uuid}`;
  const samplerKey = options.samplerKey ?? textureSamplerKey(texture);
  const colorSpace = options.colorSpace ?? (texture.colorSpace || '');
  const bankKey = makeTextureBankKey(contentKey, samplerKey, colorSpace);
  const sourceKey = options.sourceKey || (sharedKey ? `content:${sharedKey}` : `content:${contentKey}`);
  const source = ensureSource(sourceKey, contentKey, options.kind || (sharedKey ? 'shared' : 'texture'));
  const img = texture.image;
  const entry = {
    bankKey,
    contentKey,
    samplerKey,
    colorSpace,
    sourceKey,
    source,
    texture,
    refCount: 0,
    sectorPinCount: 0,
    gpuResidentGeneration: -1,
    disposed: false,
    originalDispose: null,
    canonical: false,
    detachable: options.detachable === true,
    kind: options.kind || (sharedKey ? 'shared' : 'texture'),
    manifestRef: options.manifestRef ? Object.freeze({ ...options.manifestRef }) : null,
    manifestRefs: new Map(),
    ordinal: Number.isInteger(options.ordinal) ? options.ordinal : null,
    detached: false,
    detachedByShared: false,
    freedBytes: 0,
    detachedAt: -1,
    restoredAt: -1,
    compressed: texture.isCompressedTexture === true,
    format: texture.format ?? null,
    width: Number(img?.width) || 0,
    height: Number(img?.height) || 0,
    name: texture.name || '',
    hadMipmaps: Array.isArray(texture.mipmaps) && texture.mipmaps.length > 0,
    hadSourceData: texture.isCompressedTexture !== true && !!(texture.source && texture.source.data),
    uploadProof: null,
    deviceProof: null,
    proofEpoch: 0,
    evicted: false,
    sharedKey: sharedKey || null,
    staticUrl: options.staticUrl || null,
  };
  if (entry.manifestRef) entry.manifestRefs.set(entry.manifestRef.manifestId, entry.manifestRef);
  return entry;
}

function attachProvider(source, provider) {
  if (!source || !provider || !provider.key) return;
  source.providers.set(provider.key, provider);
}

export function attachBankSourceProvider(sourceOrEntry, provider) {
  const source = sourceOrEntry?.source
    || (typeof sourceOrEntry === 'string' ? sourceByKey.get(sourceOrEntry) : sourceOrEntry);
  if (source) attachProvider(source, provider);
}

export function listDetachedBankTextures() {
  const out = [];
  for (const set of entriesByLogicalKey.values()) {
    for (const entry of set) {
      if (!entry || entry.disposed || entry.evicted) continue;
      if (isBankTextureDetached(entry.texture)) out.push(entry.texture);
    }
  }
  return out;
}

/**
 * Register one live texture view with the bank. Package manifests, source-GLB manifests and
 * static-image sources call this; the bank then owns that texture's release/upload/restore state.
 */
export function registerBankTexture(texture, options = {}) {
  if (!texture || texture.isTexture !== true) return null;
  const sharedKey = options.sharedKey
    ?? (texture.userData && texture.userData.spacefaceSharedImageSourceKey)
    ?? null;
  let entry = entryByTexture.get(texture);
  if (entry && entry.evicted) {
    entryByTexture.delete(texture);
    entry = null;
  }
  if (entry && entry.disposed) {
    entryByTexture.delete(texture);
    entry = null;
  }
  if (entry) {
    if (options.detachable === true) entry.detachable = true;
    if (options.manifestRef) {
      const ref = { ...options.manifestRef };
      entry.manifestRefs.set(ref.manifestId, ref);
      if (!entry.manifestRef) entry.manifestRef = ref;
    }
    if (Number.isInteger(options.ordinal)) entry.ordinal = options.ordinal;
    if (options.staticUrl) entry.staticUrl = options.staticUrl;
    if (sharedKey && !entry.sharedKey) entry.sharedKey = sharedKey;
    if (options.restore) attachProvider(entry.source, options.restore);
    return entry;
  }
  entry = createEntry(texture, options, sharedKey);
  registerEntryInMaps(entry);
  if (options.restore) attachProvider(entry.source, options.restore);
  stats.registrations += 1;
  return entry;
}

/** The bank entry registered for this exact texture object, or null. */
export function bankTextureEntryFor(texture) {
  return (texture && entryByTexture.get(texture)) || null;
}

/** Retire a disposed view from its source so a later refill never revives it. */
export function noteBankTextureDisposed(texture) {
  const entry = texture && entryByTexture.get(texture);
  if (!entry || entry.disposed) return false;
  if (entry.canonical && entry.refCount > 0) return false;
  entry.disposed = true;
  removeEntryFromMaps(entry);
  return true;
}

/** The bank entry for a manifest's (manifestId, ordinal) texture mark, or null. */
export function bankTextureEntryForMark(manifestId, ordinal) {
  if (!Number.isInteger(manifestId) || !Number.isInteger(ordinal)) return null;
  const entry = ordinalEntries.get(`${manifestId}:${ordinal}`);
  return entry && !entry.evicted && !entry.disposed ? entry : null;
}

export function bankTextureEntryForOrdinalMark(mark) {
  return mark && bankTextureEntryForMark(mark.manifestId, mark.ordinal);
}

/**
 * Look up a canonical bank texture for `(contentKey, samplerKey, colorSpace)`.
 * On a hit, increments the entry's refcount and returns the canonical texture directly.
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
  if (options.restore) attachProvider(entry.source, options.restore);
  return entry.texture;
}

// In-flight canonical acquisitions, keyed by the same bank key as settled entries. Two packages
// that reach the bank for one compatible (content, sampler, colour) view while the leader is
// still transcoding join the leader instead of paying a second decode; incompatible views use
// different keys and never join. The first tracker owns the slot until its promise settles.
const pendingAcquisitions = new Map();

/** The in-flight leader promise for one bank key, or null. Joining counts one bank join. */
export function pendingCanonicalBankAcquisition(contentKey, samplerKey = 'default', colorSpace = '') {
  const bankKey = makeTextureBankKey(contentKey, samplerKey, colorSpace);
  if (!bankKey) return null;
  const pending = pendingAcquisitions.get(bankKey);
  if (pending) stats.joins += 1;
  return pending || null;
}

/** Publish one acquisition as the joinable leader for its bank key until it settles. */
export function trackCanonicalBankAcquisition(contentKey, samplerKey, colorSpace, promise) {
  const bankKey = makeTextureBankKey(contentKey, samplerKey, colorSpace);
  if (!bankKey || !promise) return promise;
  const existing = pendingAcquisitions.get(bankKey);
  if (existing && existing !== promise) return existing;
  pendingAcquisitions.set(bankKey, promise);
  const cleanup = () => {
    if (pendingAcquisitions.get(bankKey) === promise) pendingAcquisitions.delete(bankKey);
  };
  promise.then(cleanup, cleanup);
  return promise;
}

/**
 * Register a freshly decoded KTX2 texture under `(contentKey, samplerKey, colorSpace)`.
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
    if (options.restore) attachProvider(existing.source, options.restore);
    if (options.keepCandidateOnHit !== true) {
      try { if (typeof texture.dispose === 'function') texture.dispose(); } catch (_) {}
    }
    return existing.texture;
  }
  let entry = entryByTexture.get(texture);
  if (!entry) {
    entry = createEntry(texture, {
      ...options,
      contentKey,
      samplerKey,
      colorSpace,
      sourceKey: options.sourceKey || `content:${contentKey}`,
      kind: options.kind || 'ktx2',
      detachable: options.detachable === true,
    }, (texture.userData && texture.userData.spacefaceSharedImageSourceKey) || null);
    registerEntryInMaps(entry);
    stats.registrations += 1;
  }
  // A canonical replacement takes over the lookup slot; a dead old generation is detached
  // from the lookup but its live texture object keeps its own bookkeeping.
  entry.canonical = true;
  entry.refCount += 1;
  wrapBankTextureDispose(entry);
  if (options.restore) attachProvider(entry.source, options.restore);
  bankByKey.set(bankKey, entry);
  return texture;
}

function markResidentProof(entry, renderer, device) {
  const generation = currentResidencyContextGeneration();
  entry.gpuResidentGeneration = generation;
  entry.proofEpoch += 1;
  if (device) entry.deviceProof = { deviceId: device.id, generation, proofEpoch: entry.proofEpoch };
  if (renderer) entry.uploadProof = captureCompressedUploadProof(entry.texture, renderer, entry);
  return entry;
}

/**
 * Record that this bank texture is proven uploaded on the current WebGL context generation.
 * Rejects an upload from an obsolete device lifetime so stale work cannot clear or overwrite
 * the state published by a restored device.
 */
export function markBankTextureGpuResident(texture, renderer = null) {
  const entry = texture && entryByTexture.get(texture);
  if (!entry || entry.disposed || entry.evicted) return false;
  if (renderer) {
    const device = deviceRecord(renderer);
    if (device) {
      if (!deviceRecordCurrent(renderer, device)) {
        stats.staleUploads += 1;
        return false;
      }
      if (entry.restoredAt >= 0 && entry.restoredAt > device.generation) {
        stats.staleUploads += 1;
        return false;
      }
    }
    markResidentProof(entry, renderer, device);
    return true;
  }
  entry.gpuResidentGeneration = currentResidencyContextGeneration();
  entry.proofEpoch += 1;
  return true;
}

/** Clear GPU-resident proof when a texture is refilled or re-marked dirty for re-upload. */
export function clearBankTextureGpuResident(texture, token = null) {
  const entry = texture && entryByTexture.get(texture);
  if (!entry) return false;
  if (token && Number.isInteger(token.proofEpoch) && entry.proofEpoch !== token.proofEpoch) {
    // Newer upload proof arrived after the stale worker captured its token: refuse to clear it.
    stats.staleUploads += 1;
    return false;
  }
  entry.gpuResidentGeneration = -1;
  return true;
}

/** True when this texture is a bank-managed canonical texture proven resident on the live context. */
export function isBankTextureGpuResident(texture) {
  const entry = texture && entryByTexture.get(texture);
  if (!entry || entry.disposed || entry.evicted) return false;
  return entry.gpuResidentGeneration >= 0
    && entry.gpuResidentGeneration === currentResidencyContextGeneration();
}

/** Current live refcount for a canonical bank texture (0 if not bank-tracked). */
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

// ---------------------------------------------------------------------------
// Shared payload release, upload proof and restore (single owner: this module)
// ---------------------------------------------------------------------------

function sharedPayloadMissingForEntry(entry) {
  if (!entry || !entry.texture) return true;
  if (entry.texture.isCompressedTexture === true || entry.texture.isCompressedArrayTexture === true) {
    const mips = entry.texture.mipmaps;
    return !(Array.isArray(mips) && mips.length > 0 && mips[0] && Number(mips[0].width) > 0);
  }
  return !(entry.texture.source && entry.texture.source.data);
}

export function isBankTextureDetached(texture) {
  const entry = texture && entryByTexture.get(texture);
  if (!entry || entry.disposed || entry.evicted) return false;
  if (entry.detached) {
    if (!entry.sharedKey || entry.detachedByShared !== true) return true;
    const shared = sharedImageSourceEntry(texture);
    if (!shared) return true;
    if (shared.sourceReleased === true) return sharedPayloadMissingForEntry(entry);
    if (shared.releasedUsers && shared.releasedUsers.has(texture)) return true;
    return sharedPayloadMissingForEntry(entry);
  }
  if (entry.sharedKey) {
    const shared = sharedImageSourceEntry(texture);
    if (shared && shared.sourceReleased === true) return sharedPayloadMissingForEntry(entry);
    if (shared && shared.releasedUsers && shared.releasedUsers.has(texture)) return true;
  }
  return false;
}

export function bankTextureDetachCovers(texture) {
  const entry = texture && entryByTexture.get(texture);
  return !!entry && !entry.disposed && !entry.evicted && entry.detachable === true && !entry.evicted;
}

/** Mirrors three's setTexture2D upload gate for a CPU-released bank texture. */
export function bankTextureUploadPending(texture, properties) {
  if (!isBankTextureDetached(texture)) return false;
  if (texture.isRenderTargetTexture === true || texture.isExternalTexture === true) return false;
  if (!(texture.version > 0)) return false;
  const props = properties && typeof properties.get === 'function'
    ? properties.get(texture)
    : null;
  if (!props || props.__version !== texture.version) return true;
  const entry = entryByTexture.get(texture);
  if (entry && entry.deviceProof && entry.deviceProof.generation !== currentResidencyContextGeneration()) {
    return true;
  }
  return false;
}

/** Whether any registered detached texture would re-enter the uploader on this properties store. */
export function hasDetachedBankTexturePending(properties) {
  for (const set of entriesByLogicalKey.values()) {
    for (const entry of set) {
      if (!entry || entry.disposed || entry.evicted || !isBankTextureDetached(entry.texture)) continue;
      if (bankTextureUploadPending(entry.texture, properties)) return true;
    }
  }
  return false;
}

function payloadBytes(value) {
  if (!value || typeof value !== 'object') return 0;
  if (Number.isFinite(value.byteLength)) return value.byteLength;
  const inner = value.data;
  if (inner && Number.isFinite(inner.byteLength)) return inner.byteLength;
  if (Number.isFinite(value.width) && Number.isFinite(value.height)) {
    return value.width * value.height * 4;
  }
  return 0;
}

function detachEntryPayload(entry, renderer = null, device = null) {
  const texture = entry.texture;
  const source = entry.source;
  let freed = 0;
  let released = false;
  const hasMipChain = Array.isArray(texture.mipmaps) && texture.mipmaps.length > 0;
  if (hasMipChain) {
    released = true;
    if (renderer) {
      entry.proofEpoch += 1;
      entry.gpuResidentGeneration = currentResidencyContextGeneration();
      if (device) entry.deviceProof = {
        deviceId: device.id,
        generation: currentResidencyContextGeneration(),
        proofEpoch: entry.proofEpoch,
      };
      if (texture.isCompressedTexture === true) {
        entry.uploadProof = captureCompressedUploadProof(texture, renderer, entry);
      }
    } else {
      entry.gpuResidentGeneration = currentResidencyContextGeneration();
      entry.proofEpoch += 1;
      if (texture.isCompressedTexture === true) entry.uploadProof = null;
    }
    for (const mip of texture.mipmaps) {
      const payload = mip && (mip.data ?? mip);
      if (payload && !source.freedPayloads.has(payload)) {
        source.freedPayloads.add(payload);
        freed += payloadBytes(payload);
      }
    }
    texture.mipmaps = [];
  }
  const texSource = texture.source;
  if (texSource && texSource.data && entry.compressed !== true) {
    released = true;
    const payload = texSource.data;
    if (payload && !source.freedPayloads.has(payload)) {
      source.freedPayloads.add(payload);
      freed += payloadBytes(payload);
    }
    if (payload && !source.closedPayloads.has(payload)) {
      source.closedPayloads.add(payload);
      try { if (typeof payload.close === 'function') payload.close(); } catch (_) {}
    }
    texSource.data = null;
    // An adopted sibling sharing the exact Source object loses its source payload too.
    for (const other of source.entries) {
      if (!other || other === entry || other.disposed || other.evicted) continue;
      if (other.texture && other.texture.source === texSource && other.hadSourceData !== false) {
        other.detached = true;
        other.detachedByShared = true;
        other.detachedAt = currentResidencyContextGeneration();
      }
    }
  }
  return { freed, released };
}

/**
 * Release one registered texture's CPU payload. This is the one release decision point:
 * package manifests, static images and dedupe callers all route here.
 */
export function detachBankTexture(texture, renderer = null) {
  const entry = texture && entryByTexture.get(texture);
  if (!entry || !entry.detachable || entry.disposed || entry.evicted) return false;
  if (textureUploadLeased(texture)) return false;
  const shared = entry.sharedKey ? (sharedImageSourceEntry(texture)) : null;
  if (shared && shared.users && shared.users.size > 1) {
    // Shared users each release through releaseSharedBankImageSource so one user's payload
    // release never empties chain records a live sibling still uploads from.
    return false;
  }
  let device = null;
  if (renderer) {
    device = deviceRecord(renderer);
    if (device && !deviceRecordCurrent(renderer, device)) {
      stats.staleUploads += 1;
      return false;
    }
    if (entry.restoredAt >= 0 && device && entry.restoredAt > device.generation) {
      stats.staleUploads += 1;
      return false;
    }
  }
  const { freed, released } = detachEntryPayload(entry, renderer, device);
  if (!released) return false;
  entry.detached = true;
  entry.detachedByShared = false;
  entry.detachedAt = currentResidencyContextGeneration();
  entry.freedBytes = freed;
  stats.detached += 1;
  bumpPackageDetachSerial();
  return true;
}

/**
 * Release shared canonical image payloads once every live, detach-covered user is resident.
 * The bank owns this decision now; imageSourceDedupe only exposes its registry to the bridge.
 */
export function releaseSharedBankImageSource(texture, isResident, isDetachCovered) {
  const key = (texture && texture.userData && texture.userData.spacefaceSharedImageSourceKey) || null;
  const entryRecord = sharedImageSourceEntry(texture);
  if (!entryRecord) return false;
  const sharedKey = entryRecord.key || key;
  if (!sharedKey) return false;
  const sourceKey = `content:${sharedKey}`;
  const source = ensureSource(sourceKey, sharedKey, 'shared');


  const resident = typeof isResident === 'function' ? isResident : () => false;
  const covered = typeof isDetachCovered === 'function' ? isDetachCovered : () => true;
  const canonicalSource = entryRecord.source || entryRecord.owner?.source || null;

  // Register every live dedupe user as a distinct bank view of the same immutable source.
  for (const user of entryRecord.users) {
    if (!user || !user.isTexture) continue;
    if (!entryByTexture.get(user)) {
      registerBankTexture(user, {
        contentKey: sharedKey,
        sourceKey,
        kind: 'shared',
        detachable: true,
        sharedKey,
      });
    }
  }

  let allResident = true;
  let uncoveredSharesSource = false;
  for (const user of [...entryRecord.users]) {
    if (!user || !user.isTexture) continue;
    const entry = entryByTexture.get(user);
    if (entry && (entry.disposed || entry.evicted)) continue;
    if (!resident(user)) { allResident = false; continue; }
    if (!covered(user)) {
      if (canonicalSource && user.source === canonicalSource) uncoveredSharesSource = true;
      continue;
    }
    if (textureUploadLeased(user)) { allResident = false; continue; }
    if (Array.isArray(user.mipmaps) && user.mipmaps.length > 0) {
      user.mipmaps = [];
      entryRecord.releasedUsers.add(user);
      if (entry) {
        entry.detached = true;
        entry.detachedByShared = true;
        entry.detachedAt = currentResidencyContextGeneration();
      }
      bumpPackageDetachSerial();
    } else if (entryRecord.releasedUsers.has(user) && entry) {
      entry.detached = true;
      entry.detachedByShared = true;
    }
  }
  if (!allResident || uncoveredSharesSource || entryRecord.sourceReleased === true) return false;

  const owner = entryRecord.owner;
  const payload = owner && owner.isCompressedTexture === true
    ? null
    : canonicalSource && canonicalSource.data;
  if (payload) {
    try { if (typeof payload.close === 'function') payload.close(); } catch (_) {}
    if (canonicalSource) canonicalSource.data = null;
  }
  entryRecord.sourceReleased = true;
  for (const entry of source.entries) {
    if (!entry || entry.disposed || entry.evicted) continue;
    if (entry.texture && canonicalSource && entry.texture.source === canonicalSource
        && entry.hadSourceData !== false) {
      entry.detached = true;
      entry.detachedByShared = true;
      entry.detachedAt = currentResidencyContextGeneration();
    }
    if (entry.texture && (entry.texture.isCompressedTexture || entry.texture.isCompressedArrayTexture)
        && sharedPayloadMissingForEntry(entry)) {
      entry.detached = true;
      entry.detachedByShared = true;
      entry.detachedAt = currentResidencyContextGeneration();
    }
  }
  bumpPackageDetachSerial();
  return true;
}

// ---- Donor validation / refill application (moved out of packageCpuDetach) ----

function textureFingerprint(resource) {
  if (!resource || resource.isTexture !== true) return null;
  const image = resource.image;
  return {
    compressed: resource.isCompressedTexture === true,
    format: resource.format ?? null,
    name: resource.name || '',
    width: Number(image && image.width) || 0,
    height: Number(image && image.height) || 0,
  };
}

export function bankTextureRefillPayloadShape(texture) {
  const sourceData = texture?.source?.data || null;
  const sourcePixels = sourceData?.data || null;
  const mips = Array.isArray(texture?.mipmaps) ? texture.mipmaps : [];
  return {
    sourceDataPresent: !!sourceData,
    sourceDataType: sourceData?.constructor?.name || null,
    sourceWidth: Number(sourceData?.width) || 0,
    sourceHeight: Number(sourceData?.height) || 0,
    sourceDataByteLength: Number(sourceData?.byteLength) || 0,
    sourcePixelsType: sourcePixels?.constructor?.name || null,
    sourcePixelsByteLength: Number(sourcePixels?.byteLength ?? sourceData?.byteLength) || 0,
    mipCount: mips.length,
    mipLevels: mips.slice(0, 8).map((mip) => {
      const payload = mip && (mip.data ?? mip);
      return {
        payloadType: payload?.constructor?.name || null,
        width: Number(mip?.width) || 0,
        height: Number(mip?.height) || 0,
        byteLength: Number(payload?.byteLength) || 0,
      };
    }),
  };
}

function hasTextureRefillPayload(entry, texture) {
  if (!texture) return false;
  const shape = bankTextureRefillPayloadShape(texture);
  if (entry.hadSourceData && (!shape.sourceDataPresent
      || shape.sourceWidth <= 0 || shape.sourceHeight <= 0)) return false;
  const sourceBytes = texture.source?.data?.data ?? texture.source?.data;
  if (ArrayBuffer.isView(sourceBytes) && sourceBytes.byteLength === 0) return false;
  if ((sourceBytes instanceof ArrayBuffer
      || Object.prototype.toString.call(sourceBytes) === '[object ArrayBuffer]')
      && sourceBytes.byteLength === 0) return false;
  if ((entry.hadMipmaps || entry.compressed) && shape.mipCount === 0) return false;
  if (entry.compressed || entry.hadMipmaps) {
    const mips = Array.isArray(texture.mipmaps) ? texture.mipmaps : [];
    if (mips.some((mip) => {
      const payload = mip && (mip.data ?? mip);
      return !(Number(mip?.width) > 0 && Number(mip?.height) > 0
        && Number(payload?.byteLength) > 0);
    })) return false;
  }
  return true;
}

function textureRefillMismatchReason(entry, donor, strictName) {
  const fp = textureFingerprint(donor);
  if (!fp) return 'ordinal-donor-missing';
  if (fp.compressed !== entry.compressed || fp.format !== entry.format
      || (strictName && fp.name !== entry.name)) {
    return 'ordinal-donor-shape-mismatch';
  }
  if (!hasTextureRefillPayload(entry, donor)) return 'ordinal-donor-cpu-payload-missing';
  if ((entry.width > 0 && fp.width !== entry.width)
      || (entry.height > 0 && fp.height !== entry.height)) return 'ordinal-donor-shape-mismatch';
  return null;
}

function textureRefillMismatch(entry, donor, reason) {
  const ref = entry.manifestRef || {};
  return {
    manifestId: ref.manifestId ?? null,
    contentHash: ref.contentHash || null,
    assetId: ref.assetId || entry.source?.assetId || null,
    textureOrdinal: entry.ordinal,
    name: entry.name || null,
    reason,
    expected: {
      compressed: entry.compressed,
      format: entry.format,
      width: entry.width,
      height: entry.height,
      hadMipmaps: entry.hadMipmaps,
      hadSourceData: entry.hadSourceData,
    },
    actual: {
      fingerprint: textureFingerprint(donor),
      payload: bankTextureRefillPayloadShape(donor),
    },
  };
}

function recordManifestTextureMismatch(entry) {
  const id = entry.manifestRef?.manifestId;
  if (!Number.isInteger(id)) return;
  let row = manifestTextures.get(id);
  if (!row) {
    row = { restores: 0, restoredTextures: 0, restoredBytes: 0, mismatches: 0 };
    manifestTextures.set(id, row);
  }
  row.mismatches += 1;
}

function recordManifestTextureRestore(entry, bytes) {
  const id = entry.manifestRef?.manifestId;
  if (!Number.isInteger(id)) return;
  let row = manifestTextures.get(id);
  if (!row) {
    row = { restores: 0, restoredTextures: 0, restoredBytes: 0, mismatches: 0 };
    manifestTextures.set(id, row);
  }
  row.restoredTextures += 1;
  row.restoredBytes += bytes;
}

function applyDonorToEntry(entry, donor, usedDonors) {
  const texture = entry.texture;
  const directMips = !usedDonors.has(donor);
  if (entry.hadMipmaps || entry.compressed) {
    texture.mipmaps = directMips ? donor.mipmaps : donor.mipmaps.slice();
    usedDonors.add(donor);
  }
  if (entry.hadSourceData && texture.source) {
    texture.source.data = donor.source ? donor.source.data : null;
  }
  const shared = entry.sharedKey
    ? (sharedImageSourceEntry(texture))
    : null;
  if (shared) {
    shared.releasedUsers?.delete(texture);
    if (shared.sourceReleased === true) shared.sourceReleased = false;
  }
  if (!bankUploadProofStillCurrent(texture, entry.uploadProof)) texture.needsUpdate = true;
  entry.uploadProof = null;
  entry.detached = false;
  entry.detachedByShared = false;
  entry.restoredAt = currentResidencyContextGeneration();
  entry.detachedAt = -1;
  const bytes = entry.freedBytes || 0;
  entry.freedBytes = 0;
  entry.source.stats.restoredTextures += 1;
  entry.source.stats.restoredBytes += bytes;
  stats.restored += 1;
  recordManifestTextureRestore(entry, bytes);
  return bytes;
}

function applyDonorsToSource(source, donors, meta, receipt) {
  if (!source || source.refreshEpoch !== meta.token) return;
  if (meta.generation !== currentResidencyContextGeneration()) return;
  const snapshot = [...source.entries].filter((entry) => entry
    && entry.detached && !entry.evicted && !entry.disposed);
  if (snapshot.length === 0) return;
  const usedDonors = new Set();
  const strictManifestId = meta.strictManifestId ?? null;
  for (const entry of snapshot) {
    if (!entry || entry.evicted || entry.disposed || !entry.detached) continue;
    const donor = donors ? donors.get(entry.contentKey) : null;
    const strictName = strictManifestId !== null
      && entry.manifestRef && entry.manifestRef.manifestId === strictManifestId;
    const reason = donor
      ? textureRefillMismatchReason(entry, donor, strictName)
      : 'ordinal-donor-missing';
    if (reason) {
      receipt.textureMismatches.push(textureRefillMismatch(entry, donor, reason));
      receipt.mismatches += 1;
      source.stats.mismatches += 1;
      recordManifestTextureMismatch(entry);
      continue;
    }
    const bytes = applyDonorToEntry(entry, donor, usedDonors);
    receipt.textures += 1;
    receipt.bytes += bytes;
  }
}

function emptyRefillReceipt() {
  return {
    skipped: true,
    packages: 0,
    textures: 0,
    geometries: 0,
    bytes: 0,
    errors: [],
    geometryMismatches: [],
    textureMismatches: [],
    mismatches: 0,
  };
}

async function runSourceProviders(source, options, receipt, packageKeys) {
  const entries = [...source.entries].filter((entry) => entry
    && entry.detached && !entry.evicted && !entry.disposed);
  if (entries.length === 0) return receipt;
  receipt.skipped = false;
  const generation = currentResidencyContextGeneration();
  if (source.refilling) {
    if (source.refilling.generation === generation) {
      const prior = await source.refilling.promise;
      mergeReceipts(receipt, prior, packageKeys);
      receipt.packages = Math.max(receipt.packages, Number(prior.packages) || 0);
      return receipt;
    }
    // An old-generation refill is obsolete; it will reject itself when it resolves.
  }
  const token = ++source.refreshEpoch;
  for (const entry of entries) {
    clearBankTextureGpuResident(entry.texture, { proofEpoch: entry.proofEpoch });
  }
  const promise = (async () => {
    const local = emptyRefillReceipt();
    local.skipped = false;
    const providers = [...source.providers.values()].filter((provider) => provider
      && provider.isActive?.() !== false);
    for (const provider of providers) {
      let providerResult;
      try {
        providerResult = await provider.run({ source, generation, token, options });
      } catch (error) {
        local.errors.push({
          assetId: provider.assetId || source.contentKey || null,
          error: String(error && error.message || error),
        });
        continue;
      }
      const cleanup = typeof providerResult?.cleanup === 'function' ? providerResult.cleanup : null;
      try {
        if (providerResult?.evicted) continue;
        if (token !== source.refreshEpoch || generation !== currentResidencyContextGeneration()) {
          stats.staleRefills += 1;
          local.stale = true;
          return local;
        }
        if (packageKeys && provider.key) packageKeys.add(provider.key);
        local.packages = provider.key ? 1 : 0;
        const donors = providerResult?.donors instanceof Map ? providerResult.donors : new Map();
        source.stats.refills += 1;
        stats.sourceRefills += 1;
        applyDonorsToSource(source, donors, {
          generation,
          token,
          strictManifestId: Number.isInteger(provider.manifestId) ? provider.manifestId : null,
        }, local);
        return local;
      } finally {
        try { cleanup?.(); } catch (_) {}
      }
    }
    return local;
  })();
  source.refilling = { generation, token, promise };
  try {
    const result = await promise;
    mergeReceipts(receipt, result, packageKeys, true);
    return receipt;
  } finally {
    if (source.refilling && source.refilling.promise === promise) source.refilling = null;
  }
}

function mergeReceipts(target, source, packageKeys = null, preservePackages = false) {
  if (!source) return target;
  if (source.errors?.length) target.errors.push(...source.errors);
  if (source.geometryMismatches?.length) target.geometryMismatches.push(...source.geometryMismatches);
  if (source.textureMismatches?.length) target.textureMismatches.push(...source.textureMismatches);
  target.textures += Number(source.textures) || 0;
  target.geometries += Number(source.geometries) || 0;
  target.bytes += Number(source.bytes) || 0;
  target.mismatches += Number(source.mismatches) || 0;
  if (source.skipped === false) target.skipped = false;
  if (source.stale) target.stale = true;
  if (preservePackages) {
    target.packages = Math.max(target.packages, Number(source.packages) || 0);
  } else if (packageKeys) {
    // package count is applied by the caller through packageKeys
  } else {
    target.packages += Number(source.packages) || 0;
  }
}

/** Refill every detached source touched by `textures` (one refill per source). */
export async function refillBankTextures(textures, options = {}) {
  const yieldToMain = typeof options.yieldToMain === 'function' ? options.yieldToMain : null;
  const sources = new Set();
  const wanted = [];
  for (const texture of textures || []) {
    if (!texture || texture.isTexture !== true) continue;
    let entry = entryByTexture.get(texture);
    if (!entry && texture.userData?.spacefaceCpuDetach) {
      // A copied mark is not the manifest texture; refill its owning manifest source instead.
      entry = bankTextureEntryForOrdinalMark(texture.userData.spacefaceCpuDetach);
    }
    if (!entry || entry.evicted || entry.disposed) continue;
    if (!isBankTextureDetached(entry.texture)) continue;
    wanted.push(entry);
    sources.add(entry.source);
  }
  const receipt = emptyRefillReceipt();
  if (wanted.length === 0) {
    receipt.skipped = true;
    return receipt;
  }
  receipt.skipped = false;
  const packageKeys = new Set();
  for (const source of sources) {
    const sourceReceipt = await runSourceProviders(source, options, emptyRefillReceipt(), packageKeys);
    mergeReceipts(receipt, sourceReceipt, null, true);
    receipt.packages = Math.max(receipt.packages, sourceReceipt.packages || 0);
    if (yieldToMain) await yieldToMain();
  }
  receipt.packages = Math.max(receipt.packages, packageKeys.size);
  if (!receipt.packages && !receipt.errors.length && !receipt.textureMismatches.length) {
    receipt.skipped = true;
  }
  return receipt;
}

/**
 * Bank-side entry points used by package manifests that restore geometry and textures from one
 * decode. The manifest supplies already-decoded fresh textures; every release/validation/write
 * decision remains here.
 */
export function beginBankManifestTextureRefresh(manifest) {
  const tokens = new Map();
  if (!manifest || !Array.isArray(manifest.entries)) return tokens;
  const sources = new Set();
  for (const item of manifest.entries) {
    const entry = item && item.bankEntry;
    if (!entry || entry.evicted || entry.disposed) continue;
    sources.add(entry.source);
  }
  for (const source of sources) {
    const entries = [...source.entries].filter((entry) => entry
      && entry.detached && !entry.evicted && !entry.disposed);
    const token = ++source.refreshEpoch;
    tokens.set(source.sourceKey, token);
    for (const entry of entries) {
      clearBankTextureGpuResident(entry.texture, { proofEpoch: entry.proofEpoch });
    }
  }
  return tokens;
}

export function applyBankManifestTextureDonors(manifest, freshTextures, options = {}) {
  const receipt = emptyRefillReceipt();
  receipt.skipped = false;
  if (!manifest || manifest.evicted) {
    receipt.skipped = true;
    return receipt;
  }
  const tokens = options.tokens instanceof Map ? options.tokens : new Map();
  const generation = options.generation ?? currentResidencyContextGeneration();
  if (generation !== currentResidencyContextGeneration()) {
    stats.staleRefills += 1;
    receipt.stale = true;
    receipt.skipped = true;
    return receipt;
  }
  const sources = new Set();
  for (const item of manifest.entries || []) {
    const entry = item && item.bankEntry;
    if (entry && !entry.evicted && !entry.disposed) sources.add(entry.source);
  }
  for (const source of sources) {
    const token = tokens.get(source.sourceKey);
    if (!Number.isInteger(token) || token !== source.refreshEpoch) {
      stats.staleRefills += 1;
      receipt.stale = true;
      continue;
    }
    const donors = new Map();
    for (const item of manifest.entries || []) {
      const entry = item && item.bankEntry;
      if (!entry || entry.source !== source || entry.evicted || entry.disposed) continue;
      const donor = freshTextures ? freshTextures[item.ordinal] : null;
      if (donor) donors.set(entry.contentKey, donor);
    }
    applyDonorsToSource(source, donors, {
      generation,
      token,
      strictManifestId: manifest.manifestId,
    }, receipt);
  }
  return receipt;
}

export function dropBankManifestTextureRefs(manifest) {
  if (!manifest) return;
  const manifestId = manifest.manifestId;
  for (const item of manifest.entries || []) {
    const entry = item && item.bankEntry;
    if (!entry) continue;
    entry.manifestRefs?.delete(manifestId);
    if (entry.manifestRef && entry.manifestRef.manifestId === manifestId) {
      const next = entry.manifestRefs?.values?.().next?.().value || null;
      entry.manifestRef = next;
    }
    if (entry.manifestRefs && entry.manifestRefs.size === 0) {
      entry.evicted = true;
      for (const [key, provider] of entry.source.providers) {
        if (provider && provider.manifestId === manifestId) entry.source.providers.delete(key);
      }
      removeEntryFromMaps(entry);
    }
  }
  if (Number.isInteger(manifestId)) manifestTextures.delete(manifestId);
}

/** Refill compressed mips on a restored view from a sibling view of the same source. */
export function restoreBankCompressedMips(texture) {
  if (!texture || texture.isCompressedTexture !== true || texture.isCompressedArrayTexture === true) {
    return false;
  }
  const own = texture.mipmaps;
  if (Array.isArray(own) && own.length > 0 && own[0] && Number(own[0].width) > 0) return false;
  let entry = entryByTexture.get(texture);
  if (!entry) {
    const sharedKey = texture.userData && texture.userData.spacefaceSharedImageSourceKey;
    if (!sharedKey) return false;
    entry = registerBankTexture(texture, {
      contentKey: sharedKey,
      sourceKey: `content:${sharedKey}`,
      kind: 'shared',
      detachable: true,
      sharedKey,
    });
  }
  const source = entry.source;
  for (const other of source.entries) {
    if (!other || other === entry || !other.texture) continue;
    const donor = other.texture.mipmaps;
    if (!Array.isArray(donor) || donor.length === 0 || !donor[0] || !(Number(donor[0].width) > 0)) continue;
    texture.mipmaps = donor.slice();
    return true;
  }
  // Raw dedupe users may not have been registered until now; register and retry once.
  const sharedKey = entry.sharedKey || (texture.userData && texture.userData.spacefaceSharedImageSourceKey);
  const sharedEntry = sharedKey ? sharedImageSourceEntry(texture) : null;
  if (sharedEntry && sharedEntry.users) {
    for (const user of sharedEntry.users) {
      if (!user || user === texture || user.isCompressedTexture !== true) continue;
      const donor = user.mipmaps;
      if (!Array.isArray(donor) || donor.length === 0 || !donor[0] || !(Number(donor[0].width) > 0)) continue;
      texture.mipmaps = donor.slice();
      return true;
    }
  }
  return false;
}

/** Donor chain recovery for a clone carrying a copied manifest mark (same manifest ordinal). */
export function restoreBankCompressedMipsFromMark(texture) {
  if (!texture || (texture.isCompressedTexture !== true && texture.isCompressedArrayTexture !== true)) {
    return false;
  }
  const own = texture.mipmaps;
  if (Array.isArray(own) && own.length > 0 && own[0] && Number(own[0].width) > 0) return false;
  const mark = texture.userData && texture.userData.spacefaceCpuDetach;
  if (!mark) return false;
  const entry = bankTextureEntryForOrdinalMark(mark);
  const donor = entry && entry.texture;
  if (!donor || donor === texture) return false;
  const mips = donor.mipmaps;
  if (!Array.isArray(mips) || mips.length === 0 || !mips[0] || !(Number(mips[0].width) > 0)) return false;
  texture.mipmaps = mips.slice();
  return true;
}

/** Fail closed while a required texture still has no refilled CPU payload. */
export function assertBankTextureRefillReady(textures, receipt) {
  const mismatches = Array.isArray(receipt?.textureMismatches) ? receipt.textureMismatches : [];
  const errors = Array.isArray(receipt?.errors) ? receipt.errors : [];
  const unresolved = [];
  for (const texture of textures || []) {
    if (!isBankTextureDetached(texture)) continue;
    const mark = texture.userData?.spacefaceCpuDetach || null;
    const entry = entryByTexture.get(texture);
    const ref = entry?.manifestRef || mark || null;
    const manifestId = ref?.manifestId ?? null;
    const ordinal = Number.isInteger(ref?.ordinal) ? ref.ordinal
      : Number.isInteger(mark?.ordinal) ? mark.ordinal : entry?.ordinal ?? null;
    unresolved.push({
      uuid: texture.uuid || null,
      name: texture.name || null,
      manifestId,
      contentHash: ref?.contentHash || null,
      textureOrdinal: ordinal,
      assetId: ref?.assetId || entry?.source?.assetId || null,
      current: bankTextureRefillPayloadShape(texture),
    });
  }
  if (unresolved.length === 0) {
    return { ready: true, restoredTextures: receipt?.textures || 0 };
  }
  const unresolvedKeys = new Set(unresolved.map((row) => `${row.manifestId}:${row.textureOrdinal}`));
  const evidence = {
    errors,
    textureMismatches: mismatches.filter((row) => unresolvedKeys.has(`${row.manifestId}:${row.textureOrdinal}`)),
    unresolved,
  };
  const error = new Error(`Package texture CPU refill incomplete: ${JSON.stringify(evidence)}`);
  error.name = 'PackageTextureRefillError';
  error.code = 'SF_PACKAGE_TEXTURE_REFILL_INCOMPLETE';
  error.textureRefill = evidence;
  throw error;
}

export { assertBankTextureRefillReady as assertPackageTextureRefillReady };

// ---------------------------------------------------------------------------
// Static build-image sources (immutable URL + sampler/colour view)
// ---------------------------------------------------------------------------

export const PRESENTED_DETACH_TEXTURE_KEYS = Object.freeze([
  'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap',
  'lightMap', 'bumpMap', 'displacementMap', 'alphaMap',
]);

export function staticImagePayloadUrl(texture) {
  if (!texture || texture.isTexture !== true || texture.isCompressedTexture === true
      || texture.isVideoTexture === true || texture.isExternalTexture === true
      || texture.isRenderTargetTexture === true) return null;
  const data = texture.source && texture.source.data;
  if (!data || Object.prototype.toString.call(data) !== '[object HTMLImageElement]') return null;
  const src = typeof data.src === 'string' ? data.src : '';
  if (!src || src.startsWith('blob:') || src.startsWith('data:')) return null;
  let parsed = null;
  try { parsed = new URL(src, typeof location !== 'undefined' ? location.href : undefined); } catch { return null; }
  if (!parsed || !parsed.pathname.includes('/assets/')) return null;
  return parsed.href;
}

function staticImageDonor(texture, image) {
  return {
    isTexture: true,
    name: texture.name || '',
    format: texture.format ?? null,
    image,
    source: { data: image },
    mipmaps: [],
  };
}

function loadStaticImageElement(url) {
  return new Promise((resolve, reject) => {
    if (typeof Image !== 'function') {
      reject(new Error('Static image refill requires a DOM Image constructor'));
      return;
    }
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Static image refill failed: ${url}`));
    image.src = url;
  });
}

export function registerStaticBankImageTexture(texture, options = {}) {
  const url = staticImagePayloadUrl(texture);
  if (!url) return null;
  const contentKey = `static-image:${url}`;
  const existing = entryByTexture.get(texture);
  const providerKey = `static:${url}`;
  const loadImage = typeof options.loadImage === 'function' ? options.loadImage
    : (existing?.source?.providers?.get(providerKey)?.loadImage || loadStaticImageElement);
  const provider = {
    key: providerKey,
    assetId: texture.name || url,
    isActive: () => true,
    loadImage,
    async run() {
      const image = await loadImage(url);
      const donor = staticImageDonor(texture, image);
      return {
        donors: new Map([[contentKey, donor]]),
        cleanup: null,
      };
    },
  };
  return registerBankTexture(texture, {
    contentKey,
    sourceKey: `static-image:${url}`,
    kind: 'static',
    staticUrl: url,
    detachable: true,
    samplerKey: textureSamplerKey(texture),
    colorSpace: texture.colorSpace || '',
    manifestRef: { manifestId: null, contentHash: contentKey, assetId: texture.name || url, ordinal: 0 },
    ordinal: 0,
    restore: provider,
  });
}

export function detachBankStaticImageTextureIfResident(renderer, texture, options = {}) {
  if (!staticImagePayloadUrl(texture) || !(texture.version > 0)) return false;
  const properties = renderer && renderer.properties;
  const record = properties && typeof properties.get === 'function' ? properties.get(texture) : null;
  if (!record || record.__webglTexture === undefined || record.__version !== texture.version) return false;
  registerStaticBankImageTexture(texture, options);
  return detachBankTexture(texture, renderer);
}

export function detachBankStaticImageTexturesForMaterial(renderer, material, options = {}) {
  if (!material) return 0;
  const array = Array.isArray(material);
  const length = array ? material.length : 1;
  let released = 0;
  const one = (texture) => {
    if (texture && detachBankStaticImageTextureIfResident(renderer, texture, options)) released += 1;
  };
  for (let i = 0; i < length; i++) {
    const mat = array ? material[i] : material;
    if (!mat) continue;
    for (const key of PRESENTED_DETACH_TEXTURE_KEYS) one(mat[key]);
    const uniforms = mat.uniforms;
    if (uniforms && typeof uniforms === 'object') {
      one(uniforms.uSheet && uniforms.uSheet.value);
      one(uniforms.uMap && uniforms.uMap.value);
    }
  }
  return released;
}

// ---------------------------------------------------------------------------
// Diagnostics / reset
// ---------------------------------------------------------------------------

export function textureBankManifestStats(manifestId) {
  return manifestTextures.get(manifestId) || null;
}

export function textureBankStats() {
  let gpuResident = 0;
  let pinned = 0;
  let attached = 0;
  let detached = 0;
  const gen = currentResidencyContextGeneration();
  for (const set of entriesByLogicalKey.values()) {
    for (const entry of set) {
      if (!entry || entry.disposed || entry.evicted) continue;
      if (entry.gpuResidentGeneration >= 0 && entry.gpuResidentGeneration === gen) gpuResident += 1;
      if (entry.sectorPinCount > 0) pinned += 1;
      if (entry.detachable) attached += 1;
      if (entry.detached) detached += 1;
    }
  }
  return Object.freeze({
    entries: entriesByLogicalKey.size,
    sources: sourceByKey.size,
    gpuResident,
    pinned,
    attached,
    detached,
    pinnedSectors: sectorPinnedEntries.size,
    ...stats,
  });
}

/** Reset only manifest-attached state; canonical KTX2 bank entries survive. */
export function resetBankManifestState() {
  const keptCanonical = [];
  for (const set of [...entriesByLogicalKey.values()]) {
    for (const entry of [...set]) {
      if (entry.canonical) {
        keptCanonical.push(entry);
        entry.detachable = false;
        entry.manifestRef = null;
        entry.manifestRefs?.clear?.();
        entry.detached = false;
        entry.detachedByShared = false;
        entry.uploadProof = null;
        entry.deviceProof = null;
        entry.restoredAt = -1;
        entry.freedBytes = 0;
        if (entry.source?.providers) {
          for (const [key, provider] of entry.source.providers) {
            if (provider && Number.isInteger(provider.manifestId)) entry.source.providers.delete(key);
            else if (provider && String(key).startsWith('manifest:')) entry.source.providers.delete(key);
          }
        }
      } else {
        removeEntryFromMaps(entry);
      }
    }
  }
  for (const source of [...sourceByKey.values()]) {
    for (const [key, provider] of [...source.providers]) {
      if (provider && (Number.isInteger(provider.manifestId) || String(key).startsWith('manifest:'))) {
        source.providers.delete(key);
      }
    }
    pruneSource(source);
  }
  ordinalEntries.clear();
  manifestTextures.clear();
  entryByTexture = new WeakMap();
  for (const entry of keptCanonical) entryByTexture.set(entry.texture, entry);
}

export function resetTextureBankForTests() {
  for (const set of sectorPinnedEntries.values()) {
    for (const entry of set) entry.sectorPinCount = 0;
  }
  sectorPinnedEntries.clear();
  pendingAcquisitions.clear();
  bankByKey.clear();
  entriesByLogicalKey.clear();
  sourceByKey.clear();
  hits = misses = sharedDecodesSaved = 0;
  ordinalEntries.clear();
  manifestTextures.clear();
  entryByTexture = new WeakMap();
  stats.hits = 0;
  stats.joins = 0;
  stats.detachedGpuHits = 0;
  stats.misses = 0;
  stats.registrations = 0;
  stats.disposalsDeferred = 0;
  stats.disposalsFinal = 0;
  stats.detached = 0;
  stats.restored = 0;
  stats.sourceRefills = 0;
  stats.staleUploads = 0;
  stats.staleRefills = 0;
}
