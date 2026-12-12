import * as THREE from 'three';
import { ANISOTROPY_MAX } from './canvasTextureStore.js';
import { acquireSharedKtx2Loader } from './assetLoader.js';

export const ROCK_SURFACE_ASSETS = Object.freeze({
  baseColor: '/assets/ships/release/surfaces/common-rock/rock_basecolor.png',
  normal: '/assets/ships/release/surfaces/common-rock/rock_normal.png',
  orm: '/assets/ships/release/surfaces/common-rock/rock_orm.png',
});
export const ROCK_SURFACE_TEXTURE_REPEAT = 1.65;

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
 * Decode the shared common-rock maps before flight admission. The visual factory reads only the
 * resolved set, so a live asteroid never publishes a flat/clay material and swaps texture identity
 * a few frames later.
 */
export function preloadRockSurfaceLibrary(renderer, options = {}) {
  if (readyTextures) return Promise.resolve(readyTextures);
  if (readyPromise) return readyPromise;
  readyPromise = loadRockSurfaces(renderer, options).then(textures => {
    readyTextures = textures;
    return textures;
  }).catch(error => {
    readyPromise = null;
    throw error;
  });
  return readyPromise;
}

function disposeRockTextures(textures) {
  for (const texture of new Set(textures)) texture?.dispose();
}

async function loadRockSurfaces(renderer, options) {
  const loadTexture = typeof options.loadTexture === 'function'
    ? options.loadTexture
    : (url) => new THREE.TextureLoader().loadAsync(url);
  // Sibling `.ktx2` transcodes (scripts/encode-world-ktx2.mjs) move decode onto the shared
  // pool; a missing file or unavailable transcoder falls back to the raster source.
  const trySharedKtx2 = !options.loadCompressedTexture && options.ktx2 !== false;
  const ktx2Ready = trySharedKtx2 ? acquireSharedKtx2Loader(renderer) : null;
  const loadCompressedTexture = options.loadCompressedTexture ?? (async url => (await ktx2Ready)?.loadAsync(url));
  const loadSurface = async (url) => {
    try {
      const texture = await loadCompressedTexture(`${url}.ktx2`);
      if (texture) return texture;
    } catch { /* raster fallback below */ }
    options.signal?.throwIfAborted();
    return loadTexture(url);
  };
  const results = await Promise.allSettled([
    loadSurface(ROCK_SURFACE_ASSETS.baseColor),
    loadSurface(ROCK_SURFACE_ASSETS.normal),
    loadSurface(ROCK_SURFACE_ASSETS.orm),
  ]);
  const textures = results.map(result => result.status === 'fulfilled' ? result.value : null);
  const [baseColor, normal, orm] = textures;
  try {
    options.signal?.throwIfAborted();
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
    configureSurfaceTexture(baseColor, { color: true, role: TEXTURE_ROLES.baseColor });
    configureSurfaceTexture(normal, { role: TEXTURE_ROLES.normal });
    configureSurfaceTexture(orm, { role: TEXTURE_ROLES.orm });
    // The packed ORM map serves AO, roughness, and metalness from one sampled texture. Common-rock
    // geometry uses TEXCOORD_0 for every role, matching the promoted Rock A contract.
    orm.channel = 0;
    if (renderer && typeof renderer.initTexture === 'function') {
      renderer.initTexture(baseColor);
      renderer.initTexture(normal);
      renderer.initTexture(orm);
    }
    // Publication is the commit point: decoded maps are not observable as ready until every
    // required GPU initialization has completed without throwing.
    return Object.freeze({ baseColor, normal, orm });
  } catch (error) {
    disposeRockTextures(textures);
    throw error;
  }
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
