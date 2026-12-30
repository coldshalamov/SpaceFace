import { registerGeometryPreservingShaderHook, preserveIllustratedPass } from './shaderPoseProvenance.js';
import { resolveSurfaceDescriptor, ROCK_TRIPLANAR_TOKEN } from './materials/registry.js';
import * as THREE from 'three';
import { ANISOTROPY_MAX } from './canvasTextureStore.js';
import { siteUrl } from '../core/runtimeAssetUrl.js';

// LOOK-05A — triplanar rock surfacing for UV-less rock bodies.
//
// The 24 authored `place_rock_<substance>_<size>` models (Swarm debris, Helios/claim rocks) have no UV
// coordinates, so a texture map on them samples one texel and the body reads as a flat tinted lump. These
// bodies sample one generated set per family in OBJECT space instead: three projections blended by the
// surface normal with a sharp falloff, normals reoriented per axis with the whiteout blend, so strata,
// fractures and grime hold on any shape with no re-export. Object space scaled by the draw scale means the
// texel density is world-correct (a monolith and a pebble show the same grain) and the pattern is glued to the
// rock as it tumbles.
//
// One shader program for every rock family (the set, tile size and tint are uniforms), chained BEFORE
// installIllustratedSurface so the Look's value governor, rim and rock fill still apply on top.
// Until the maps decode the shared `sfTpOn` uniform stays 0 and the rock keeps its authored flat look; when
// they land every installed material flips on together with no recompile.

const ROOT = siteUrl('/assets/ships/release/surfaces/rock-triplanar/');
const RESCUE_ROOT = siteUrl('/assets/ships/release/surfaces/common-rock/');

