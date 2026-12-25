import * as THREE from 'three';
import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';

// Fit a kit once to its feet. Foundry cargo retains the poses, while static
// scenery folds the same transforms into its per-material geometry batches.
export function assembleDeckProps(model, placements, chunks, deckY, heightLimit = Infinity) {
  const bounds = new THREE.Box3().setFromObject(model);
  if (bounds.isEmpty()) return [];
  const centre = bounds.getCenter(new THREE.Vector3());
  centre.y = bounds.min.y;
  const size = bounds.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 1e-4);
  const pose = new THREE.Object3D();
  const anchor = new THREE.Vector3();
  const poses = placements.map(({ x, y = deckY, z, yaw = 0, fit = 48, maxHeight = heightLimit, height }) => {
    let scale = fit / maxDim;
    let sy = height && size.y > 0 ? height / size.y : scale;
    if (size.y * sy > maxHeight && size.y > 0) {
      const ratio = maxHeight / (size.y * sy);
      sy *= ratio;
      if (!height) scale *= ratio;
    }
    pose.scale.set(scale, sy, scale);
    pose.rotation.set(0, yaw, 0);
    pose.position.set(x, y, z).sub(anchor.copy(centre).multiply(pose.scale).applyQuaternion(pose.quaternion));
    pose.updateMatrix();
    return pose.matrix.clone();
  });
  if (chunks) {
    for (const child of model.children) {
      if (!child.geometry || !child.material) continue;
      child.updateMatrix();
      for (const matrix of poses) {
        chunks.push({
          name: model.name, geometry: child.geometry, material: child.material,
          matrix: new THREE.Matrix4().multiplyMatrices(matrix, child.matrix),
        });
      }
    }
  }
  return poses;
}

// The hall uses its normal and AO sheets on integrated GPUs. The other arena
// decks use their original color and emissive maps only.
export function demoteStaticMaterialForIntegrated(material, own, retainSurfaceMaps = true) {
  if (!material || !material.isMeshStandardMaterial || material.transparent || material.alphaTest > 0
      || material.userData?.spacefaceLampBusChannel || material.userData?.lampBus) {
    return material;
  }
  const next = own(new THREE.MeshLambertMaterial({
    color: material.color ? material.color.clone() : new THREE.Color(0xffffff),
    map: material.map || null,
    normalMap: retainSurfaceMaps && material.normalMap || null,
    aoMap: retainSurfaceMaps && material.aoMap || null,
    aoMapIntensity: retainSurfaceMaps && Number.isFinite(material.aoMapIntensity) ? material.aoMapIntensity : 1,
    emissive: material.emissive ? material.emissive.clone() : new THREE.Color(0x000000),
    emissiveMap: material.emissiveMap || null,
    emissiveIntensity: Number.isFinite(material.emissiveIntensity) ? material.emissiveIntensity : 1,
    vertexColors: !!material.vertexColors,
    side: material.side,
    flatShading: !!material.flatShading,
    fog: material.fog !== false,
    dithering: !!material.dithering,
    name: material.name || '',
  }));
  if (next.normalMap && material.normalScale && material.normalScale.isVector2) {
    next.normalScale.copy(material.normalScale);
  }
  if (material.userData) next.userData = { ...material.userData };
  return next;
}

// A kit's placements share materials. Resolve the GPU variant and its texture
// and program key once per source material, only for the lifetime of this mount.
export function coalesceMaterialBuckets(chunks, own, {
  integratedTier = false, retainSurfaceMaps = true, keepSingle = false, vertexLimit,
} = {}) {
  const variants = new Map();
  const buckets = new Map();
  const fallback = [];
  for (const chunk of chunks) {
    const source = chunk.material;
    let variant = variants.get(source);
    if (!variant) {
      const material = integratedTier ? demoteStaticMaterialForIntegrated(source, own, retainSurfaceMaps) : source;
      variant = { material, key: staticMaterialKey(material) };
      variants.set(source, variant);
    }
    const { material, key } = variant;
    const item = source === material ? chunk : { ...chunk, material };
    if (!key || !chunk.geometry?.isBufferGeometry) {
      fallback.push(item);
      continue;
    }
    let bucket = buckets.get(key);
    if (!bucket) { bucket = []; buckets.set(key, bucket); }
    bucket.push(item);
  }
  const merged = [];
  for (const bucket of buckets.values()) {
    const base = bucket[0].material;
    const color = base.color?.getHex() ?? 0xffffff;
    const bake = bucket.some(item => item.geometry.hasAttribute('color')
      || (item.material !== base && (item.material.color?.getHex() ?? 0xffffff) !== color));
    const geometry = keepSingle && bucket.length === 1 && !bake
      ? null : mergeStaticChunkGeometries(bucket, bake, false, vertexLimit);
    if (!geometry) {
      for (const item of bucket) fallback.push(item);
      continue;
    }
    own(geometry);
    let material = base;
    if (bake && typeof base.clone === 'function') {
      material = own(cloneMaterialPreservingShaderHooks(base));
      if (material.color) material.color.setHex(0xffffff);
      material.vertexColors = true;
      material.needsUpdate = true;
    }
    merged.push({ geometry, material });
  }
  // Only unmerged chunks still need their original model transform.
  return merged.concat(fallback);
}

