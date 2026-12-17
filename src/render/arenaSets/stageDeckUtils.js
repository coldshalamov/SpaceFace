// Shared deck geometry, material/shadow helpers, and authored LOD1 static-prop mounting for
// non-Foundry Swarm arena stages (src/render/arenaSets/arenaStageSet.js).
// Pure presentation: zero collisions, zero sim writes, zero runtime THREE.PointLight mutations.
import * as THREE from 'three';
import { loadAuthoredPart } from '../assetLoader.js';
import { getAssetResidency } from '../residencyManager.js';
import { isReleaseAssetMode } from '../releaseMode.js';
import { instantiatePackagedPrimitives } from '../visualFactory.js';
import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';
import { FOUNDRY_WORN_STEEL_TEXTURE } from './foundryStoredLightMaterial.js';
import { recordAtLod } from './foundrySet.js';

export const PROP_ROOT = 'assets/ships/parts/places/';
export const RELEASE_PROP_ROOT = 'assets/ships/release/parts/places/';
export const WORN_STEEL_TEXTURE_PATH = FOUNDRY_WORN_STEEL_TEXTURE;
export const STAGE_DECK_SHADOW_CACHE_KEY = 'sf-arena-deck-shadow-v1';

const STATIC_PROP_LOD = 'lod1';

let _neutralWhiteTex = null;
let _sharedDeckTex = null;
let _sharedDeckTexPromise = null;
let _sharedDeckPlateGeo = null;
let _sharedHexPlateGeo = null;
let _sharedSimpleBoxGeo = null;
let _sharedUnitCylGeo = null;

/** 1x1 white sRGB DataTexture so USE_MAP is constant from frame 0 (never triggers shader recompile). */
export function neutralDeckTexture() {
  if (_neutralWhiteTex) return _neutralWhiteTex;
  const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  tex.userData = { spacefaceSharedAsset: true };
  _neutralWhiteTex = tex;
  return tex;
}

/** Shared weathered steel deck surface texture (loaded once, reused across every arena stage). */
export function loadSharedDeckTexture(customLoader = null) {
  if (customLoader) {
    return Promise.resolve().then(() => customLoader(WORN_STEEL_TEXTURE_PATH)).then((tex) => {
      if (tex?.isTexture) tex.colorSpace = THREE.SRGBColorSpace;
      return tex || neutralDeckTexture();
    }).catch(() => neutralDeckTexture());
  }
  if (_sharedDeckTex) return Promise.resolve(_sharedDeckTex);
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(neutralDeckTexture());
  }
  if (_sharedDeckTexPromise) return _sharedDeckTexPromise;
  _sharedDeckTexPromise = new Promise((resolve) => {
    const loader = new THREE.TextureLoader();
    const tex = loader.load(
      WORN_STEEL_TEXTURE_PATH,
      () => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.userData = { spacefaceSharedAsset: true };
        _sharedDeckTex = tex;
        resolve(tex);
      },
      undefined,
      () => {
        _sharedDeckTexPromise = null;
        resolve(neutralDeckTexture());
      },
    );
    tex.colorSpace = THREE.SRGBColorSpace;
  });
  return _sharedDeckTexPromise;
}

/**
 * Single-tap bilinear hardware shadow comparison for broad horizontal arena decks.
 * Stable customProgramCacheKey ensures precompiled programs match live decks 1:1.
 */