/** world units one tile covers; tint multiplies the generated albedo (value governor per substance). */
export const ROCK_TRIPLANAR_FAMILIES = Object.freeze({
  // sat: how much of the generated colour survives (the Helios key light tints, the stone does not shout);
  // contrast: value spread around mid-grey; rough: base roughness; ao: cavity strength from the normal slope;
  // ember: hot-vein emission (0 off); metal: worn-edge iron metalness (never a mirror finish); frost: lifts pale facets;
  // floor: minimum pigment so darkest crevices never crush to pure black;
  // rim: tight cool edge highlight (pow 3.4) that separates silhouettes from black space without hazy chalk halos.
  // flat: the substance's own stone/ice colour for the maps-off branch (a late or failed map decode must look like
  // the substance, not like a white placeholder). Picked from the authored rock palettes beside these families.
  silicate: Object.freeze({ files: { baseColor: `${ROOT}silicate_basecolor.jpg`, normal: `${ROOT}silicate_normal.png` }, tile: 30, normal: 1.50, tint: [1.85, 1.80, 1.72], sat: 0.16, contrast: 1.48, rough: 0.92, ao: 1.30, ember: 0, metal: 0, frost: 0, floor: 0.10, rim: [0.35, 0.2, 0.08], flat: 0x6b665e }),
  slag: Object.freeze({ files: null, alias: 'silicate', tile: 28, normal: 1.48, tint: [0.46, 0.45, 0.48], sat: 0.14, contrast: 1.60, rough: 0.70, ao: 1.30, ember: 3.8, metal: 0, frost: 0, floor: 0.050, rim: [0.062, 0.078, 0.135], flat: 0x4a4038 }),
  // On the 512px ore scan the median linear value lies below the contrast pivot.
  // Keep rust/grain through the shadows. A 0.10 floor at 1.65 contrast flattened
  // three quarters of the scan, leaving only the glossy normal map on approach.
  metal: Object.freeze({ files: { baseColor: `${ROOT}metal_basecolor.jpg`, normal: `${ROOT}metal_normal.png` }, tile: 18, normal: 1.24, tint: [1.64, 1.66, 1.77], sat: 0.40, contrast: 1.10, rough: 0.86, ao: 1.18, ember: 0, metal: 0.65, frost: 0, floor: 0.044, rim: [0.35, 0.2, 0.08], flat: 0x5b5650 }),
  crystal: Object.freeze({ files: { baseColor: `${ROOT}crystal_basecolor.jpg`, normal: `${ROOT}crystal_normal.png` }, tile: 19, normal: 1.24, tint: [0.88, 0.84, 0.98], sat: 0.33, contrast: 1.32, rough: 0.84, ao: 1.22, ember: 0, metal: 0, frost: 0, floor: 0.040, rim: [0.060, 0.052, 0.120], flat: 0x4a4458 }),
  exotic: Object.freeze({ files: null, alias: 'crystal', tile: 24, normal: 1.42, tint: [0.72, 0.68, 0.78], sat: 0.20, contrast: 1.68, rough: 0.84, ao: 1.30, ember: 0, metal: 0.20, frost: 0, floor: 0.042, rim: [0.075, 0.045, 0.125], flat: 0x4e3a4a }),
  // Solid ice rock, never glass: the tint stays near unity (the pale albedo already carries the
  // value, so a >1.4 multiplier blew it to blue-white), roughness sits with the other stone
  // families so the environment does not wash it into a hologram, and frost is a whisper on the
  // pale facets only — the tight rim (pow 3.4 below) is what separates it from space.
  ice: Object.freeze({ files: { baseColor: `${ROOT}ice_basecolor.jpg`, normal: `${ROOT}ice_normal.png` }, tile: 20, normal: 1.25, tint: [0.88, 0.98, 1.10], sat: 0.50, contrast: 1.55, rough: 0.82, ao: 1.20, ember: 0, metal: 0, frost: 0.10, floor: 0.065, rim: [0.055, 0.09, 0.14], flat: 0x7496a8 }),
  cooked: Object.freeze({ files: null, alias: 'silicate', tile: 30, normal: 1.42, tint: [1.22, 0.88, 0.66], sat: 0.42, contrast: 1.50, rough: 0.88, ao: 1.22, ember: 1.15, metal: 0, frost: 0, floor: 0.050, rim: [0.080, 0.100, 0.172], flat: 0x5a473a }),
  // The exposed mineral holds the green volatile cue under Helios's amber light.
  gas: Object.freeze({ files: null, alias: 'silicate', tile: 26, normal: 1.50, tint: [0.52, 1.38, 0.90], sat: 0.26, contrast: 1.55, rough: 0.94, ao: 1.35, ember: 0, metal: 0, frost: 0, floor: 0.045, rim: [0.052, 0.088, 0.110], flat: 0x44544b }),
  junk: Object.freeze({ files: null, alias: 'silicate', tile: 28, normal: 1.45, tint: [0.96, 0.82, 0.72], sat: 0.28, contrast: 1.55, rough: 0.86, ao: 1.25, ember: 0, metal: 0.28, frost: 0, floor: 0.055, rim: [0.078, 0.098, 0.170], flat: 0x5a4b40 }),
  // Pale feldspar on a graphite split. The cut silhouette carries the shape,
  // so keep the scan at a quieter slope and reserve the lightest tone for the veins.
  // onDemand: the set loads only where that rock exists (the Adventure opening), never in the boot preload,
  // so a Swarm run never holds it. ktx2: each map ships a transcodable sibling (`<url>.ktx2`, baked mips),
  // tried first; the WebP beside it is the fallback.
  rescue: Object.freeze({ files: { baseColor: `${RESCUE_ROOT}rescue_basecolor-x3.webp`, normal: `${RESCUE_ROOT}rescue_normal-x3.webp` }, onDemand: true, ktx2: true, tile: 31, normal: 1.22, tint: [0.67, 0.83, 1.14], sat: 0.21, contrast: 1.81, rough: 0.78, ao: 1.28, ember: 0, metal: 0.16, frost: 0, floor: 0.055, rim: [0.064, 0.07, 0.075], flat: 0x98aac6 }),
});

function missingFamilies() {
  return Object.entries(ROCK_TRIPLANAR_FAMILIES).filter(([name, family]) => family.files
    && (!family.onDemand || slots.get(name)?.wanted) && !slots.get(name)?.ready);
}

/** The maps-off colour for a family: the substance's stone, never the placeholder white. */
export const ROCK_TRIPLANAR_FLAT = Object.freeze(
  Object.fromEntries(Object.entries(ROCK_TRIPLANAR_FAMILIES).map(([name, spec]) => [name, spec.flat])),
);

