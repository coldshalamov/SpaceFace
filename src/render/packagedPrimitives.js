// Mount the same packaged geometry in a staged deck or a live entity.
import * as THREE from 'three';
import { isFlightStaticRenderPackageEligible, materializeFlightStaticPackagePrimitivesSteps } from './renderPackageLoader.js';
import { isPackageGeometryDetached, retainPackageGeometryCpu } from './packageCpuDetach.js';

function primitiveLod(primitive) {
  const tag = primitive && primitive.tags && primitive.tags.lod;
  if (tag) return String(tag).toLowerCase();
  const match = /LOD([012])[_-]/i.exec(String(primitive && primitive.name || ''));
  return match ? `lod${match[1]}` : null;
}

// One derived record per (source record, lod): the merged-geometry cache in packagedPrimitives is keyed
// by record identity, so re-entering the Foundry reuses the merged buffers instead of minting new ones.
const lodRecords = new WeakMap();

/** The record re-expressed at one authored LOD (presented as lod0 so the merge path applies). */
export function recordAtLod(record, lod = 'lod1') {
  const primitives = record && Array.isArray(record.primitives) ? record.primitives : null;
  if (!primitives) return record;
  let byLod = lodRecords.get(record);
  if (byLod?.has(lod)) return byLod.get(lod);
  if (!primitives.some((p) => primitiveLod(p) === lod)) return record;
  if (!byLod) lodRecords.set(record, byLod = new Map());
  const picked = [];
  for (const primitive of primitives) {
    const level = primitiveLod(primitive);
    if (level === null) { picked.push(primitive); continue; }
    if (level !== lod) continue;
    picked.push({
      ...primitive,
      name: String(primitive.name || '').replace(/LOD[012]([_-])/i, 'LOD0$1'),
      tags: { ...(primitive.tags || {}), lod: 'lod0' },
    });
  }
  const derived = { ...record, primitives: picked };
  byLod.set(lod, derived);
  return derived;
}

function isLod0Primitive(primitive) {
  const lod = primitive && primitive.tags && primitive.tags.lod;
  if (lod && String(lod).toLowerCase() !== 'lod0') return false;
  const name = String(primitive && primitive.name || '');
  if (/LOD[12][_-]/i.test(name)) return false;
  return true;
}

export function instantiatePackagedPrimitives(record, parent, options = {}) {
  const it = instantiatePackagedPrimitivesSteps(record, parent, options);
  for (;;) { const step = it.next(); if (step.done) return step.value; }
}

