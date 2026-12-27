// Shared deck geometry, material/shadow helpers, and authored LOD1 static-prop mounting for
// the Foundry and other Swarm arena stages.
// Pure presentation: zero collisions, zero sim writes, zero runtime THREE.PointLight mutations.
import * as THREE from 'three';
import { assembleDeckProps, coalesceMaterialBuckets } from './staticDeckGeometry.js';
import { loadAuthoredPart } from '../assetLoader.js';
import { getAssetResidency } from '../residencyManager.js';
import { isReleaseAssetMode } from '../releaseMode.js';
import { instantiatePackagedPrimitives, recordAtLod } from '../packagedPrimitives.js';
import { addCryoHulkFittings } from '../salvageFittings.js';
import { FOUNDRY_WORN_STEEL_TEXTURE } from './foundryStoredLightMaterial.js';
import { rockBodyIdsFor } from '../../data/swarmArenaLadder.js';

export function preloadThemedRocks({ arenaId, renderer, isActive, signal, loadPart = loadAuthoredPart, owner = `arena-stage-set:${arenaId}` }) {
  if (!renderer) return Promise.resolve();
  const root = isReleaseAssetMode() ? RELEASE_PROP_ROOT : PROP_ROOT;
  return Promise.all(rockBodyIdsFor(arenaId).map((id) => Promise.resolve(loadPart(`${root}place_${id}.glb`, {
    renderer, slot: 'place', optional: true, signal,
    residencyOwner: owner, isResidencyOwnerActive: isActive,
  })).catch(() => null))).then(() => undefined);
}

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

// The horizontal deck occupies almost the entire screen. Its fixed, tightly fitted
// map needs one bilinear hardware comparison per fragment. The stock five-tap filter
// remains on the ships, rocks and authored prop materials.
export function useDeckShadowFilter(material) {
  material.onBeforeCompile = shader => {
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
}

export function freezeStaticMatrix(object) {
  object.updateMatrix();
  object.matrixAutoUpdate = false;
  return object;
}

/**
 * Single-tap bilinear hardware shadow comparison for broad horizontal arena decks.
 * Stable customProgramCacheKey ensures precompiled programs match live decks 1:1.
 */
export function applyDeckShadowFilter(material) {
  useDeckShadowFilter(material);
  material.customProgramCacheKey = () => STAGE_DECK_SHADOW_CACHE_KEY;
  return material;
}

/** Settle unpatched MeshStandardMaterials on the empty canonical cache key so precompile hits. */
export function settleStandardMaterial(material) {
  material.customProgramCacheKey = () => '';
  return material;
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

export function mountStaticChunksMerged(root, chunks, own, name, options) {
  for (const item of coalesceMaterialBuckets(chunks, own, options)) {
    const mesh = new THREE.Mesh(item.geometry, item.material);
    mesh.name = item.matrix ? item.name || name : name + 's';
    if (item.matrix) mesh.applyMatrix4(item.matrix);
    mesh.receiveShadow = true;
    root.add(freezeStaticMatrix(mesh));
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
      return { record, placements, name, file };
    } catch {
      return { record: null, placements, name };
    }
  })).then((loaded) => {
    if (!isActive()) return;
    const staticChunks = [];
    for (const { record, placements, name, file } of loaded) {
      if (!record?.primitives?.length || !placements?.length) continue;
      const model = new THREE.Group();
      model.name = name;
      const mountedRecord = recordAtLod(record, STATIC_PROP_LOD);
      instantiatePackagedPrimitives(mountedRecord, model);
      const poses = assembleDeckProps(model, placements, staticChunks, 0, 42);
      if (arenaId === 'cryo_drift' && file === 'place_dead_hulk') {
        addCryoHulkFittings(model, poses, staticChunks, own);
      }
    }
    if (staticChunks.length > 0) {
      mountStaticChunksMerged(parent, staticChunks, own, 'arena-stage-authored-prop', {
        integratedTier: cheapMat, retainSurfaceMaps: false, vertexLimit: 1_500_000,
      });
    }
  });
}

export function releaseArenaPropResidency(renderer, arenaId) {
  if (!renderer) return;
  try {
    getAssetResidency(renderer)?.releaseOwner(`arena-stage-set:${arenaId}`, 'arena-stage-exit');
  } catch { /* best-effort */ }
}