const SUBSTANCE_FAMILY = Object.freeze({
  silicate: 'silicate', slag: 'slag', metallic_ore: 'metal', reef_metal: 'metal',
  crystal: 'crystal', ice: 'ice', cooked_rock: 'cooked', junk: 'junk',
});

/** Family for an authored rock asset id (`place_rock_*` or `place_asteroid_*`), else null. */
export function rockTriplanarFamilyForAsset(assetId) {
  const id = String(assetId || '').toLowerCase();
  // Released Helios rock packages carry Forge identities while their place files use the
  // asteroid-rock names below. The stone is silicate; ice and crystal accents stay separate.
  if (/^sf_place_helios_rock_[abc]$/.test(id)) return 'silicate';
  const match = /^(?:sf_)?place_rock_(.+)_(?:pebble|boulder|monolith)$/.exec(id);
  if (match) return SUBSTANCE_FAMILY[match[1]] || null;
  if (/^(?:sf_)?place_asteroid_(?:rock_[a-c]|seamed|graffiti)(?:_geology_v3)?$/.test(id)) return 'silicate';
  return null;
}

// Shared by every installed material: one set of uniforms per family, written when that family's
// maps decode. Each family carries its own on/off value, so one failed decode (a busy boot, a
// dropped upload) darkens only its own rocks instead of leaving every rock on the flat placeholder.
const flat = (r, g, b) => {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
};
const PLACEHOLDER_ALBEDO = flat(255, 255, 255);
const PLACEHOLDER_NORMAL = flat(128, 128, 255);
const slots = new Map(); // Each family owns its samplers, load and retry state.
let enabled = true;

function refreshSlotOn(slot) {
  slot.on.value = enabled && slot.ready ? 1 : 0;
  return slot.on.value;
}

function slotFor(base) {
  let slot = slots.get(base);
  if (!slot) {
    slot = {
      albedo: { value: PLACEHOLDER_ALBEDO }, normal: { value: PLACEHOLDER_NORMAL },
      on: { value: 0 }, ready: false, wanted: false, loading: null,
    };
    slots.set(base, slot);
  }
  return slot;
}

let ready = false;
// The renderer's boot preload names the renderer and loaders every later load uses, so an on-demand
// family loads on the live renderer without the asking material knowing it.
let host = null;
let sharedKtx2 = null;

/** Per-family readiness, for a probe or the renderer's late retry. */
export function rockTriplanarFamilyState() {
  return Object.fromEntries([...slots.entries()].map(([name, slot]) => [name, {
    ready: slot.ready, on: slot.on.value,
  }]));
}

function configure(texture, color) {
  texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  // A transcoded KTX2 map carries its own mip chain; only a raster needs them built.
  texture.generateMipmaps = !texture.isCompressedTexture;
  texture.anisotropy = ANISOTROPY_MAX;
  texture.needsUpdate = true;
  return texture;
}

// The shared Basis transcoder pool (assetLoader.js), held for the session like every world-texture
// loader. Reached lazily: assetLoader.js imports this module.
function sharedKtx2LoadFor(renderer) {
  if (typeof document === 'undefined') return null;
  sharedKtx2 ||= import('./assetLoader.js')
    .then(({ acquireSharedKtx2Loader }) => acquireSharedKtx2Loader(renderer))
    .catch(() => null);
  return async (url) => {
    const loader = await sharedKtx2;
    return loader ? loader.loadAsync(url) : null;
  };
}

function familyMapLoader(spec, renderer, options) {
  const loadTexture = typeof options.loadTexture === 'function'
    ? options.loadTexture : (url) => new THREE.TextureLoader().loadAsync(url);
  const loadCompressed = !spec.ktx2 ? null : typeof options.loadCompressedTexture === 'function'
    ? options.loadCompressedTexture : sharedKtx2LoadFor(renderer);
  if (!loadCompressed) return loadTexture;
  return async (url) => {
    try {
      const texture = await loadCompressed(`${url}.ktx2`);
      if (texture) return texture;
    } catch { /* the raster ships beside every compressed map */ }
    return loadTexture(url);
  };
}

