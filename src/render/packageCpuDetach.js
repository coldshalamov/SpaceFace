// Decoded render packages hold every texture level twice: the GPU copy uploaded by the residency
// admission pass, and the CPU mirror (CompressedTexture.mipmaps / Texture.source.data) that three
// only reads while uploading. Once a texture carries an upload stamp the mirror is pure resident
// memory kept solely for a context-restore re-upload — hundreds of MB across the package fleet.
//
// This module offloads that mirror class: textures are marked at package load with a manifest
// ordinal, the residency pass drops the CPU payload right after stamping it resident, and a
// context restore rehydrates the exact bytes by re-reading the content-hash-immutable render.glb
// (a force-cache disk hit) and re-decoding it before the restore's re-upload pass runs.
//
// Only identity-stable, deterministic reload paths are eligible: the package bytes are SHA-256
// verified at every read, so a re-decode reproduces the same traversal and the same resource
// order, letting each detached texture be paired with its fresh counterpart by ordinal. Anything
// the reload cannot reproduce (version bumps, mutations) stays marked-but-never-detached, and a
// detached texture is treated as already resident by the residency pass so an empty upload can
// never reach the GPU.
//
// userData marks store only plain JSON identity data: {contentHash, manifestId, ordinal}.
// Texture.copy() JSON-clones userData, so a structured manifest reference on userData would throw
// on its own cycle, and a clone carrying a copied mark is rejected by the entry.texture identity
// check.

import { BufferAttribute, Box3, Sphere, Vector3 } from 'three';
import {
  bumpPackageDetachSerial,
  noteSharedImageSourceRefilled,
  restoreSharedCompressedMips,
  retainTextureUploadLease,
  sharedImageSourceEntry,
  sharedImageSourceUserCount,
  textureUploadLeased,
} from './imageSourceDedupe.js';
import {
  clearBankTextureGpuResident,
  isBankTextureGpuResident,
  markBankTextureGpuResident,
} from './textureBank.js';
import { withRecoveryDecodeClass } from './decodeTasks.js';

// The detach serial lives in the leaf module so imageSourceDedupe's own shared-source releases
// bump the same counter a restore consult watches — one serial covers the whole covered-release
// class (manifest detaches here, shared-source/per-user releases there). Re-exported so consult
// sites keep a single import site on this module (W143-H1).
export { packageDetachSerialNow } from './imageSourceDedupe.js';

// A content hash identifies immutable bytes, but not a decoded resource generation. Separate
// loaders/registries can decode the same package concurrently; their textures/geometries need
// separate marks and retirement callbacks so one generation cannot evict another generation's
// manifest. The secondary index keeps hash-only legacy/test callers working while every live mark
// resolves through its exact manifestId.
const manifests = new Map();
const manifestsByContentHash = new Map();
let manifestSequence = 0;
const EVICTED_REFILL_RECEIPT = Object.freeze({
  evicted: true, textures: 0, geometries: 0, bytes: 0,
  geometryMismatches: Object.freeze([]), textureMismatches: Object.freeze([]),
});
const GEOMETRY_CPU_KEEP_ATTRIBUTES = new Set(['position', 'sfHullPosition']);
// Private scene/prepared-root handoff, never serialized into userData or exposed on the runtime API.
export const LIVE_PACKAGE_CPU_PAYLOAD = Symbol('live-package-cpu-payload');
// Material slots a presented draw binds. An emptied compressed map in one of these is the
// texStorage `mipmaps[0].width` throw; scanning uniforms would walk every sky shader per draw.
const PRESENTED_DETACH_TEXTURE_KEYS = Object.freeze([
  'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap',
  'lightMap', 'bumpMap', 'displacementMap', 'alphaMap',
]);
// Phone rotation (and any other drawing-buffer aspect flip) is the window where WebKit
// re-enters three's uploader for package resources whose CPU mirror was already released.
// While the hold is set, a presented draw of those resources is skipped and one rehydrate
// refills them before the next upload. Steady-state draws do not take the hold.
let orientationHolds = new WeakSet();
let presentedDetachRehydrate = null;
let presentedDetachRequestedManifests = null;
let presentedDetachHeldRenderers = null;

// Private, bounded trace for the existing buffer-resize diagnostic. It records only the
// refill owner and awaited stage; no resource objects or GPU queries cross this boundary.
let refillDiagnosticRows = 0;
function refillDiagnosticEnabled() {
  return globalThis.__SF_BUFFER_RESIZE_DIAG__ === true
    || (typeof location !== 'undefined'
      && new URLSearchParams(location.search).get('bufferResizeDiag') === '1');
}
function traceManifestRefill(manifest) {
  if (!refillDiagnosticEnabled()) return null;
  const started = performance.now();
  return (stage) => {
    if (refillDiagnosticRows++ >= 256) return;
    console.info('[render:package-refill]', JSON.stringify({
      manifestId: manifest.manifestId, assetId: manifest.assetId,
      stage, at: performance.now(), elapsedMs: performance.now() - started,
    }));
  };
}

// Whether a manifest still has any released payload — DERIVED, not ledgered: the F3 shared
// release lands in imageSourceDedupe without a back-edge into this module, so membership must
// be read off the entries' own released state each time (a Set of "detached manifests" would
// silently miss every shared-source release).
function sharedTextureReleased(entry) {
  // Adoption can land after the manifest cached its link. A release that only
  // flipped the live dedupe entry would otherwise stay invisible to the gate,
  // and the next upload would read the emptied chain.
  let shared = entry.sharedEntry;
  if (!shared && entry.texture) {
    shared = sharedImageSourceEntry(entry.texture);
    if (shared) entry.sharedEntry = shared;
  }
  if (!shared) return false;
  // `sourceReleased` is one flag for the whole dedupe entry: every user that was resident at
  // that moment gave up its bytes. A texture refilled since then (a package re-decode restores
  // every released entry and re-versions it) holds a real chain again while the flag, raised
  // by its siblings, still stands. Calling that texture released refused every draw of it as
  // 'version-ahead' and re-decoded its package in a loop; only missing bytes are released.
  if (shared.sourceReleased === true) return textureCpuPayloadMissing(entry.texture);
  return !!(shared.releasedUsers && shared.releasedUsers.has(entry.texture));
}

/** True when a bind that uploads this texture would find no CPU bytes to read. */
function textureCpuPayloadMissing(texture) {
  if (!texture) return true;
  if (texture.isCompressedTexture === true || texture.isCompressedArrayTexture === true) {
    // Every compressed kind uploads from its mip chain; source.data is only a {width,height} stub
    // that survives a release.
    const mips = texture.mipmaps;
    return !(Array.isArray(mips) && mips.length > 0 && mips[0] && Number(mips[0].width) > 0);
  }
  return !(texture.source && texture.source.data);
}

function textureEntryReleased(entry) {
  return entry.detached === true || sharedTextureReleased(entry);
}

function manifestHasDetachedEntries(manifest) {
  return manifest.entries.some(textureEntryReleased)
    || manifest.geometryEntries.some((entry) => entry.detached);
}

function detachedManifestList() {
  const out = [];
  for (const manifest of manifests.values()) {
    if (manifestHasDetachedEntries(manifest)) out.push(manifest);
  }
  return out;
}

function manifestResources(loaded) {
  return (loaded && Array.isArray(loaded.resources) ? loaded.resources : [])
    .filter((resource) => isTextureLike(resource) || isGeometryLike(resource));
}

function sameResourceGeneration(manifest, resources) {
  const refs = manifest && manifest.resourceRefs;
  if (!refs || refs.length !== resources.length) return false;
  const candidates = new Set(resources);
  return refs.every((resource) => candidates.has(resource));
}

function manifestsForHash(contentHash) {
  const set = manifestsByContentHash.get(String(contentHash || ''));
  if (!set) return [];
  const live = [];
  for (const manifest of set) {
    if (manifest && !manifest.evicted && manifests.get(manifest.manifestId) === manifest) {
      live.push(manifest);
    }
  }
  return live;
}

function findManifestForResources(contentHash, resources) {
  return manifestsForHash(contentHash)
    .find((manifest) => sameResourceGeneration(manifest, resources)) || null;
}

function manifestForMark(mark) {
  if (!mark || !mark.contentHash) return null;
  const exact = Number.isInteger(mark.manifestId)
    ? manifests.get(mark.manifestId)
    : null;
  if (exact && exact.contentHash === mark.contentHash && !exact.evicted) return exact;
  // Marks minted before generation identity was added have no manifestId. Resolve those only
  // while the hash remains unambiguous; choosing an arbitrary generation would re-open the same
  // cross-loader lifetime bug this index is intended to prevent.
  const candidates = manifestsForHash(mark.contentHash);
  return candidates.length === 1 ? candidates[0] : null;
}

function isTextureLike(value) {
  return !!value && typeof value === 'object' && value.isTexture === true;
}

function isGeometryLike(value) {
  return !!value && typeof value === 'object' && value.isBufferGeometry === true;
}

// Geometry detach eligibility (SPEC F2 §3.2): package meshes are rigid by construction
// (assertRigidPlanNode rejects Bone/SkinnedMesh/InstancedMesh/LOD), so morph-bearing and
// pre-uploaded GLBufferAttribute geometry are the only releases to refuse defensively.
// Procedural alternate-tier geometries (spacefaceQualityTierGeometries) and dynamicBufferRanges
// pools never reach a package manifest — collectImmutableResources only walks package loads.
function geometryDetachEligible(geometry) {
  if (!isGeometryLike(geometry)) return false;
  const morph = geometry.morphAttributes;
  if (morph && Object.keys(morph).length > 0) return false;
  const attrs = geometry.attributes || {};
  for (const name of Object.keys(attrs)) {
    const attribute = attrs[name];
    if (attribute && attribute.isGLBufferAttribute === true) return false;
  }
  return true;
}

// Stride-copy kept coordinates into standalone attributes before their shared interleaved
// buffer is retired. Raycast keeps position+index; CPU composition also keeps hull shading layout.
function deinterleaveKeptAttribute(geometry, name, keptPositions) {
  const position = geometry.getAttribute && geometry.getAttribute(name);
  if (!position || position.isInterleavedBufferAttribute !== true) return;
  const interleaved = position.data;
  const source = interleaved.array;
  const itemSize = position.itemSize;
  // A cooked package already packed this exact accessor on the worker.
  // Keep the original interleaved fingerprint above for restore donors.
  let standalone = keptPositions?.get(position);
  if (!standalone) {
    standalone = new source.constructor(position.count * itemSize);
    const stride = interleaved.stride;
    const offset = position.offset;
    for (let i = 0, n = position.count; i < n; i++) {
      const base = i * stride + offset;
      for (let j = 0; j < itemSize; j++) standalone[i * itemSize + j] = source[base + j];
    }
  }
  const attribute = new BufferAttribute(standalone, itemSize, position.normalized);
  // The illustrated hull can alias POSITION before this pass. Move every alias with it so
  // retirement of the remaining interleaved records cannot erase the shader's kept coordinates.
  for (const [key, value] of Object.entries(geometry.attributes)) {
    if (value === position) geometry.setAttribute(key, attribute);
  }
  return attribute;
}

// De-interleaving can leave a record with no reader (quantized xyz padded to a 4-byte stride is
// interleaved even when the view holds only positions). Residency's memory units still key the
// record object, so its array has to be emptied; dropping the reference would keep the bytes.
function emptyOrphanedRecords(records, geometries) {
  if (records.size === 0) return;
  const read = new Set();
  for (const geometry of geometries) {
    for (const attribute of [geometry.index, ...Object.values(geometry.attributes || {}),
      ...Object.values(geometry.morphAttributes || {}).flat()]) {
      read.add(attribute?.data);
    }
  }
  for (const record of records) {
    if (!read.has(record)) record.array = new record.array.constructor(0);
  }
}