function textureIdentityKey(texture) {
  if (!texture) return 'none';
  const sourceKey = texture.userData?.spacefaceSharedImageSourceKey
    || texture.source?.uuid
    || texture.image?.src
    || texture.uuid;
  return `${sourceKey}:${texture.wrapS}:${texture.wrapT}:${texture.channel || 0}`;
}

export function staticMaterialKey(material) {
  if (!material || Array.isArray(material) || material.transparent || material.alphaTest > 0) return null;
  if (!material.isMeshStandardMaterial && !material.isMeshBasicMaterial
      && !material.isMeshPhongMaterial && !material.isMeshLambertMaterial) return null;
  const programKey = typeof material.customProgramCacheKey === 'function'
    ? String(material.customProgramCacheKey()) : '';
  const emissiveHex = material.emissive ? material.emissive.getHexString() : '000000';
  const emissiveIntensity = Number.isFinite(material.emissiveIntensity) ? material.emissiveIntensity : 0;
  const lampChannel = material.userData?.spacefaceLampBusChannel || material.userData?.lampBus || '';
  const role = material.userData?.spacefaceMaterialRole || '';
  const textures = [
    textureIdentityKey(material.map),
    textureIdentityKey(material.normalMap),
    textureIdentityKey(material.roughnessMap),
    textureIdentityKey(material.metalnessMap),
    textureIdentityKey(material.aoMap),
    textureIdentityKey(material.emissiveMap),
  ].join('/');
  const isLambert = material.isMeshLambertMaterial === true;
  return [
    material.type,
    programKey,
    isLambert ? '' : role,
    lampChannel,
    isLambert ? '0' : Number(material.roughness ?? 1).toFixed(3),
    isLambert ? '0' : Number(material.metalness ?? 0).toFixed(3),
    isLambert ? '0' : Number(material.envMapIntensity ?? 1).toFixed(3),
    material.dithering ? 1 : 0,
    material.flatShading ? 1 : 0,
    emissiveHex,
    emissiveHex === '000000' ? '0.000' : emissiveIntensity.toFixed(3),
    textures,
  ].join('|');
}

const _mergeVec = new THREE.Vector3();
const _mergeNormal = new THREE.Vector3();
const _mergeNormalMat = new THREE.Matrix3();