// One family is two image decodes and two uploads. A transient failure (boot-time GPU pressure,
// a dropped request) used to reject the whole set and leave every rock on its flat colour for the
// rest of the session; each family is retried once and published on its own now.
async function loadFamilySet(spec, renderer, options) {
  const loadMap = familyMapLoader(spec, renderer, options);
  const { isCurrent } = options;
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const [albedo, normal] = await Promise.all([loadMap(spec.files.baseColor), loadMap(spec.files.normal)]);
      configure(albedo, true); configure(normal, false);
      // The upload is a warm-up, not a gate: under boot-time GPU pressure it can throw for a
      // texture that is perfectly valid. The first draw uploads it lazily, so a failed warm-up
      // must not darken the family for the session.
      if (renderer && typeof renderer.initTexture === 'function' && (!isCurrent || isCurrent())) {
        try { renderer.initTexture(albedo); } catch { /* uploaded on first draw */ }
        try { renderer.initTexture(normal); } catch { /* uploaded on first draw */ }
      }
      return [albedo, normal];
    } catch (error) { lastError = error; }
  }
  throw lastError;
}

/** Load one family and publish it on its slot; resolves true when it turned on. Never rejects. */
function loadFamily(name, spec, renderer, options) {
  const slot = slotFor(name);
  if (slot.loading) return slot.loading;
  slot.loading = loadFamilySet(spec, renderer, options).then(([albedo, normal]) => {
    slot.albedo.value = albedo; slot.normal.value = normal;
    slot.ready = true;
    refreshSlotOn(slot);
    ready = true;
    return true;
  }, (error) => {
    if (typeof console !== 'undefined') {
      console.warn('[rocks] triplanar rock maps failed for one family; that family keeps its stone colour.', error);
    }
    return false;
  }).finally(() => { slot.loading = null; });
  return slot.loading;
}

/**
 * Decode every boot family set (and any on-demand family a live rock has asked for) and warm it on
 * the GPU. Never fatal: a family that fails keeps its own rocks on the family's stone colour while
 * the rest turn on; a later call retries only what is still missing. Resolves true when any family
 * of this pass turned on.
 */
export function preloadRockTriplanarLibrary(renderer, options = {}) {
  host = { renderer, options };
  const pending = missingFamilies();
  if (pending.length === 0) { ready = true; return Promise.resolve(true); }
  return Promise.all(pending.map(([name, family]) => loadFamily(name, family, renderer, options)))
    .then((results) => results.some(Boolean));
}

/**
 * Load an on-demand family (the rescue set) because a rock that wears it now exists. Idempotent: a
 * loaded family resolves at once and a load in flight is joined. Loads on the renderer and with the
 * loaders of the renderer's boot preload; a host with no image decoder and no injected loader (a
 * headless test) keeps the family on its flat stone colour.
 */
export function requestRockTriplanarFamily(name) {
  const spec = ROCK_TRIPLANAR_FAMILIES[name];
  if (!spec || !spec.files || !spec.onDemand) return Promise.resolve(false);
  const slot = slotFor(name);
  slot.wanted = true;
  if (slot.ready) return Promise.resolve(true);
  const { renderer = null, options = {} } = host || {};
  if (typeof document === 'undefined' && typeof options.loadTexture !== 'function') return Promise.resolve(false);
  return loadFamily(name, spec, renderer, options);
}

export function rockTriplanarReady() { return ready; }

/** Look-bench / A-B switch: off puts every installed rock back on its authored flat look without a recompile. */
export function setRockTriplanarEnabled(on) {
  enabled = !!on;
  for (const slot of slots.values()) refreshSlotOn(slot);
}

/**
 * One delayed retry for a boot that lost the map race. Explicit (the renderer calls it) so tests
 * and other hosts never get a surprise timer.
 */
export function scheduleRockTriplanarRetry(renderer, delayMs = 4000, options = {}) {
  if (typeof setTimeout !== 'function' || !missingFamilies().length) return null;
  const timer = setTimeout(() => {
    if (options.isCurrent && !options.isCurrent()) return;
    preloadRockTriplanarLibrary(renderer, options).catch(() => {});
  }, Math.max(250, Number(delayMs) || 4000));
  if (timer && typeof timer.unref === 'function') timer.unref();
  return timer;
}

export { ROCK_TRIPLANAR_TOKEN };