// One glTF accessor may serve several independently admitted primitives. Three keys
// uploads by BufferAttribute / InterleavedBuffer, not by a typed view's ArrayBuffer.
// A geometry-local retirement must never empty a sibling's live record or CPU lease.
function sharedGeometryRecords(geometries) {
  const shared = new WeakSet();
  if (geometries.length < 2) return shared;
  const owners = new Map();
  function visit(record, geometry) {
    if (!record) return;
    const owner = owners.get(record);
    if (!owner) owners.set(record, geometry);
    else if (owner !== geometry) shared.add(record);
  }
  for (const geometry of geometries) {
    visit(geometry.index, geometry);
    for (const attribute of Object.values(geometry.attributes)) {
      visit(attribute?.isInterleavedBufferAttribute ? attribute.data : attribute, geometry);
    }
  }
  return shared;
}

// Rehydrate pairing fingerprint (SPEC F2 §3.5): attribute identity is ordinal-paired only when
// every source buffer still has the same shape. Position/index counts alone are insufficient:
// Three caches the original GPU buffer byte length, so assigning a longer/shorter donor array to
// an existing BufferAttribute makes its next update throw instead of resizing that buffer.
function geometryFingerprint(geometry) {
  const attrs = geometry.attributes || {};
  // sfHullPosition is runtime shading layout, not part of the verified decoder's source shape.
  // It stays in the CPU keep-set and must not make its raw donor appear incompatible.
  const names = Object.keys(attrs).filter(name => name !== 'sfHullPosition').sort();
  const itemSizes = {};
  const normalized = {};
  const bufferShapes = {};
  for (const name of names) {
    const attribute = attrs[name];
    itemSizes[name] = attribute ? attribute.itemSize : 0;
    normalized[name] = !!(attribute && attribute.normalized);
    const record = attribute && attribute.isInterleavedBufferAttribute === true
      ? attribute.data
      : attribute;
    const array = record && record.array;
    bufferShapes[name] = {
      count: Number(attribute && attribute.count) || 0,
      length: Number(array && array.length) || 0,
      byteLength: Number(array && array.byteLength) || 0,
      arrayType: array && array.constructor,
      stride: attribute && attribute.isInterleavedBufferAttribute === true
        ? Number(attribute.data && attribute.data.stride) || 0 : null,
      offset: attribute && attribute.isInterleavedBufferAttribute === true
        ? Number(attribute.offset) || 0 : null,
    };
  }
  const position = attrs.position;
  const indexArray = geometry.index && geometry.index.array;
  return {
    attrNames: names,
    positionCount: Number(position && position.count) || 0,
    indexCount: Number(geometry.index && geometry.index.count) || 0,
    itemSizes,
    normalized,
    bufferShapes,
    indexShape: {
      count: Number(geometry.index && geometry.index.count) || 0,
      length: Number(indexArray && indexArray.length) || 0,
      byteLength: Number(indexArray && indexArray.byteLength) || 0,
      arrayType: indexArray && indexArray.constructor,
    },
  };
}

function sameGeometryFingerprint(a, b) {
  if (!a || !b) return false;
  if (a.positionCount !== b.positionCount || a.indexCount !== b.indexCount) return false;
  if (!a.indexShape || !b.indexShape
      || a.indexShape.count !== b.indexShape.count
      || a.indexShape.length !== b.indexShape.length
      || a.indexShape.byteLength !== b.indexShape.byteLength
      || a.indexShape.arrayType !== b.indexShape.arrayType) return false;
  if (a.attrNames.length !== b.attrNames.length) return false;
  for (let i = 0; i < a.attrNames.length; i++) {
    const name = a.attrNames[i];
    if (b.attrNames[i] !== name) return false;
    if (a.itemSizes[name] !== b.itemSizes[name]) return false;
    if (a.normalized[name] !== b.normalized[name]) return false;
    const aShape = a.bufferShapes && a.bufferShapes[name];
    const bShape = b.bufferShapes && b.bufferShapes[name];
    if (!aShape || !bShape
        || aShape.count !== bShape.count
        || aShape.length !== bShape.length
        || aShape.byteLength !== bShape.byteLength
        || aShape.arrayType !== bShape.arrayType
        || aShape.stride !== bShape.stride
        || aShape.offset !== bShape.offset) return false;
  }
  return true;
}

function geometryFingerprintEvidence(fingerprint) {
  if (!fingerprint) return null;
  const typeName = (ctor) => typeof ctor === 'function' ? ctor.name : null;
  const bufferShapes = {};
  for (const name of fingerprint.attrNames || []) {
    const shape = fingerprint.bufferShapes && fingerprint.bufferShapes[name];
    if (!shape) continue;
    bufferShapes[name] = {
      count: shape.count,
      length: shape.length,
      byteLength: shape.byteLength,
      arrayType: typeName(shape.arrayType),
      stride: shape.stride,
      offset: shape.offset,
    };
  }
  const index = fingerprint.indexShape;
  return {
    attrNames: [...(fingerprint.attrNames || [])],
    positionCount: fingerprint.positionCount,
    indexCount: fingerprint.indexCount,
    indexShape: index ? {
      count: index.count,
      length: index.length,
      byteLength: index.byteLength,
      arrayType: typeName(index.arrayType),
    } : null,
    bufferShapes,
  };
}

function payloadBytes(value) {
  if (!value || typeof value !== 'object') return 0;
  if (Number.isFinite(value.byteLength)) return value.byteLength;
  const inner = value.data;
  if (inner && Number.isFinite(inner.byteLength)) return inner.byteLength;
  if (Number.isFinite(value.width) && Number.isFinite(value.height)) {
    // ImageBitmap and friends expose dimensions only; RGBA8 is the common decode target and is
    // used purely for freed-byte diagnostics.
    return value.width * value.height * 4;
  }
  return 0;
}

/**
 * Build the detach manifest for a freshly loaded render package. Called once per decoded resource
 * generation by the loader after its resources are registered; repeated calls for the same
 * resources are idempotent.
 *
 * @param {object} loaded      LoadedRenderPackage-shaped value (resources, contentHash, assetId).
 * @param {object} options
 * @param {function} options.redecode          () => Promise<decoded> — re-fetch + re-parse of the
 *                                             package's immutable render.glb.
 * @param {function} options.collectResources  (template) => Iterable<resource> — the SAME
 *                                             collection the loader used to build
 *                                             loaded.resources, so a re-decode reproduces the
 *                                             identical resource order for ordinal pairing.
 */
export function createPackageDetachManifest(loaded, options = {}) {
  if (!loaded || !Array.isArray(loaded.resources)) return null;
  if (typeof options.redecode !== 'function' || typeof options.collectResources !== 'function') {
    return null;
  }
  const contentHash = String(loaded.contentHash || '');
  if (!contentHash) return null;
  const resources = manifestResources(loaded);
  const existing = findManifestForResources(contentHash, resources);
  if (existing) return existing;

  const textures = loaded.resources.filter(isTextureLike);
  const geometries = loaded.resources.filter(isGeometryLike);
  const manifest = {
    manifestId: ++manifestSequence,
    assetId: String(loaded.assetId || ''),
    contentHash,
    renderUrl: String(loaded.renderUrl || ''),
    evicted: false,
    rehydrating: null,
    detachedSources: new Set(),
    // Parser clones share one Source AND the same mipmap Uint8Arrays (copy() slices the array,
    // not the buffers) — dedupe payloads by identity so freed-byte diagnostics stay honest.
    // WeakSet, not Set: it exists only to dedupe the freed-byte diagnostic — a strong
    // Set retains every "freed" payload object (mip Uint8Arrays, ImageBitmap wrappers)
    // against the manifests Map for the whole detached lifetime, making the reclaim
    // phantom until rehydrate (W139-N1).
    freedPayloads: new WeakSet(),
    geometryEntries: geometries.filter(geometryDetachEligible).map((geometry, ordinal) => {
      const entry = {
        geometry,
        ordinal,
        detached: false,
        cpuReaders: 0,
        freedBytes: 0,
        // {name, record} — record is the version-bearing object three's WebGLAttributes keys on:
        // the shared InterleavedBuffer for interleaved attrs, the BufferAttribute otherwise.
        released: [],
        releasedRecords: [], // one upload watch per native buffer, including interleaved aliases
        uploadedOn: new WeakMap(), // renderer -> true: this context holds live post-detach buffers
        recordsDied: false,
        fingerprint: null,
      };
      // vendored onGeometryDispose drops the renderer's attribute records; the next draw then
      // re-uploads, which the gate must see even if no version moved. The dispatch reaches every
      // context that drew the geometry — each renderer registers its own listener — so every
      // uploadedOn stamp describes records that just died: void them all and let post-dispose
      // draws re-stamp honestly. Without the reset, one renderer's re-upload clearing
      // recordsDied would erase a sibling context's death certificate while its stale stamp
      // still satisfied the pending gate.
      geometry.addEventListener('dispose', () => {
        entry.recordsDied = true;
        entry.uploadedOn = new WeakMap();
        // Died records put every presented draw of this geometry back on the upload path —
        // the settle latch that unwraps the draw-time guard re-arms on this serial.
        bumpPackageDetachSerial();
      });
      return entry;
    }),
    entries: textures.map((texture, ordinal) => {
      const image = texture.image;
      return {
        texture,
        ordinal,
        detached: false,
        freedBytes: 0,
        name: texture.name || '',
        compressed: texture.isCompressedTexture === true,
        format: texture.format ?? null,
        width: Number(image && image.width) || 0,
        height: Number(image && image.height) || 0,
        hadMipmaps: Array.isArray(texture.mipmaps) && texture.mipmaps.length > 0,
        // CompressedTexture stashes {width,height} in source.data via the image setter — that
        // dims object IS the image and must survive; only uncompressed payloads are released.
        hadSourceData: texture.isCompressedTexture !== true && !!(texture.source && texture.source.data),
        // F3: the dedupe entry this texture adopted through (canonical Source + releasedUsers),
        // when it has one — the shared release flips THERE, not on this entry.
        sharedEntry: sharedImageSourceEntry(texture),
      };
    }),
    sharedGeometryRecords: null,
    totals: {
      detachedTextures: 0,
      detachedBytes: 0,
      detachedGeometries: 0,
      detachedGeometryBytes: 0,
      restores: 0,
      restoredTextures: 0,
      restoredBytes: 0,
      restoredGeometries: 0,
      mismatches: 0,
    },
    redecode: options.redecode,
    collectResources: options.collectResources,
    resourceRefs: Object.freeze([...resources]),
  };
  manifests.set(manifest.manifestId, manifest);
  let hashManifests = manifestsByContentHash.get(contentHash);
  if (!hashManifests) {
    hashManifests = new Set();
    manifestsByContentHash.set(contentHash, hashManifests);
  }
  hashManifests.add(manifest);

  const mark = { schema: 'spaceface.cpuDetach.v1', contentHash, manifestId: manifest.manifestId };
  manifest.entries.forEach((entry, ordinal) => {
    // A canonical bank texture already proven GPU-resident under an earlier live manifest keeps
    // its original manifest ownership so Package B never orphans Package A's rehydrate owner.
    const existingMark = entry.texture.userData && entry.texture.userData.spacefaceCpuDetach;
    const existingOwner = existingMark && manifestForMark(existingMark);
    if (existingOwner && !existingOwner.evicted && isBankTextureGpuResident(entry.texture)) {
      entry.sharedBankOwned = true;
      return;
    }
    entry.texture.userData = {
      ...(entry.texture.userData || {}),
      spacefaceCpuDetach: { ...mark, ordinal },
    };
  });
  const deinterleaved = new Set();
  manifest.geometryEntries.forEach((entry, ordinal) => {
    const geometry = entry.geometry;
    // Read before the kept attributes move: an aliased hull position moves with position.
    for (const name of GEOMETRY_CPU_KEEP_ATTRIBUTES) {
      const attribute = geometry.attributes?.[name];
      if (attribute?.isInterleavedBufferAttribute === true) deinterleaved.add(attribute.data);
    }
    // Keep the donor-comparison shape from the decoder output. The retention pass below may
    // split kept attributes out of a shared interleaved buffer, which is a runtime layout change
    // and must not make an otherwise identical re-decode look like package drift.
    entry.fingerprint = geometryFingerprint(geometry);
    // Pull position out of the shared interleaved buffer and cache bounds BEFORE any upload:
    // the first upload then builds the position VBO from the standalone array, and every later
    // bounds query (asteroidInstancePool culls, raycast early-outs) hits the cached fields once
    // the sibling buffers' arrays are released.
    for (const name of GEOMETRY_CPU_KEEP_ATTRIBUTES) {
      const kept = deinterleaveKeptAttribute(geometry, name, options.keptPositions);
      if (kept && name === 'position') {
        entry.uploadPositionShape = { ...entry.fingerprint.bufferShapes.position,
          length: kept.array.length, byteLength: kept.array.byteLength, stride: null, offset: null };
      }
    }
    if (!computePlainFloat32Bounds(geometry)) {
      try { geometry.computeBoundingSphere(); } catch (_) {}
      try { geometry.computeBoundingBox(); } catch (_) {}
    }
    geometry.userData = {
      ...(geometry.userData || {}),
      spacefaceCpuDetach: { ...mark, kind: 'geometry', ordinal },
    };
  });
  // Only after the whole pass: several geometries can read one record, and each needs it intact
  // for its fingerprint and stride copy.
  emptyOrphanedRecords(deinterleaved, geometries);
  manifest.sharedGeometryRecords = sharedGeometryRecords(geometries);
  return manifest;
}

