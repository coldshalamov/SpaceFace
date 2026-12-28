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
  applyBankManifestTextureDonors,
  assertBankTextureRefillReady,
  attachBankSourceProvider,
  bankTextureDetachCovers,
  bankTextureEntryFor,
  bankTextureEntryForOrdinalMark,
  bankTextureUploadPending,
  beginBankManifestTextureRefresh,
  bumpPackageDetachSerial,
  currentBankDeviceGeneration,
  detachBankStaticImageTexturesForMaterial,
  detachBankStaticImageTextureIfResident,
  detachBankTexture,
  dropBankManifestTextureRefs,
  hasDetachedBankTexturePending,
  isBankTextureDetached,
  isBankTextureGpuResident,
  listDetachedBankTextures,
  packageDetachSerialNow,
  PRESENTED_DETACH_TEXTURE_KEYS,
  refillBankTextures,
  registerBankTexture,
  registerStaticBankImageTexture,
  restoreBankCompressedMips,
  restoreBankCompressedMipsFromMark,
  retainTextureUploadLease,
  textureBankManifestStats,
  resetBankManifestState,
} from './textureBank.js';
import { withRecoveryDecodeClass } from './decodeTasks.js';
import { quantizedPositionBounds } from './quantizedBounds.js';

// The detach serial lives in the leaf module so imageSourceDedupe's own shared-source releases
// bump the same counter a restore consult watches — one serial covers the whole covered-release
// class (manifest detaches here, shared-source/per-user releases there). Re-exported so consult
// sites keep a single import site on this module (W143-H1).
export { packageDetachSerialNow } from './textureBank.js';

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
// Phone rotation (and any other drawing-buffer aspect flip) is the window where WebKit
// re-enters three's uploader for package resources whose CPU mirror was already released.
// While the hold is set, a presented draw of those resources is skipped and one rehydrate
// refills them before the next upload. Steady-state draws do not take the hold.
let orientationHolds = new WeakSet();
let presentedDetachRehydrate = null;
let presentedDetachRequestedManifests = null;
let presentedDetachRequestedTextures = null;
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

// Manifest texture entries only reference bank entries; the bank owns release state.
function textureEntryReleased(entry) {
  return !!entry && !!entry.bankEntry && isBankTextureDetached(entry.bankEntry.texture);
}