export function mergeStaticChunkGeometries(chunks, bakeVertexColors, projectedSteel = false, vertexLimit = 2_000_000) {
  const first = chunks[0].geometry;
  // Only the single stored-light hall draw derives steel UVs from hall position and normal.
  // Its initial Lambert material also has no map. Keep all authored streams on the other paths.
  const candidateAttrs = projectedSteel ? ['position', 'normal'] : ['position', 'normal', 'tangent', 'uv'];
  const attrNames = candidateAttrs.filter((name) => {
    const ref = first.getAttribute(name);
    if (!ref) return false;
    return chunks.every(({ geometry }) => {
      const a = geometry.getAttribute(name);
      return !!a && a.itemSize === ref.itemSize;
    });
  });
  if (!attrNames.includes('position')) return null;

  let vertexTotal = 0;
  let indexTotal = 0;
  for (const { geometry } of chunks) {
    const pos = geometry.getAttribute('position');
    if (!pos || pos.count <= 0) return null;
    // A package geometry whose CPU arrays were released after upload cannot be read back: leave
    // those pieces unmerged (they draw from their own GPU buffers through the fallback path).
    for (const name of attrNames) {
      const a = geometry.getAttribute(name);
      if (!a.array || a.array.length < a.count * a.itemSize) return null;
    }
    if (geometry.index && (!geometry.index.array || geometry.index.array.length < geometry.index.count)) return null;
    vertexTotal += pos.count;
    indexTotal += geometry.index ? geometry.index.count : pos.count;
  }
  if (vertexTotal <= 0 || vertexTotal > vertexLimit) return null;

  const out = {};
  for (const name of attrNames) {
    out[name] = new Float32Array(vertexTotal * first.getAttribute(name).itemSize);
  }
  if (bakeVertexColors) out.color = new Float32Array(vertexTotal * 3);
  const index = vertexTotal <= 65535 ? new Uint16Array(indexTotal) : new Uint32Array(indexTotal);

  let vOffset = 0;
  let iOffset = 0;
  for (const { geometry, matrix, material } of chunks) {
    const pos = geometry.getAttribute('position');
    const count = pos.count;
    const det = matrix.determinant();
    const flipWinding = det < 0;
    _mergeNormalMat.getNormalMatrix(matrix);

    for (const name of attrNames) {
      const a = geometry.getAttribute(name);
      const size = a.itemSize;
      const dst = out[name];
      // UVs are invariant under the model transform. Keep accessor decoding for packed attributes.
      if (name === 'uv' && !a.isInterleavedBufferAttribute && !a.normalized
          && a.array instanceof Float32Array && a.array.length === count * size) {
        dst.set(a.array, vOffset * size);
        continue;
      }
      for (let v = 0; v < count; v++) {
        const o = (vOffset + v) * size;
        if (name === 'position') {
          _mergeVec.set(a.getX(v), a.getY(v), a.getZ(v)).applyMatrix4(matrix);
          dst[o] = _mergeVec.x; dst[o + 1] = _mergeVec.y; dst[o + 2] = _mergeVec.z;
        } else if (name === 'normal') {
          _mergeNormal.set(a.getX(v), a.getY(v), a.getZ(v)).applyMatrix3(_mergeNormalMat).normalize();
          dst[o] = _mergeNormal.x; dst[o + 1] = _mergeNormal.y; dst[o + 2] = _mergeNormal.z;
        } else if (name === 'tangent' && size === 4) {
          _mergeNormal.set(a.getX(v), a.getY(v), a.getZ(v)).transformDirection(matrix);
          dst[o] = _mergeNormal.x; dst[o + 1] = _mergeNormal.y; dst[o + 2] = _mergeNormal.z;
          dst[o + 3] = flipWinding ? -a.getW(v) : a.getW(v);
        } else {
          for (let c = 0; c < size; c++) {
            dst[o + c] = c === 0 ? a.getX(v) : c === 1 ? a.getY(v) : c === 2 ? a.getZ(v) : a.getW(v);
          }
        }
      }
    }

    if (bakeVertexColors) {
      const tint = material.color;
      const r = tint ? tint.r : 1;
      const g = tint ? tint.g : 1;
      const b = tint ? tint.b : 1;
      const srcColor = geometry.getAttribute('color');
      const dst = out.color;
      for (let v = 0; v < count; v++) {
        const o = (vOffset + v) * 3;
        if (srcColor) {
          dst[o] = srcColor.getX(v) * r;
          dst[o + 1] = srcColor.getY(v) * g;
          dst[o + 2] = srcColor.getZ(v) * b;
        } else {
          dst[o] = r; dst[o + 1] = g; dst[o + 2] = b;
        }
      }
    }

    if (geometry.index) {
      const srcIdx = geometry.index;
      if (flipWinding) {
        for (let k = 0; k < srcIdx.count; k += 3) {
          index[iOffset + k] = srcIdx.getX(k) + vOffset;
          index[iOffset + k + 1] = srcIdx.getX(k + 2) + vOffset;
          index[iOffset + k + 2] = srcIdx.getX(k + 1) + vOffset;
        }
      } else {
        for (let k = 0; k < srcIdx.count; k++) index[iOffset + k] = srcIdx.getX(k) + vOffset;
      }
      iOffset += srcIdx.count;
    } else if (flipWinding) {
      for (let k = 0; k < count; k += 3) {
        index[iOffset + k] = vOffset + k;
        index[iOffset + k + 1] = vOffset + k + 2;
        index[iOffset + k + 2] = vOffset + k + 1;
      }
      iOffset += count;
    } else {
      for (let k = 0; k < count; k++) index[iOffset + k] = vOffset + k;
      iOffset += count;
    }
    vOffset += count;
  }

  const merged = new THREE.BufferGeometry();
  for (const name of attrNames) {
    merged.setAttribute(name, new THREE.BufferAttribute(out[name], first.getAttribute(name).itemSize));
  }
  if (bakeVertexColors) merged.setAttribute('color', new THREE.BufferAttribute(out.color, 3));
  merged.setIndex(new THREE.BufferAttribute(index, 1));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}