// Stepped twin of the flat-primitive mint above: a hulk record's hundreds of
// primitives pace at strides inside a commit leg instead of minting atomically.
// Warmth passes set includeAllLods: a dedicated lod1/lod2 file's primitives carry
// the non-lod0 tag themselves, and filtering them would warm an empty holder.
// The flat-primitive mount replays the same decoded package the instance route
// exposes, so the boundary stamp belongs here too: the opening census's
// productionBoundary walk finds `spacefaceRenderPackage` on descendants (D157) —
// it runs first so a suspended walk still leaves the provenance visible to any
// intervening census.
export function* instantiatePackagedPrimitivesSteps(record, parent, options = {}, tmp = new THREE.Matrix4()) {
  const includeAllLods = options && options.includeAllLods === true;
  if (parent && record?.renderPackage?.packageBounds) {
    parent.userData.packageBounds = record.renderPackage.packageBounds;
    parent.userData.tierBounds = includeAllLods ? null : record.renderPackage.tierBounds;
  }
  if (parent && parent.userData && !parent.userData.spacefaceRenderPackage) {
    const pkg = record && record.renderPackage || null;
    const assetId = (pkg && pkg.assetId) || (record && record.assetId) || null;
    if (assetId) {
      parent.userData.spacefaceRenderPackage = {
        assetId,
        contentHash: (pkg && pkg.contentHash) || null,
      };
    }
  }
  if (isFlightStaticRenderPackageEligible(record)) {
    const materialized = yield* materializeFlightStaticPackagePrimitivesSteps(record, parent, {
      includeAllLods,
    });
    if (materialized) return;
  }
  const primitives = (record && record.primitives) || [];
  // Same-material opaque leaves collapse into one mesh (shared cached geometry per record):
  // a hulk fragment is ~50 leaves over ~12 materials. The flat route bakes every transform
  // and binds no pivots, so nothing addresses a leaf by name.
  const mergeable = includeAllLods ? null : new Map();
  const sourceGeometries = primitives.map((primitive) => primitive && primitive.geometry).filter(Boolean);
  const detachedSource = sourceGeometries.some(isPackageGeometryDetached);
  const releaseSourceCpu = retainPackageGeometryCpu(sourceGeometries);
  try {
    for (let i = 0; i < primitives.length; i++) {
      if (i > 0 && (i % 128) === 0) yield;
      const primitive = primitives[i];
      if (!primitive || !primitive.geometry || !primitive.material) continue;
      if (!includeAllLods && !isLod0Primitive(primitive)) continue;
      if (primitive.matrix && primitive.matrix.isMatrix4) tmp.copy(primitive.matrix);
      else if (Array.isArray(primitive.matrix) && primitive.matrix.length === 16) tmp.fromArray(primitive.matrix);
      else tmp.identity();
      // A mirrored leaf relies on three flipping the front face from the mesh matrix; baked vertices would not.
      // A detached source has no CPU arrays to bake: keep the leaf on its shared geometry so the
      // residency restore path refills it before any draw.
      if (mergeable && !detachedSource && tmp.determinant() > 0 && isMergeablePackagedPrimitive(primitive)) {
        let list = mergeable.get(primitive.material);
        if (!list) { list = []; mergeable.set(primitive.material, list); }
        list.push({ primitive, matrix: tmp.clone() });
        continue;
      }
      const mesh = new THREE.Mesh(primitive.geometry, primitive.material);
      mesh.name = primitive.name || 'PackagedPrimitive';
      mesh.applyMatrix4(tmp);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
    }
    if (!mergeable) return;
    for (const [material, list] of mergeable) {
      yield;
      const merged = list.length > 1 && !detachedSource ? mergedPackagedGeometry(record, material, list) : null;
      if (merged) {
        const mesh = new THREE.Mesh(merged, material);
        mesh.name = `${list[0].primitive.name || 'PackagedPrimitive'}+${list.length}`;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        parent.add(mesh);
        continue;
      }
      for (const { primitive, matrix } of list) {
        const mesh = new THREE.Mesh(primitive.geometry, primitive.material);
        mesh.name = primitive.name || 'PackagedPrimitive';
        mesh.applyMatrix4(matrix);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        parent.add(mesh);
      }
    }
  } finally {
    releaseSourceCpu();
  }
}

function isMergeablePackagedPrimitive(primitive) {
  const material = primitive.material, geometry = primitive.geometry;
  if (Array.isArray(material) || !geometry.isBufferGeometry || !geometry.getAttribute('position')) return false;
  if (material.transparent === true || material.depthWrite === false || material.blending !== THREE.NormalBlending
      || (material.transmission || 0) > 0) return false;
  if (geometry.groups.length > 0 || geometry.drawRange.start !== 0 || geometry.drawRange.count !== Infinity) return false;
  if (geometry.getAttribute('skinIndex') || (geometry.morphAttributes && geometry.morphAttributes.position)) return false;
  if (/collision/i.test(String(primitive.name || ''))) return false;
  return true;
}

// Cached per decoded record + material so every wreck of one file shares a single GPU upload.
// A bounded LRU really disposes the oldest; a disposed entry still drawn just re-uploads.
const _packagedMergeCache = new WeakMap();
const _packagedMergeLru = [];
const PACKAGED_MERGE_LRU_MAX = 96;