const VERTEX_PARS = `
varying vec3 vTpPos;
varying vec3 vTpNrm;
flat varying mat3 vTpNormalToView;
#if defined(USE_INSTANCING) || defined(USE_BATCHING)
// Same orthogonal, non-uniform scales as Three's defaultnormal_vertex.
// Transform the entire tangent frame, not only the unperturbed normal.
mat3 sfTpBasis(mat4 transform) {
  mat3 m = mat3(transform);
  vec3 inv = 1.0 / max(vec3(1e-12), vec3(dot(m[0],m[0]), dot(m[1],m[1]), dot(m[2],m[2])));
  return mat3(m[0] * inv.x, m[1] * inv.y, m[2] * inv.z);
}
#endif
`;
const VERTEX_BODY = `
vTpPos = position;
vTpNormalToView = normalMatrix;
#ifdef USE_INSTANCING
  // ROCK-03: pooled asteroids draw through InstancedMesh — the per-rock scale lives in the
  // instance matrix, not the shared model matrix, or every pooled rock would sample the same
  // unit-sphere texel patch.
  vTpPos *= length(instanceMatrix[0].xyz);
  vTpNormalToView = vTpNormalToView * sfTpBasis(instanceMatrix);
#else
  vTpPos *= length(vec3(modelMatrix[0].x, modelMatrix[0].y, modelMatrix[0].z));
#endif
#ifdef USE_BATCHING
  vTpNormalToView = vTpNormalToView * sfTpBasis(batchingMatrix);
#endif
vTpNrm = normal;
`;
const FRAGMENT_PARS = `
varying vec3 vTpPos;
varying vec3 vTpNrm;
flat varying mat3 vTpNormalToView;
uniform sampler2D sfTpAlbedo;
uniform sampler2D sfTpNormal;
uniform float sfTpOn;
uniform float sfTpTile;
uniform float sfTpNormalScale;
uniform float sfTpMetal;
uniform float sfTpSat;
uniform float sfTpContrast;
uniform float sfTpRough;
uniform float sfTpAo;
uniform float sfTpEmber;
uniform float sfTpFrost;
uniform float sfTpFloor;
uniform vec3 sfTpRim;
uniform vec3 sfTpTint;
uniform vec3 sfTpEmberColor;
uniform vec3 sfTpFlatColor;
`;
// Sharp normal blend; the dominant axis wins and the two seams are narrow. Samples whose weight is
// negligible are skipped (uniform-coherent per fragment neighbourhood, so the cost is two projections on average).
const FRAGMENT_COLOR = `
vec3 sfTpWeights = vec3(1.0, 0.0, 0.0);
vec3 sfTpObjN = normalize(vTpNrm);
vec3 sfTpNormalOut = sfTpObjN;
float sfTpLum = 0.5;
float sfTpEmberMask = 0.0;
float sfTpCavity = 1.0;
if (sfTpOn > 0.5) {
  vec3 sfTpSq = sfTpObjN * sfTpObjN;
  vec3 sfTpA = sfTpSq * sfTpSq * sfTpSq;
  sfTpWeights = sfTpA / (sfTpA.x + sfTpA.y + sfTpA.z + 1e-5);
  // Take derivatives before the projection branches. On a narrow seam
  // neighbouring pixels can select different maps and implicit LOD would
  // give the fracture a blurry strip that swims as the rock turns.
  vec3 sfTpUv = vTpPos * sfTpTile;
  vec3 sfTpDx = dFdx(sfTpUv), sfTpDy = dFdy(sfTpUv);
  vec3 sfTpAlb = vec3(0.0);
  vec3 sfTpNx = vec3(0.0, 0.0, 1.0), sfTpNy = vec3(0.0, 0.0, 1.0), sfTpNz = vec3(0.0, 0.0, 1.0);
  if (sfTpWeights.x > 0.02) {
    sfTpAlb += textureGrad(sfTpAlbedo, sfTpUv.zy, sfTpDx.zy, sfTpDy.zy).rgb * sfTpWeights.x;
    sfTpNx = textureGrad(sfTpNormal, sfTpUv.zy, sfTpDx.zy, sfTpDy.zy).xyz * 2.0 - 1.0;
  }
  if (sfTpWeights.y > 0.02) {
    sfTpAlb += textureGrad(sfTpAlbedo, sfTpUv.xz, sfTpDx.xz, sfTpDy.xz).rgb * sfTpWeights.y;
    sfTpNy = textureGrad(sfTpNormal, sfTpUv.xz, sfTpDx.xz, sfTpDy.xz).xyz * 2.0 - 1.0;
  }
  if (sfTpWeights.z > 0.02) {
    sfTpAlb += textureGrad(sfTpAlbedo, sfTpUv.xy, sfTpDx.xy, sfTpDy.xy).rgb * sfTpWeights.z;
    sfTpNz = textureGrad(sfTpNormal, sfTpUv.xy, sfTpDx.xy, sfTpDy.xy).xyz * 2.0 - 1.0;
  }
  sfTpAlb /= max(dot(vec3(1.0), step(vec3(0.02), sfTpWeights) * sfTpWeights), 1e-4);
  sfTpLum = dot(sfTpAlb, vec3(0.2126, 0.7152, 0.0722));
  vec3 sfTpCol = mix(vec3(sfTpLum), sfTpAlb, sfTpSat);
  // ROCK-03: the darkest texels floor at the family's minimum pigment instead of crushing to a
  // pure-black hole, so a charcoal body keeps a whisper of colour and separates from space.
  sfTpCol = max((sfTpCol - 0.16) * sfTpContrast + 0.16, vec3(sfTpFloor));
  sfTpCol += vec3(sfTpFrost * smoothstep(0.30, 0.55, sfTpLum) * 0.5);
  // Whiteout blend: reorient each projection's tangent normal to the object normal, then mix.
  sfTpNx.xy *= sfTpNormalScale; sfTpNy.xy *= sfTpNormalScale; sfTpNz.xy *= sfTpNormalScale;
  // Cavity: where the sampled relief leans hard the surface is a crack or a lip, and it gets dark (read as form).
  float sfTpSlope = dot(vec3(length(sfTpNx.xy), length(sfTpNy.xy), length(sfTpNz.xy)), sfTpWeights);
  sfTpCavity = clamp(1.0 - sfTpAo * sfTpSlope * 0.9, 0.34, 1.0);
  // Coherent 3D fissure veins for hot slag / cooked rock (no negative-mip noise confetti).
  // Cracks wind smoothly through object space and settle only inside deep dark cavities.
  if (sfTpEmber > 0.0) {
    vec3 sfTpCrackP = vTpPos * (sfTpTile * 2.25);
    float sfTpW1 = abs(sin(sfTpCrackP.x * 1.65 + sin(sfTpCrackP.z * 2.15 + sfTpCrackP.y * 1.15) * 1.35));
    float sfTpW2 = abs(sin(sfTpCrackP.y * 1.85 + sin(sfTpCrackP.x * 2.05 - sfTpCrackP.z * 1.45) * 1.25));
    float sfTpFissure = max(1.0 - smoothstep(0.018, 0.115, sfTpW1), (1.0 - smoothstep(0.015, 0.095, sfTpW2)) * 0.82);
    sfTpEmberMask = sfTpFissure * (1.0 - smoothstep(0.52, 0.92, sfTpCavity)) * (1.0 - smoothstep(0.14, 0.58, sfTpLum));
  }
  // Worn forged-iron edges/ridges on metallic ore: sparse exposed high points & beveled ridges
  // lighten toward brushed gunmetal steel while crevices remain dark oxidized iron stone.
  float sfTpWornMetal = sfTpMetal * clamp(
    smoothstep(0.19, 0.35, sfTpLum) * smoothstep(0.42, 0.80, sfTpCavity)
    + smoothstep(0.24, 0.65, sfTpSlope) * smoothstep(0.14, 0.30, sfTpLum) * 0.45,
    0.0, 1.0
  );
  sfTpCol += vec3(0.28, 0.33, 0.40) * sfTpWornMetal;
  diffuseColor.rgb *= sfTpCol * sfTpTint * mix(0.50, 1.0, sfTpCavity) * sfTpCavity;
  sfTpNx = vec3(sfTpNx.xy + sfTpObjN.zy, abs(sfTpNx.z) * sfTpObjN.x);
  sfTpNy = vec3(sfTpNy.xy + sfTpObjN.xz, abs(sfTpNy.z) * sfTpObjN.y);
  sfTpNz = vec3(sfTpNz.xy + sfTpObjN.xy, abs(sfTpNz.z) * sfTpObjN.z);
  sfTpNormalOut = normalize(sfTpNx.zyx * sfTpWeights.x + sfTpNy.xzy * sfTpWeights.y + sfTpNz.xyz * sfTpWeights.z);
} else {
  // Maps not decoded yet: a solid lit stone in the family's own colour, opaque, same lights as the real surface.
  diffuseColor.rgb *= max(sfTpFlatColor, vec3(sfTpFloor));
}
diffuseColor.a = 1.0;
`;
const FRAGMENT_ROUGH = `
if (sfTpOn > 0.5) {
  roughnessFactor = clamp(sfTpRough - 0.34 * (sfTpLum - 0.22), 0.24, 0.98);
  // Sparse worn iron ridges catch directional glints without ever reading as mirror chrome.
  float sfTpMetalEdge = sfTpMetal * smoothstep(0.19, 0.35, sfTpLum) * smoothstep(0.42, 0.80, sfTpCavity);
  roughnessFactor = mix(roughnessFactor, 0.34, sfTpMetalEdge);
}
`;
const FRAGMENT_METAL = `
if (sfTpOn > 0.5) {
  float sfTpMetalEdge = sfTpMetal * smoothstep(0.19, 0.35, sfTpLum) * smoothstep(0.42, 0.80, sfTpCavity);
  metalnessFactor = clamp(max(metalnessFactor * 0.25, sfTpMetalEdge), 0.0, 0.72);
}
`;
const FRAGMENT_EMISSIVE = `
{
  // Tight grazing edge (pow 3.4) keeps silhouettes legible against black space while keeping the body
  // solid and crisp over lit industrial floors. Same edge whether or not the maps have arrived.
  float sfTpGrazing = clamp(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);
  totalEmissiveRadiance += sfTpRim * pow(sfTpGrazing, 3.4) * (0.45 + 0.55 * sfTpCavity);
}
if (sfTpOn > 0.5 && sfTpEmber > 0.0) {
  totalEmissiveRadiance += sfTpEmberColor * (sfTpEmber * sfTpEmberMask);
}
`;
const FRAGMENT_NORMAL = `
if (sfTpOn > 0.5) {
  normal = normalize(vTpNormalToView * sfTpNormalOut);
  #ifdef DOUBLE_SIDED
    normal *= faceDirection;
  #endif
}
`;

