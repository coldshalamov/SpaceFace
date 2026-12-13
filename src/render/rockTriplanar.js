import * as THREE from 'three';
import { ANISOTROPY_MAX } from './canvasTextureStore.js';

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

const ROOT = '/assets/ships/release/surfaces/rock-triplanar/';
const RESCUE_ROOT = '/assets/ships/release/surfaces/common-rock/';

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
  metal: Object.freeze({ files: { baseColor: `${ROOT}metal_basecolor.jpg`, normal: `${ROOT}metal_normal.png` }, tile: 26, normal: 1.55, tint: [1.36, 1.50, 1.70], sat: 0.20, contrast: 1.65, rough: 0.84, ao: 1.30, ember: 0, metal: 0.65, frost: 0, floor: 0.10, rim: [0.35, 0.2, 0.08], flat: 0x5b5650 }),
  crystal: Object.freeze({ files: { baseColor: `${ROOT}crystal_basecolor.jpg`, normal: `${ROOT}crystal_normal.png` }, tile: 26, normal: 1.35, tint: [0.88, 0.84, 0.98], sat: 0.30, contrast: 1.62, rough: 0.84, ao: 1.25, ember: 0, metal: 0, frost: 0, floor: 0.045, rim: [0.060, 0.052, 0.120], flat: 0x4a4458 }),
  exotic: Object.freeze({ files: null, alias: 'crystal', tile: 24, normal: 1.42, tint: [0.72, 0.68, 0.78], sat: 0.20, contrast: 1.68, rough: 0.84, ao: 1.30, ember: 0, metal: 0.20, frost: 0, floor: 0.042, rim: [0.075, 0.045, 0.125], flat: 0x4e3a4a }),
  // Solid ice rock, never glass: the tint stays near unity (the pale albedo already carries the
  // value, so a >1.4 multiplier blew it to blue-white), roughness sits with the other stone
  // families so the environment does not wash it into a hologram, and frost is a whisper on the
  // pale facets only — the tight rim (pow 3.4 below) is what separates it from space.
  ice: Object.freeze({ files: { baseColor: `${ROOT}ice_basecolor.jpg`, normal: `${ROOT}ice_normal.png` }, tile: 30, normal: 1.25, tint: [0.88, 0.98, 1.10], sat: 0.50, contrast: 1.55, rough: 0.82, ao: 1.20, ember: 0, metal: 0, frost: 0.10, floor: 0.065, rim: [0.055, 0.09, 0.14], flat: 0x7496a8 }),
  cooked: Object.freeze({ files: null, alias: 'silicate', tile: 30, normal: 1.42, tint: [1.22, 0.88, 0.66], sat: 0.42, contrast: 1.50, rough: 0.88, ao: 1.22, ember: 1.15, metal: 0, frost: 0, floor: 0.050, rim: [0.080, 0.100, 0.172], flat: 0x5a473a }),
  // The exposed mineral holds the green volatile cue under Helios's amber light.
  gas: Object.freeze({ files: null, alias: 'silicate', tile: 26, normal: 1.50, tint: [0.52, 1.38, 0.90], sat: 0.26, contrast: 1.55, rough: 0.94, ao: 1.35, ember: 0, metal: 0, frost: 0, floor: 0.045, rim: [0.052, 0.088, 0.110], flat: 0x44544b }),
  junk: Object.freeze({ files: null, alias: 'silicate', tile: 28, normal: 1.45, tint: [0.96, 0.82, 0.72], sat: 0.28, contrast: 1.55, rough: 0.86, ao: 1.25, ember: 0, metal: 0.28, frost: 0, floor: 0.055, rim: [0.078, 0.098, 0.170], flat: 0x5a4b40 }),
  // The opening's rescue rock: pale fractured silicate (master art/masters/helios rescue set), so the
  // one rock a new pilot is told to swing reads apart from every ordinary rock around it. The set is
  // already pale (mean linear luminance ~0.38 against silicate's ~0.15). The rock only ever stands under
  // Helios's amber key (warm key, warm light tint, warm Look rim), where a neutral cream reads sand-gold,
  // so its tint counters the key (blue lifted, little of the map's own colour kept) and its own rim stays
  // neutral: lit faces read pale cream, shadow faces cool grey. `flat` is the same counter-tinted stone for
  // the maps-off branch. Bound only by installRescueRockSurface, never by an asset id.
  // onDemand: the set loads only where that rock exists (the Adventure opening), never in the boot preload,
  // so a Swarm run never holds it. ktx2: each map ships a transcodable sibling (`<url>.ktx2`, baked mips),
  // tried first; the WebP beside it is the fallback.
  rescue: Object.freeze({ files: { baseColor: `${RESCUE_ROOT}rescue_basecolor-x3.webp`, normal: `${RESCUE_ROOT}rescue_normal-x3.webp` }, onDemand: true, ktx2: true, tile: 24, normal: 1.45, tint: [1.00, 1.28, 1.80], sat: 0.15, contrast: 1.30, rough: 0.86, ao: 1.15, ember: 0, metal: 0, frost: 0, floor: 0.12, rim: [0.22, 0.22, 0.21], flat: 0x98aac6 }),
});

