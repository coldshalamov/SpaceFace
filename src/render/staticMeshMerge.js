import * as THREE from 'three';
import { isFarDetailSurface } from './hlod.js';
import { isFlightStaticPackageObject } from './renderPackageLoader.js';
import { holdStaticBatchGeometry, releaseStaticBatchGeometryForObject, retainStaticBatchGeometryForObject } from './staticBatchGeometryCache.js';

// Merge safe opaque child meshes under the same parent/material. This keeps the authored primitive
// look intact while turning many repeated hull plates, vents, spars, and caps into a few draw calls.
const BATCH_MIN_MESHES = 2;
const _batchInv = new THREE.Matrix4();
const _batchLocal = new THREE.Matrix4();
const _batchNormal = new THREE.Matrix3();
const _batchPos = new THREE.Vector3();
const _batchNrm = new THREE.Vector3();

// Ship parts move with their parent. Rigid stations and places also fold
// matching groups across parents, while payloads keep their hidden pieces
// mounted for presenters that inspect the recipe.
export function optimizeStaticBatches(root) {
  if (root) {
    root.updateMatrixWorld(true);
    mergeStaticGroups(root, 'siblings');
  }
  return root;
}

export function optimizeStaticBatchesForRoot(root) {
  optimizeStaticBatches(root);
  if (root) mergeStaticGroups(root, 'root');
  return root;
}

export function mergeRigidOpaqueAcrossRoot(root) {
  root?.updateMatrixWorld(true);
  return mergeStaticGroups(root, 'root');
}

export function mergeStaticGroups(root, scope) {
  const acrossRoot = scope === 'root';
  const keepSources = scope === 'payload';
  const groups = new Map();
  const layouts = new Map();
  function collect(mesh) {
    if (!isBatchCandidate(mesh) || (acrossRoot && mesh.userData?.spacefaceSocket)) return;
    const parent = acrossRoot ? root : mesh.parent;
    if (!parent) return;
    const g = mesh.geometry;
    let layout = layouts.get(g);
    if (!layout) {
      layout = Object.keys(g.attributes).sort().map(name => {
        const a = g.attributes[name];
        return `${name}:${a.itemSize}:${a.normalized ? 1 : 0}:${a.array.constructor.name}`;
      }).join('|');
      layouts.set(g, layout);
    }
    // Sibling merges were historically unindexed. Preserve their logical
    // cohort even when the physical buffer kept a compact index.
    const index = g.index && mesh.userData?.staticMerge !== true ? g.index.array.constructor.name : 'noidx';
    const far = isFarDetailSurface(mesh);
    const order = mesh.renderOrder || 0;
    const key = `${parent.uuid}|${far}|${mesh.material.uuid}|${order}|${index}|${layout}`;
    let rec = groups.get(key);
    if (!rec) {
      rec = { parent, material: mesh.material, order, far, meshes: [], vertexCount: 0, cast: false, receive: false };
      groups.set(key, rec);
    }
    rec.meshes.push(mesh);
    rec.vertexCount += g.index ? g.index.count : g.getAttribute('position').count;
    rec.cast ||= mesh.castShadow;
    rec.receive ||= mesh.receiveShadow;
  }
  if (keepSources) {
    for (const child of root.children) collect(child);
  } else root?.traverse(collect);

  let mergedMeshes = 0, sourceMeshes = 0;
  for (const rec of groups.values()) {
    if (rec.meshes.length < BATCH_MIN_MESHES || rec.vertexCount <= 0) continue;
    let merged;
    try {
      const geometry = mergeMeshGeometries(rec);
      if (!geometry) continue;
      merged = new THREE.Mesh(geometry, rec.material);
      retainStaticBatchGeometryForObject(merged);
      merged.name = acrossRoot ? (rec.far ? 'sf-static-merge-far' : 'sf-static-merge-body') : 'sf-static-merge';
      merged.renderOrder = rec.order;
      merged.userData.staticMerge = true;
      if (!keepSources && rec.far) merged.userData.spacefaceTags = { greeble: true };
      else if (acrossRoot) merged.userData.spacefaceTags = {};
      merged.castShadow = rec.cast;
      merged.receiveShadow = rec.receive;
      rec.parent.add(merged);
      // Only the new meshes need a world matrix for the across-root pass.
      // Their vertices are already in parent space, so the local pose is identity.
      merged.matrixWorld.copy(rec.parent.matrixWorld);
      for (const mesh of rec.meshes) {
        if (keepSources) mesh.visible = false;
        else {
          mesh.removeFromParent();
          releaseStaticBatchGeometryForObject(mesh);
        }
      }
      mergedMeshes++;
      sourceMeshes += rec.meshes.length;
    } catch (_) {
      merged?.removeFromParent();
      releaseStaticBatchGeometryForObject(merged);
      if (merged && !merged.geometry.userData.spacefaceSharedAsset) merged.geometry.dispose();
    }
  }
  return { groups: groups.size, mergedMeshes, sourceMeshes };
}