/**
 * Bounds straight off a de-interleaved Float32 position array. Identical results to three's
 * computeBoundingBox/computeBoundingSphere (same min/max, sphere centered on the box, radius =
 * max vertex distance) without a getX/getY/getZ call per vertex. Those generic accessors were
 * ~350 ms of main-thread JS across the swarm arena's package admissions (two full passes for
 * the sphere plus one for the box). Returns false — caller falls back to three — for anything
 * outside the plain case (morph targets, interleaved/normalized/non-Float32, itemSize ≠ 3).
 * One deliberate difference: an empty position array yields an empty box with a (0,0,0)/0
 * sphere instead of three's NaN-centered sphere, so downstream cull/raycast math stays finite.
 */
export function computePlainFloat32Bounds(geometry) {
  const position = geometry && geometry.attributes && geometry.attributes.position;
  if (!position || position.isInterleavedBufferAttribute || position.itemSize !== 3) return false;
  // Quantized (KHR_mesh_quantization) normalized integer positions are the common release case;
  // three's generic path pays getX/getY/getZ + denormalize per vertex. Dequantize into a scratch
  // Float32Array once (same math as MathUtils.denormalize) and reuse the plain loops below.
  let a = position.array;
  if (!(a instanceof Float32Array)) {
    let div = 0;
    let lo = -Infinity;
    if (position.normalized) {
      if (a instanceof Uint16Array) { div = 65535; lo = 0; }
      else if (a instanceof Int16Array) { div = 32767; lo = -1; }
      else if (a instanceof Uint8Array) { div = 255; lo = 0; }
      else if (a instanceof Int8Array) { div = 127; lo = -1; }
    }
    if (!div) return false;
    const src = a;
    a = new Float64Array(position.count * 3);
    if (position.count * 3 > src.length) return false;
    for (let i = 0, m = a.length; i < m; i++) {
      const v = src[i] / div;
      a[i] = v < lo ? lo : v;
    }
  } else if (position.normalized) return false;
  if (geometry.morphAttributes && geometry.morphAttributes.position
    && geometry.morphAttributes.position.length) return false;
  const n = position.count * 3;
  if (n > a.length) return false;
  if (!geometry.boundingBox) geometry.boundingBox = new Box3();
  if (!geometry.boundingSphere) geometry.boundingSphere = new Sphere();
  const box = geometry.boundingBox;
  if (n === 0) {
    box.makeEmpty();
    geometry.boundingSphere.set(new Vector3(), 0);
    return true;
  }
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i += 3) {
    const x = a[i], y = a[i + 1], z = a[i + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  box.min.set(minX, minY, minZ);
  box.max.set(maxX, maxY, maxZ);
  const center = geometry.boundingSphere.center;
  box.getCenter(center);
  const cx = center.x, cy = center.y, cz = center.z;
  let maxRadiusSq = 0;
  for (let i = 0; i < n; i += 3) {
    const dx = a[i] - cx, dy = a[i + 1] - cy, dz = a[i + 2] - cz;
    const d = dx * dx + dy * dy + dz * dz;
    if (d > maxRadiusSq) maxRadiusSq = d;
  }
  geometry.boundingSphere.radius = Math.sqrt(maxRadiusSq);
  return true;
}

function staticImagePayloadUrl(texture) {
  if (!texture || texture.isTexture !== true || texture.isCompressedTexture === true
      || texture.isVideoTexture === true || texture.isExternalTexture === true
      || texture.isRenderTargetTexture === true) return null;
  const data = texture.source && texture.source.data;
  if (!data || Object.prototype.toString.call(data) !== '[object HTMLImageElement]') return null;
  const src = typeof data.src === 'string' ? data.src : '';
  if (!src || src.startsWith('blob:') || src.startsWith('data:')) return null;
  let parsed = null;
  try { parsed = new URL(src, typeof location !== 'undefined' ? location.href : undefined); } catch { return null; }
  // Only build-static art is trivially immutable for the lifetime of this process. Generated
  // canvas/video/canvas-like textures have no reload owner and are excluded above by type.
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

/**
 * Manifest for one build-static HTML image texture (flipbook/sprite sheets and TextureLoader
 * loose assets). Unlike render.glb bytes, the URL itself is the immutable runtime artifact:
 * the game never edits build assets in place, so a context restore can re-read the same URL
 * and pair its single decoded image back to the live texture by ordinal zero. The GPU upload
 * proof still comes first; this only supplies the exact reload owner needed to let that proof
 * release the HTMLImageElement instead of keeping a second decoded copy forever.
 */
export function createStaticImageDetachManifest(texture, options = {}) {
  const url = staticImagePayloadUrl(texture);
  if (!url) return null;
  const existingMark = texture.userData && texture.userData.spacefaceCpuDetach;
  const existing = existingMark && manifestForMark(existingMark);
  if (existing && !existing.evicted) return existing;
  const loadImage = typeof options.loadImage === 'function' ? options.loadImage : loadStaticImageElement;
  let donor = null;
  return createPackageDetachManifest({
    contentHash: `static-image:${url}`,
    assetId: texture.name || url,
    renderUrl: url,
    resources: [texture],
  }, {
    redecode: async () => {
      const image = await loadImage(url);
      donor = staticImageDonor(texture, image);
      return { scene: { staticImageUrl: url } };
    },
    collectResources: () => (donor ? [donor] : []),
  });
}

/** Release a loose build-static image only after this renderer's exact upload stamp is live. */
export function detachStaticImageTextureIfResident(renderer, texture) {
  if (!staticImagePayloadUrl(texture) || !(texture.version > 0)) return false;
  const properties = renderer && renderer.properties;
  const record = properties && typeof properties.get === 'function' ? properties.get(texture) : null;
  if (!record || record.__webglTexture === undefined || record.__version !== texture.version) return false;
  const manifest = createStaticImageDetachManifest(texture);
  if (!manifest) return false;
  return detachPackageTexture(texture);
}

/**
 * Opportunistically retire every loose static image bound by this material. Unlike
 * preparePresentedDraw this never refuses or queues a refill; it is safe for zero-count
 * instanced pools whose textures were uploaded by initTexture before their first visible burst.
 */
export function detachStaticImageTexturesForMaterial(renderer, material) {
  if (!material) return 0;
  const array = Array.isArray(material);
  const length = array ? material.length : 1;
  let released = 0;
  const one = (texture) => {
    if (texture && detachStaticImageTextureIfResident(renderer, texture)) released += 1;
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

/**
 * F4: manifest for a source-GLB's authored textures — same store/schema as package manifests,
 * keyed by the source BYTES digest (`sha256:…` via imageSourceKeyAsync) instead of a render
 * package's content-hash URL. `textures` is the authored blueprint's texture set in
 * deterministic traversal order; `options.redecode` must re-fetch + re-parse the same source
 * (with digest verification inside) and `options.collectResources` re-collects the texture
 * list in that same order so ordinal pairing stays honest.
 */
export function createSourceDetachManifest(url, textures, options = {}) {
  if (typeof options.redecode !== 'function' || typeof options.collectResources !== 'function') {
    return null;
  }
  const contentHash = String(options.contentHash || '');
  if (!contentHash) return null;
  // Source-GLB manifests intentionally remain hash-shared: a second compile of the same source
  // bytes is an adopted user of the first authored tree, and its fresh tree is left unmarked.
  const existing = manifestsForHash(contentHash)[0] || null;
  if (existing) {
    // A second compile of the same source bytes shares the first manifest: its entries cover
    // the FIRST tree's texture objects only (the fresh tree's textures stay unmarked either
    // way — their eager detach is the partsLibrary sweep's business). Honor detachOnMark
    // against the manifest's own entries so the flag means the same thing on both paths.
    // R7 pin (W142): detachOnMark detaches eagerly with NO textureGpuResident proof —
    // the flag is dormant today; if a caller ever marks an un-uploaded tree, add the
    // same residency gate the partsLibrary sweep uses before enabling it there.
    if (options.detachOnMark === true) {
      for (const entry of existing.entries) detachPackageTexture(entry.texture);
    }
    return existing;
  }
  const manifest = createPackageDetachManifest({
    contentHash,
    assetId: options.assetId || url,
    renderUrl: url,
    resources: (textures || []).filter(isTextureLike),
  }, { redecode: options.redecode, collectResources: options.collectResources });
  if (manifest) {
    manifest.sourceBytesSha256 = contentHash;
    // N3: a manifest whose subtree is already an authoredReadableFallbackLayer detaches at mark
    // — the layer is the live stand-in and never passes through a residency seal.
    if (options.detachOnMark === true) {
      for (const entry of manifest.entries) detachPackageTexture(entry.texture);
    }
  }
  return manifest;
}

/** True when this texture's CPU payload was released after a proven GPU upload. */
export function isPackageTextureDetached(texture) {
  const mark = texture && texture.userData && texture.userData.spacefaceCpuDetach;
  if (!mark) return false;
  const manifest = manifestForMark(mark);
  const entry = manifest && manifest.entries[mark.ordinal];
  return !!entry && entry.texture === texture && textureEntryReleased(entry);
}

/**
 * Whether a live manifest entry covers THIS texture object — i.e. the detach/pending gates
 * can see its releases. A clone carrying a COPIED mark (Texture.copy JSON-clones userData)
 * fails the manifest identity check and stays gate-blind, exactly like a texture that was
 * never marked: its payload must never be released by the shared-source path (W140-D2).
 */
export function packageTextureDetachCovers(texture) {
  const mark = texture && texture.userData && texture.userData.spacefaceCpuDetach;
  if (!mark) return false;
  const manifest = manifestForMark(mark);
  const entry = manifest && manifest.entries[mark.ordinal];
  return !!entry && entry.texture === texture;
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

function detachedCompressedUploadProof(texture, renderer) {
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
  };
}

function detachedCompressedUploadStillCurrent(texture, proof) {
  if (!proof || proof.source !== texture.source || proof.sourceVersion !== texture.source?.version
      || proof.version !== texture.version) return false;
  const current = currentCompressedUpload(texture, proof.renderer.deref());
  return !!current && proof.gl.deref() === current.gl && proof.properties.deref() === current.properties
    && proof.native.deref() === current.upload.__webglTexture;
}

/**
 * Release a marked texture's CPU payload after its upload. Callers that supply the renderer can
 * prove a compressed copy stayed resident during a later refill of the package's CPU mirror.
 */
export function detachPackageTexture(texture, renderer = null) {
  const mark = texture && texture.userData && texture.userData.spacefaceCpuDetach;
  if (!mark) return false;
  const manifest = manifestForMark(mark);
  if (!manifest || manifest.evicted) return false;
  const entry = manifest.entries[mark.ordinal];
  if (!entry || entry.texture !== texture || entry.detached) return false;
  // The admission touch is mid-bind. Emptying the chain now is the
  // release-after-refill upload (three reads mipmaps[0].width).
  if (textureUploadLeased(texture)) return false;

  // A dedupe-shared texture's payload records are physically held by every live user of its
  // registry entry: Texture.clone() slices the mipmap ARRAY but shares the mip records, and a
  // source-adopted user shares source.data outright. Emptying this texture's array while
  // siblings live frees no bytes — it only arms a crash: any later fresh-upload on this texture
  // (a different upload-cache-key bind on the shared Source, or a dispose/rebind whose cache
  // entry was freed) reads mipmaps[0] on the empty array and throws inside three's uploader.
  // Defer the release until this texture is the entry's last live user — which is also the
  // earliest point the bytes could actually leave.
  if (sharedImageSourceUserCount(texture) > 1) {
    // F3: keep the dedupe-entry link fresh — adoption can land after mark time.
    if (!entry.sharedEntry) entry.sharedEntry = sharedImageSourceEntry(texture);
    return false;
  }

  let freed = 0;
  let released = false;
  if (Array.isArray(texture.mipmaps) && texture.mipmaps.length > 0) {
    released = true;
    // Mark canonical bank texture GPU-resident BEFORE emptying CPU mipmaps so subsequent GLBs
    // with the same (contentKey, samplerKey, colorSpace) bind this live GPU handle directly.
    markBankTextureGpuResident(texture);
    for (const mip of texture.mipmaps) {
      const payload = mip && (mip.data ?? mip);
      if (payload && !manifest.freedPayloads.has(payload)) {
        manifest.freedPayloads.add(payload);
        freed += payloadBytes(payload);
      }
    }
    texture.mipmaps = [];
  }
  const source = texture.source;
  if (source && source.data && entry.compressed !== true) {
    released = true;
    if (!manifest.detachedSources.has(source)) {
      // Several parser-cloned textures share one Source; free its payload exactly once.
      manifest.detachedSources.add(source);
      const payload = source.data;
      if (payload && !manifest.freedPayloads.has(payload)) {
        manifest.freedPayloads.add(payload);
        freed += payloadBytes(payload);
      }
      try { if (typeof payload.close === 'function') payload.close(); } catch (_) {}
      source.data = null;
    }
  }
  if (!released) {
    // Nothing to release (e.g. an unloaded stub texture) — leave the entry attached so it still
    // participates in ordinary upload accounting and needs no restore handling.
    return false;
  }
  entry.compressedUpload = detachedCompressedUploadProof(texture, renderer);
  entry.detached = true;
  bumpPackageDetachSerial();
  entry.freedBytes = freed;
  manifest.totals.detachedTextures += 1;
  manifest.totals.detachedBytes += freed;
  return true;
}

// Clones also copy userData. Only registered wrappers borrow the source's actual buffers.
function ownsGeometry(entry, geometry) {
  return entry && (entry.geometry === geometry || entry.views?.has(geometry));
}

/** True when this geometry's CPU mirror was released after a proven GPU upload. */
export function isPackageGeometryDetached(geometry) {
  const mark = geometry && geometry.userData && geometry.userData.spacefaceCpuDetach;
  if (!mark || mark.kind !== 'geometry') return false;
  const manifest = manifestForMark(mark);
  const entry = manifest && manifest.geometryEntries[mark.ordinal];
  return entry?.detached === true && !!ownsGeometry(entry, geometry);
}

function geometryManifestEntry(geometry) {
  const mark = geometry && geometry.userData && geometry.userData.spacefaceCpuDetach;
  if (!mark || mark.kind !== 'geometry') return null;
  const manifest = manifestForMark(mark);
  if (!manifest || manifest.evicted) return null;
  const entry = manifest.geometryEntries[mark.ordinal];
  return ownsGeometry(entry, geometry) ? { manifest, entry } : null;
}

// Views share upload safety with the package but Three caches bindings per geometry.
export function registerPackageGeometryView(source, mesh) {
  const found = geometryManifestEntry(source);
  if (!found) return;
  const views = found.entry.views ??= new Set();
  const view = mesh.geometry;
  view.userData.spacefaceCpuDetach = source.userData.spacefaceCpuDetach;
  views.add(view);
  mesh.addEventListener('dispose', () => views.delete(view));
}

// A stepped CPU composition may yield after reading a GPU-resident source. Keep the exact
// source records alive until its final clone is made; callers refill retired bytes through
// rehydrateDetachedGeometries while this lease prevents another upload from retiring them.
export function retainPackageGeometryCpu(geometries) {
  const entries = new Set();
  for (const geometry of geometries || []) {
    const found = geometryManifestEntry(geometry);
    if (found) entries.add(found.entry);
  }
  for (const entry of entries) entry.cpuReaders += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    for (const entry of entries) entry.cpuReaders -= 1;
    entries.clear();
  };
}

/**
 * Hold package geometry CPU bytes for a composition or replacement bind and restore any released
 * arrays from the immutable package source first. The returned release must be called once the
 * consumer has finished reading or binding; until then another residency pass cannot retire the
 * arrays underneath it. Throws (and releases) when the source cannot be restored.
 */
export async function preparePackageGeometryForBinding(geometries, options = {}) {
  const unique = [...new Set((geometries || []).filter(isGeometryLike))];
  const release = retainPackageGeometryCpu(unique);
  try {
    const pending = unique.filter(isPackageGeometryDetached);
    if (pending.length > 0) {
      const receipt = await rehydrateDetachedGeometries(unique, options);
      if (Array.isArray(receipt.errors) && receipt.errors.length > 0) {
        const error = new Error(
          `Package geometry CPU refill failed before binding: ${JSON.stringify(receipt.errors)}`,
        );
        error.name = 'PackageGeometryRefillError';
        error.code = 'SF_PACKAGE_GEOMETRY_REFILL_INCOMPLETE';
        error.receipt = receipt;
        throw error;
      }
      assertPackageGeometryRefillReady(pending, receipt);
    }
    return { geometries: unique, refilled: pending.length > 0, release };
  } catch (error) {
    release();
    throw error;
  }
}

/** On-demand accounting of actual backing buffers, deduplicated across live owners and clones. */
export function measureLivePackageCpuPayloads(cohorts) {
  const all = new Set(), protectedBuffers = new Set(), kept = new Set(), opaqueImages = new Set();
  const geometries = new Set(), textures = new Set();
  const formats = new Map();
  const add = (value, protectedPayload) => {
    const buffer = ArrayBuffer.isView(value) ? value.buffer
      : value instanceof ArrayBuffer ? value : null;
    if (!buffer) return;
    all.add(buffer);
    (protectedPayload ? protectedBuffers : kept).add(buffer);
  };
  for (const cohort of cohorts || []) {
    for (const geometry of cohort.geometries || []) geometries.add(geometry);
    for (const texture of cohort.textures || []) textures.add(texture);
  }
  for (const geometry of geometries) {
    const owner = geometryManifestEntry(geometry);
    const attrs = geometry.attributes || {};
    const keptRecords = new Set([geometry.index]);
    for (const name of GEOMETRY_CPU_KEEP_ATTRIBUTES) {
      const attr = attrs[name];
      if (attr) keptRecords.add(attr.isInterleavedBufferAttribute ? attr.data : attr);
    }
    add(geometry.index?.array, false);
    for (const attribute of Object.values(attrs)) {
      const record = attribute?.isInterleavedBufferAttribute ? attribute.data : attribute;
      add(record?.array, owner && !keptRecords.has(record) && !owner.manifest.sharedGeometryRecords.has(record));
    }
  }
  for (const texture of textures) {
    const key = `${texture.format}/${texture.type}/${texture.isCompressedTexture === true}`;
    const format = formats.get(key) || { format: texture.format, type: texture.type,
      compressed: texture.isCompressedTexture === true, textures: 0 };
    format.textures++;
    formats.set(key, format);
    const covered = packageTextureDetachCovers(texture);
    for (const mip of texture.mipmaps || []) add(mip?.data ?? mip, covered);
    const image = texture.source?.data;
    add(image?.data ?? image, covered);
    if (image && !ArrayBuffer.isView(image) && !(image instanceof ArrayBuffer)
        && !image.data && !texture.isCompressedTexture && image.width && image.height) opaqueImages.add(image);
  }
  const bytes = (buffers) => { let total = 0; for (const buffer of buffers) total += buffer.byteLength; return total; };
  const incremental = [...protectedBuffers].filter(buffer => !kept.has(buffer));
  return {
    geometries: geometries.size, textures: textures.size, uniqueBuffers: all.size,
    liveCpuBufferBytes: bytes(all), incrementalCpuBufferBytes: bytes(incremental),
    opaqueImages: opaqueImages.size,
    textureFormats: [...formats.values()].slice(0, 32), textureFormatsTruncated: formats.size > 32,
    note: 'Actual unique backing buffers, not total CPU heap. Incremental is an upper bound excluding buffers also required by kept positions/indices or uncovered clones; external cache references can reduce the eventual memory delta further. Opaque images are counted only.',
  };
}

/**
 * Ledger API: record that `renderer` holds live attribute records for this marked geometry
 * (its uploads landed before detach, or it compiled/drew post-rehydrate). Secondary contexts
 * never run the residency pass, so their upload proof is noted at their own compile/upload
 * sweep (SPEC F2 §3.3.2).
 */
export function noteGeometryGpuResident(geometry, renderer) {
  const found = geometryManifestEntry(geometry);
  if (!found || !renderer) return false;
  found.entry.uploadedOn.set(renderer, true);
  // A noted upload/draw on a still-attached entry re-created the attribute records a
  // dispose destroyed — the death certificate is stale (a retiring twin disposing the
  // shared geometry, then the survivor's own draw re-uploading it). Left set, the flag
  // would outlive a later detach and pend every presented draw into a full re-decode.
  // A detached entry keeps it: a draw of emptied arrays proves nothing — the armed
  // ledger refuses to note those, and a stamp here could only come from a blind bind.
  if (!found.entry.detached) found.entry.recordsDied = false;
  return true;
}

// Drawables armed to ledger their own draws — a WeakSet so re-arming the same object is
// idempotent (admission passes re-collect the same subjects many times).
const residentLedgerArmedObjects = new WeakSet();

/**
 * Arm a drawable to ledger its geometry's GPU residency when a REAL draw creates the
 * renderer's attribute records. WebGLRenderer.compile() links programs only — it creates no
 * attribute records — so a compile-time ledger marks this renderer resident before a single
 * buffer exists (W140-D1). The chained onAfterRender hook fires inside three's renderObject
 * after renderBufferDirect: this object's own upload literally just completed, and the
 * geometry argument is exactly what was drawn (tier-swapped alternates covered for free).
 * A draw landing on an already-detached (emptied) geometry uploaded empty VBOs — that is not
 * a residency proof, so the note is skipped and the pending gate stays armed for the next
 * consult instead of pinning a blind resident stamp.
 */
export function armGeometryGpuResidentLedger(object) {
  if (!object || residentLedgerArmedObjects.has(object)) return false;
  residentLedgerArmedObjects.add(object);
  const previous = object.onAfterRender;
  object.onAfterRender = function (drawingRenderer, drawingScene, camera, geometry, material, group) {
    if (geometry && !isPackageGeometryDetached(geometry)) {
      noteGeometryGpuResident(geometry, drawingRenderer);
    }
    if (typeof previous === 'function') {
      previous.call(this, drawingRenderer, drawingScene, camera, geometry, material, group);
    }
  };
  return true;
}

/**
 * Drop every `uploadedOn` stamp `renderer` holds — the attribute records they described died
 * with its GL context, so post-restore the stamps would falsely satisfy the pending gate
 * (W140-G4). The consult re-stamps truthfully on the next real draw (or the armed ledger).
 */
export function dropGeometryGpuResidencyLedger(renderer) {
  if (!renderer) return 0;
  let dropped = 0;
  for (const manifest of manifests.values()) {
    for (const entry of manifest.geometryEntries) {
      if (entry.uploadedOn.delete(renderer)) dropped += 1;
      for (const row of entry.releasedRecords) row.emptyOn?.delete(renderer);
    }
  }
  // Dropped stamps flip their entries back to upload-pending — a settle-latch event.
  if (dropped > 0) bumpPackageDetachSerial();
  return dropped;
}

// A cold context or a draw after dispose can create a zero-byte GL allocation
// while the CPU mirror is gone. Three keys that allocation by the native
// attribute, so restoring its array alone would resize an uploaded buffer.
const releasedBuffers = new WeakMap();

function onReleasedBufferUpload(renderer) {
  const row = releasedBuffers.get(this);
  if (renderer && !this.array.byteLength && !row.emptyOn?.has(renderer)) {
    (row.emptyOn ??= new Set()).add(renderer);
    bumpPackageDetachSerial();
  }
  row.onUpload.call(this);
}

function watchReleasedBuffer(record) {
  let row = releasedBuffers.get(record);
  if (!row) {
    row = { record, version: record.version, onUpload: record.onUploadCallback, emptyOn: null };
    releasedBuffers.set(record, row);
    record.onUpload(onReleasedBufferUpload);
  }
  return row;
}

/**
 * Release a marked geometry's non-kept CPU arrays (keep position, hull shading coordinates,
 * and index by record identity). Call only after the geometry is provably GPU-resident —
 * the residency pass invokes it right after stamping `spacefaceGpuResident`, and stamped-skip
 * paths retry it for geometries sealed by earlier passes.
 *
 * Keep an empty same-constructor array for layout readers until the immutable donor returns.
 */
export function detachPackageGeometry(geometry, renderer) {
  const found = geometryManifestEntry(geometry);
  if (!found) return false;
  const { manifest, entry } = found;
  if (entry.detached || entry.cpuReaders > 0) return false;
  if (renderer) entry.uploadedOn.set(renderer, true);

  let freed = 0;
  // A carrier can prove the shared upload. Its private instance lanes have no package donor.
  const attrs = entry.geometry.attributes || {};
  const keptRecords = new Set([entry.geometry.index, ...[...GEOMETRY_CPU_KEEP_ATTRIBUTES].map(name => {
    const attribute = attrs[name];
    return attribute?.isInterleavedBufferAttribute === true ? attribute.data : attribute;
  })]);
  const seenRecords = new Set();
  for (const name of Object.keys(attrs)) {
    if (GEOMETRY_CPU_KEEP_ATTRIBUTES.has(name)) continue;
    const attribute = attrs[name];
    if (!attribute || attribute.isGLBufferAttribute === true) continue;
    const record = attribute.isInterleavedBufferAttribute === true ? attribute.data : attribute;
    if (!record || keptRecords.has(record) || manifest.sharedGeometryRecords.has(record)) continue;
    entry.released.push({ name, record });
    if (seenRecords.has(record)) continue;
    seenRecords.add(record);
    entry.releasedRecords.push(watchReleasedBuffer(record));
    const array = record.array;
    if (array && array.byteLength > 0) {
      freed += array.byteLength;
      record.array = new array.constructor(0);
    }
  }
  if (entry.released.length === 0) {
    // Nothing releasable (e.g. position-only geometry) — leave the entry attached so it
    // stays out of gate/rehydrate handling entirely.
    return false;
  }
  entry.detached = true;
  bumpPackageDetachSerial();
  entry.freedBytes = freed;
  manifest.totals.detachedGeometries += 1;
  manifest.totals.detachedGeometryBytes += freed;
  return true;
}

/**
 * Whether a draw/upload of this detached geometry on `renderer` would re-upload the emptied
 * arrays — the geometry twin of detachedTextureUploadPending (SPEC F2 §3.4). Geometry attribute
 * records live in a renderer-private WeakMap unreachable from `renderer`, so a ledger answers
 * "would this context re-upload": recordsDied (dispose dropped them), a version moved on a
 * released record (needsUpdate re-entered the uploader), or this renderer never uploaded
 * post-detach state at all.
 */
export function detachedGeometryUploadPending(geometry, renderer) {
  const found = geometryManifestEntry(geometry);
  return detachedGeometryEntryUploadPending(found && found.entry, renderer);
}

function detachedGeometryEntryUploadPending(entry, renderer) {
  if (!entry || !entry.detached) return false;
  if (entry.recordsDied) return true;
  const records = entry.releasedRecords;
  for (let i = 0; i < records.length; i++) {
    const row = records[i];
    if (row.emptyOn?.has(renderer) || row.record.version !== row.version) return true;
  }
  return entry.uploadedOn.get(renderer) !== true;
}

/**
 * Drop the manifest for an evicted package generation; its resources are gone with that entry.
 *
 * `owner` is the manifest returned by the registering decode. Hash-only callers are retained for
 * source-GLB/test compatibility, but are allowed to release only an unambiguous live generation.
 * That refusal is deliberate: a content hash alone cannot identify which decoded resources have
 * actually retired when two registries hold the same immutable package.
 */
export function dropPackageDetachManifest(contentHash, owner = null) {
  const hash = String(contentHash || '');
  let manifest = null;
  if (owner && typeof owner === 'object') {
    const candidate = Number.isInteger(owner.manifestId)
      ? manifests.get(owner.manifestId)
      : null;
    if (candidate && candidate === owner && candidate.contentHash === hash) manifest = candidate;
  } else if (owner != null) {
    const candidate = manifests.get(owner);
    if (candidate && candidate.contentHash === hash) manifest = candidate;
  } else {
    const candidates = manifestsForHash(hash);
    if (candidates.length === 1) manifest = candidates[0];
  }
  if (!manifest) return false;
  manifest.evicted = true;
  // Eviction retires every pending release this manifest carried — the settle latch must
  // re-verify promptly rather than hold a stale armed verdict for its sweep window.
  bumpPackageDetachSerial();
  manifests.delete(manifest.manifestId);
  const hashManifests = manifestsByContentHash.get(manifest.contentHash);
  if (hashManifests) {
    hashManifests.delete(manifest);
    if (hashManifests.size === 0) manifestsByContentHash.delete(manifest.contentHash);
  }
  return true;
}

function decodedTemplate(decoded) {
  return (decoded && decoded.scene) || decoded;
}

function textureFingerprint(resource) {
  if (!isTextureLike(resource)) return null;
  const image = resource.image;
  return {
    compressed: resource.isCompressedTexture === true,
    format: resource.format ?? null,
    name: resource.name || '',
    width: Number(image && image.width) || 0,
    height: Number(image && image.height) || 0,
  };
}

function textureRefillPayloadShape(texture) {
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
  const shape = textureRefillPayloadShape(texture);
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

function textureRefillMismatchReason(entry, texture) {
  const fp = textureFingerprint(texture);
  if (!fp) return 'ordinal-donor-missing';
  if (fp.compressed !== entry.compressed || fp.format !== entry.format || fp.name !== entry.name) {
    return 'ordinal-donor-shape-mismatch';
  }
  if (!hasTextureRefillPayload(entry, texture)) return 'ordinal-donor-cpu-payload-missing';
  if ((entry.width > 0 && fp.width !== entry.width)
      || (entry.height > 0 && fp.height !== entry.height)) return 'ordinal-donor-shape-mismatch';
  return null;
}

function textureRefillMismatch(entry, manifest, texture, reason) {
  return {
    manifestId: manifest.manifestId,
    contentHash: manifest.contentHash,
    assetId: manifest.assetId,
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
      fingerprint: textureFingerprint(texture),
      payload: textureRefillPayloadShape(texture),
    },
  };
}

/**
 * Mirrors three's setTexture2D upload gate (r184): whether this texture's next bind re-enters
 * uploadTexture — its version moved (needsUpdate) or its properties record was recreated after
 * a dispose freed it. On a detached texture that answer is the admission-touch throw: the
 * uploader reads mipmaps[0]/image on the emptied payload. `properties` is the renderer's own
 * `renderer.properties` map. A detached texture whose upload stamp still holds binds its live
 * GPU copy and stays released, so callers pay the re-decode only for textures a draw would
 * actually re-upload.
 */
export function detachedTextureUploadPending(texture, properties) {
  if (!isPackageTextureDetached(texture)) return false;
  if (texture.isRenderTargetTexture === true || texture.isExternalTexture === true) return false;
  if (!(texture.version > 0)) return false;
  const props = properties && typeof properties.get === 'function'
    ? properties.get(texture)
    : null;
  return !props || props.__version !== texture.version;
}

function presentedMaterialList(material) {
  if (!material) return null;
  if (Array.isArray(material)) return material;
  return material.isMaterial === true || material.isTexture === true ? [material] : [material];
}

// ShaderMaterial texture slots do not live in the fixed map/normalMap vocabulary. The flipbook
// and plume sheets use these stable uniform names; checking them directly keeps the per-draw
// guard O(1) instead of walking arbitrary sky/post uniform objects.
function presentedUniformTexture(mat) {
  const uniforms = mat && mat.uniforms;
  if (!uniforms || typeof uniforms !== 'object') return null;
  const sheet = uniforms.uSheet && uniforms.uSheet.value;
  if (sheet && sheet.isTexture === true) return sheet;
  const map = uniforms.uMap && uniforms.uMap.value;
  if (map && map.isTexture === true) return map;
  return null;
}

/**
 * Whether this presented draw would upload a released package payload.
 * Geometry: three's attribute update creates a zero-length buffer when its GPU record is gone
 * or the released attribute's version moved, and the following drawElements then fails with
 * "Vertex buffer is not big enough". Texture: three's compressed texStorage reads mipmaps[0]
 * on the emptied chain (`Ye[0].width` once minified). Both are silent while the live GPU copy
 * still matches; the orientation hold covers the resize window where that copy is no longer
 * safe to trust and the version stamp has not moved yet.
 */
export function detachedPresentedDrawBlocked(renderer, geometry, material) {
  const hold = !!(renderer && orientationHolds.has(renderer));
  const geometryMark = geometry && geometry.userData && geometry.userData.spacefaceCpuDetach;
  if (geometryMark && (
    detachedGeometryUploadPending(geometry, renderer)
    || (hold && isPackageGeometryDetached(geometry))
  )) return true;
  const materials = presentedMaterialList(material);
  if (!materials) return false;
  const properties = renderer && renderer.properties;
  for (let i = 0; i < materials.length; i++) {
    const mat = materials[i];
    if (!mat) continue;
    for (let k = 0; k < PRESENTED_DETACH_TEXTURE_KEYS.length; k++) {
      const texture = mat[PRESENTED_DETACH_TEXTURE_KEYS[k]];
      if (!texture || texture.isTexture !== true) continue;
      if (detachedTextureUploadPending(texture, properties)) return true;
      if (hold && isPackageTextureDetached(texture)) return true;
    }
    const uniformTexture = presentedUniformTexture(mat);
    if (uniformTexture) {
      if (detachedTextureUploadPending(uniformTexture, properties)) return true;
      if (hold && isPackageTextureDetached(uniformTexture)) return true;
    }
  }
  return false;
}

/**
 * Set-level twin of detachedPresentedDrawBlocked: whether ANY detached package resource could
 * block a presented draw on `renderer` right now — a refill in flight, an aspect hold, or a
 * released payload whose live GPU copy this context can no longer trust. The unready-draw
 * guard's settle latch consults this scan once per settle transition (and on a bounded cadence
 * while it reports armed) so the raw renderBufferDirect swap can never strand a stale payload
 * without the guard that queues its refill.
 */
export function presentedDetachDrawsArmed(renderer) {
  if (presentedDetachRehydrate) return true;
  if (renderer && orientationHolds.has(renderer)) return true;
  const properties = renderer && renderer.properties;
  for (const manifest of manifests.values()) {
    if (!manifest || manifest.evicted) continue;
    const totals = manifest.totals || {};
    if (totals.detachedGeometries > 0) {
      for (const entry of manifest.geometryEntries) {
        if (entry && entry.detached === true
            && detachedGeometryEntryUploadPending(entry, renderer)) return true;
      }
    }
    if (totals.detachedTextures > 0) {
      for (const entry of manifest.entries) {
        if (entry && entry.detached === true
            && detachedTextureUploadPending(entry.texture, properties)) return true;
      }
    }
  }
  return false;
}

/**
 * One in-flight presented refill. The draw guard and the orientation hold share it so a
 * package cannot be decoded twice. A supplied resource cohort excludes unrelated cached
 * packages; unscoped guard callers retain the complete-registry fallback. The hold drops only
 * after the requested refill finishes, so the next frame cannot upload an empty mirror.
 */
function presentedResourceManifests(resources) {
  if (!resources) return detachedManifestList();
  const wanted = new Set();
  const add = (resource) => {
    // Texture clones can carry the package mark while sharing its canonical Source. Refill
    // that live generation too; the manifest's exact resource pairing still owns all writes.
    const mark = resource?.userData?.spacefaceCpuDetach;
    const manifest = mark && manifestForMark(mark);
    if (manifest && !manifest.evicted && manifestHasDetachedEntries(manifest)) wanted.add(manifest);
  };
  for (const list of [resources.geometries, resources.textures]) {
    for (const resource of list || []) add(resource);
  }
  // A blocked native draw already owns its exact geometry and material array. Use the same
  // binding-slot vocabulary as preparePresentedDraw; no scene walk or fleet fallback.
  add(resources.geometry);
  const material = resources.material;
  const array = Array.isArray(material);
  for (let i = 0; i < (array ? material.length : material ? 1 : 0); i++) {
    const item = array ? material[i] : material;
    for (const key of PRESENTED_DETACH_TEXTURE_KEYS) add(item?.[key]);
    add(presentedUniformTexture(item));
  }
  return wanted;
}

export function queuePresentedDetachRehydrate(renderer, resources = null) {
  const wanted = presentedResourceManifests(resources);
  if (presentedDetachRehydrate) {
    for (const manifest of wanted) presentedDetachRequestedManifests.add(manifest);
    if (renderer) presentedDetachHeldRenderers.add(renderer);
    return presentedDetachRehydrate;
  }
  // Cohorts joining during an awaited decode stay on this one serial runway. Offscreen
  // cached packages are not a dependency of a scoped orientation request.
  const requested = new Set(wanted);
  refillDiagnosticRows = 0;
  presentedDetachRequestedManifests = requested;
  const held = new Set(renderer ? [renderer] : []);
  presentedDetachHeldRenderers = held;
  let flight = null;
  flight = Promise.resolve()
    .then(async () => {
      try {
        const completed = new Set();
        let result = null;
        do {
          const batch = [...requested].filter(manifest => !completed.has(manifest));
          const receipt = await rehydrateManifestList(batch);
          for (const manifest of batch) completed.add(manifest);
          if (!result) result = receipt;
          else {
            result.skipped &&= receipt.skipped;
            for (const key of ['packages', 'textures', 'geometries', 'bytes']) result[key] += receipt[key];
            for (const key of ['errors', 'geometryMismatches', 'textureMismatches']) result[key].push(...receipt[key]);
          }
        } while (completed.size < requested.size);
        return result;
      } finally {
        // Close registration synchronously with the final drain, before resolving its promise:
        // a late caller must join a still-draining flight or start its own, never miss both.
        if (presentedDetachRehydrate === flight) {
          presentedDetachRehydrate = null;
          presentedDetachRequestedManifests = null;
          presentedDetachHeldRenderers = null;
        }
        for (const target of held) orientationHolds.delete(target);
        held.clear();
      }
    });
  presentedDetachRehydrate = flight;
  return flight;
}

/** Test seam: the refill promised by the latest presented-draw block, or null. */
export function presentedDetachRehydrateInFlight() {
  return presentedDetachRehydrate;
}

/**
 * Mark this renderer so the next presented draws of CPU-detached package resources wait
 * for a refill. Used when the drawing buffer flips aspect (phone rotation): that is the
 * window that re-entered upload without a context-loss event.
 */
export function noteOrientationDetachedHold(renderer, resources = null) {
  if (!renderer) return false;
  orientationHolds.add(renderer);
  bumpPackageDetachSerial();
  queuePresentedDetachRehydrate(renderer, resources);
  return true;
}

/** True while a drawing-buffer aspect flip is waiting on one package refill. */
export function orientationDetachedHoldActive(renderer) {
  return !!(renderer && orientationHolds.has(renderer));
}

/**
 * Hide this drawable for the aspect-flip hold so three's projectObject cannot
 * upload a released CPU mirror. A renderBufferDirect skip is too late: the
 * attribute update runs first and creates a zero-length buffer. Uploads that
 * are pending outside the hold stay visible — hiding those until the upload
 * lands never reaches the draw that clears the pending bit.
 */
function compressedMipsMissing(texture) {
  // A compressed 2D-array texture uploads from the same mip chain as a 2D one — three reads
  // mipmaps[0].width for texStorage3D before walking the levels — so an emptied array chain is
  // exactly the same unsafe upload. The layer count lives on image.depth, not in these records.
  if (!texture || (texture.isCompressedTexture !== true && texture.isCompressedArrayTexture !== true)) {
    return false;
  }
  const mips = texture.mipmaps;
  return !(Array.isArray(mips) && mips.length > 0 && mips[0] && Number(mips[0].width) > 0);
}

/**
 * Put a sibling's compressed chain back on every presented slot that lost its own.
 * Returns true when at least one slot was refilled.
 */
/**
 * A Texture.clone() copies the detach mark and an already-emptied mip chain.
 * The clone fails the manifest identity check, so the pending-upload gate never
 * rehydrates it. When the live entry still holds levels, hand that chain over.
 */
function adoptManifestCompressedMips(texture) {
  if (!compressedMipsMissing(texture)) return false;
  const mark = texture.userData && texture.userData.spacefaceCpuDetach;
  if (!mark) return false;
  const manifest = manifestForMark(mark);
  if (!manifest || manifest.evicted) return false;
  const entry = manifest.entries[mark.ordinal];
  const donor = entry && entry.texture;
  if (!donor || donor === texture || compressedMipsMissing(donor)) return false;
  texture.mipmaps = donor.mipmaps.slice();
  return true;
}

export function restorePresentedCompressedMips(material) {
  const materials = presentedMaterialList(material);
  if (!materials) return false;
  let restored = false;
  for (let i = 0; i < materials.length; i++) {
    const mat = materials[i];
    if (!mat) continue;
    for (let k = 0; k < PRESENTED_DETACH_TEXTURE_KEYS.length; k++) {
      const texture = mat[PRESENTED_DETACH_TEXTURE_KEYS[k]];
      if (!texture || texture.isTexture !== true) continue;
      if (restoreSharedCompressedMips(texture) || adoptManifestCompressedMips(texture)) restored = true;
    }
  }
  return restored;
}

/**
 * Refill compressed textures an exact-target draw would upload with an empty
 * chain. Covers the manifest texture (rehydrate) and a clone whose copied mark
 * is not that entry (rehydrate, then copy the restored chain).
 */
export async function refillPresentedCompressedUploads(textures, renderer = null) {
  // Residency just uploaded and released these chains. An exact-target touch binds that same
  // native texture when Three's current renderer properties still hold its handle and version;
  // decoding the immutable GLB again here immediately undoes the residency pass. Three replaces
  // these context-local records on restore/disposal. A lost context or missing handle/stamp keeps
  // the existing real refill path; do not infer residency from a copied userData detach mark.
  let currentProperties = null;
  try {
    const gl = renderer?.getContext?.();
    if (gl && typeof gl.isContextLost === 'function' && !gl.isContextLost()
      && typeof renderer?.properties?.get === 'function') currentProperties = renderer.properties;
  } catch { /* an unavailable context cannot prove a live resident copy */ }
  const needsManifest = [];
  for (const texture of textures || []) {
    if (!texture || texture.isCompressedTexture !== true) continue;
    if (!(texture.version > 0) || !compressedMipsMissing(texture)) continue;
    if (currentProperties) {
      let properties = null;
      try { properties = currentProperties.get(texture); } catch { /* restore instead */ }
      if (properties?.__webglTexture && properties.__version === texture.version) continue;
    }
    if (restoreSharedCompressedMips(texture) || adoptManifestCompressedMips(texture)) continue;
    if (texture.userData && texture.userData.spacefaceCpuDetach) needsManifest.push(texture);
  }
  const wanted = new Set();
  for (const texture of needsManifest) {
    const mark = texture.userData.spacefaceCpuDetach;
    const manifest = mark && manifestForMark(mark);
    if (manifest && !manifest.evicted) wanted.add(manifest);
  }
  for (const manifest of wanted) await rehydrateManifestOnce(manifest);
  for (const texture of needsManifest) adoptManifestCompressedMips(texture);
}

/** Hold CPU chains for every texture this draw is about to bind. */
export function retainPresentedTextureLeases(textures) {
  const release = [];
  const seen = new Set();
  for (const texture of textures || []) {
    if (!texture || texture.isTexture !== true || seen.has(texture)) continue;
    seen.add(texture);
    release.push(retainTextureUploadLease(texture));
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    for (const fn of release) fn();
    release.length = 0;
  };
}

/**
 * True when the next bind of a presented compressed map would enter three's
 * uploader and read mipmaps[0] on an empty chain. A stamp-matched GPU copy is
 * left alone: the CPU mirror is supposed to be empty after a proven upload.
 */
export function presentedCompressedUploadUnsafe(renderer, material) {
  const materials = presentedMaterialList(material);
  if (!materials) return false;
  const properties = renderer && renderer.properties;
  for (let i = 0; i < materials.length; i++) {
    const mat = materials[i];
    if (!mat) continue;
    for (let k = 0; k < PRESENTED_DETACH_TEXTURE_KEYS.length; k++) {
      const texture = mat[PRESENTED_DETACH_TEXTURE_KEYS[k]];
      if (!compressedMipsMissing(texture)) continue;
      if (!(texture.version > 0)) continue;
      const props = properties && typeof properties.get === 'function'
        ? properties.get(texture)
        : null;
      // Same gate as three's setTexture2D: a matching stamp does not upload.
      if (props && props.__version === texture.version) continue;
      return true;
    }
  }
  return false;
}

/**
 * Restore available compressed donors and test this draw's live upload state in
 * one slot pass. The old helpers remain for callers that need their separate
 * answers; the per-draw guard needs both and must not allocate singleton lists
 * or rescan every material three times. No material cache: versions, slot
 * replacements, disposed GPU records, and orientation holds can change each draw.
 */
const PRESENTED_BLOCK_ROWS = 32;
/** Bounded ledger of why presented draws waited on freed CPU bytes: asset x slot cause. */
const presentedBlockLedger = new Map();
let presentedBlockTotal = 0;
function notePresentedBlock(kind, cause, mark, name) {
  presentedBlockTotal += 1;
  const manifest = mark ? manifestForMark(mark) : null;
  const asset = String((manifest && manifest.assetId) || name || '?').slice(0, 64);
  const key = `${kind}|${cause}|${asset}`;
  let row = presentedBlockLedger.get(key);
  if (!row) {
    if (presentedBlockLedger.size >= PRESENTED_BLOCK_ROWS) return;
    row = { kind, cause, asset, draws: 0 };
    presentedBlockLedger.set(key, row);
  }
  row.draws += 1;
}

function checkPresentedTextureSlot(texture, hold, properties) {
  const blocked = presentedTextureSlotBlocked(texture, hold, properties);
  if (blocked) {
    // Only a refused draw pays for the ledger. 'orientation-hold' is a deliberate wait;
    // 'no-gpu-record' means the GPU copy was disposed (or this is a fresh texture object)
    // after the bytes were freed; 'version-ahead' means something re-versioned a texture
    // whose only copy lives on the GPU.
    const props = properties && typeof properties.get === 'function' ? properties.get(texture) : null;
    const cause = blocked === 2 ? 'orientation-hold'
      : (!props || props.__version === undefined ? 'no-gpu-record' : 'version-ahead');
    notePresentedBlock('texture', cause, texture.userData && texture.userData.spacefaceCpuDetach, texture.name);
  }
  return blocked !== 0;
}

function presentedTextureSlotBlocked(texture, hold, properties) {
  if (!texture) return 0;
  let missing = compressedMipsMissing(texture);
  let detached = false;
  if (texture.isTexture === true) {
    if (missing && (restoreSharedCompressedMips(texture) || adoptManifestCompressedMips(texture))) {
      missing = false;
    }
    detached = isPackageTextureDetached(texture);
  }
  if (hold && detached) return 2;
  // A released texture is refused only while its bytes are actually gone. One that holds a
  // chain again (refilled, or handed a sibling's chain just above) uploads on this bind like
  // any other texture; refusing it waits on a re-decode that has nothing left to restore.
  const detachedUpload = detached
    && texture.isRenderTargetTexture !== true && texture.isExternalTexture !== true
    && textureCpuPayloadMissing(texture);
  if ((!missing && !detachedUpload) || !(texture.version > 0)) return 0;
  const props = properties && typeof properties.get === 'function'
    ? properties.get(texture)
    : null;
  return !props || props.__version !== texture.version ? 1 : 0;
}

export function preparePresentedDraw(renderer, geometry, material) {
  const hold = !!(renderer && orientationHolds.has(renderer));
  let blocked = false;
  const geometryMark = geometry && geometry.userData && geometry.userData.spacefaceCpuDetach;
  if (geometryMark && geometryMark.kind === 'geometry') {
    const manifest = manifestForMark(geometryMark);
    const entry = manifest && !manifest.evicted && manifest.geometryEntries[geometryMark.ordinal];
    if (entry?.detached && ownsGeometry(entry, geometry)) {
      blocked = hold || detachedGeometryEntryUploadPending(entry, renderer);
      if (blocked) notePresentedBlock('geometry', hold ? 'orientation-hold' : 'upload-pending', geometryMark, geometry.name);
    }
  }
  if (!material) return blocked;
  const array = Array.isArray(material);
  const length = array ? material.length : 1;
  const properties = renderer && renderer.properties;
  for (let i = 0; i < length; i++) {
    const mat = array ? material[i] : material;
    if (!mat) continue;
    let materialBlocked = false;
    let lastSafeTexture = null;
    for (const key of PRESENTED_DETACH_TEXTURE_KEYS) {
      const texture = mat[key];
      // Packed roughness, metalness and AO can bind the same texture object. Reuse the
      // successful check within this draw while continuing to read each live binding.
      if (!texture || texture === lastSafeTexture) continue;
      if (checkPresentedTextureSlot(texture, hold, properties)) {
        blocked = true;
        materialBlocked = true;
        lastSafeTexture = null;
      } else {
        lastSafeTexture = texture;
        if (!hold) {
          // A stamp-matched loose build-static image has already been copied to the GPU. Its DOM
          // decode is only context-restore insurance, so the manifest-backed release can retire it.
          detachStaticImageTextureIfResident(renderer, texture);
        }
      }
    }
    const uniformTexture = presentedUniformTexture(mat);
    if (uniformTexture) {
      if (checkPresentedTextureSlot(uniformTexture, hold, properties)) {
        blocked = true;
        materialBlocked = true;
      } else if (!hold && !materialBlocked) {
        detachStaticImageTextureIfResident(renderer, uniformTexture);
      }
    }
  }
  return blocked;
}

export function orientationHoldHidesDrawable(renderer, object) {
  if (!orientationDetachedHoldActive(renderer) || !object) return false;
  if (isPackageGeometryDetached(object.geometry)) return true;
  const materials = presentedMaterialList(object.material);
  if (!materials) return false;
  for (let i = 0; i < materials.length; i++) {
    const mat = materials[i];
    if (!mat) continue;
    for (let k = 0; k < PRESENTED_DETACH_TEXTURE_KEYS.length; k++) {
      const texture = mat[PRESENTED_DETACH_TEXTURE_KEYS[k]];
      if (texture && texture.isTexture === true && isPackageTextureDetached(texture)) return true;
    }
    const uniformTexture = presentedUniformTexture(mat);
    if (uniformTexture && isPackageTextureDetached(uniformTexture)) return true;
  }
  return false;
}

async function rehydrateManifest(manifest) {
  const trace = traceManifestRefill(manifest);
  trace?.('decode:start');
  // Clear canonical GPU-resident marks on textures this manifest is actively rehydrating so
  // manifest.redecode() always transcodes real donor mipmaps instead of receiving this same
  // emptied canonical texture back from the texture bank.
  for (const entry of manifest.entries) {
    if (textureEntryReleased(entry)) clearBankTextureGpuResident(entry.texture);
  }
  // Only these phases issue decoder jobs. Verification I/O and resource rebinds can overlap
  // ordinary streaming without borrowing the recovery workers' cap.
  const decoded = await withRecoveryDecodeClass(setWorkerPhase => manifest.redecode(stage => {
    if (stage === 'prepass:start' || stage === 'parse:start') setWorkerPhase(true);
    else if (stage === 'prepass:complete' || stage === 'parse:complete') setWorkerPhase(false);
    trace?.(stage);
  }));
  trace?.('rebind:start');
  const template = decodedTemplate(decoded);
  if (!template) throw new Error(`Render package ${manifest.assetId} rehydrate returned no scene.`);
  const freshResources = [...manifest.collectResources(template)];
  const freshTextures = freshResources.filter(isTextureLike);
  // The package owner may retire while the immutable re-decode is in flight. Its texture and
  // geometry objects are then dead: do not reattach bytes or revive shared-source state on that
  // stale generation. Fresh donor textures can still have dedupe registrations to release.
  if (manifest.evicted) {
    for (const fresh of freshTextures) {
      try { if (typeof fresh.dispose === 'function') fresh.dispose(); } catch (_) {}
    }
    trace?.('rebind:evicted');
    return EVICTED_REFILL_RECEIPT;
  }
  const freshGeometries = freshResources.filter(isGeometryLike).filter(geometryDetachEligible);
  let restored = 0;
  let restoredBytes = 0;
  let restoredGeometries = 0;
  const geometryMismatches = [];
  const textureMismatches = [];
  for (const entry of manifest.geometryEntries) {
    if (!entry.detached) continue;
    const donor = freshGeometries[entry.ordinal];
    // Ordinal-paired donor must carry the identical attribute shape — a drift means the package
    // changed under its content hash; keep the entry detached and count it (texture doctrine).
    if (!donor || !sameGeometryFingerprint(entry.fingerprint, geometryFingerprint(donor))) {
      manifest.totals.mismatches += 1;
      geometryMismatches.push({
        manifestId: manifest.manifestId,
        contentHash: manifest.contentHash,
        assetId: manifest.assetId,
        geometryOrdinal: entry.ordinal,
        expected: geometryFingerprintEvidence(entry.fingerprint),
        actual: donor ? geometryFingerprintEvidence(geometryFingerprint(donor)) : null,
      });
      continue;
    }
    // Retire only empty allocations. Each borrowing VAO can still point at
    // that buffer, even when the source itself never drew on this context.
    for (const { record, emptyOn } of entry.releasedRecords) {
      if (!emptyOn) continue;
      for (const renderer of emptyOn) {
        renderer.invalidateGeometryUpload(entry.geometry, record);
        if (entry.views) for (const view of entry.views) renderer.invalidateGeometryUpload(view, record);
      }
    }
    for (const { name, record } of entry.released) {
      const donorAttr = donor.getAttribute(name);
      const donorRecord = donorAttr
        && (donorAttr.isInterleavedBufferAttribute === true ? donorAttr.data : donorAttr);
      if (!donorRecord || !donorRecord.array) continue;
      record.array = donorRecord.array;
    }
    // Version bumps force WebGLAttributes.update on the next bind so live records re-upload the
    // refilled bytes; records that died re-create on the same real arrays either way.
    for (const { record, onUpload } of entry.releasedRecords) {
      if (record.onUploadCallback === onReleasedBufferUpload) record.onUpload(onUpload);
      releasedBuffers.delete(record);
      record.version += 1;
    }
    // The old stamp describes pre-refill attribute versions. A stamped-skip admission must
    // not retire these new bytes before their first upload, nor certify an older GL context.
    entry.geometry.userData.spacefaceGpuResident = false;
    if (entry.views) for (const view of entry.views) view.userData.spacefaceGpuResident = false;
    entry.uploadedOn = new WeakMap();
    entry.recordsDied = false;
    // The refill consumed the released-name/record pairs: a later re-detach re-collects them
    // fresh — clearing here keeps the list from accreting duplicates across cycles (W140-D3).
    entry.released.length = 0;
    entry.releasedRecords.length = 0;
    entry.detached = false;
    restoredGeometries += 1;
    restoredBytes += entry.freedBytes;
    entry.freedBytes = 0;
  }
  for (const entry of manifest.entries) {
    if (!textureEntryReleased(entry)) continue;
    const fresh = freshTextures[entry.ordinal];
    const mismatchReason = textureRefillMismatchReason(entry, fresh);
    if (mismatchReason) {
      // Never replace a live texture's source/mip chain with a missing or wrong ordinal donor.
      // Keep the entry detached and retain asset/hash/ordinal evidence for the owning loader.
      manifest.totals.mismatches += 1;
      textureMismatches.push(textureRefillMismatch(entry, manifest, fresh, mismatchReason));
      continue;
    }
    const texture = entry.texture;
    if (entry.hadMipmaps || entry.compressed) texture.mipmaps = fresh.mipmaps;
    if (entry.sharedEntry && entry.sharedEntry.releasedUsers) {
      entry.sharedEntry.releasedUsers.delete(texture);
    }
    if (entry.hadSourceData && texture.source) {
      texture.source.data = fresh.source ? fresh.source.data : null;
    }
    // Refilling the canonical shared Source serves every adopted user across manifests — clear
    // the entry's released flag so siblings' released-state re-derives without a second decode.
    if (entry.sharedEntry) noteSharedImageSourceRefilled(entry.sharedEntry);
    // A sibling's refill restores this texture's immutable mirror too. Keep its upload version
    // only when the exact native texture and source proved at detach still belong to this context.
    // A cold or changed context keeps the existing re-upload path.
    if (!detachedCompressedUploadStillCurrent(texture, entry.compressedUpload)) texture.needsUpdate = true;
    entry.compressedUpload = null;
    entry.detached = false;
    restored += 1;
    restoredBytes += entry.freedBytes;
    entry.freedBytes = 0;
  }
  manifest.detachedSources.clear();
  manifest.freedPayloads = new WeakSet(); // WeakSet has no clear() — re-mint
  manifest.totals.restores += 1;
  manifest.totals.restoredTextures += restored;
  manifest.totals.restoredBytes += restoredBytes;
  manifest.totals.restoredGeometries += restoredGeometries;
  if (!manifest.entries.some((entry) => entry.detached)
      && !manifest.geometryEntries.some((entry) => entry.detached)) {
    // (detached membership is derived now — nothing to delete.)
  }
  // Donor textures may have been adopted as dedupe users during this decode — release the
  // registration so a never-uploaded donor can't wedge the entry's all-resident check.
  for (const fresh of freshTextures) {
    try { if (typeof fresh.dispose === 'function') fresh.dispose(); } catch (_) {}
  }
  trace?.('rebind:complete');
  return {
    textures: restored,
    geometries: restoredGeometries,
    bytes: restoredBytes,
    geometryMismatches,
    textureMismatches,
  };
}

/** Fail closed when a requested geometry refill did not restore every released source buffer. */
export function assertPackageGeometryRefillReady(geometries, receipt) {
  const mismatches = Array.isArray(receipt?.geometryMismatches) ? receipt.geometryMismatches : [];
  const errors = Array.isArray(receipt?.errors) ? receipt.errors : [];
  const unresolved = [];
  for (const geometry of geometries || []) {
    if (!isPackageGeometryDetached(geometry)) continue;
    const mark = geometry.userData?.spacefaceCpuDetach;
    const manifest = mark && manifestForMark(mark);
    const entry = manifest && manifest.geometryEntries[mark.ordinal];
    unresolved.push({
      uuid: geometry.uuid || null,
      name: geometry.name || null,
      manifestId: mark.manifestId ?? null,
      contentHash: mark.contentHash || null,
      assetId: manifest?.assetId || null,
      geometryOrdinal: mark.ordinal ?? null,
      expected: geometryFingerprintEvidence(entry?.fingerprint),
      current: geometryFingerprintEvidence(geometryFingerprint(geometry)),
    });
  }
  const requestedKeys = new Set((geometries || []).map((geometry) => {
    const mark = geometry?.userData?.spacefaceCpuDetach;
    return mark && mark.kind === 'geometry'
      ? `${mark.manifestId}:${mark.ordinal}` : null;
  }).filter(Boolean));
  const requestedAssetIds = new Set(unresolved.map((row) => row.assetId).filter(Boolean));
  const requestedMismatches = mismatches.filter((row) => requestedKeys.has(`${row.manifestId}:${row.geometryOrdinal}`));
  const unrelatedMismatches = mismatches.filter((row) => !requestedKeys.has(`${row.manifestId}:${row.geometryOrdinal}`));
  const requestedErrors = errors.filter((row) => requestedAssetIds.has(row.assetId));
  const unrelatedErrors = errors.filter((row) => !requestedAssetIds.has(row.assetId));
  if (unresolved.length === 0) {
    return {
      ready: true,
      restoredGeometries: receipt?.geometries || 0,
      unrelatedEvidence: {
        geometryMismatches: unrelatedMismatches,
        errors: unrelatedErrors,
      },
    };
  }
  const evidence = {
    errors: requestedErrors,
    geometryMismatches: requestedMismatches,
    unresolved,
    unrelatedEvidence: {
      geometryMismatches: unrelatedMismatches,
      errors: unrelatedErrors,
    },
  };
  const error = new Error(`Package geometry CPU refill incomplete: ${JSON.stringify(evidence)}`);
  error.name = 'PackageGeometryRefillError';
  error.code = 'SF_PACKAGE_GEOMETRY_REFILL_INCOMPLETE';
  error.geometryRefill = evidence;
  throw error;
}

/** Fail context restore closed while a required scene texture still has no refilled CPU payload. */
export function assertPackageTextureRefillReady(textures, receipt) {
  const mismatches = Array.isArray(receipt?.textureMismatches) ? receipt.textureMismatches : [];
  const errors = Array.isArray(receipt?.errors) ? receipt.errors : [];
  const unresolved = [];
  for (const texture of textures || []) {
    if (!isPackageTextureDetached(texture)) continue;
    const mark = texture.userData?.spacefaceCpuDetach || null;
    const manifest = mark && manifestForMark(mark);
    unresolved.push({
      uuid: texture.uuid || null,
      name: texture.name || null,
      manifestId: mark?.manifestId ?? null,
      contentHash: mark?.contentHash || null,
      textureOrdinal: Number.isInteger(mark?.ordinal) ? mark.ordinal : null,
      assetId: manifest?.assetId || null,
      current: textureRefillPayloadShape(texture),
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

/** Compact current/manifest geometry shapes for an exact-target VBO upload failure. */
export function packageGeometryUploadDiagnostics(geometries, { limit = 24 } = {}) {
  const input = Array.from(geometries || []).filter(isGeometryLike);
  const rows = input.slice(0, Math.max(0, limit | 0)).map((geometry) => {
    const mark = geometry.userData?.spacefaceCpuDetach || null;
    const manifest = mark && manifestForMark(mark);
    const entry = mark?.kind === 'geometry' && manifest
      ? manifest.geometryEntries[mark.ordinal] : null;
    const current = geometryFingerprint(geometry);
    const currentAttributes = {};
    for (const [name, attribute] of Object.entries(geometry.attributes || {})) {
      const record = attribute?.isInterleavedBufferAttribute === true ? attribute.data : attribute;
      const array = record?.array;
      currentAttributes[name] = {
        count: Number(attribute?.count) || 0,
        itemSize: Number(attribute?.itemSize) || 0,
        version: Number(record?.version) || 0,
        length: Number(array?.length) || 0,
        byteLength: Number(array?.byteLength) || 0,
        arrayType: array?.constructor?.name || null,
        stride: attribute?.isInterleavedBufferAttribute === true
          ? Number(record?.stride) || 0 : null,
        offset: attribute?.isInterleavedBufferAttribute === true
          ? Number(attribute?.offset) || 0 : null,
      };
    }
    // Diagnose the actual upload layout. Keep the raw accessor shape for donor checks.
    const expected = entry?.uploadPositionShape ? {
      ...entry.fingerprint,
      bufferShapes: { ...entry.fingerprint.bufferShapes, position: entry.uploadPositionShape },
    } : entry?.fingerprint;
    const markMatches = entry ? sameGeometryFingerprint(expected, current) : null;
    return {
      uuid: geometry.uuid || null,
      name: geometry.name || null,
      detached: isPackageGeometryDetached(geometry),
      mark: mark ? {
        manifestId: mark.manifestId ?? null,
        contentHash: mark.contentHash || null,
        assetId: manifest?.assetId || null,
        geometryOrdinal: mark.ordinal ?? null,
      } : null,
      manifestShapeMatches: markMatches,
      expected: entry ? geometryFingerprintEvidence(expected) : null,
      current: geometryFingerprintEvidence(current),
      currentAttributes,
      indexVersion: Number(geometry.index?.version) || 0,
    };
  });
  return { total: input.length, truncated: input.length > rows.length, rows };
}

function rehydrateManifestOnce(manifest) {
  // A queued cohort may have lost its owner while an earlier package was re-decoding.
  if (manifest.evicted) return Promise.resolve(EVICTED_REFILL_RECEIPT);
  // One in-flight decode per package: concurrent callers (the serial restore runway and a
  // targeted texture-level rehydrate) share the same promise instead of double-decoding the
  // immutable render.glb.
  if (!manifest.rehydrating) {
    manifest.rehydrating = rehydrateManifest(manifest).finally(() => {
      manifest.rehydrating = null;
    });
  }
  return manifest.rehydrating;
}

/**
 * Re-attach the CPU payloads of exactly the manifests covering `textures` — the narrow form of
 * rehydrateDetachedPackages for a caller holding the texture list a pass is about to bind (the
 * exact-target admission touch). The GPU copies these textures proved still live; this only
 * refills the emptied mipmaps/source.data so a bind that re-enters the uploader (moved version,
 * a different upload-cache key on the shared dedupe Source, or a properties record recreated
 * after dispose) reads real bytes instead of mipmaps[0] on an empty array. Untouched manifests
 * stay released, and the next residency stamp re-detaches whatever this restored.
 */
export async function rehydrateDetachedTextures(textures, options = {}) {
  const yieldToMain = typeof options.yieldToMain === 'function' ? options.yieldToMain : null;
  const wanted = new Set();
  for (const texture of textures || []) {
    if (!isPackageTextureDetached(texture)) continue;
    const mark = texture.userData && texture.userData.spacefaceCpuDetach;
    const manifest = mark && manifestForMark(mark);
    if (manifest && !manifest.evicted) wanted.add(manifest);
  }
  const result = {
    skipped: wanted.size === 0,
    packages: 0,
    textures: 0,
    geometries: 0,
    bytes: 0,
    errors: [],
    geometryMismatches: [],
    textureMismatches: [],
  };
  for (const manifest of wanted) {
    try {
      const receipt = await rehydrateManifestOnce(manifest);
      if (receipt.evicted) continue;
      result.packages += 1;
      result.textures += receipt.textures;
      result.geometries += receipt.geometries;
      result.bytes += receipt.bytes;
      result.geometryMismatches.push(...(receipt.geometryMismatches || []));
      result.textureMismatches.push(...(receipt.textureMismatches || []));
    } catch (error) {
      result.errors.push({ assetId: manifest.assetId, error: String(error && error.message || error) });
    }
    if (yieldToMain) await yieldToMain();
  }
  if (!result.packages && !result.errors.length) result.skipped = true;
  return result;
}

/**
 * Geometry twin of rehydrateDetachedTextures: refill the released attribute arrays of exactly
 * the manifests covering `geometries`. One manifest decode restores both its textures and its
 * geometries, so a caller holding both pending lists pays a single re-decode per package.
 */
export async function rehydrateDetachedGeometries(geometries, options = {}) {
  const yieldToMain = typeof options.yieldToMain === 'function' ? options.yieldToMain : null;
  const wanted = new Set();
  for (const geometry of geometries || []) {
    if (!isPackageGeometryDetached(geometry)) continue;
    const mark = geometry.userData && geometry.userData.spacefaceCpuDetach;
    const manifest = mark && manifestForMark(mark);
    if (manifest && !manifest.evicted) wanted.add(manifest);
  }
  const result = {
    skipped: wanted.size === 0,
    packages: 0,
    textures: 0,
    geometries: 0,
    bytes: 0,
    errors: [],
    geometryMismatches: [],
    textureMismatches: [],
  };
  for (const manifest of wanted) {
    try {
      const receipt = await rehydrateManifestOnce(manifest);
      if (receipt.evicted) continue;
      result.packages += 1;
      result.textures += receipt.textures;
      result.geometries += receipt.geometries;
      result.bytes += receipt.bytes;
      result.geometryMismatches.push(...(receipt.geometryMismatches || []));
      result.textureMismatches.push(...(receipt.textureMismatches || []));
    } catch (error) {
      result.errors.push({ assetId: manifest.assetId, error: String(error && error.message || error) });
    }
    if (yieldToMain) await yieldToMain();
  }
  if (!result.packages && !result.errors.length) result.skipped = true;
  return result;
}

/**
 * Re-populate every detached package texture's CPU payload by re-decoding its immutable package,
 * one package at a time (the serial restore runway — a burst of parallel decodes is exactly the
 * double-decode storm this exists to avoid). Runs before the context-restore re-upload pass so
 * textures upload real bytes again.
 */
export async function rehydrateDetachedPackages(options = {}) {
  const detached = detachedManifestList();
  return rehydrateManifestList(detached, options);
}

async function rehydrateManifestList(detached, options = {}) {
  const yieldToMain = typeof options.yieldToMain === 'function' ? options.yieldToMain : null;
  const count = detached.size ?? detached.length;
  const result = {
    skipped: count === 0,
    packages: 0,
    textures: 0,
    geometries: 0,
    bytes: 0,
    errors: [],
    geometryMismatches: [],
    textureMismatches: [],
  };
  if (count === 0) return result;
  for (const manifest of detached) {
    if (manifest.evicted) continue;
    try {
      const receipt = await rehydrateManifestOnce(manifest);
      if (receipt.evicted) continue;
      result.packages += 1;
      result.textures += receipt.textures;
      result.geometries += receipt.geometries;
      result.bytes += receipt.bytes;
      result.geometryMismatches.push(...(receipt.geometryMismatches || []));
      result.textureMismatches.push(...(receipt.textureMismatches || []));
    } catch (error) {
      result.errors.push({ assetId: manifest.assetId, error: String(error && error.message || error) });
    }
    if (yieldToMain) await yieldToMain();
  }
  if (!result.packages && !result.errors.length) result.skipped = true;
  return result;
}

/** Aggregate counters for residency/perf diagnostics. */
export function packageDetachDiagnostics() {
  const totals = {
    manifests: manifests.size,
    packagesWithDetachedTextures: detachedManifestList().length,
    detachedTextures: 0,
    detachedBytes: 0,
    detachedGeometries: 0,
    detachedGeometryBytes: 0,
    restores: 0,
    restoredTextures: 0,
    restoredBytes: 0,
    restoredGeometries: 0,
    mismatches: 0,
    /** Presented draws refused because the bytes they would upload were freed, worst first. */
    presentedBlocks: presentedBlockTotal,
    presentedBlocksByCause: [...presentedBlockLedger.values()].sort((a, b) => b.draws - a.draws).slice(0, 16)
      .map((row) => ({ ...row })),
  };
  for (const manifest of manifests.values()) {
    totals.detachedTextures += manifest.totals.detachedTextures;
    totals.detachedBytes += manifest.totals.detachedBytes;
    totals.detachedGeometries += manifest.totals.detachedGeometries;
    totals.detachedGeometryBytes += manifest.totals.detachedGeometryBytes;
    totals.restores += manifest.totals.restores;
    totals.restoredTextures += manifest.totals.restoredTextures;
    totals.restoredBytes += manifest.totals.restoredBytes;
    totals.restoredGeometries += manifest.totals.restoredGeometries;
    totals.mismatches += manifest.totals.mismatches;
  }
  return totals;
}

// Read-only probe seam: the owner-baseline capture names which asset's freed bytes blocked a draw.
try { globalThis.__sfPackageDetachDiagnostics = packageDetachDiagnostics; } catch (_) { /* frozen global */ }

/** Test/reset seam: drops every manifest (used by node --test isolation). */
export function resetPackageDetachManifestsForTests() {
  presentedBlockLedger.clear();
  presentedBlockTotal = 0;
  manifests.clear();
  manifestsByContentHash.clear();
  manifestSequence = 0;
  orientationHolds = new WeakSet();
  presentedDetachRehydrate = null;
  presentedDetachRequestedManifests = null;
  presentedDetachHeldRenderers = null;
}
