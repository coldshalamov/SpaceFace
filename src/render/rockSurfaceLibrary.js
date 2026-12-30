import * as THREE from 'three';
import { ANISOTROPY_MAX } from './canvasTextureStore.js';
import { acquireSharedKtx2Loader } from './assetLoader.js';
import { decodeOpeningImages } from './openingImages.js';
import { siteUrl } from '../core/runtimeAssetUrl.js';

export const ROCK_SURFACE_ASSETS = Object.freeze({
  baseColor: siteUrl('/assets/ships/release/surfaces/common-rock/rock_basecolor.png'),
  normal: siteUrl('/assets/ships/release/surfaces/common-rock/rock_normal.png'),
  orm: siteUrl('/assets/ships/release/surfaces/common-rock/rock_orm.png'),
});
export const ROCK_SURFACE_TEXTURE_REPEAT = 1.65;
// Slate beneath the displaced mesh's fracture colours while the scan decodes.
export const ROCK_SURFACE_BARE_COLOR = 0x70757d;

/**
 * Per-variant surface response for the five common-rock instance variants. The displacement
 * variants already re-seat the same maps via COMMON_ROCK_UV_TRANSFORMS; without a per-variant
 * material answer every pooled rock still reads as one texture painted five times. `tint`
 * multiplies the material color (ast_common_rock is white, so it is a straight modulation of
 * the shared baseColor map); `roughness`, `aoIntensity`, and `normalScale` retune how each
 * variant answers the shared packed ORM + normal maps — ferric warmth, dusty matte, fresh
 * fracture sheen — without cloning textures or touching the pool or the mesh.
 *
 * The intact table stays at five: it is coupled to the five displacement geometries and the
 * five instance-pool variant buckets. A mined/broken chunk keeps its hash-picked geometry
 * variant and instead takes the surface-only sixth spec below (SHIFT-33), so a fresh mineral
 * face reads lighter and smoother than every untouched variant while reusing the same shared
 * maps and material roles.
 */
export const ROCK_SURFACE_VARIANTS = Object.freeze([
  Object.freeze({ tint: [0.88, 0.89, 0.91], roughness: 0.96, aoIntensity: 0.95, normalScale: 1.30 }),
  Object.freeze({ tint: [0.72, 0.75, 0.77], roughness: 1.02, aoIntensity: 1.00, normalScale: 1.18 }),
  Object.freeze({ tint: [0.82, 0.79, 0.75], roughness: 0.94, aoIntensity: 0.92, normalScale: 1.35 }),
  Object.freeze({ tint: [0.92, 0.91, 0.89], roughness: 0.90, aoIntensity: 0.88, normalScale: 1.28 }),
  Object.freeze({ tint: [0.64, 0.65, 0.68], roughness: 1.04, aoIntensity: 1.05, normalScale: 1.22 }),
]);

export function rockSurfaceVariantSpec(variantIdx) {
  const idx = Math.abs(Math.trunc(Number(variantIdx) || 0)) % ROCK_SURFACE_VARIANTS.length;
  return ROCK_SURFACE_VARIANTS[idx];
}

/**
 * Sixth, surface-only spec for a fresh broken face: a lighter mineral tint than any intact
 * variant (near-white cut stone), lower roughness and AO so the exposed face catches the key
 * light instead of reading as weathered regolith, and a crisper normal response on the cut.
 * Same tint/roughness/aoIntensity/normalScale roles as the intact specs — no new material role.
 */
export const ROCK_SURFACE_FRESH_BROKEN_SPEC = Object.freeze({
  name: 'fresh-broken',
  tint: Object.freeze([0.99, 0.98, 0.95]),
  roughness: 0.82,
  aoIntensity: 0.78,
  normalScale: 1.48,
});

/**
 * Surface spec an asteroid entity wears. Chunk/broken rocks are stamped `data.isChunk: true`
 * by their producers (mining splits in systems/mining.js, rupture fragments in
 * systems/environmentMaterials.js); those entities take the fresh-broken spec. Every other
 * rock keeps its hash-picked intact variant spec unchanged.
 */
export function rockSurfaceSpecForEntity(entity, variantIdx) {
  return entity && entity.data && entity.data.isChunk
    ? ROCK_SURFACE_FRESH_BROKEN_SPEC
    : rockSurfaceVariantSpec(variantIdx);
}

const TEXTURE_ROLES = Object.freeze({
  baseColor: 'micro-base-color',
  normal: 'micro-regolith-normal',
  orm: 'micro-packed-orm',
});