function isBatchCandidate(obj) {
  if (!obj || !obj.isMesh || obj.isBatchedMesh || obj.isInstancedMesh) return false;
  if (isFlightStaticPackageObject(obj)) return false;
  if (obj.userData?.animated || obj.userData?.contactShadowReceiver === true) return false;
  if (obj.onBeforeRender && obj.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return false;
  if (obj.children && obj.children.length) return false;
  const g = obj.geometry, m = obj.material;
  if (!g || !g.getAttribute || !g.getAttribute('position')) return false;
  if (!m || Array.isArray(m) || m.transparent || m.alphaTest > 0) return false;
  if (!(m.isMeshStandardMaterial || m.isMeshPhysicalMaterial || m.isMeshBasicMaterial || m.isMeshPhongMaterial || m.isMeshLambertMaterial)) return false;
  return true;
}

// The merged sf-static-merge output is byte-identical across same-spec builds (source geometries
// are getGeometry-cached and subtree transforms are deterministic), so key it by content and share
// one BufferGeometry: the warm compose uploads it once and later same-spec entities draw resident
// buffers instead of paying a first-draw upload mid-round.
const _staticMergeGeometryCache = new Map();
const STATIC_MERGE_CACHE_LIMIT = 128;
// SIM-WASTE-1: a merge is a real geometry build. Count misses/evictions so a surprise rebuild
// rate can be attributed to this cache instead of guessed at.
const _staticMergeGeometryStats = { builds: 0, hits: 0, misses: 0, evictions: 0 };
export function staticMergeGeometryCacheStats() {
  return { ..._staticMergeGeometryStats, size: _staticMergeGeometryCache.size };
}

function rememberStaticMergeGeometry(signature, geometry) {
  if (_staticMergeGeometryCache.has(signature)) return;
  const release = holdStaticBatchGeometry(geometry);
  if (_staticMergeGeometryCache.size >= STATIC_MERGE_CACHE_LIMIT) {
    const oldestKey = _staticMergeGeometryCache.keys().next().value;
    const oldest = _staticMergeGeometryCache.get(oldestKey);
    _staticMergeGeometryCache.delete(oldestKey);
    oldest.release();
    _staticMergeGeometryStats.evictions++;
  }
  _staticMergeGeometryStats.builds++;
  _staticMergeGeometryCache.set(signature, { geometry, release });
}

function mergeMeshGeometries(rec) {
  const first = rec.meshes[0].geometry;
  // Signature pass: the merged bytes are a pure function of each source geometry plus its
  // parent-relative transform. Identical builds therefore share the cached merge.
  _batchInv.copy(rec.parent.matrixWorld).invert();
  const sigParts = [first.uuid, String(rec.meshes.length)];
  for (const mesh of rec.meshes) {
    _batchLocal.multiplyMatrices(_batchInv, mesh.matrixWorld);
    sigParts.push(mesh.geometry.uuid);
    sigParts.push(_batchLocal.elements.join(','));
  }
  const signature = sigParts.join('|');
  const cached = _staticMergeGeometryCache.get(signature);
  if (cached) {
    _staticMergeGeometryStats.hits++;
    _staticMergeGeometryCache.delete(signature);
    _staticMergeGeometryCache.set(signature, cached);
    return cached.geometry;
  }
  _staticMergeGeometryStats.misses++;

  // The old merge expanded every indexed triangle into three distinct vertices. Stations and
  // place props often use cylinders, spheres and rings, so that multiplied their resident
  // attributes and repeated their vertex work after the merge had reduced draw calls. Compact
  // only referenced source vertices, then retain the original triangle order with one index.
  // Non-indexed meshes can join the same batch: their vertices receive sequential indices.
  // Keep the old non-indexed output when an index would be larger than the bytes it saves.
  // Repeated plates and spars share one remap per source geometry.
  const remaps = new Map();
  let uniqueVertices = 0;
  for (const { geometry } of rec.meshes) {
    const position = geometry.getAttribute('position');
    const index = geometry.index;
    if (!index) {
      uniqueVertices += position.count;
      continue;
    }
    let remap = remaps.get(geometry);
    if (!remap) {
      const slots = new Uint32Array(position.count);
      let count = 0;
      for (let i = 0; i < index.count; i++) {
        const original = index.getX(i);
        if (slots[original] === 0) slots[original] = ++count;
      }
      remap = { slots, count, firstIndex: -1, firstVertex: 0 };
      remaps.set(geometry, remap);
    }
    uniqueVertices += remap.count;
  }

  const attributes = Object.keys(first.attributes).sort().map(name => ({
    name, src: first.getAttribute(name), dst: null,
  }));
  const indexBytes = uniqueVertices > 65535 ? 4 : 2;
  const bytesPerVertex = attributes.reduce((bytes, { src }) => bytes + src.itemSize * src.array.BYTES_PER_ELEMENT, 0);
  const indexed = remaps.size > 0
    && uniqueVertices * bytesPerVertex + rec.vertexCount * indexBytes < rec.vertexCount * bytesPerVertex;
  const count = indexed ? uniqueVertices : rec.vertexCount;
  const geometry = new THREE.BufferGeometry();
  for (const attr of attributes) {
    const { src, name } = attr;
    attr.dst = new src.array.constructor(count * src.itemSize);
    geometry.setAttribute(name, new THREE.BufferAttribute(attr.dst, src.itemSize, src.normalized));
  }
  const mergedIndex = indexed
    ? (indexBytes === 2 ? new Uint16Array(rec.vertexCount) : new Uint32Array(rec.vertexCount)) : null;
  let vertexWrite = 0, indexWrite = 0;
  for (const mesh of rec.meshes) {
    const g = mesh.geometry;
    const index = g.index;
    const sourceCount = g.getAttribute('position').count;
    const length = index ? index.count : sourceCount;
    const remap = indexed && index ? remaps.get(g) : null;
    const slots = remap?.slots;
    const vertexBase = vertexWrite;
    const copyCount = indexed ? sourceCount : length;
    for (const attr of attributes) attr.src = g.getAttribute(attr.name);
    _batchLocal.multiplyMatrices(_batchInv, mesh.matrixWorld);
    _batchNormal.getNormalMatrix(_batchLocal);

    // Indexed output visits each referenced vertex once. Expanded output
    // walks the triangle stream. Both use the same attribute transforms.
    for (let i = 0; i < copyCount; i++) {
      if (slots && !slots[i]) continue;
      const source = !indexed && index ? index.getX(i) : i;
      const vertex = slots ? vertexBase + slots[i] - 1 : vertexWrite;
      vertexWrite++;
      for (let ai = 0; ai < attributes.length; ai++) {
        const { name, src, dst } = attributes[ai];
        const offset = vertex * src.itemSize;
        if (name === 'position') {
          _batchPos.fromBufferAttribute(src, source).applyMatrix4(_batchLocal);
          dst[offset] = _batchPos.x; dst[offset + 1] = _batchPos.y; dst[offset + 2] = _batchPos.z;
        } else if (name === 'normal') {
          _batchNrm.fromBufferAttribute(src, source).applyNormalMatrix(_batchNormal);
          dst[offset] = _batchNrm.x; dst[offset + 1] = _batchNrm.y; dst[offset + 2] = _batchNrm.z;
        } else {
          for (let c = 0; c < src.itemSize; c++) dst[offset + c] = src.getComponent(source, c);
        }
      }
    }
    if (!indexed) continue;
    if (!remap) {
      for (let i = 0; i < length; i++) mergedIndex[indexWrite++] = vertexBase + i;
    } else if (remap.firstIndex < 0) {
      remap.firstIndex = indexWrite;
      remap.firstVertex = vertexBase;
      for (let i = 0; i < length; i++) mergedIndex[indexWrite++] = vertexBase + slots[index.getX(i)] - 1;
    } else {
      // The first copy already resolved the source indices. Rebase those
      // contiguous output bytes instead of chasing the same slots again.
      const delta = vertexBase - remap.firstVertex;
      for (let i = 0; i < length; i++) mergedIndex[indexWrite++] = mergedIndex[remap.firstIndex + i] + delta;
    }
  }
  if (indexed) geometry.setIndex(new THREE.BufferAttribute(mergedIndex, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  rememberStaticMergeGeometry(signature, geometry);
  return geometry;
}