// On-demand families a live rock has asked for (requestRockTriplanarFamily). Once asked, a family is
// owed like a boot family: a missing one is picked up by the renderer's retry.
const wantedFamilies = new Set();

function missingFamilies() {
  return Object.entries(ROCK_TRIPLANAR_FAMILIES).filter(([name, family]) => family.files
    && (!family.onDemand || wantedFamilies.has(name)) && !slots.get(name)?.ready);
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
const slots = new Map(); // base family -> { albedo: {value}, normal: {value}, on: {value}, ready }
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
      on: { value: 0 }, ready: false,
    };
    slots.set(base, slot);
  }
  return slot;
}

let ready = false;
// The renderer's boot preload names the renderer and loaders every later load uses, so an on-demand
// family loads on the live renderer without the asking material knowing it.
let host = null;
// One load per family at a time: a request while that family (or the boot set) is in flight joins it.
const loading = new Map();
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
  const inFlight = loading.get(name);
  if (inFlight) return inFlight;
  slotFor(name);
  const job = loadFamilySet(spec, renderer, options).then(([albedo, normal]) => {
    const slot = slotFor(name);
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
  }).finally(() => { loading.delete(name); });
  loading.set(name, job);
  return job;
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
  wantedFamilies.add(name);
  if (slotFor(name).ready) return Promise.resolve(true);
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

export const ROCK_TRIPLANAR_TOKEN = 'spaceface-rock-triplanar-v1';

const VERTEX_PARS = `
varying vec3 vTpPos;
varying vec3 vTpNrm;
`;
const VERTEX_BODY = `
vTpPos = position;
#ifdef USE_INSTANCING
  // ROCK-03: pooled asteroids draw through InstancedMesh — the per-rock scale lives in the
  // instance matrix, not the shared model matrix, or every pooled rock would sample the same
  // unit-sphere texel patch.
  vTpPos *= length(instanceMatrix[0].xyz);
#else
  vTpPos *= length(vec3(modelMatrix[0].x, modelMatrix[0].y, modelMatrix[0].z));
#endif
vTpNrm = normal;
`;
const FRAGMENT_PARS = `
varying vec3 vTpPos;
varying vec3 vTpNrm;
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
uniform mat3 normalMatrix;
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
  vec3 sfTpA = pow(abs(sfTpObjN), vec3(6.0));
  sfTpWeights = sfTpA / (sfTpA.x + sfTpA.y + sfTpA.z + 1e-5);
  vec2 sfTpUvX = vTpPos.zy * sfTpTile;
  vec2 sfTpUvY = vTpPos.xz * sfTpTile;
  vec2 sfTpUvZ = vTpPos.xy * sfTpTile;
  vec3 sfTpAlb = vec3(0.0);
  vec3 sfTpNx = vec3(0.0, 0.0, 1.0), sfTpNy = vec3(0.0, 0.0, 1.0), sfTpNz = vec3(0.0, 0.0, 1.0);
  if (sfTpWeights.x > 0.02) {
    sfTpAlb += texture2D(sfTpAlbedo, sfTpUvX).rgb * sfTpWeights.x;
    sfTpNx = texture2D(sfTpNormal, sfTpUvX).xyz * 2.0 - 1.0;
  }
  if (sfTpWeights.y > 0.02) {
    sfTpAlb += texture2D(sfTpAlbedo, sfTpUvY).rgb * sfTpWeights.y;
    sfTpNy = texture2D(sfTpNormal, sfTpUvY).xyz * 2.0 - 1.0;
  }
  if (sfTpWeights.z > 0.02) {
    sfTpAlb += texture2D(sfTpAlbedo, sfTpUvZ).rgb * sfTpWeights.z;
    sfTpNz = texture2D(sfTpNormal, sfTpUvZ).xyz * 2.0 - 1.0;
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
    float sfTpFissure = max(smoothstep(0.115, 0.018, sfTpW1), smoothstep(0.095, 0.015, sfTpW2) * 0.82);
    sfTpEmberMask = sfTpFissure * smoothstep(0.92, 0.52, sfTpCavity) * smoothstep(0.58, 0.14, sfTpLum);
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
  normal = normalize(normalMatrix * sfTpNormalOut);
}
`;

