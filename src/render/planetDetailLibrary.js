import * as THREE from 'three';
import { ANISOTROPY_MAX } from './canvasTextureStore.js';
import { siteUrl } from '../core/runtimeAssetUrl.js';

// Terrain / cloud detail for the colossal planet-site bodies (planetSiteVisual.js). The body's colour still comes from
// the authored PLANET_COLORS bake, which is a smooth 1024 x 512 map stretched over hundreds of world units and so reads
// as soft blobs at the chase camera. Each tile here is a generated, seamless, neutral-grey relief multiplier (mean 0.5):
// the bake keeps the palette, the tile adds craters, dunes, ice plates, lava cracks, coasts or cloud filaments.
// Source images, review and finishing live in tools/art/imagegen_variants.py + finish_generated.py (`detail`);
// provenance in the manifest beside the files.
const ROOT = siteUrl('/assets/ships/release/surfaces/planet-detail/');

export const PLANET_DETAIL_ASSETS = Object.freeze({
  rock: `${ROOT}rock.jpg`,
  dune: `${ROOT}dune.jpg`,
  ice: `${ROOT}ice.jpg`,
  lava: `${ROOT}lava.jpg`,
  terrain: `${ROOT}terrain.jpg`,
  cloud: `${ROOT}cloud.jpg`,
});

/** planet type (PLANET_COLORS key) -> which tile it wears. */
export const PLANET_DETAIL_BY_TYPE = Object.freeze({
  terran: 'terrain',
  oceanic: 'cloud',
  gas_giant: 'cloud',
  arid: 'dune',
  rocky: 'rock',
  ice: 'ice',
  lava: 'lava',
  dead: 'rock',
  scorched: 'rock',
});

/** World units one tile covers: cloud features are broad, dunes and cracks are fine. */
export const PLANET_DETAIL_TILE_WU = Object.freeze({
  rock: 190, dune: 90, ice: 110, lava: 260, terrain: 150, cloud: 190,
});

/** How strongly the tile modulates the bake (0 = none, 1 = full multiply). */
export const PLANET_DETAIL_AMOUNT = Object.freeze({
  rock: 0.7, dune: 0.8, ice: 0.8, lava: 0.7, terrain: 0.8, cloud: 0.7,
});

let readyTextures = null;
let readyPromise = null;
let textureLoader = null;
const pendingTextures = new Map();

// The sole authored planet-site is also an on-demand colour map. Match the
// complete recipe so a different world or seed never inherits Anvil weather.
export function preparedPlanetSurfaceUrl(site) {
  return site.siteId === 'planet_tethys_anvil' && site.planetType === 'oceanic' && site.seed === 424213
    ? `${ROOT}anvil.webp` : null;
}

let anvilSurface = null;
export function requestPlanetSurface(site) {
  const url = preparedPlanetSurfaceUrl(site);
  if (!url || !textureLoader) return null;
  if (!anvilSurface) {
    anvilSurface = loadSurface(url).catch(error => {
      anvilSurface = null;
      console.warn('[planets] Anvil map unavailable, keeping the local weather preview.', error);
      return null;
    });
  }
  return anvilSurface;
}

async function loadSurface(url) {
  const texture = await textureLoader(url);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = ANISOTROPY_MAX;
  texture.userData.spacefaceSurfaceRole = 'planet-albedo-anvil';
  texture.needsUpdate = true;
  return texture;
}

function configureTile(texture, name) {
  // A relief multiplier is data, not colour: 0.5 grey is exactly a x1.0 multiplier.
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = ANISOTROPY_MAX; // the limb sweeps past at a grazing angle
  texture.userData = { ...(texture.userData || {}), spacefaceSurfaceRole: `planet-detail-${name}` };
  texture.needsUpdate = true;
  return texture;
}

function loadTile(name) {
  if (readyTextures && readyTextures[name]) return Promise.resolve(readyTextures[name]);
  if (pendingTextures.has(name)) return pendingTextures.get(name);
  if (!textureLoader) return Promise.resolve(null);
  const request = Promise.resolve().then(() => textureLoader(PLANET_DETAIL_ASSETS[name]))
    .then((texture) => {
      configureTile(texture, name);
      readyTextures = Object.freeze({ ...readyTextures, [name]: texture });
      return texture;
    }).catch((error) => {
      if (typeof console !== 'undefined') console.warn(`[planets] Detail tile ${name} failed; using the plain baked surface.`, error);
      return null;
    }).finally(() => pendingTextures.delete(name));
  pendingTextures.set(name, request);
  return request;
}

/**
 * Prepare the detail library. Production requests tiles on demand: the title and modes without
 * planet sites do not decode six full-size images they will never show. A planet's existing
 * residency admission still uploads its requested tile before publication. The default eager mode
 * remains available to callers that need the entire catalog.
 */
export function preloadPlanetDetailLibrary(renderer, options = {}) {
  if (!textureLoader) textureLoader = typeof options.loadTexture === 'function'
    ? options.loadTexture
    : (url) => new THREE.TextureLoader().loadAsync(url);
  if (options.onDemand === true) return Promise.resolve(readyTextures);
  if (readyPromise) return readyPromise;
  const names = Object.keys(PLANET_DETAIL_ASSETS);
  if (readyTextures && names.every((name) => readyTextures[name])) return Promise.resolve(readyTextures);
  readyPromise = Promise.all(names.map(loadTile)).then((textures) => {
    if (textures.some((texture) => !texture)) {
      readyPromise = null;
      return null;
    }
    return readyTextures;
  });
  return readyPromise;
}

export function getReadyPlanetDetail() {
  return readyTextures;
}

/** Request one planet's tile, or wait for an explicitly eager catalog load when no type is given. */
export function whenPlanetDetailReady(planetType) {
  if (planetType != null) return loadTile(PLANET_DETAIL_BY_TYPE[planetType] || 'rock');
  return readyPromise || Promise.resolve(readyTextures);
}

/** The tile a planet type wears, or null until the library has published. */
export function planetDetailFor(planetType) {
  const name = PLANET_DETAIL_BY_TYPE[planetType] || 'rock';
  return (readyTextures && readyTextures[name]) || null;
}

/** Tile name + scale + amount for a planet of this type and world radius. */
export function planetDetailParams(planetType, radiusWu) {
  const name = PLANET_DETAIL_BY_TYPE[planetType] || 'rock';
  const tile = PLANET_DETAIL_TILE_WU[name];
  return { name, scale: Math.max(1, Math.round(radiusWu / tile)), amount: PLANET_DETAIL_AMOUNT[name] };
}