function mergedPackagedGeometry(record, material, list) {
  if (!record || typeof record !== 'object') return null;
  let byMaterial = _packagedMergeCache.get(record);
  if (!byMaterial) { byMaterial = new Map(); _packagedMergeCache.set(record, byMaterial); }
  const sig = `${list.length}:${list.map((item) => item.primitive.name).join('|')}`;
  let entry = byMaterial.get(material);
  if (entry && entry.sig === sig) return entry.geometry;
  const geometry = mergePackagedLeafGeometries(list);
  if (!geometry) return null;
  geometry.userData = { ...(geometry.userData || {}), spacefaceSharedAsset: true };
  const realDispose = geometry.dispose.bind(geometry);
  geometry.dispose = () => {};
  entry = { sig, geometry, realDispose };
  byMaterial.set(material, entry);
  _packagedMergeLru.push(entry);
  if (_packagedMergeLru.length > PACKAGED_MERGE_LRU_MAX) {
    const old = _packagedMergeLru.shift();
    try { old.realDispose(); } catch (_) { /* best effort */ }
  }
  return geometry;
}

const _mergeV = new THREE.Vector3();
const _mergeN = new THREE.Vector3();
const _mergeNormalMatrix = new THREE.Matrix3();

// Bakes each leaf's matrix into float vertex data. Reads through getX() so quantized
// (normalized Int16/Int8) glTF attributes decode instead of clamping.
function mergePackagedLeafGeometries(list) {
  const first = list[0].primitive.geometry;
  const names = Object.keys(first.attributes).sort();
  const indexed = !!first.index;
  let vertexTotal = 0, indexTotal = 0;
  for (const { primitive } of list) {
    const g = primitive.geometry;
    const other = Object.keys(g.attributes).sort();
    if (other.length !== names.length || other.some((n, i) => n !== names[i]) || !!g.index !== indexed) return null;
    for (const n of names) {
      const a = g.attributes[n];
      if (a.isInterleavedBufferAttribute === true || a.itemSize !== first.attributes[n].itemSize) return null;
    }
    vertexTotal += g.attributes.position.count;
    if (indexed) indexTotal += g.index.count;
  }
  if (vertexTotal > 4000000) return null;
  const out = {};
  for (const n of names) out[n] = new Float32Array(vertexTotal * first.attributes[n].itemSize);
  const index = indexed ? new Uint32Array(indexTotal) : null;
  let vOffset = 0, iOffset = 0;
  for (const { primitive, matrix } of list) {
    const g = primitive.geometry;
    const count = g.attributes.position.count;
    _mergeNormalMatrix.getNormalMatrix(matrix);
    for (const n of names) {
      const a = g.attributes[n], size = a.itemSize, dst = out[n];
      for (let v = 0; v < count; v++) {
        const o = (vOffset + v) * size;
        if (n === 'position') {
          _mergeV.set(a.getX(v), a.getY(v), a.getZ(v)).applyMatrix4(matrix);
          dst[o] = _mergeV.x; dst[o + 1] = _mergeV.y; dst[o + 2] = _mergeV.z;
        } else if (n === 'normal') {
          _mergeN.set(a.getX(v), a.getY(v), a.getZ(v)).applyMatrix3(_mergeNormalMatrix).normalize();
          dst[o] = _mergeN.x; dst[o + 1] = _mergeN.y; dst[o + 2] = _mergeN.z;
        } else if (n === 'tangent' && size === 4) {
          _mergeN.set(a.getX(v), a.getY(v), a.getZ(v)).transformDirection(matrix);
          dst[o] = _mergeN.x; dst[o + 1] = _mergeN.y; dst[o + 2] = _mergeN.z; dst[o + 3] = a.getW(v);
        } else {
          for (let c = 0; c < size; c++) dst[o + c] = c === 0 ? a.getX(v) : c === 1 ? a.getY(v) : c === 2 ? a.getZ(v) : a.getW(v);
        }
      }
    }
    if (indexed) {
      const src = g.index;
      for (let k = 0; k < src.count; k++) index[iOffset + k] = src.getX(k) + vOffset;
      iOffset += src.count;
    }
    vOffset += count;
  }
  const merged = new THREE.BufferGeometry();
  for (const n of names) merged.setAttribute(n, new THREE.BufferAttribute(out[n], first.attributes[n].itemSize));
  if (index) merged.setIndex(new THREE.BufferAttribute(index, 1));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}