/**
 * Swarm pebble ammunition variant: the same instanced rock surface, but with the crack mask
 * lifted into the Foundry sodium family and the stone brightened enough to separate from the deck.
 * The shared material cache decides reuse; this only rewrites the material's compile-time uniform feed.
 */
export function installSwarmPebbleHotSlag(material) {
  const assetId = material?.userData?.forgeShip || material?.userData?.spacefaceAssetId || material?.userData?.spacefacePartUrl || '';
  const family = material?.userData?.spacefaceTriplanarRock || rockTriplanarFamilyForAsset(assetId);
  if (!family) return false;
  if (!material.userData?.spacefaceTriplanarRock && !installTriplanarRock(material, family)) return false;
  const previousHook = material.onBeforeCompile;
  function swarmPebbleHotSlagShader(shader, renderer) {
    previousHook?.call(this, shader, renderer);
    shader.uniforms.sfTpEmber = { value: 0.6 };
    shader.uniforms.sfTpEmberColor = { value: new THREE.Vector3(1.0, 0.69, 0.38) }; // Foundry sodium #ffb061
    shader.uniforms.sfTpTint = { value: new THREE.Vector3(2.0, 1.05, 0.45) };
    shader.uniforms.sfTpFloor = { value: 0.14 };
    shader.uniforms.sfTpRim = { value: new THREE.Vector3(0.45, 0.16, 0.035) };
  }
  Object.assign(swarmPebbleHotSlagShader, previousHook);
  material.onBeforeCompile = swarmPebbleHotSlagShader;
  // Same shader, different uniform values: keep the base triplanar program key so the variant
  // reuses the already-warmed instanced program instead of linking a duplicate inside the fight.
  material.userData = { ...(material.userData || {}), spacefaceSwarmPebbleHotSlag: true };
  material.needsUpdate = true;
  return true;
}

/**
 * The rescue rock: the same instanced triplanar program as every rock (uniform-only variant, so the
 * warmed program is reused), fed from the rescue family's own maps, colour response and pale flat
 * colour. Installing it asks for the rescue set, which no boot preloads. Until the rescue maps decode
 * its own on/off cell keeps it on that pale stone, never on the dark field-rock look.
 */