// Clones reuse the base geology hook. Only their uniform values change.
function installVariant(material, flag) {
  const data = material?.userData;
  if (!data?.spacefaceTriplanarRock) {
    const family = rockTriplanarFamilyForAsset(data?.forgeShip || data?.spacefaceAssetId || data?.spacefacePartUrl);
    if (!family || !installTriplanarRock(material, family)) return false;
  }
  material.userData[flag] = true;
  material.needsUpdate = true;
  return true;
}

export function installSwarmPebbleHotSlag(material) {
  return installVariant(material, 'spacefaceSwarmPebbleHotSlag');
}

function applyHotSlag(shader) {
  // A pebble is smaller than one stone tile, so at the field scale the crack pattern drew one straight stripe round it.
  shader.uniforms.sfTpTile = { value: 1 / 10 };
  shader.uniforms.sfTpEmber = { value: 2.2 };
  shader.uniforms.sfTpEmberColor = { value: new THREE.Vector3(1.0, 0.30, 0.06) }; // the hearth's own orange
  shader.uniforms.sfTpTint = { value: new THREE.Vector3(0.44, 0.37, 0.33) };
  shader.uniforms.sfTpRough = { value: 0.98 };
  shader.uniforms.sfTpFloor = { value: 0.065 };
  shader.uniforms.sfTpRim = { value: new THREE.Vector3(0.62, 0.27, 0.11) };
}