/** True when a bind that uploads this texture would find no CPU bytes to read. */
function textureCpuPayloadMissing(texture) {
  if (!texture) return true;
  if (texture.isCompressedTexture === true || texture.isCompressedArrayTexture === true) {
    const mips = texture.mipmaps;
    return !(Array.isArray(mips) && mips.length > 0 && mips[0] && Number(mips[0].width) > 0);
  }
  return !(texture.source && texture.source.data);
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
function deinterleaveKeptAttribute(geometry, name, packed) {
  const position = geometry.getAttribute && geometry.getAttribute(name);
  if (!position || position.isInterleavedBufferAttribute !== true) return;
  const interleaved = position.data;
  const source = interleaved.array;
  const itemSize = position.itemSize;
  // A cooked package already packed this exact accessor on the worker.
  // Keep the original interleaved fingerprint above for restore donors.
  let standalone = packed?.array;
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
  const manifestId = ++manifestSequence;
  const assetId = String(loaded.assetId || '');
  const manifest = {
    manifestId,
    assetId,
    contentHash,
    renderUrl: String(loaded.renderUrl || ''),
    evicted: false,
    rehydrating: null,
    decoded: null,
    bankSources: new Set(),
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
      const onGeometryDispose = () => {
        entry.recordsDied = true;
        entry.uploadedOn = new WeakMap();
        // Died records put every presented draw of this geometry back on the upload path —
        // the settle latch that unwraps the draw-time guard re-arms on this serial.
        bumpPackageDetachSerial();
      };
      // Stored so the eviction owner (dropPackageDetachManifest) can disconnect the ledger
      // instead of leaving it firing into the orphaned entry after the manifest retires.
      entry.disposeListener = onGeometryDispose;
      geometry.addEventListener('dispose', onGeometryDispose);
      return entry;
    }),
    entries: textures.map((texture, ordinal) => {
      const existingEntry = bankTextureEntryFor(texture);
      const sharedKey = (texture.userData && texture.userData.spacefaceSharedImageSourceKey) || null;
      let contentKey, sourceKey, kind;
      if (existingEntry) {
        contentKey = existingEntry.contentKey;
        sourceKey = existingEntry.sourceKey;
        kind = existingEntry.kind;
      } else if (sharedKey) {
        contentKey = sharedKey;
        sourceKey = `content:${sharedKey}`;
        kind = 'shared';
      } else {
        contentKey = `pkg:${contentHash}:${ordinal}`;
        sourceKey = `package:${manifestId}`;
        kind = 'package';
      }
      const bankEntry = registerBankTexture(texture, {
        contentKey,
        sourceKey,
        kind,
        detachable: true,
        ordinal,
        manifestRef: {
          manifestId,
          contentHash,
          assetId,
          ordinal,
        },
      }) || existingEntry;
      return { texture, ordinal, bankEntry };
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
    // its original manifest mark so Package B never orphans Package A's owner.
    const existingMark = entry.texture.userData && entry.texture.userData.spacefaceCpuDetach;
    const existingOwner = existingMark && manifestForMark(existingMark);
    if (existingOwner && !existingOwner.evicted && isBankTextureGpuResident(entry.texture)) {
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
    const source = geometry.attributes.position;
    // Only an untouched accessor from this decode owns its worker-packed
    // coordinates. Clones and edited buffers take the ordinary CPU path.
    const packed = source?.data?.version === 0 ? options.keptPositions?.get(source) : null;
    for (const name of GEOMETRY_CPU_KEEP_ATTRIBUTES) {
      const kept = deinterleaveKeptAttribute(geometry, name, name === 'position' ? packed : null);
      if (kept && name === 'position') {
        entry.uploadPositionShape = { ...entry.fingerprint.bufferShapes.position,
          length: kept.array.length, byteLength: kept.array.byteLength, stride: null, offset: null };
      }
    }
    if (packed?.bounds && geometry.attributes.position.array === packed.array
        && geometry.attributes.position.normalized) {
      applyQuantizedBounds(geometry, packed.bounds);
    } else if (!computePlainFloat32Bounds(geometry)) {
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
  const provider = createManifestTextureProvider(manifest);
  for (const entry of manifest.entries) {
    const bankEntry = entry.bankEntry;
    if (!bankEntry) continue;
    manifest.bankSources.add(bankEntry.source);
    attachBankSourceProvider(bankEntry, provider);
  }
  return manifest;
}

function applyQuantizedBounds(geometry, bounds) {
  const box = geometry.boundingBox ??= new Box3();
  const sphere = geometry.boundingSphere ??= new Sphere();
  box.min.fromArray(bounds);
  box.max.fromArray(bounds, 3);
  box.getCenter(sphere.center);
  sphere.radius = bounds[6];
}

/**
 * Bounds straight off dense Float32 or normalized integer positions. Identical results to three's
 * computeBoundingBox/computeBoundingSphere (same min/max, sphere centered on the box, radius =
 * max vertex distance) without a getX/getY/getZ call per vertex. Those generic accessors were
 * ~350 ms of main-thread JS across the swarm arena's package admissions (two full passes for
 * the sphere plus one for the box). Returns false — caller falls back to three — for anything
 * outside the supported cases (morph targets, interleaved, unsupported encodings, itemSize ≠ 3).
 * One deliberate difference: an empty position array yields an empty box with a (0,0,0)/0
 * sphere instead of three's NaN-centered sphere, so downstream cull/raycast math stays finite.
 */
export function computePlainFloat32Bounds(geometry) {
  const position = geometry && geometry.attributes && geometry.attributes.position;
  if (!position || position.isInterleavedBufferAttribute || position.itemSize !== 3) return false;
  if (geometry.morphAttributes && geometry.morphAttributes.position
    && geometry.morphAttributes.position.length) return false;
  const a = position.array;
  if (position.normalized) {
    const bounds = quantizedPositionBounds(a, position.count);
    if (!bounds) return false;
    applyQuantizedBounds(geometry, bounds);
    return true;
  } else if (!(a instanceof Float32Array)) return false;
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

/**
 * Manifest for one build-static HTML image texture. The bank owns the immutable URL source,
 * its reload provider and the released payload state.
 */
export function createStaticImageDetachManifest(texture, options = {}) {
  const entry = registerStaticBankImageTexture(texture, options);
  if (!entry) return null;
  return {
    manifestId: null,
    contentHash: entry.contentKey,
    assetId: entry.manifestRef?.assetId || texture.name || entry.staticUrl,
    renderUrl: entry.staticUrl,
    evicted: false,
    entries: [{ texture, ordinal: 0, bankEntry: entry }],
    geometryEntries: [],
  };
}

/** Release a loose build-static image only after this renderer's exact upload stamp is live. */
export function detachStaticImageTextureIfResident(renderer, texture) {
  return detachBankStaticImageTextureIfResident(renderer, texture);
}

/**
 * Opportunistically retire every loose static image bound by this material.
 */
export function detachStaticImageTexturesForMaterial(renderer, material) {
  return detachBankStaticImageTexturesForMaterial(renderer, material);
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
  return isBankTextureDetached(texture);
}

/** Whether a live bank entry covers THIS texture object for release/recovery. */
export function packageTextureDetachCovers(texture) {
  return bankTextureDetachCovers(texture);
}

/** Release a registered texture's CPU payload after its upload. */
export function detachPackageTexture(texture, renderer = null) {
  return detachBankTexture(texture, renderer);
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
 * arrays underneath it. Throws (and releases) when the source cannot be restored. A geometry
 * pending at capture whose manifest generation evicts during the await is unresolved even though
 * eviction flips isPackageGeometryDetached to false: fail closed (receipt attached) instead of
 * handing the binding owner zero-length arrays as refilled.
 */
export async function preparePackageGeometryForBinding(geometries, options = {}) {
  const unique = [...new Set((geometries || []).filter(isGeometryLike))];
  const release = retainPackageGeometryCpu(unique);
  try {
    const pending = unique.filter(isPackageGeometryDetached);
    if (pending.length > 0) {
      // Capture the exact manifest generation each pending geometry resolves through now.
      // Eviction during the await deletes that generation (manifestForMark then misses, or
      // falls back to a same-hash sibling), flipping isPackageGeometryDetached to false
      // without restoring any bytes — the refill assert must still fail closed for these.
      const pendingManifests = new Map(pending.map((geometry) => [
        geometry,
        manifestForMark(geometry.userData?.spacefaceCpuDetach),
      ]));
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
      assertPackageGeometryRefillReady(pending, receipt, pendingManifests);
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
  // Disconnect the records-died ledger at the owner retiring the manifest: a dispose
  // dispatched after eviction (renderer teardown, double-dispose) could only stamp the
  // orphaned entry and bump the serial. The eviction bump below already re-arms the
  // settle latch, and no live lookup can reach these entries once dropped.
  for (const entry of manifest.geometryEntries) {
    if (entry.disposeListener) entry.geometry.removeEventListener('dispose', entry.disposeListener);
  }
  dropBankManifestTextureRefs(manifest);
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
  return bankTextureUploadPending(texture, properties);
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
    for (const entry of manifest.geometryEntries) {
      if (entry && entry.detached === true
          && detachedGeometryEntryUploadPending(entry, renderer)) return true;
    }
  }
  return hasDetachedBankTexturePending(properties);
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

function presentedResourceTextures(resources) {
  const textures = new Set();
  const add = (texture) => {
    if (texture && texture.isTexture === true && isBankTextureDetached(texture)) textures.add(texture);
  };
  if (!resources) {
    for (const texture of listDetachedBankTextures()) add(texture);
    return textures;
  }
  for (const list of [resources.geometries, resources.textures]) {
    if (!list || typeof list[Symbol.iterator] !== 'function') continue;
    for (const resource of list) if (resource && resource.isTexture === true) add(resource);
  }
  if (resources.texture) add(resources.texture);
  const material = resources.material;
  const array = Array.isArray(material);
  for (let i = 0; i < (array ? material.length : material ? 1 : 0); i++) {
    const item = array ? material[i] : material;
    for (const key of PRESENTED_DETACH_TEXTURE_KEYS) add(item?.[key]);
    add(presentedUniformTexture(item));
  }
  return textures;
}

function emptyDetachReceipt() {
  return {
    skipped: true,
    packages: 0,
    textures: 0,
    geometries: 0,
    bytes: 0,
    errors: [],
    geometryMismatches: [],
    textureMismatches: [],
  };
}

function mergeDetachReceipt(target, receipt) {
  if (!receipt) return target;
  if (receipt.skipped === false) target.skipped = false;
  for (const key of ['packages', 'textures', 'geometries', 'bytes']) {
    target[key] += Number(receipt[key]) || 0;
  }
  for (const key of ['errors', 'geometryMismatches', 'textureMismatches']) {
    if (Array.isArray(receipt[key])) target[key].push(...receipt[key]);
  }
  return target;
}

export function queuePresentedDetachRehydrate(renderer, resources = null) {
  const wanted = presentedResourceManifests(resources);
  const wantedTextures = presentedResourceTextures(resources);
  if (presentedDetachRehydrate) {
    for (const manifest of wanted) presentedDetachRequestedManifests.add(manifest);
    if (presentedDetachRequestedTextures) {
      for (const texture of wantedTextures) presentedDetachRequestedTextures.add(texture);
    }
    if (renderer) presentedDetachHeldRenderers.add(renderer);
    return presentedDetachRehydrate;
  }
  // Cohorts joining during an awaited decode stay on this one serial runway. Offscreen
  // cached packages are not a dependency of a scoped orientation request.
  const requested = new Set(wanted);
  const requestedTextures = new Set(wantedTextures);
  refillDiagnosticRows = 0;
  presentedDetachRequestedManifests = requested;
  presentedDetachRequestedTextures = requestedTextures;
  const held = new Set(renderer ? [renderer] : []);
  presentedDetachHeldRenderers = held;
  let flight = null;
  flight = Promise.resolve()
    .then(async () => {
      await Promise.resolve();
      try {
        const completed = new Set();
        const processedTextures = new Set();
        const result = emptyDetachReceipt();
        let anyWork = false;
        for (;;) {
          const batch = [...requested].filter(manifest => !completed.has(manifest));
          if (batch.length > 0) {
            anyWork = true;
            const receipt = await rehydrateManifestList(batch);
            for (const manifest of batch) completed.add(manifest);
            mergeDetachReceipt(result, receipt);
          }
          const pendingTextures = [...requestedTextures].filter((texture) => {
            if (processedTextures.has(texture)) return false;
            processedTextures.add(texture);
            return isBankTextureDetached(texture);
          });
          if (pendingTextures.length > 0) {
            anyWork = true;
            const textureReceipt = await refillBankTextures(pendingTextures);
            mergeDetachReceipt(result, textureReceipt);
          }
          const moreManifests = completed.size < requested.size;
          const moreTextures = [...requestedTextures].some((texture) => !processedTextures.has(texture));
          if (!moreManifests && !moreTextures) break;
        }
        if (!anyWork) result.skipped = true;
        return result;
      } finally {
        // Close registration synchronously with the final drain, before resolving its promise:
        // a late caller must join a still-draining flight or start its own, never miss both.
        if (presentedDetachRehydrate === flight) {
          presentedDetachRehydrate = null;
          presentedDetachRequestedManifests = null;
          presentedDetachRequestedTextures = null;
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
  return restoreBankCompressedMipsFromMark(texture);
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
      if (restoreBankCompressedMips(texture) || adoptManifestCompressedMips(texture)) restored = true;
    }
  }
  return restored;
}

/**
 * Refill compressed textures an exact-target draw would upload with an empty chain.
 * All release/recovery state is bank-owned; a copied mark borrows the bank entry's donor.
 */
export async function refillPresentedCompressedUploads(textures, renderer = null) {
  let currentProperties = null;
  try {
    const gl = renderer?.getContext?.();
    if (gl && typeof gl.isContextLost === 'function' && !gl.isContextLost()
      && typeof renderer?.properties?.get === 'function') currentProperties = renderer.properties;
  } catch { /* an unavailable context cannot prove a live resident copy */ }
  const needs = [];
  for (const texture of textures || []) {
    if (!texture || texture.isCompressedTexture !== true) continue;
    if (!(texture.version > 0) || !compressedMipsMissing(texture)) continue;
    if (currentProperties) {
      let properties = null;
      try { properties = currentProperties.get(texture); } catch { /* restore instead */ }
      if (properties?.__webglTexture && properties.__version === texture.version) continue;
    }
    if (restoreBankCompressedMips(texture) || adoptManifestCompressedMips(texture)) continue;
    needs.push(texture);
  }
  if (needs.length === 0) return;
  const entriesToRefill = [];
  for (const texture of needs) {
    let entry = bankTextureEntryFor(texture);
    if (!entry) {
      const mark = texture.userData && texture.userData.spacefaceCpuDetach;
      entry = mark && bankTextureEntryForOrdinalMark(mark);
    }
    if (entry && isBankTextureDetached(entry.texture)) entriesToRefill.push(entry.texture);
  }
  if (entriesToRefill.length > 0) {
    await refillBankTextures([...new Set(entriesToRefill)]);
  }
  for (const texture of needs) {
    if (!compressedMipsMissing(texture)) continue;
    restoreBankCompressedMips(texture) || adoptManifestCompressedMips(texture);
  }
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
    if (missing && (restoreBankCompressedMips(texture) || adoptManifestCompressedMips(texture))) {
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

export function presentedGeometryBlocked(renderer, geometry) {
  const hold = !!(renderer && orientationHolds.has(renderer));
  const geometryMark = geometry?.userData?.spacefaceCpuDetach;
  if (geometryMark?.kind !== 'geometry') return false;
  const manifest = manifestForMark(geometryMark);
  const entry = manifest && !manifest.evicted && manifest.geometryEntries[geometryMark.ordinal];
  if (!entry?.detached || !ownsGeometry(entry, geometry)) return false;
  if (!hold && !detachedGeometryEntryUploadPending(entry, renderer)) return false;
  notePresentedBlock('geometry', hold ? 'orientation-hold' : 'upload-pending', geometryMark, geometry.name);
  return true;
}

export function preparePresentedDraw(renderer, geometry, material) {
  const hold = !!(renderer && orientationHolds.has(renderer));
  let blocked = presentedGeometryBlocked(renderer, geometry);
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

function cleanupFreshTextures(decoded) {
  if (!decoded || decoded.cleaned) return;
  decoded.cleaned = true;
  for (const fresh of decoded.freshTextures || []) {
    try { if (typeof fresh.dispose === 'function') fresh.dispose(); } catch (_) {}
  }
}

function decodeManifestOnce(manifest) {
  const generation = currentBankDeviceGeneration();
  if (manifest.decoded && manifest.decodedGeneration === generation) return manifest.decoded;
  // Device loss during an in-flight decode makes that work obsolete: a fresh refill for the
  // restored device starts its own decode; the old caller sees a generation mismatch and
  // discards its donors without touching live state.
  const promise = (async () => {
    if (manifest.evicted) return { evicted: true, freshTextures: [], freshGeometries: [], generation };
    const trace = traceManifestRefill(manifest);
    trace?.('decode:start');
    // Only these phases issue decoder jobs. Verification I/O and resource rebinds can overlap
    // ordinary streaming without borrowing the recovery workers' cap.
    const decoded = await withRecoveryDecodeClass(setWorkerPhase => manifest.redecode(stage => {
      if (stage === 'prepass:start' || stage === 'parse:start') setWorkerPhase(true);
      else if (stage === 'prepass:complete' || stage === 'parse:complete') setWorkerPhase(false);
      trace?.(stage);
    }));
    const template = decodedTemplate(decoded);
    if (!template) throw new Error(`Render package ${manifest.assetId} rehydrate returned no scene.`);
    const freshResources = [...manifest.collectResources(template)];
    const freshTextures = freshResources.filter(isTextureLike);
    const freshGeometries = freshResources.filter(isGeometryLike).filter(geometryDetachEligible);
    return { freshTextures, freshGeometries, generation };
  })().finally(() => {
    if (manifest.decoded === promise) {
      manifest.decoded = null;
      manifest.decodedGeneration = null;
    }
  });
  manifest.decoded = promise;
  manifest.decodedGeneration = generation;
  return promise;
}

function createManifestTextureProvider(manifest) {
  return {
    key: `manifest:${manifest.manifestId}`,
    manifestId: manifest.manifestId,
    assetId: manifest.assetId,
    isActive: () => !manifest.evicted,
    async run() {
      if (manifest.evicted) return { evicted: true };
      const decoded = await decodeManifestOnce(manifest);
      try {
        if (manifest.evicted || decoded?.evicted) {
          cleanupFreshTextures(decoded);
          return { evicted: true };
        }
        const donors = new Map();
        for (const item of manifest.entries) {
          const bankEntry = item && item.bankEntry;
          if (!bankEntry) continue;
          const donor = decoded.freshTextures[item.ordinal];
          if (donor) donors.set(bankEntry.contentKey, donor);
        }
        return { donors, cleanup: () => cleanupFreshTextures(decoded) };
      } catch (error) {
        cleanupFreshTextures(decoded);
        throw error;
      }
    },
  };
}

async function rehydrateManifest(manifest) {
  const trace = traceManifestRefill(manifest);
  // The bank owns the GPU-reuse proof and the refill token; clearing here only keeps the
  // canonical decoder from handing back the same emptied bank texture.
  const tokens = beginBankManifestTextureRefresh(manifest);
  const decoded = await decodeManifestOnce(manifest);
  if (!decoded || decoded.evicted || manifest.evicted) {
    cleanupFreshTextures(decoded);
    trace?.(manifest.evicted || decoded?.evicted ? 'rebind:evicted' : 'rebind:complete');
    return EVICTED_REFILL_RECEIPT;
  }
  trace?.('rebind:start');
  const freshGeometries = decoded.freshGeometries;
  const freshTextures = decoded.freshTextures;
  let restoredBytes = 0;
  let restoredGeometries = 0;
  const geometryMismatches = [];
  for (const entry of manifest.geometryEntries) {
    if (!entry.detached) continue;
    const donor = freshGeometries[entry.ordinal];
    // Ordinal-paired donor must carry the identical attribute shape — a drift means the package
    // changed under its content hash; keep the entry detached and count it.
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
    // The donor's bytes are identical to the released ones (fingerprint-matched above,
    // from the hash-verified immutable package), so the record version must NOT move:
    // a live full-size GPU cache then stays current through a re-detach, and the next
    // bind re-uses it instead of updating from the re-emptied array — which three
    // refuses as a buffer resize. Empty allocations were already dropped by the
    // invalidate loop above; died records re-create on the restored arrays either way.
    for (const { record, onUpload } of entry.releasedRecords) {
      if (record.onUploadCallback === onReleasedBufferUpload) record.onUpload(onUpload);
      releasedBuffers.delete(record);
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
  // Textures are bank-owned: the manifest only hands fresh decoders to the bank, which
  // validates, applies, version-stamps and rejects obsolete work.
  const textureReceipt = applyBankManifestTextureDonors(manifest, freshTextures, {
    tokens,
    generation: decoded.generation,
  });
  const restoredTextures = textureReceipt.textures || 0;
  restoredBytes += textureReceipt.bytes || 0;
  manifest.totals.restores += 1;
  manifest.totals.restoredTextures += restoredTextures;
  manifest.totals.restoredBytes += restoredBytes;
  manifest.totals.restoredGeometries += restoredGeometries;
  cleanupFreshTextures(decoded);
  trace?.('rebind:complete');
  return {
    textures: restoredTextures,
    geometries: restoredGeometries,
    bytes: restoredBytes,
    geometryMismatches,
    textureMismatches: textureReceipt.textureMismatches || [],
    ...(textureReceipt.stale ? { stale: true } : {}),
  };
}

/** Fail closed when a requested geometry refill did not restore every released source buffer.
 * `pendingManifests` (optional, preparePackageGeometryForBinding only) maps each geometry that
 * was detached at capture time to the exact manifest generation it then resolved through. A
 * captured geometry whose generation no longer resolves after the await (evicted/deleted, or
 * the mark now falling back to a same-hash sibling) is unresolved even though eviction flips
 * isPackageGeometryDetached to false with the arrays still empty. Without a capture every
 * verdict is exactly as before: resolved and never-detached geometries stay ready. */
export function assertPackageGeometryRefillReady(geometries, receipt, pendingManifests = null) {
  const mismatches = Array.isArray(receipt?.geometryMismatches) ? receipt.geometryMismatches : [];
  const errors = Array.isArray(receipt?.errors) ? receipt.errors : [];
  const unresolved = [];
  for (const geometry of geometries || []) {
    const mark = geometry?.userData?.spacefaceCpuDetach;
    const manifest = mark && manifestForMark(mark);
    const captured = pendingManifests?.get?.(geometry);
    const capturedLost = pendingManifests != null
      && typeof pendingManifests.has === 'function' && pendingManifests.has(geometry)
      && (!captured || captured.evicted || manifests.get(captured.manifestId) !== captured
        || manifest !== captured);
    if (!capturedLost && !isPackageGeometryDetached(geometry)) continue;
    const entryManifest = capturedLost && captured ? captured : manifest;
    const entry = entryManifest && mark ? entryManifest.geometryEntries[mark.ordinal] : null;
    unresolved.push({
      uuid: geometry.uuid || null,
      name: geometry.name || null,
      manifestId: mark?.manifestId ?? captured?.manifestId ?? null,
      contentHash: mark?.contentHash || null,
      assetId: entryManifest?.assetId || manifest?.assetId || null,
      geometryOrdinal: mark?.ordinal ?? null,
      ...(capturedLost ? { evicted: true } : {}),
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
  // Parity with prepare's receipt-errors path: the aggregate receipt rides on the error.
  error.receipt = receipt;
  throw error;
}

/** Fail context restore closed while a required scene texture still has no refilled CPU payload. */
export function assertPackageTextureRefillReady(textures, receipt) {
  return assertBankTextureRefillReady(textures, receipt);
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
  return refillBankTextures(textures, options);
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
    packagesWithDetachedTextures: 0,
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
    let manifestDetachedTextures = 0;
    for (const entry of manifest.entries) {
      const bankEntry = entry && entry.bankEntry;
      if (!bankEntry || bankEntry.evicted) continue;
      if (isBankTextureDetached(bankEntry.texture)) {
        manifestDetachedTextures += 1;
        totals.detachedTextures += 1;
        totals.detachedBytes += Number(bankEntry.freedBytes) || 0;
      }
    }
    if (manifestDetachedTextures > 0) totals.packagesWithDetachedTextures += 1;
    const textureStats = textureBankManifestStats(manifest.manifestId);
    totals.detachedGeometries += manifest.totals.detachedGeometries;
    totals.detachedGeometryBytes += manifest.totals.detachedGeometryBytes;
    totals.restores += manifest.totals.restores;
    totals.restoredTextures += manifest.totals.restoredTextures;
    totals.restoredBytes += manifest.totals.restoredBytes;
    totals.restoredGeometries += manifest.totals.restoredGeometries;
    totals.mismatches += manifest.totals.mismatches + (textureStats?.mismatches || 0);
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
  presentedDetachRequestedTextures = null;
  presentedDetachHeldRenderers = null;
  resetBankManifestState();
}