export function installRescueRockSurface(material) {
  const assetId = material?.userData?.forgeShip || material?.userData?.spacefaceAssetId || material?.userData?.spacefacePartUrl || '';
  const family = material?.userData?.spacefaceTriplanarRock || rockTriplanarFamilyForAsset(assetId);
  if (!family) return false;
  if (!material.userData?.spacefaceTriplanarRock && !installTriplanarRock(material, family)) return false;
  const spec = ROCK_TRIPLANAR_FAMILIES.rescue;
  const slot = slotFor('rescue');
  // The rock exists, so its set is owed now (the Adventure opening only; Swarm never builds one).
  requestRockTriplanarFamily('rescue');
  const previousHook = material.onBeforeCompile;
  function rescueRockShader(shader, renderer) {
    previousHook?.call(this, shader, renderer);
    // Keep the authored faces' value ratio (Stone over Stone_strata), as installTriplanarRock does.
    const authored = shader.uniforms.sfTpFlatColor?.value;
    const lum = authored ? Math.max(0.0001, authored.r * 0.2126 + authored.g * 0.7152 + authored.b * 0.0722) : 0.1;
    const rel = Math.max(0.72, Math.min(1.15, Math.sqrt(lum / 0.1)));
    shader.uniforms.sfTpAlbedo = slot.albedo;
    shader.uniforms.sfTpNormal = slot.normal;
    shader.uniforms.sfTpOn = slot.on;
    shader.uniforms.sfTpFlatColor = { value: new THREE.Color(spec.flat).multiplyScalar(rel) };
    shader.uniforms.sfTpTile = { value: 1 / spec.tile };
    shader.uniforms.sfTpNormalScale = { value: spec.normal };
    shader.uniforms.sfTpTint = { value: new THREE.Vector3(...spec.tint).multiplyScalar(rel) };
    shader.uniforms.sfTpSat = { value: spec.sat };
    shader.uniforms.sfTpContrast = { value: spec.contrast };
    shader.uniforms.sfTpRough = { value: spec.rough };
    shader.uniforms.sfTpAo = { value: spec.ao };
    shader.uniforms.sfTpMetal = { value: spec.metal };
    shader.uniforms.sfTpEmber = { value: spec.ember };
    shader.uniforms.sfTpFrost = { value: spec.frost };
    shader.uniforms.sfTpFloor = { value: spec.floor };
    shader.uniforms.sfTpRim = { value: new THREE.Vector3(...spec.rim) };
  }
  Object.assign(rescueRockShader, previousHook);
  material.onBeforeCompile = rescueRockShader;
  material.userData = { ...(material.userData || {}), spacefaceRescueRock: true };
  material.needsUpdate = true;
  return true;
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
  const previousKey = material.customProgramCacheKey?.() || '';
  // The authored flat colour carries the substance value (Stone / Stone_deep / Stone_strata); keep its ratio to the
  // family's reference so deep and strata faces stay darker than the plain face, but never below a readable floor.
  const lum = Math.max(0.0001, material.color.r * 0.2126 + material.color.g * 0.7152 + material.color.b * 0.0722);
  const rel = Math.max(0.72, Math.min(1.15, Math.sqrt(lum / 0.1)));
  const tint = new THREE.Vector3(spec.tint[0] * rel, spec.tint[1] * rel, spec.tint[2] * rel);
  // The maps-off branch must read as the substance even when the caller's authored colour is a
  // neutral white (procedural fallbacks carry no tint). Authored stone faces keep their own colour.
  const flatColor = options.flatColor == null
    ? material.color.clone()
    : new THREE.Color(options.flatColor);
  const uniforms = {
    sfTpAlbedo: slot.albedo, sfTpNormal: slot.normal, sfTpOn: slot.on,
    sfTpFlatColor: { value: flatColor },
    sfTpTile: { value: 1 / spec.tile }, sfTpNormalScale: { value: spec.normal },
    sfTpMetal: { value: spec.metal }, sfTpTint: { value: tint },
    sfTpSat: { value: spec.sat }, sfTpContrast: { value: spec.contrast }, sfTpRough: { value: spec.rough },
    sfTpAo: { value: spec.ao }, sfTpEmber: { value: spec.ember }, sfTpFrost: { value: spec.frost },
    sfTpFloor: { value: spec.floor || 0 }, sfTpRim: { value: new THREE.Vector3(...(spec.rim || [0, 0, 0])) },
    sfTpEmberColor: { value: new THREE.Vector3(1.0, 0.32, 0.06) },
  };
  // The decoded set owns the color multiplier. Keep the original pigment for the maps-off branch.
  material.color.setRGB(1, 1, 1);
  // A rock is never a ghost: opaque and depth-writing from the first frame.
  material.transparent = false;
  material.depthWrite = true;
  function triplanarRockShader(shader, renderer) {
    previousHook?.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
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
  }
  Object.assign(triplanarRockShader, previousHook);
  material.onBeforeCompile = triplanarRockShader;
  material.customProgramCacheKey = () => `${previousKey}|${ROCK_TRIPLANAR_TOKEN}`;
  material.userData = { ...(material.userData || {}), spacefaceTriplanarRock: family };
  material.needsUpdate = true;
  return true;
}