let readyTextures = null;
let readyPromise = null;

/**
 * Start the shared common-rock maps before flight admission. Publish all three
 * together. Until then both field rocks and optic stones keep their vertex colours.
 */
export function preloadRockSurfaceLibrary(renderer, options = {}) {
  if (readyTextures) return Promise.resolve(readyTextures);
  if (readyPromise) return readyPromise;
  const request = loadRockSurfaces(renderer, options).then(textures => {
    if (readyTextures) {
      // A newer load finished first. Its maps are already on rocks; these are spare.
      for (const texture of Object.values(textures)) texture.dispose();
      return readyTextures;
    }
    readyTextures = textures;
    return textures;
  }).catch(error => {
    if (readyPromise === request) readyPromise = null;
    throw error;
  });
  readyPromise = request;
  return request;
}

/** Let the next request load afresh instead of joining one that has stalled. */
export function forgetStalledRockSurfaceLoad() {
  if (!readyTextures) readyPromise = null;
}

async function loadRockSurfaces(renderer, options) {
  const ktx2 = !options.loadCompressedTexture && options.ktx2 !== false
    ? acquireSharedKtx2Loader(renderer) : null;
  const jobs = Object.entries(ROCK_SURFACE_ASSETS).map(([slot, url]) => ({ slot, url }));
  const [baseColor, normal, orm] = await decodeOpeningImages(renderer, jobs, (texture, job) => {
    configureSurfaceTexture(texture, { color: job.slot === 'baseColor', role: TEXTURE_ROLES[job.slot] });
    // One packed UV0 map supplies AO, roughness and metalness.
    if (job.slot === 'orm') texture.channel = 0;
  }, {
    ...options,
    loadCompressedTexture: options.loadCompressedTexture
      ?? (ktx2 ? async url => (await ktx2)?.loadAsync(url) : null),
  });
  return Object.freeze({ baseColor, normal, orm });
}

// The quarry kit's four authored faces have area-correct UVs even on the
// 240-unit shoulders. Reuse the field scan in the existing PBR slots. Dark
// pockets, iron-rich bedding and pale saw cuts keep their distinct finishes.
const QUARRY_FACES = Object.freeze({
  Material_Stone:        [0.84, 0.83, 0.83, 0.95, 1.23],
  Material_Stone_deep:   [0.43, 0.40, 0.39, 1.00, 1.12],
  Material_Stone_quarry: [1.00, 0.92, 0.78, 0.84, 1.53],
  Material_Stone_strata: [1.04, 0.77, 0.49, 0.86, 1.34],
});

export function finishQuarriedStone(material, maps, cool) {
  const name = material.userData?.spacefaceAuthoredMaterialName || material.name;
  const face = QUARRY_FACES[name];
  if (!face || !maps?.baseColor || !maps.normal || !maps.orm) return material;
  material.map = maps.baseColor;
  material.normalMap = maps.normal;
  material.aoMap = material.roughnessMap = material.metalnessMap = maps.orm;
  material.color.setRGB(face[0] * (cool ? 0.69 : 1), face[1], face[2] * (cool ? 1.19 : 1));
  material.normalScale.setScalar(face[4]);
  material.roughness = face[3];
  material.metalness = 0;
  material.aoMapIntensity = 0.93;
  return material;
}

export function getReadyRockSurfaceTextures() {
  return readyTextures;
}

/**
 * Join the preload already started by the renderer without creating a second loader. Global shader
 * admission uses this boundary so its common-rock probe receives the same final texture-slot layout
 * that streamed asteroids publish. Tests and hosts that have not started the library remain a no-op.
 */
export function waitForRockSurfaceLibraryReady() {
  if (readyTextures) return Promise.resolve(readyTextures);
  return readyPromise || Promise.resolve(null);
}

function configureSurfaceTexture(texture, { color = false, role = 'surface-data' } = {}) {
  if (!texture) return;
  texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(ROCK_SURFACE_TEXTURE_REPEAT, ROCK_SURFACE_TEXTURE_REPEAT);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = !texture.isCompressedTexture;
  texture.anisotropy = ANISOTROPY_MAX;
  texture.userData = {
    ...(texture.userData || {}),
    spacefaceSurfaceRole: role,
    spacefaceTextureScale: 'common-rock-micro-1.65x+per-variant-uv',
  };
  texture.needsUpdate = true;
}