export function installRescueRockSurface(material) {
  if (!installVariant(material, 'spacefaceRescueRock')) return false;
  requestRockTriplanarFamily('rescue');
  return true;
}

function rockUniforms(spec, slot, flatColor, rel, frost) {
  return {
    sfTpAlbedo: slot.albedo, sfTpNormal: slot.normal, sfTpOn: slot.on,
    sfTpFlatColor: { value: flatColor },
    sfTpTile: { value: 1 / spec.tile }, sfTpNormalScale: { value: spec.normal },
    sfTpMetal: { value: spec.metal }, sfTpTint: { value: new THREE.Vector3(...spec.tint).multiplyScalar(rel) },
    sfTpSat: { value: spec.sat }, sfTpContrast: { value: spec.contrast }, sfTpRough: { value: spec.rough },
    sfTpAo: { value: spec.ao }, sfTpEmber: { value: spec.ember }, sfTpFrost: { value: frost },
    sfTpFloor: { value: spec.floor || 0 }, sfTpRim: { value: new THREE.Vector3(...(spec.rim || [0, 0, 0])) },
    sfTpEmberColor: { value: new THREE.Vector3(1.0, 0.32, 0.06) },
  };
}

/**
 * Install the triplanar surface on a UV-less rock material. Chain order matters: call this BEFORE
 * installIllustratedSurface so the Look's governor wraps it. Returns false when the family is unknown.
 */