export function applyDeckShadowFilter(material) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <shadowmap_pars_fragment>', `
      #if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF )
        #define getShadow getDefaultShadow
      #endif
      #include <shadowmap_pars_fragment>
      #if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF )
        #undef getShadow
        float getShadow( sampler2DShadow map, vec2 size, float intensity,
            float bias, float radius, vec4 coord ) {
          if (intensity <= 0.0) return 1.0;
          vec3 sampleCoord = coord.xyz / coord.w;
          sampleCoord.z += bias;
          if (any(lessThan(sampleCoord.xy, vec2(0.0))) ||
              any(greaterThan(sampleCoord, vec3(1.0)))) return 1.0;
          return mix(1.0, texture(map, sampleCoord), intensity);
        }
      #endif
    `);
  };
  material.customProgramCacheKey = () => STAGE_DECK_SHADOW_CACHE_KEY;
  return material;
}

/** Settle unpatched MeshStandardMaterials on the empty canonical cache key so precompile hits. */
export function settleStandardMaterial(material) {
  material.customProgramCacheKey = () => '';
  return material;
}

export function freezeStaticMatrix(object) {
  object.updateMatrix();
  object.matrixAutoUpdate = false;
  return object;
}

/** Shared UV-less unit box (matches Foundry simpleBox + precompile). */
export function sharedSimpleBoxGeometry() {
  if (_sharedSimpleBoxGeo) return _sharedSimpleBoxGeo;
  const g = new THREE.BoxGeometry(1, 1, 1);
  if (g.getAttribute('uv')) g.deleteAttribute('uv');
  g.computeBoundingBox();
  g.computeBoundingSphere();
  g.name = 'sf-stage-simple-box';
  g.userData = { spacefaceSharedAsset: true };
  _sharedSimpleBoxGeo = g;
  return g;
}

/** Shared UV-less 12-sided unit cylinder for industrial drums, bollards, and stanchions. */
export function sharedUnitCylinderGeometry() {
  if (_sharedUnitCylGeo) return _sharedUnitCylGeo;
  const g = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
  if (g.getAttribute('uv')) g.deleteAttribute('uv');
  g.computeBoundingBox();
  g.computeBoundingSphere();
  g.name = 'sf-stage-unit-cyl';
  g.userData = { spacefaceSharedAsset: true };
  _sharedUnitCylGeo = g;
  return g;
}

/** Chamfered-corner square steel bay plate (28 tris, planar UVs for weathered steel map). */
export function sharedDeckPlateGeometry() {
  if (_sharedDeckPlateGeo) return _sharedDeckPlateGeo;
  const c = 0.035;
  const h = 0.5;
  const ring = [
    [-h + c, -h], [h - c, -h], [h, -h + c], [h, h - c],
    [h - c, h], [-h + c, h], [-h, h - c], [-h, -h + c],
  ];
  const positions = [];
  const normals = [];
  const pushTri = (ax, ay, az, bx, by, bz, cx, cy, cz, nx, ny, nz) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  };
  for (let i = 1; i < ring.length - 1; i++) {
    const a = ring[0], b = ring[i], d = ring[i + 1];
    pushTri(a[0], h, a[1], d[0], h, d[1], b[0], h, b[1], 0, 1, 0);
  }
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const ex = b[0] - a[0], ez = b[1] - a[1];
    const len = Math.hypot(ex, ez) || 1;
    const nx = ez / len, nz = -ex / len;
    pushTri(a[0], -h, a[1], b[0], -h, b[1], b[0], h, b[1], nx, 0, nz);
    pushTri(a[0], -h, a[1], b[0], h, b[1], a[0], h, a[1], nx, 0, nz);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  const uv = [];
  for (let i = 0; i < positions.length; i += 3) uv.push(positions[i] + 0.5, positions[i + 2] + 0.5);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  g.name = 'sf-stage-deck-plate';
  g.userData = { spacefaceSharedAsset: true };
  _sharedDeckPlateGeo = g;
  return g;
}

/** Chamfered hexagonal basalt/chitin deck tile for organic/caldera floors (flat-top radius 0.5). */
export function sharedHexPlateGeometry() {
  if (_sharedHexPlateGeo) return _sharedHexPlateGeo;
  const h = 0.5;
  const r = 0.5;
  const ring = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ring.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  const positions = [];
  const normals = [];
  const pushTri = (ax, ay, az, bx, by, bz, cx, cy, cz, nx, ny, nz) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  };
  for (let i = 0; i < 6; i++) {
    const a = ring[i], b = ring[(i + 1) % 6];
    pushTri(0, h, 0, b[0], h, b[1], a[0], h, a[1], 0, 1, 0);
  }
  for (let i = 0; i < 6; i++) {
    const a = ring[i], b = ring[(i + 1) % 6];
    const ex = b[0] - a[0], ez = b[1] - a[1];
    const len = Math.hypot(ex, ez) || 1;
    const nx = ez / len, nz = -ex / len;
    pushTri(a[0], -h, a[1], b[0], -h, b[1], b[0], h, b[1], nx, 0, nz);
    pushTri(a[0], -h, a[1], b[0], h, b[1], a[0], h, a[1], nx, 0, nz);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  const uv = [];
  for (let i = 0; i < positions.length; i += 3) uv.push(positions[i] + 0.5, positions[i + 2] + 0.5);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  g.name = 'sf-stage-hex-plate';
  g.userData = { spacefaceSharedAsset: true };
  _sharedHexPlateGeo = g;
  return g;
}

/**
 * Create a static InstancedMesh batch of blocks.
 * Each row is [x, y, z, sx, sy, sz, hexOrNull, yaw = 0, pitch = 0, roll = 0].
 */
export function buildInstancedBlocks(parent, name, geometry, material, rows, {
  receiveShadow = true, castShadow = false, colored = true, own = null, cellBatches = null,
} = {}) {
  if (!rows || rows.length === 0) return null;
  const batch = new THREE.InstancedMesh(geometry, material, rows.length);
  batch.name = name;
  batch.receiveShadow = receiveShadow;
  batch.castShadow = castShadow;
  const pose = new THREE.Object3D();
  const color = new THREE.Color();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    pose.position.set(r[0], r[1], r[2]);
    pose.scale.set(r[3], r[4], r[5]);
    pose.rotation.set(r[8] || 0, r[7] || 0, r[9] || 0);
    pose.updateMatrix();
    batch.setMatrixAt(i, pose.matrix);
    if (colored && r[6] != null) batch.setColorAt(i, color.setHex(r[6]));
  }
  batch.instanceMatrix.needsUpdate = true;
  if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
  // The cell owner fits the full batch sphere while indexing the authored rows.
  if (cellBatches && !castShadow) cellBatches.push(batch);
  else batch.computeBoundingSphere();
  freezeStaticMatrix(batch);
  parent.add(batch);
  if (own) own(batch);
  return batch;
}

// ---------------------------------------------------------------------------
// Authored LOD1 static-prop mounting (mirrors foundrySet.js merge-by-material).
// ---------------------------------------------------------------------------

function textureIdentityKey(texture) {
  if (!texture) return 'none';
  const sourceKey = texture.userData?.spacefaceSharedImageSourceKey
    || texture.source?.uuid
    || texture.image?.src
    || texture.uuid;
  return `${sourceKey}:${texture.wrapS}:${texture.wrapT}:${texture.channel || 0}`;
}

function staticMaterialKey(material) {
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

const _mVec = new THREE.Vector3();
const _mNorm = new THREE.Vector3();
const _mNormMat = new THREE.Matrix3();

function mergeStaticChunkGeometries(chunks, bakeVertexColors) {
  const first = chunks[0].geometry;
  const candidateAttrs = ['position', 'normal', 'tangent', 'uv'];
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
    for (const name of attrNames) {
      const a = geometry.getAttribute(name);
      if (!a.array || a.array.length < a.count * a.itemSize) return null;
    }
    if (geometry.index && (!geometry.index.array || geometry.index.array.length < geometry.index.count)) return null;
    vertexTotal += pos.count;
    indexTotal += geometry.index ? geometry.index.count : pos.count;
  }
  if (vertexTotal <= 0 || vertexTotal > 1500000) return null;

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
    const flipWinding = matrix.determinant() < 0;
    _mNormMat.getNormalMatrix(matrix);

    for (const name of attrNames) {
      const a = geometry.getAttribute(name);
      const size = a.itemSize;
      const dst = out[name];
      for (let v = 0; v < count; v++) {
        const o = (vOffset + v) * size;
        if (name === 'position') {
          _mVec.set(a.getX(v), a.getY(v), a.getZ(v)).applyMatrix4(matrix);
          dst[o] = _mVec.x; dst[o + 1] = _mVec.y; dst[o + 2] = _mVec.z;
        } else if (name === 'normal') {
          _mNorm.set(a.getX(v), a.getY(v), a.getZ(v)).applyMatrix3(_mNormMat).normalize();
          dst[o] = _mNorm.x; dst[o + 1] = _mNorm.y; dst[o + 2] = _mNorm.z;
        } else if (name === 'tangent' && size === 4) {
          _mNorm.set(a.getX(v), a.getY(v), a.getZ(v)).transformDirection(matrix);
          dst[o] = _mNorm.x; dst[o + 1] = _mNorm.y; dst[o + 2] = _mNorm.z;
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

function demoteForIntegrated(material, own) {
  if (!material || !material.isMeshStandardMaterial || material.transparent || material.alphaTest > 0
      || material.userData?.spacefaceLampBusChannel || material.userData?.lampBus) {
    return material;
  }
  const next = own(new THREE.MeshLambertMaterial({
    color: material.color ? material.color.clone() : new THREE.Color(0xffffff),
    map: material.map || null,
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
  if (material.userData) next.userData = { ...material.userData };
  return next;
}

function mountStaticChunks(parent, chunks, own, cheapMat = false) {
  const buckets = new Map();
  const fallback = [];
  const demoted = cheapMat ? new Map() : null;
  const demote = (m) => {
    if (!cheapMat || !m) return m;
    let c = demoted.get(m);
    if (!c) { c = demoteForIntegrated(m, own); demoted.set(m, c); }
    return c;
  };
  for (const chunk of chunks) {
    const mat = cheapMat ? demote(chunk.material) : chunk.material;
    const key = staticMaterialKey(mat);
    if (!key || !chunk.geometry?.isBufferGeometry) {
      fallback.push(cheapMat ? { ...chunk, material: mat } : chunk);
      continue;
    }
    let b = buckets.get(key);
    if (!b) { b = []; buckets.set(key, b); }
    b.push(cheapMat ? { ...chunk, material: mat } : chunk);
  }
  for (const bucket of buckets.values()) {
    const baseMaterial = bucket[0].material;
    const baseHex = baseMaterial.color ? baseMaterial.color.getHex() : 0xffffff;
    const hasDistinctColors = bucket.some((c) => (c.material.color ? c.material.color.getHex() : 0xffffff) !== baseHex);
    const hasVertexColors = bucket.some((c) => !!c.geometry.getAttribute('color'));
    const bakeVertexColors = hasDistinctColors || hasVertexColors;
    const mergedGeo = mergeStaticChunkGeometries(bucket, bakeVertexColors);
    if (!mergedGeo) {
      for (const item of bucket) fallback.push(item);
      continue;
    }
    own(mergedGeo);
    let material = baseMaterial;
    if (bakeVertexColors && typeof baseMaterial.clone === 'function') {
      material = own(cloneMaterialPreservingShaderHooks(baseMaterial));
      if (material.color) material.color.setHex(0xffffff);
      material.vertexColors = true;
      material.needsUpdate = true;
    }
    const m = new THREE.Mesh(mergedGeo, material);
    m.name = 'arena-stage-authored-props';
    m.castShadow = false;
    m.receiveShadow = true;
    freezeStaticMatrix(m);
    parent.add(m);
  }
  for (const item of fallback) {
    const m = new THREE.Mesh(item.geometry, item.material);
    m.name = item.name || 'arena-stage-authored-prop';
    m.applyMatrix4(item.matrix);
    m.castShadow = false;
    m.receiveShadow = true;
    freezeStaticMatrix(m);
    parent.add(m);
  }
}

/**
 * Load and merge authored LOD1 place GLBs onto the arena deck (strictly capped below play plane).
 * Every prop sits flush at `y` (deck-relative, default 0) and is clamped to `maxHeight` <= 44 WU
 * so scenery never pokes into the y=0 flight lane.
 */
export function loadArenaAuthoredProps({
  parent, jobs, renderer, arenaId, own, isActive, loadPart = loadAuthoredPart,
  cheapMat = false, signal = undefined,
}) {
  if (!renderer || !Array.isArray(jobs) || jobs.length === 0) return Promise.resolve();
  const owner = `arena-stage-set:${arenaId}`;
  const assetRoot = isReleaseAssetMode() ? RELEASE_PROP_ROOT : PROP_ROOT;
  return Promise.all(jobs.map(async ([file, placements, name]) => {
    try {
      const record = await loadPart(`${assetRoot}${file}.glb`, {
        renderer, slot: 'place', optional: true, signal,
        residencyOwner: owner, isResidencyOwnerActive: isActive,
      });
      return { record, placements, name };
    } catch {
      return { record: null, placements, name };
    }
  })).then((loaded) => {
    if (!isActive()) return;
    const staticChunks = [];
    const pose = new THREE.Object3D();
    const anchor = new THREE.Vector3();
    for (const { record, placements, name } of loaded) {
      if (!record?.primitives?.length || !placements?.length) continue;
      const model = new THREE.Group();
      model.name = name;
      const mountedRecord = recordAtLod(record, STATIC_PROP_LOD);
      instantiatePackagedPrimitives(mountedRecord, model);
      const bounds = new THREE.Box3().setFromObject(model);
      if (bounds.isEmpty()) continue;
      const centre = bounds.getCenter(new THREE.Vector3());
      centre.y = bounds.min.y;
      const size = bounds.getSize(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z, 1e-4);
      const poses = placements.map(({ x, y = 0, z, yaw = 0, fit = 48, maxHeight = 42, height = null }) => {
        let scale = fit / maxDim;
        let sy = height && size.y > 0 ? height / size.y : scale;
        if (size.y * sy > maxHeight && size.y > 0) {
          const clampRatio = maxHeight / (size.y * sy);
          sy *= clampRatio;
          if (!height) scale *= clampRatio;
        }
        pose.scale.set(scale, sy, scale);
        pose.rotation.set(0, yaw, 0);
        pose.position.set(x, y, z).sub(anchor.copy(centre).multiply(pose.scale).applyQuaternion(pose.quaternion));
        pose.updateMatrix();
        return pose.matrix.clone();
      });
      for (const child of model.children) {
        if (!child.geometry || !child.material) continue;
        child.updateMatrix();
        for (const poseMatrix of poses) {
          staticChunks.push({
            name,
            geometry: child.geometry,
            material: child.material,
            matrix: new THREE.Matrix4().multiplyMatrices(poseMatrix, child.matrix),
          });
        }
      }
    }
    if (staticChunks.length > 0) mountStaticChunks(parent, staticChunks, own, cheapMat);
  });
}

export function releaseArenaPropResidency(renderer, arenaId) {
  if (!renderer) return;
  try {
    getAssetResidency(renderer)?.releaseOwner(`arena-stage-set:${arenaId}`, 'arena-stage-exit');
  } catch { /* best-effort */ }
}