export function installTriplanarRock(material, family, options = {}) {
  const spec = ROCK_TRIPLANAR_FAMILIES[family];
  if (!spec || !material || (!material.isMeshStandardMaterial && !material.isMeshPhysicalMaterial)) return false;
  if (material.userData?.spacefaceTriplanarRock) return true;
  const base = spec.alias || family;
  const slot = slotFor(base);
  const previousHook = material.onBeforeCompile;
  const finish = previousHook?.sfIllustration;
  const substrate = finish ? finish.base : previousHook;
  const previousKey = material.customProgramCacheKey?.() || '';
  const { stone } = resolveSurfaceDescriptor(material, { family, frost: spec.frost, flatColor: options.flatColor });
  const uniforms = rockUniforms(spec, slot, new THREE.Color().fromArray(stone.flat), stone.rel, stone.frost);
  // The decoded set owns the color multiplier. Keep the original pigment for the maps-off branch.
  material.color.setRGB(1, 1, 1);
  // A rock is never a ghost: opaque and depth-writing from the first frame.
  material.transparent = false;
  material.depthWrite = true;
  function triplanarRockShader(shader, renderer) {
    substrate?.call(this, shader, renderer);
    // Read the clone's variant here so illustrated shading wraps last. The
    // rescue rock has its own pale fallback and sampler cells until its maps land.
    const data = this?.userData;
    if (data?.spacefaceRescueRock && !data.spacefaceSwarmPebbleHotSlag) {
      const rescue = ROCK_TRIPLANAR_FAMILIES.rescue;
      const flat = new THREE.Color(rescue.flat).multiplyScalar(stone.flatRel);
      const mineral = rockUniforms(rescue, slotFor('rescue'), flat, stone.flatRel, rescue.frost);
      if (data.spacefaceAuthoredMaterialName === 'Material_Stone_deep') {
        mineral.sfTpTint.value.multiplyScalar(0.115);
        mineral.sfTpMetal.value = 0.58;
        mineral.sfTpRim.value.multiplyScalar(0.3);
      } else if (data.spacefaceAuthoredMaterialName === 'Material_Stone_strata') {
        mineral.sfTpTint.value.multiply(new THREE.Vector3(1.23, 1.44, 1.70));
        mineral.sfTpRough.value = 0.58;
      }
      Object.assign(shader.uniforms, mineral);
    } else {
      Object.assign(shader.uniforms, uniforms);
      if (data?.spacefaceSwarmPebbleHotSlag) applyHotSlag(shader);
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>${VERTEX_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>${VERTEX_BODY}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${FRAGMENT_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>${FRAGMENT_COLOR}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>${FRAGMENT_ROUGH}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>${FRAGMENT_METAL}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>${FRAGMENT_EMISSIVE}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>${FRAGMENT_NORMAL}`);
    finish?.illuminate.call(this, shader);
  }
  Object.assign(triplanarRockShader, previousHook);
  registerGeometryPreservingShaderHook(triplanarRockShader, previousHook);
  material.onBeforeCompile = triplanarRockShader;
  preserveIllustratedPass(material, previousHook);
  material.customProgramCacheKey = () => `${previousKey}|${ROCK_TRIPLANAR_TOKEN}`;
  material.userData = { ...(material.userData || {}), spacefaceTriplanarRock: family, sfRockFactors: stone };
  material.needsUpdate = true;
  return true;
}
