// SpaceFace SPEC3-F8b — "Painted Deep-Field" background.
//
// One THREE.Group locked to the camera's X/Z, floating at a fixed depth below the play plane.
// Runtime layers reserve the far depth boundary, test against gameplay geometry and never write
// depth. Their physical planes still own perspective/parallax, but cannot intersect a station's
// underside. Negative group order keeps them behind transparent canopies, shields, and VFX.
// Offscreen bake passes stay depthless.
//   L0  clean near-black void                                           (baked tile, opaque)
//   L1  rare sector-owned nebula structure                              (baked tile, alpha blend)
//   L2  anomaly-only glow wisps                                         (baked tile, additive)
//   L3  live star points, continuous per-star parallax + twinkle       (one THREE.Points)
//   L4  hero stars (compact optical halos), per-instance parallax       (one InstancedMesh)
//   L5  painted planet atlas and ringed landmark                     (sprites)
//   L5b wormhole — the one live-animated shader, small quad only
//   L6  comet streak (rare, subtle)
//
// Key invariants:
//  * All baked noise is EXACTLY periodic (integer lattice periods, x2 lacunarity) → seamless tiles.
//  * Parallax = closed-form UV offset from absolute camera position, computed in JS doubles and
//    wrapped mod 1 before upload → no float drift at far coordinates, no accumulation state.
//  * Hero objects (planets/wormholes) are hashed on a grid in PARALLAX-SCALED background space
//    (bg = world * par), so placement is stable and heroes keep appearing forever as you fly.
//  * Painted stills share two images; cached bakes only recover failed authored-image loads.
//  * Repeat periods per layer are staggered (~golden ratio) so the combined pattern never aligns;
//    each layer's visual repeat distance is >= ~25 screens of flight.
import { SKY_BASE_GLSL } from './deepFieldDesign.js';
import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { SECTOR_PALETTE_CLASSES } from '../data/sectors.js';
import { ENCLOSED_SKY_ARENA_IDS } from '../data/combatLabSetups.js';
import { withSectorLandmark } from './sectorLandmarkBackground.js';
import {
  HARBOUR_UNDERLAY_RELEASE_ROOT, disposeHarbourUnderlay, syncHarbourUnderlay, updateHarbourUnderlay,
} from './harbourUnderlay.js';
import { loadAuthoredPart } from './assetLoader.js';
import {
  resolveBackgroundComposition,
  resolveBackgroundStructure,
  resolveBackgroundPaintedSky,
  resolveBackgroundSky,
  resolveSectorVisualProfile,
  estimatePhenomenonCoverage,
} from '../data/sectorVisualProfiles.js';
import { DEEP_SKY_PLATES, DeepSkyPlateResidency, deepSkyPeakResidentBytes } from './deepSkyPlates.js';
import { shouldStartHeavyAdmissionEventually } from './admissionSliceBudget.js';
import { forcedFrameSpend, FORCED_FRAME_BUDGET_MS, noteForcedFrameSpend } from './decodeTasks.js';
import {
  resolveDeepFieldStructureRecipe,
  sampleAuthoredWidth,
} from './deepFieldStructureRecipes.js';
import {
  bakeDeepFieldStructure,
  structureArtAspect,
} from './deepFieldStructureArt.js';
import {
  BOOST_CAMERA_ZOOM_TARGET,
  CAMERA_ZOOM_MAX,
  CONTEXT_ZOOM_MAX,
  SPEED_ZOOM_MAX,
} from './camera.js';
import {
  isPlausibleCameraStep,
  readVelocityLanguage,
  smearStretch,
  streamPhaseStep,
} from './velocityLanguage.js';
import {
  easeSectorTransition,
  SECTOR_VISUAL_TRANSITION_SECONDS,
} from './sectorVisualTransition.js';
import { observePipelineAdmission } from './pipelineReadiness.js';
import { stampOpeningSubmissionPackage } from './openingSubmissionPlan.js';
import { bootShellPacingActive, startupPictureRetired } from '../core/bootShellPacing.js';
import { PaintedPlanets } from './paintedPlanets.js';
import { readWorldRasterSize } from './worldRaster.js';
import { applyBackdropSuppression, backdropSuppressed } from './backdropSuppression.js';
import { noteShadowCensusLightMutation } from './residencyManager.js';

const PAINTED_PLANET_DISC_GLSL = /* glsl */`
  uniform float uPBandPhase;
  varying vec2 vSfPlanetUv;
  uniform vec2 uPLightDir;
  uniform vec2 uPDiscCenter;
  uniform float uPDiscR;
  uniform vec2 uPRingCenter;
  uniform vec2 uPRingAxis;
  uniform vec3 uPRingShape; // projected opening, inner radius, outer radius

  float paintedRingCoverage(float radius) {
    return smoothstep(uPRingShape.y - 0.04, uPRingShape.y + 0.04, radius)
         * (1.0 - smoothstep(uPRingShape.z - 0.05, uPRingShape.z + 0.05, radius));
  }

  vec3 shadePaintedPlanetDisc(vec3 color, vec2 uv) {
    // Procedural fallback textures already carry their lighting.
    if (uPDiscR <= 0.0) return color;
    vec2 disc = (uv - uPDiscCenter) / uPDiscR;
    float radius = length(disc);
    float body = 1.0 - smoothstep(0.985, 1.02, radius);
    vec3 surface = vec3(disc, sqrt(max(0.0, 1.0 - dot(disc, disc))));
    vec3 sun = normalize(vec3(uPLightDir * 0.62, 0.50));
    float facing = dot(surface, sun);
    float daylight = smoothstep(-0.03, 0.36, facing);
    float ringShadow = 0.0;
    float planetShadow = 0.0;

    if (uPRingShape.x > 0.0) {
      vec2 crossAxis = vec2(-uPRingAxis.y, uPRingAxis.x);
      mat2 toRing = mat2(uPRingAxis.x, crossAxis.x, uPRingAxis.y, crossAxis.y);
      vec2 ringUV = toRing * ((uv - uPRingCenter) / uPDiscR);
      float opening = uPRingShape.x;
      float inclination = sqrt(1.0 - opening * opening);
      // The lower half of the painted ellipse passes in front of the disc.
      vec3 ringPoint = vec3(ringUV, -ringUV.y * inclination / opening);
      vec3 ringCenter = vec3(toRing * ((uPRingCenter - uPDiscCenter) / uPDiscR), 0.0);
      vec3 ringSun = vec3(toRing * sun.xy, sun.z);
      float ring = paintedRingCoverage(length(ringPoint));
      float front = 1.0 - step(0.0, ringUV.y);

      // A ray from the ring toward the sun enters the sphere on the far side of the light.
      vec3 fromPlanet = ringPoint + ringCenter;
      float alongSun = dot(fromPlanet, ringSun);
      float miss = length(fromPlanet - alongSun * ringSun);
      planetShadow = ring * mix(1.0 - body, 1.0, front)
        * (1.0 - step(0.0, alongSun)) * (1.0 - smoothstep(0.91, 1.06, miss));

      // A ray leaving the disc toward the same sun can meet the painted ring's annulus.
      vec3 ringNormal = vec3(0.0, inclination, opening);
      float lightAcrossRing = dot(ringNormal, ringSun);
      if (abs(lightAcrossRing) > 0.01) {
        vec3 fromRing = vec3(toRing * surface.xy, surface.z) - ringCenter;
        float hit = -dot(ringNormal, fromRing) / lightAcrossRing;
        ringShadow = paintedRingCoverage(length(fromRing + hit * ringSun))
          * smoothstep(0.0, 0.08, hit) * smoothstep(0.01, 0.05, abs(lightAcrossRing));
      }
      body *= 1.0 - ring * front;
    }

    // Advect storm cells in longitude on the sphere. The mask above keeps
    // the foreground ring, silhouette and solar terminator stationary.
    if (uPBandPhase >= 0.0 && body > 0.0) {
      float lat = dot(disc, vec2(-uPRingAxis.y, uPRingAxis.x));
      float lon = atan(dot(disc, uPRingAxis), max(0.001, surface.z));
      float flow = lon - uPBandPhase + 0.14 * sin(uPBandPhase + 12.0 * lat);
      float eddy = sin(6.0 * flow + 4.0 * lat) + 0.45 * sin(13.0 * flow - 18.0 * lat);
      float belts = sin(lat * 31.0 + eddy * 0.85) + 0.35 * sin(lat * 77.0 + eddy);
      color *= 1.0 + 0.26 * belts * smoothstep(0.0, 0.45, surface.z);
    }
    float lit = daylight * (1.0 - 0.72 * ringShadow);
    vec3 atmosphere = vec3(0.42, 0.71, 1.0) * 0.52 * pow(1.0 - surface.z, 4.0)
      * smoothstep(0.02, 0.60, facing) * (1.0 - 0.72 * ringShadow);
    vec3 bodyColor = color * mix(vec3(0.16, 0.19, 0.27), vec3(1.0), lit) + atmosphere;
    return mix(color, bodyColor, body) * (1.0 - 0.72 * planetShadow);
  }
`;

// The sky uses authored colour images rather than lit hull materials. Shape their value response
// in the existing sprite pass so the painted sky and illustrated solids share cool shadows and
// broad light planes. Keep chroma, fine cloud/rock detail, transparency and every source image.
// Owner 2026-10-27: the ringed giant read bright and same-plane with gameplay, so the style now
// recedes it — value pulled toward the sky plate, chroma eased toward luminance, and the old
// mid-tone lift (which brightened whole hemispheres) kept only as a whisper.
const PLANET_STYLE_GLSL = /* glsl */`
  float sfSkyValue = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  float sfSkyBands = 0.035
    + 0.15 * smoothstep(0.09, 0.14, sfSkyValue)
    + 0.26 * smoothstep(0.27, 0.35, sfSkyValue)
    + 0.38 * smoothstep(0.55, 0.66, sfSkyValue);
  // No positive floor on black pixels: atmosphere gutters and the night side remain dark.
  float sfSkyShaped = mix(sfSkyValue, sfSkyBands, 0.10 * smoothstep(0.015, 0.06, sfSkyValue));
  // Cooler, dimmer bookends than the old 0.86..1.035 tints: the body keeps its cool shadow bias
  // but never reaches full white, so its disk reads as far backdrop rather than a co-star.
  vec3 sfSkyTint = mix(vec3(0.74, 0.84, 1.04), vec3(0.90, 0.88, 0.86), smoothstep(0.08, 0.48, sfSkyValue));
  vec3 sfSkyLit = diffuseColor.rgb * (sfSkyShaped / max(sfSkyValue, 0.0001)) * sfSkyTint;
  // Chroma ease toward the pixel's own luminance — saturation a far body cannot carry — then a
  // final value pull that lands the brightest limb well under gameplay emissives.
  float sfSkyOut = dot(sfSkyLit, vec3(0.2126, 0.7152, 0.0722));
  outgoingLight = shadePaintedPlanetDisc(mix(sfSkyLit, vec3(sfSkyOut), 0.20) * 0.82, vSfPlanetUv);
`;

function stylePlanetMaterial(material) {
  material.onBeforeCompile = (shader) => {
    const needle = 'outgoingLight = diffuseColor.rgb;';
    if (!shader.fragmentShader.includes(needle) || !shader.fragmentShader.includes('#include <common>')
        || !shader.vertexShader.includes('#include <common>') || !shader.vertexShader.includes('#include <uv_vertex>')) {
      throw new Error('[background] planet style shader contract changed');
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSfPlanetUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvSfPlanetUv = uv;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${PAINTED_PLANET_DISC_GLSL}`);
    shader.fragmentShader = shader.fragmentShader.replace(needle, PLANET_STYLE_GLSL);
    // Use the material's uniform holders so _spawnPlanet can retarget the light without a recompile.
    Object.assign(shader.uniforms, material.userData.sfPlanetStyle);
  };
  material.customProgramCacheKey = () => 'spaceface-illustrated-planet-v5';
}

// Retired: the old per-frame plate shader that shaded a 12-vertex outline by normalizing against
// the shape's bounding box. It is gone because a thin silhouette normalized that way washes out to
// a single flat value (measured: mast top and mid-body sampled identical RGB) and because a
// 12-vertex outline cannot depict a recognizable object at all. Structures are now authored art
// baked once into an offscreen canvas — see `deepFieldStructureArt.js` and `_getStructureTexture`.
const STRUCTURE_BAKE_HEIGHT = { low: 256, mid: 384, high: 512 };
const PREPARE_JUMP_SKY = Object.freeze({ prepareOnly: true });

// ----------------------------------------------------------------------------
// Seeded PRNG: the canonical mulberry32 (core/rng.js, imported above). The string
// hash below stays local — it hashes text, unlike core hash32 which hashes args.
// ----------------------------------------------------------------------------
function hash32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = (Math.imul(h, 0x01000193)) >>> 0;
  }
  return h;
}

// ----------------------------------------------------------------------------
// Palettes (locked art direction)
// ----------------------------------------------------------------------------
const PALETTES = {
  EMBER: {
    void: '#010204', haze: '#0a1218', gas: '#1a3a48', emission: '#c9743d',
    core: '#ffe0b0', dust: '#010104', accent: '#7fb4c9',
  },
  ION: {
    void: '#010104', haze: '#0c0a18', gas: '#3a1850', emission: '#93307a',
    accent: '#37c9c0', core: '#f2e8ff', dust: '#010103',
  },
  VERDIGRIS: {
    void: '#010302', haze: '#081412', gas: '#134038', emission: '#c8a24a',
    core: '#fff3d0', dust: '#010302', accent: '#67c9a0',
  },
  AZURE: {
    void: '#010204', haze: '#061018', gas: '#143860', emission: '#3d9ad4',
    core: '#e8f4ff', dust: '#010103', accent: '#6ee0ff',
  },
  CRIMSON: {
    void: '#030102', haze: '#14080a', gas: '#481818', emission: '#c24a30',
    core: '#ffd9b8', dust: '#020101', accent: '#e88a5a',
  },
};
const PALETTE_NAMES = ['EMBER', 'ION', 'VERDIGRIS', 'AZURE', 'CRIMSON'];
const PALETTE_EMISSION_COLORS = new Map();

function paletteEmissionColor(name) {
  let color = PALETTE_EMISSION_COLORS.get(name);
  if (!color) {
    color = new THREE.Color(PALETTES[name].emission);
    PALETTE_EMISSION_COLORS.set(name, color);
  }
  return color;
}

// Sector palette class → sky palette. Every sector class reads as a different sky:
// safe core space is cool blue, the belt is warm ember, the fringe runs hot red,
// anomaly space goes ion purple. (Class objects are shared references, so identity
// lookup against SECTOR_PALETTE_CLASSES is reliable.)
const SECTOR_CLASS_TO_SKY = { core: 'AZURE', belt: 'EMBER', fringe: 'CRIMSON', anomaly: 'ION' };
const SECTOR_BACKGROUND_TRANSITION_SECONDS = SECTOR_VISUAL_TRANSITION_SECONDS;

function valueNoiseCorner(a, b, seed) {
  let s = ((a * 73856093) ^ (b * 19349663) ^ (seed * 83492791)) >>> 0;
  s = (s * 1664525 + 1013904223) >>> 0;
  return s / 4294967296;
}

// Star colors follow blackbody temperature, weighted toward white/blue-white.
const BLACKBODY = [
  { col: '#9db4ff', w: 0.18 },
  { col: '#c8d5ff', w: 0.24 },
  { col: '#f8f7ff', w: 0.30 },
  { col: '#fff1e0', w: 0.16 },
  { col: '#ffd9a8', w: 0.08 },
  { col: '#ffb56b', w: 0.04 },
];
function pickBlackbody(rnd, tmpColor) {
  let w = rnd();
  let chosen = BLACKBODY[BLACKBODY.length - 1].col;
  for (const bb of BLACKBODY) { if (w < bb.w) { chosen = bb.col; break; } w -= bb.w; }
  tmpColor.set(chosen);
  return tmpColor;
}

// Layer stack constants. tileH = tile world size in units of H (screen-height at the play plane).
// Repeat travel distance = tileH / par screens: L0 333, L1 75, L2 ~28.5 — and the L1:L2 tile ratio
// is ~phi so the two nebula layers never visibly re-align with each other.
const LAYER_DEFS = [
  { name: 'L0_void',   par: 0.03, tileH: 10.0, depth: -30, blend: 'opaque' },
  // Larger L1 tile so localized structure reads at game camera (not micro-repeat dust).
  { name: 'L1_nebula', par: 0.08, tileH: 18.0, depth: -18, blend: 'normal' },
  { name: 'L2_wisps',  par: 0.13, tileH: 11.0, depth: -8,  blend: 'additive' },
];
// DUST P3a — deep-space floor tone (see LAYER_COMPOSITE_FRAG). The palette haze is the hue;
// brightness lifts it from "authored nebula tint" to a quiet full-frame floor that keeps the
// dead band off pure void. Gain is the mix ceiling toward the frame's near half.
// DUST P3 (2026-11-01 gate follow-up): raised and re-weighted. The first band was strong only
// at the very bottom and fell to ~0.39 of gain at the ~35%-height line where the sector plates'
// own structure ends (belt ochre shoal: art luminance collapses to a flat fill below plate-y
// ~0.62), so the tone stepped DOWN exactly where the plate stepped down — the cut read as a
// decal edge instead of thinning haze. The new band carries ~0.73 of the gain at that line and
// eases smoothly to the frame top, so plate structure thins INTO the floor.
const DUST_DEEP_TONE_GAIN = 0.85;
// Owner 2026-11-11 ("too dark, bleak"; lead chose concept A, design/game/look/concepts/): empty space
// reads as deep indigo, not void. The floor is the palette haze pulled partway toward one shared
// indigo (keeps each sector's hue), ~2.7x brighter than the 2026-11-01 floor.
const DUST_DEEP_TONE_BRIGHTNESS = 6.0;
const DUST_DEEP_TONE_INDIGO = new THREE.Color('#141a3c');
const DUST_DEEP_TONE_INDIGO_MIX = 0.6;
function deepToneFor(palette, out) {
  return out.set((palette || PALETTES.EMBER).haze).lerp(DUST_DEEP_TONE_INDIGO, DUST_DEEP_TONE_INDIGO_MIX)
    .multiplyScalar(DUST_DEEP_TONE_BRIGHTNESS);
}
// DUST P3a — deep star floor. Group-local drop of the second (deep) star plane below the
// shipped STAR_DEPTH plane; see _createStars for why it exists.
const DEEP_STAR_DROP = 460;
// DUST P3a — the resident hero planet's day-side light color, by body type. These are the same
// atmosphere identities the procedural planet bake configures, so both draw paths agree.
const PLANET_LIGHT_COLORS = Object.freeze({
  gas: '#ffb070', ice: '#9fd4ff', rocky: '#93a8b8',
});
// Faint by design: the planet contributes atmosphere-tinted fill to its neighborhood, never a
// second sun. Scaled against the background intensity each frame; eased, never popped.
const PLANET_LIGHT_INTENSITY = 0.22;
export const SPACE_BACKGROUND_GROUP_ORDER = -100;
const STAR_DEPTH = 6;       // group-local y for star/flare/hero planes (above the tiles)
const HERO_DEPTH = 12;
// "One sky" (ZERO_TO_HERO §4 Phase 2): at most ONE hero celestial body is resident at a time —
// a planet or a wormhole, counting both. The slot is shared across kinds rather than a per-kind
// budget, so planets never stack beside each other or beside the wormhole. See _refreshHeroes
// for the admission/retirement rules that hold the single slot.
const PLANET_PAR = 0.055;   // single parallax factor for planet placement (bg-space grid)
// A Crucible round recedes the sky landmarks (ringed giant, stellar formation) so nothing behind the
// fight competes with hostiles for the eye; they stay drawn, just quieter. Owner 2026-10-27: at 0.38
// the giant still read same-plane with gameplay ("confusing what's the background"), so the round
// recede is deepened — a dim ghost of the landmark, not a co-star.
const ARENA_BACKDROP_FOCUS = 0.22;
const WORM_PAR = 0.10;
const LOOK_BIAS_Z = 0.30;   // camera never yaws; view center sits ahead (+Z) of the camera point
const backgroundDepthMaterials = new WeakSet();
const backgroundDepthObjects = new WeakSet();

function applyBackgroundMaterialDepth(material) {
  if (!material || backgroundDepthMaterials.has(material)) return;
  backgroundDepthMaterials.add(material);
  const compile = material.onBeforeCompile;
  const programKey = material.customProgramCacheKey;
  const usesDefaultProgramKey = programKey === THREE.Material.prototype.customProgramCacheKey;
  material.onBeforeCompile = function backgroundFarDepth(shader, renderer) {
    compile.call(this, shader, renderer);
    // Alter only depth after the authored shader has projected the layer. Keep XY, W, point size,
    // texture sampling and closed-form parallax intact. Preserve deliberately clipped populations
    // (stellar shaders use z>w), near/far clipping and vertices behind the camera.
    shader.vertexShader = shader.vertexShader.replace(/}\s*$/, `
      if (gl_Position.w > 0.0 && gl_Position.z >= -gl_Position.w
          && gl_Position.z <= gl_Position.w) {
        gl_Position.z = gl_Position.w;
      }
    }`);
  };
  material.customProgramCacheKey = function backgroundDepthProgramKey() {
    return `${usesDefaultProgramKey ? compile.toString() : programKey.call(this)}|background-far-depth-v1`;
  };
  material.depthTest = true;
  material.depthWrite = false;
  material.needsUpdate = true;
}

function applyBackgroundObjectDepth(object) {
  const materials = object.material;
  if (Array.isArray(materials)) {
    for (const material of materials) applyBackgroundMaterialDepth(material);
  } else applyBackgroundMaterialDepth(materials);
  if (backgroundDepthObjects.has(object)) return;
  backgroundDepthObjects.add(object);
  const add = object.add;
  // Nested groups may arrive empty and receive meshes after async decode. Pass the rule down at
  // every admission boundary, not just the root; existing children are covered by the initial walk.
  object.add = function addBackgroundObjects(...objects) {
    for (const child of objects) child.traverse(applyBackgroundObjectDepth);
    return add.apply(this, objects);
  };
}

export function applySpaceBackgroundRootContract(group, bgY) {
  if (!group) return group;
  group.name = 'SpaceBackground';
  group.renderOrder = SPACE_BACKGROUND_GROUP_ORDER;
  group.position.y = bgY;
  // No scene traversal, depth pass, allocation or material mutation in the frame loop.
  group.traverse(applyBackgroundObjectDepth);
  return group;
}

/**
 * Cast an authored safe NDC point through the matched camera onto the hero plane, then convert
 * the world hit into closed-form parallax background coordinates.
 * worldX = bx + camX * (1 - PLANET_PAR) when the rig is locked to camera XZ.
 */
export function screenNdcToParallaxAnchor(camera, ndcX, ndcY, cameraPos, metrics = {}) {
  if (!camera) return null;
  const bgY = Number.isFinite(metrics.bgY) ? metrics.bgY : -211.2;
  const heroDepth = Number.isFinite(metrics.heroDepth) ? metrics.heroDepth : HERO_DEPTH;
  const planeY = bgY + heroDepth;
  const hit = castToPlane(camera, ndcX, ndcY, planeY, new THREE.Vector3());
  if (!hit) return null;
  const x = Number.isFinite(cameraPos && cameraPos.x) ? cameraPos.x : 0;
  const z = Number.isFinite(cameraPos && cameraPos.z) ? cameraPos.z : 0;
  return {
    bx: hit.x - x * (1 - PLANET_PAR),
    bz: hit.z - z * (1 - PLANET_PAR),
    worldX: hit.x,
    worldY: hit.y,
    worldZ: hit.z,
    planeY,
  };
}

/** Project a world-space sphere (center + radius) into NDC and return edge margins in [0,1] of viewport. */
export function projectSphereViewportMargins(camera, worldCenter, radiusWorld) {
  if (!camera || !worldCenter) return null;
  const center = worldCenter.clone();
  center.project(camera);
  // Approximate screen radius via a world-offset point along camera right.
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  const edge = worldCenter.clone().addScaledVector(right, Math.max(1e-3, radiusWorld));
  edge.project(camera);
  const rNdc = Math.hypot(edge.x - center.x, edge.y - center.y);
  return {
    ndcX: center.x,
    ndcY: center.y,
    radiusNdc: rNdc,
    // Positive = fully inside; negative = clipped past that edge.
    marginLeft: (center.x - rNdc) - (-1),
    marginRight: 1 - (center.x + rNdc),
    marginBottom: (center.y - rNdc) - (-1),
    marginTop: 1 - (center.y + rNdc),
  };
}

export function buildSignatureHeroAnchor(composition, cameraPos, metrics, seed, sectorId) {
  const signature = composition && composition.signatureHero;
  if (!signature) return null;
  const x = Number.isFinite(cameraPos && cameraPos.x) ? cameraPos.x : 0;
  const z = Number.isFinite(cameraPos && cameraPos.z) ? cameraPos.z : 0;
  const screenHeight = Math.max(1, Number.isFinite(metrics && metrics.screenHeight) ? metrics.screenHeight : 96);
  const safe = Number.isFinite(metrics && metrics.safeNdcMargin) ? metrics.safeNdcMargin : 0.20;
  let bx;
  let bz;
  let placement = 'offset';
  const camera = metrics && metrics.camera;
  const ndcSrc = signature.screenNdc;
  if (camera && Array.isArray(ndcSrc) && ndcSrc.length >= 2) {
    const snx = Math.max(-1 + safe, Math.min(1 - safe, Number(ndcSrc[0]) || 0));
    const sny = Math.max(-1 + safe, Math.min(1 - safe, Number(ndcSrc[1]) || 0));
    const anchor = screenNdcToParallaxAnchor(camera, snx, sny, { x, z }, metrics);
    if (anchor) {
      bx = anchor.bx;
      bz = anchor.bz;
      placement = 'projection';
    }
  }
  if (!Number.isFinite(bx) || !Number.isFinite(bz)) {
    // Fallback: profile offsets are normalized to one measured gameplay-screen height.
    bx = x * PLANET_PAR + (signature.offset ? signature.offset[0] : 0) * screenHeight;
    bz = z * PLANET_PAR + (signature.offset ? signature.offset[1] : 0.2) * screenHeight;
    placement = 'offset';
  }
  return {
    ...signature,
    bx,
    bz,
    placement,
    seed: ((Number.isFinite(seed) ? seed : 0) ^ hash32(`signature:${sectorId || 'unknown'}`)) >>> 0,
  };
}

// ----------------------------------------------------------------------------
// GLSL: exactly-periodic value noise. vnoise(p, per) tiles with period `per`
// provided `per` is an integer; fbm keeps every octave integral (x2 lacunarity),
// so fbm(p, oct, baseFreq, seed) tiles with period 1 in p for integer baseFreq.
// ----------------------------------------------------------------------------
const NOISE_GLSL = /* glsl */`
  float hash2(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float vnoise(vec2 p, float per) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    vec2 c00 = mod(i + vec2(0.0, 0.0), per);
    vec2 c10 = mod(i + vec2(1.0, 0.0), per);
    vec2 c01 = mod(i + vec2(0.0, 1.0), per);
    vec2 c11 = mod(i + vec2(1.0, 1.0), per);
    return mix(mix(hash2(c00), hash2(c10), u.x),
               mix(hash2(c01), hash2(c11), u.x), u.y);
  }
  // Periodic FBM: octave i samples at freq*2^i with matching integral period.
  // Per-octave constant offsets decorrelate octaves without breaking periodicity.
  float fbm(vec2 p, int octaves, float baseFreq, float seed) {
    float v = 0.0;
    float amp = 0.5;
    float freq = baseFreq;
    vec2 off = vec2(fract(seed * 0.7311) * 61.0, fract(seed * 0.2793) * 47.0);
    for (int i = 0; i < 7; i++) {
      if (i >= octaves) break;
      v += amp * vnoise(p * freq + off, freq);
      freq *= 2.0;
      amp *= 0.5;
      off += vec2(11.7, 27.3);
    }
    return v;
  }
  vec2 fbm2(vec2 p, int octaves, float baseFreq, float seed) {
    return vec2(
      fbm(p, octaves, baseFreq, seed),
      fbm(p, octaves, baseFreq, seed + 133.7)
    );
  }
`;

const QUAD_VERT = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Submit the three already-baked deep-field textures in one opaque pass. The old graph drew
// three screen-filling planes (opaque + alpha + additive), paying the fill/blend cost three times.
// This shader intersects the camera ray with each original layer depth, so the visual parallax,
// independent tiling, drift, tint, and blend semantics survive without the redundant overdraw.
const LAYER_COMPOSITE_VERT = /* glsl */`
  varying vec3 vWorldPosition;
  varying vec4 vSkyClip;
  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPosition = worldPosition.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
    vSkyClip = gl_Position;
  }
`;
const LAYER_COMPOSITE_FRAG = /* glsl */`
  precision highp float;
  uniform sampler2D uL0;
  uniform sampler2D uL1;
  uniform sampler2D uL2;
  uniform sampler2D uPaintedSky;
  uniform sampler2D uPaintedSkyNext;
  uniform float uPaintedSkyStrength;
  uniform float uPaintedSkyBlend;
  uniform vec2 uPaintedSkyOffset;
  uniform vec2 uPaintedSkyScale;
  uniform float uPaintedSkySat;
  uniform sampler2D uSkyBase;
  uniform vec3 uSkyBaseLift;
  uniform float uSkyBaseStrength;
  uniform vec2 uSkyBaseOffset;
  uniform vec2 uSkyBaseScale;
  uniform vec2 uRepeat0;
  uniform vec2 uRepeat1;
  uniform vec2 uRepeat2;
  uniform vec2 uOffset0;
  uniform vec2 uOffset1;
  uniform vec2 uOffset2;
  uniform vec3 uGroupOrigin;
  uniform vec3 uDepths;
  uniform float uPlaneSize;
  uniform float uBiasZ;
  uniform vec3 uTintA;
  uniform vec3 uTintB;
  uniform float uNebulaOpacity;
  uniform vec3 uDeepTone;
  uniform float uDeepGain;
  varying vec3 vWorldPosition;
  varying vec4 vSkyClip;

  vec2 uvAtDepth(float depth, vec2 repeatUv, vec2 offsetUv) {
    vec3 ray = vWorldPosition - cameraPosition;
    float safeY = abs(ray.y) > 0.00001 ? ray.y : (ray.y < 0.0 ? -0.00001 : 0.00001);
    float t = (uGroupOrigin.y + depth - cameraPosition.y) / safeY;
    vec3 localPoint = cameraPosition + ray * t - uGroupOrigin;
    vec2 planeUv = vec2(
      localPoint.x / uPlaneSize + 0.5,
      -(localPoint.z - uBiasZ) / uPlaneSize + 0.5
    );
    return planeUv * repeatUv + offsetUv;
  }

  vec3 sampleProceduralSky() {
    vec4 l0 = texture2D(uL0, uvAtDepth(uDepths.x, uRepeat0, uOffset0));
    if (uNebulaOpacity <= 0.0) return l0.rgb;
    vec4 l1 = texture2D(uL1, uvAtDepth(uDepths.y, uRepeat1, uOffset1));
    vec4 l2 = texture2D(uL2, uvAtDepth(uDepths.z, uRepeat2, uOffset2));
    float nebulaAlpha = clamp(l1.a * uNebulaOpacity * 1.35, 0.0, 1.0);
    float wispsAlpha = clamp(l2.a * uNebulaOpacity * 0.55, 0.0, 1.0);
    vec3 color = mix(l0.rgb, l1.rgb * uTintA * 1.15, nebulaAlpha);
    return color + l2.rgb * uTintB * wispsAlpha;
  }
  ${SKY_BASE_GLSL}
  void main() {
    vec3 color = composeSkyBase((vSkyClip.xy / vSkyClip.w) * 0.5 + 0.5);
    color += uSkyBaseLift * uSkyBaseStrength;
    // Authored wide composition behind the independent star/planet layers. A single sample in
    // the existing opaque sky pass; travel offsets the art slowly, independently of near stars.
    if (uPaintedSkyStrength > 0.0) {
      vec2 skyUv = (vSkyClip.xy / vSkyClip.w) * 0.5 + 0.5;
      skyUv = (skyUv - 0.5) * uPaintedSkyScale + 0.5 + uPaintedSkyOffset;
      vec3 plate = texture2D(uPaintedSky, skyUv).rgb;
      if (uPaintedSkyBlend > 0.0) {
        plate = mix(plate, texture2D(uPaintedSkyNext, skyUv).rgb, uPaintedSkyBlend);
      }
      // Per-sector desaturation: the far sky reads in value, not chroma, so authored color in the
      // plate never competes with hull paint.
      plate = mix(vec3(dot(plate, vec3(0.2126, 0.7152, 0.0722))), plate, uPaintedSkySat);
      color = mix(color, plate, uPaintedSkyStrength);
    }
    // DUST P3a — the dead-void floor becomes a deep-space tone. The sector plates are authored
    // darker than the action (~0.013-0.017 mean) and their painted structure ends mid-frame;
    // without a floor the rest of the frame is flat dead void with a hard read where the art
    // stops. A closed-form screen gradient (no texture fetch, no noise) toward the palette's
    // deep haze keeps every frame off pure void and dissolves that cut. Additive only — it can
    // never demote authored plate art. Band re-weighted 2026-11-01: near-full gain at the
    // plates' structure line (~+0.3 NDC y) so authored haze thins INTO the floor instead of
    // cutting against it, easing to a quiet ceiling at the frame top.
    float sfDeepBand = 0.36 + 0.64 * (1.0 - smoothstep(-0.30, 1.05, vSkyClip.y / max(vSkyClip.w, 1e-4)));
    color += uDeepTone * (uDeepGain * sfDeepBand);
    gl_FragColor = vec4(max(color, vec3(0.0)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// ----------------------------------------------------------------------------
// L0 — clean deep-field base. Real stars live in L3; the opaque base must not add a second layer of
// hash speckle, fake galaxies, or a full-screen milky smear behind them.
// ----------------------------------------------------------------------------
const L0_FRAG = /* glsl */`
  precision highp float;
  uniform vec3 uVoid;
  uniform vec3 uHaze;
  uniform vec3 uCore;
  uniform float uSeed;
  uniform float uResolution;
  varying vec2 vUv;
  ${NOISE_GLSL}

  void main() {
    // True black space with sub-LSB dither only — no blue fabric lift.
    vec3 col = vec3(0.0008, 0.0009, 0.0011);
    col += (hash2(gl_FragCoord.xy + fract(uSeed) * 100.0) - 0.5) * (0.06 / 255.0);
    gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
  }
`;

// ----------------------------------------------------------------------------
// L1/L2 — nebula bake. Double domain warp folds the gas into filaments; a ridged
// component gives wispy strands plain FBM can't; dark dust lanes erode AND
// occlude (alpha) so lanes read against the L0 starfield; knots pop hot cores.
// ----------------------------------------------------------------------------
const NEBULA_FRAG = /* glsl */`
  precision highp float;
  uniform vec3 uHaze, uGas, uEmission, uCore, uDust, uAccent;
  uniform float uSeed;
  uniform float uAlpha;
  uniform float uWarp;
  uniform float uDustAmt;
  uniform vec2 uRegion;
  uniform float uStructure;
  uniform float uBandCenter;
  uniform float uBandWidth;
  uniform float uBandAngle;
  uniform float uMaxCoverage;
  // Fixed-tile phenomenon anchor so structure is legible at game camera (not random empty tile).
  uniform vec2 uAnchor;
  varying vec2 vUv;
  ${NOISE_GLSL}

  void main() {
    vec2 p = vUv;
    vec2 w1 = (fbm2(p, 4, 2.0, uSeed + 1.0) - 0.5) * uWarp;
    vec2 p1 = p + w1;
    vec2 w2 = (fbm2(p1, 3, 6.0, uSeed + 2.0) - 0.5) * uWarp * 0.5;
    vec2 p2 = p1 + w2;

    // Seeded elliptical locus — one bounded phenomenon, not fullscreen soft field.
    vec2 ac = uAnchor;
    float ang = uBandAngle * 0.65 + 0.35;
    float ca0 = cos(ang), sa0 = sin(ang);
    vec2 dA = p - ac;
    vec2 ar = vec2(dA.x * ca0 + dA.y * sa0, -dA.x * sa0 + dA.y * ca0);
    // Large enough locus that after tile repeat it still occupies a readable screen region.
    float ell = (ar.x * ar.x) / (0.16 * 0.16) + (ar.y * ar.y) / (0.11 * 0.11);
    float locus = exp(-ell * 0.72);

    float regionNoise = fbm(p1, 3, 2.0, uSeed + 3.0);
    float region = smoothstep(uRegion.x, uRegion.y, regionNoise);
    float ca = cos(uBandAngle), sa = sin(uBandAngle);
    vec2 bp = vec2(p.x * ca + p.y * sa, -p.x * sa + p.y * ca);
    float band = 1.0 - smoothstep(uBandWidth, uBandWidth * 1.85, abs(bp.y - uBandCenter));
    // Torn ribbon, not a flat soft sheet.
    band *= smoothstep(0.12, 0.42, fbm(vec2(bp.x * 3.1, bp.y * 5.2), 4, 3.0, uSeed + 11.0));
    band *= 0.55 + 0.45 * locus;

    if (uStructure < 0.5) {
      region *= 0.08 * locus;
    } else if (uStructure < 1.5) {
      // sparse_wisps: filamentary knot around anchor — clearly legible, bounded.
      float fil = 1.0 - abs(2.0 * fbm(p2 * 1.4 + ac, 5, 5.0, uSeed + 12.0) - 1.0);
      float strands = pow(smoothstep(0.55, 0.92, fil), 1.35);
      // Asymmetric tear: one side denser.
      float bias = smoothstep(-0.02, 0.12, ar.x) * (0.55 + 0.45 * smoothstep(0.2, 0.0, ar.y));
      region = locus * strands * (0.35 + 0.65 * bias);
      region *= mix(0.4, 1.0, regionNoise);
    } else if (uStructure < 2.5) {
      // galactic_band: broken directional stream with density knot (no perfect ring).
      float knot = exp(-ell * 1.1);
      float stream = band * (0.35 + 0.65 * knot);
      float break_ = smoothstep(0.35, 0.7, fbm(vec2(bp.x * 1.7, bp.y * 2.2), 3, 4.0, uSeed + 14.0));
      region = stream * (0.25 + 0.75 * break_);
    } else if (uStructure < 3.5) {
      // ion_filaments: directional arcs with gravitational pull toward anchor.
      float fil = 1.0 - abs(2.0 * fbm(p2, 4, 5.0, uSeed + 12.0) - 1.0);
      float arcs = pow(smoothstep(0.58, 0.9, fil), 1.5);
      float pull = exp(-length(dA) * 3.2) * (0.4 + 0.6 * abs(sin(atan(dA.y, dA.x) * 2.0 + uSeed)));
      region = max(arcs * locus * 1.2, pull * 0.85);
      region *= 0.55 + 0.45 * regionNoise;
    } else {
      // dust_lanes: hard lanes + dark occlusion, directional.
      float lane = smoothstep(0.42, 0.8, fbm(vec2(p2.x * 1.35, p2.y * 4.2), 4, 4.0, uSeed + 13.0));
      float lane2 = smoothstep(0.5, 0.85, fbm(vec2(p2.x * 0.6 + 2.0, p2.y * 5.5), 3, 5.0, uSeed + 15.0));
      region = locus * max(lane, lane2 * 0.7);
      region *= 0.5 + 0.5 * (1.0 - abs(ar.y) * 4.0);
      region = clamp(region, 0.0, 1.0);
    }

    float base = fbm(p2, 6, 4.0, uSeed + 4.0);
    float ridge = 1.0 - abs(2.0 * fbm(p2, 5, 6.0, uSeed + 5.0) - 1.0);
    float d = clamp(base * 0.52 + ridge * ridge * 0.48, 0.0, 1.0);
    d = pow(d, 1.25);
    float grain = 0.72 + 0.48 * fbm(p2, 3, 18.0, uSeed + 8.0);
    // Peak gas inside locus; thin skirt only where region is strong (no fullscreen haze).
    float gas = clamp(smoothstep(0.42, 0.78, d) * grain, 0.0, 1.0) * region;
    float haze = smoothstep(0.38, 0.62, d) * region * 0.12;
    float hueV = fbm(p2, 3, 5.0, uSeed + 6.0);
    float t = gas * (0.55 + 0.65 * hueV);
    vec3 col = mix(uHaze, uGas, smoothstep(0.08, 0.40, t));
    col = mix(col, uEmission, smoothstep(0.48, 0.84, t));
    col = mix(col, uCore, smoothstep(0.78, 1.05, t));
    float wisp = smoothstep(0.78, 0.95, hueV) * gas;
    col = mix(col, uAccent, wisp * 0.45);
    float dust = smoothstep(0.52, 0.78, fbm(p1 + w2 * 2.0, 4, 9.0, uSeed + 7.0));
    float dustHere = dust * smoothstep(0.05, 0.30, region) * uDustAmt;
    col = mix(col, uDust, dustHere);
    float knot = smoothstep(0.86, 0.98, d * (0.7 + 0.55 * ridge)) * gas;
    col = mix(col, uCore, knot * 0.85);
    col += uCore * knot * 0.35;
    col *= (0.5 + 0.65 * gas);
    float a = max(gas * uAlpha, haze * uAlpha * 0.32);
    a = max(a, dustHere * 0.28);
    // Keep peak readable even on low maxCoverage budgets; coverage is spatial, not global dim.
    a *= mix(0.75, 1.0, clamp(uMaxCoverage / 0.18, 0.0, 1.0));
    a = min(a, 0.90);
    // Hard spatial budget: suppress alpha outside locus for low-coverage kinds.
    if (uMaxCoverage < 0.12) {
      a *= smoothstep(0.02, 0.18, locus + region * 0.35);
    }
    col += (hash2(gl_FragCoord.xy + fract(uSeed) * 100.0) - 0.5) * (1.5 / 255.0);
    gl_FragColor = vec4(max(col, vec3(0.0)), a);
  }
`;

// Geometry-authored ribbon: transverse UV feathering + longitudinal taper + dark sheath / ridge hierarchy.
// Silhouette comes from the mesh; the shader only softens value/edges (no card, no VFX tongue).
// uStyle: 0 = broad asymmetric dust sheath; 1 = discontinuous subordinate filament.
const RIBBON_VERT = /* glsl */`
  attribute float aAlong;
  attribute float aAcross;
  varying float vAlong;
  varying float vAcross;
  void main() {
    vAlong = aAlong;
    vAcross = aAcross;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const RIBBON_FRAG = /* glsl */`
  precision highp float;
  uniform vec3 uSheath;
  uniform vec3 uRidge;
  uniform float uOpacity;
  uniform float uSeed;
  uniform float uStyle;
  varying float vAlong;
  varying float vAcross;
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32 + uSeed);
    return fract(p.x * p.y);
  }
  float noise21(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }
  void main() {
    float across = abs(vAcross);
    float t = vAlong;
    // Continuous two-scale density: fine particulate breakup over broad shallow structure.
    // The macro silhouette itself comes from authored geometry, never this noise.
    float broad = noise21(vec2(t * 7.0 + uSeed, vAcross * 2.7 - uSeed));
    float fine = noise21(vec2(t * 31.0 - uSeed * 0.7, vAcross * 10.0 + uSeed));
    float volume = noise21(vec2(t * 4.3 - uSeed * 0.31, vAcross * 1.35 + uSeed * 0.17));
    float cellular = noise21(vec2(t * 12.0 + volume * 1.8, vAcross * 5.5 - uSeed));
    float mott = 0.46 + broad * 0.24 + fine * 0.12 + volume * 0.28;
    float edgeNoise = (broad - 0.5) * 0.14 + (fine - 0.5) * 0.045;
    float feather = 1.0 - smoothstep(0.48 + edgeNoise, 1.0, across);
    feather = pow(max(0.0, feather), 1.45);
    float taper = smoothstep(0.0, 0.075, t) * smoothstep(1.0, 0.83, t);
    float asymmetry = mix(0.82, 1.08, smoothstep(-1.0, 1.0, vAcross));

    float dens;
    vec3 col;
    if (uStyle < 0.5) {
      // Tidal/galactic sheath: broad translucent volume with knots, shadow pockets, and broken
      // internal crests. This adds density hierarchy without converting the geometry into fog.
      float crest = exp(-across * across * 4.2) * smoothstep(0.48, 0.82, broad);
      float broken = smoothstep(0.24, 0.58, noise21(vec2(t * 13.0 + 4.0, uSeed)));
      float knots = exp(-across * across * 2.8) * smoothstep(0.69, 0.90, cellular + volume * 0.16);
      float pocket = smoothstep(0.18, 0.48, volume) * (0.68 + 0.32 * cellular);
      dens = (feather * 0.68 + crest * broken * 0.23 + knots * 0.28)
        * taper * mott * asymmetry * pocket;
      dens = clamp(dens, 0.0, 1.0);
      col = mix(uSheath, uRidge, crest * broken * 0.24 + knots * 0.32);
      col *= 0.54 + dens * 0.38 + volume * 0.10;
    } else if (uStyle < 1.5) {
      // Fractured ion/mineral spur: narrow, explicitly gapped, never a continuous neon stroke.
      float ridge = exp(-across * across * 8.0);
      float gapNoise = noise21(vec2(t * 17.0 + uSeed, 1.7));
      float gaps = smoothstep(0.42, 0.66,
        gapNoise + 0.16 * sin(t * 37.0 + uSeed) + (cellular - 0.5) * 0.18);
      float dissolve = 1.0 - smoothstep(0.70, 1.0, t) * (0.45 + 0.35 * fine);
      dens = (feather * 0.28 + ridge * 0.72) * taper * gaps * dissolve * mott;
      dens = clamp(dens, 0.0, 1.0);
      col = mix(uSheath * 0.72, uRidge, ridge * (0.40 + 0.30 * broad + 0.18 * cellular));
      col *= 0.48 + dens * 0.38;
    } else {
      // Dust lane: localized true-value occlusion, with a weak mineral rim but no glow sheet.
      float core = exp(-across * across * 5.0);
      float fissures = smoothstep(0.36, 0.68, broad + fine * 0.22);
      dens = feather * taper * (0.68 + 0.28 * mott) * (0.78 + core * 0.20);
      dens *= 0.72 + fissures * 0.28;
      dens = clamp(dens, 0.0, 1.0);
      float rim = smoothstep(0.38, 0.72, across) * feather * fissures;
      col = mix(uSheath, uRidge, rim * 0.22);
      col *= 0.54 + 0.18 * fine;
    }

    float a = dens * uOpacity;
    if (a < 0.008) discard;
    gl_FragColor = vec4(max(col, vec3(0.0)), clamp(a, 0.0, 0.86));
  }
`;

const STAR_VERT = /* glsl */`
  attribute vec3 aColor;
  attribute float aSize;        // world units at the star plane
  attribute float aPar;         // parallax factor 0.10..0.45
  attribute float aBase;        // per-star base brightness
  attribute float aTwinklePhase;
  attribute float aTwinkleSpeed;
  uniform vec2 uCamPos;         // absolute camera x/z (f32 is fine: error << 1px at bg depth)
  uniform float uCellSize;
  uniform vec2 uWindowBias;     // shifts the wrap window toward the view center (+Z)
  uniform float uTime;
  uniform vec3 uTint;
  uniform float uIntensity;
  uniform float uPerspScale;    // 0.5 * drawBufferHeight * proj[1][1]
  // ---- ADR D7 band 2: along-flow smear on bright background points ----
  // uFlowWorld is a NORMALIZED world-space XZ travel direction; uSmearStretch is 1.0 (off) upward.
  // Both are inert at 1.0/(0,0), so band 0 and band 1 render byte-identically to the pre-smear
  // shader — the cue is additive on top of the landed starfield, not a restyling of it.
  uniform vec2 uFlowWorld;
  uniform float uSmearStretch;
  varying vec3 vColor;
  varying float vAlpha;
  varying vec2 vFlowView;       // flow axis in VIEW space, normalized
  varying float vStretch;       // the stretch actually applied (may be < uSmearStretch, see below)
  void main() {
    vec2 off = uCamPos * aPar;
    vec2 wrapped = mod(position.xz - off + uCellSize * 0.5, uCellSize) - uCellSize * 0.5 + uWindowBias;
    vec4 mvPosition = modelViewMatrix * vec4(wrapped.x, position.y, wrapped.y, 1.0);
    float sizePx = aSize * uPerspScale / max(1.0, -mvPosition.z);
    // DUST P3 — nadir size gain for the deep star floor only (aPar <= 0.095: the shipped and
    // haze tiers start at 0.10, so their pixels are byte-identical). Under the tilted chase
    // camera the frame's near half compresses the deep plane the same 1/d^2 law as every other
    // population; without compensation the floor's worst cells render as clamped 1px points
    // that vanish into the tone-mapped haze. Stars low on the screen draw up to ~1.9x so the
    // floor reads at even density down the frame. Closed-form, no new attributes or uniforms.
    vec4 sfDeepClip = projectionMatrix * mvPosition;
    float sfDeepNdcY = sfDeepClip.y / max(abs(sfDeepClip.w), 1e-4);
    float deepNadirGain = aPar <= 0.095 ? 1.0 + 0.9 * clamp(-sfDeepNdcY, 0.0, 1.0) : 1.0;
    float baseSize = clamp(sizePx * deepNadirGain, 1.0, 24.0);

    // Resolve the flow axis by TRANSFORMING the world direction into view space rather than
    // assuming a camera orientation. The chase camera's tilt and any future pose change are then
    // handled for free; a hardcoded "world +Z maps to screen -Y" would silently smear along the
    // wrong axis the first time the camera lane moves the rig, and nothing headless would see it.
    // w = 0 so only the rotation applies.
    float stretch = uSmearStretch;
    vec2 fv = vec2(0.0, 1.0);
    if (stretch > 1.0) {
      vec3 flowView = (modelViewMatrix * vec4(uFlowWorld.x, 0.0, uFlowWorld.y, 0.0)).xyz;
      float fl = length(flowView.xy);
      if (fl > 1e-5) fv = flowView.xy / fl; else stretch = 1.0;
    }

    // gl_PointSize has a driver-dependent ceiling, so the requested size is capped and the EFFECTIVE
    // stretch is re-derived from what we actually got. Passing the requested stretch to the fragment
    // while the quad was clamped would slice the ellipse off at the quad edge — a hard-edged
    // rectangle where a soft smear was intended.
    float finalSize = min(baseSize * stretch, 64.0);
    float effStretch = finalSize / baseSize;
    gl_PointSize = finalSize;
    vFlowView = fv;
    vStretch = effStretch;

    float tw = sin(uTime * aTwinkleSpeed + aTwinklePhase);
    // Divided by the stretch: these points composite ADDITIVELY, so spreading one over effStretch
    // times the area without dimming would brighten the whole sky by that factor at high speed.
    // Energy is conserved — the star smears, it does not glow. (See smearStretch() in
    // velocityLanguage.js, which owns this factor and is pinned by check:speed-lines.)
    // NOTE: no backticks in this block — it lives inside a JS template literal, and one would
    // terminate the string and turn the whole shader into a syntax error.
    // DUST P3 — the deep floor tier (same aPar gate as the nadir gain) holds a floor gain: the
    // sector intensity dial (0.38-0.44 in flight) is a nebula/star MOOD control, and applying it
    // in full to the floor halved the deep tier into sub-visibility (2026-11-01 captures: 4-6
    // readable points in a 300px patch that should carry ~12). The floor is a look contract of
    // its own; shipped/haze stars keep the exact authored response.
    float deepFloorGain = aPar <= 0.095 ? 1.75 : 1.0;
    vAlpha = aBase * (0.82 + 0.18 * tw) * uIntensity * deepFloorGain / effStretch;
    vColor = aColor * uTint;
    gl_Position = projectionMatrix * mvPosition;
  }
`;
const STAR_FRAG = /* glsl */`
  precision highp float;
  varying vec3 vColor;
  varying float vAlpha;
  varying vec2 vFlowView;
  varying float vStretch;
  void main() {
    // Y is flipped into a Y-UP frame so this coordinate agrees with the view-space flow axis above.
    // For an unsmeared (circular) point the flip is a no-op; it matters only once the profile is
    // anisotropic, where a mirrored axis would tilt the smear the wrong way across the diagonal.
    vec2 c = vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y) * 2.0 - 1.0;
    if (vStretch > 1.0) {
      // Elongate ALONG flow while preserving the across-flow width: the quad grew by vStretch in
      // both axes, so scaling the perpendicular component back up by vStretch leaves the drawn
      // ellipse exactly as wide as the original point and vStretch times as long.
      vec2 perp = vec2(-vFlowView.y, vFlowView.x);
      c = vec2(dot(c, vFlowView), dot(c, perp) * vStretch);
    }
    float r2 = dot(c, c);
    if (r2 > 1.0) discard;
    // Tight core + soft halo so magnitude steps read without lifting the whole frame.
    float core = exp(-r2 * 7.5);
    float halo = exp(-r2 * 2.2) * 0.35 * clamp(1.0 - r2 * r2, 0.0, 1.0);
    float a = clamp(core + halo, 0.0, 1.0);
    gl_FragColor = vec4(vColor * (0.85 + 0.35 * core), vAlpha * a);
  }
`;

// ----------------------------------------------------------------------------
// L4 — hero stars: instanced screen-facing quads with a compact optical-response atlas.
// Same wrap-with-own-parallax as the points, so no popping ever.
// ----------------------------------------------------------------------------
const FLARE_VERT = /* glsl */`
  attribute vec3 aColor;
  attribute float aSizePx;      // on-screen size in pixels (reference buffer height)
  attribute float aPar;
  attribute float aRotation;    // breaks the repeated screen-aligned plus-sign vocabulary
  uniform vec2 uCamPos;
  uniform float uCellSize;
  uniform vec2 uWindowBias;
  uniform float uPerspScale;
  // ADR D7 band 2 — same along-flow smear as the star points. Hero flares are the BRIGHTEST
  // background points, so exempting them would leave the one class of point the eye actually
  // tracks sitting perfectly round while the field around it shears.
  uniform vec2 uFlowWorld;
  uniform float uSmearStretch;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vRotation;
  varying float vDim;
  void main() {
    vec3 inst = vec3(instanceMatrix[3].x, instanceMatrix[3].y, instanceMatrix[3].z);
    vec2 off = uCamPos * aPar;
    vec2 wrapped = mod(inst.xz - off + uCellSize * 0.5, uCellSize) - uCellSize * 0.5 + uWindowBias;
    vec4 viewCenter = modelViewMatrix * vec4(wrapped.x, inst.y, wrapped.y, 1.0);
    // pixel-true quad: world size = px * dist / perspScale
    float worldSize = aSizePx * max(1.0, -viewCenter.z) / uPerspScale;

    // Stretch the QUAD in view space, not the UVs: vUv stays tied to the undeformed corner, so the
    // atlas sample (and its per-instance rotation) is unchanged and the flare's own optical response
    // is carried along by the geometry rather than being resampled into a different shape.
    vec2 q = position.xy;
    float stretch = uSmearStretch;
    if (stretch > 1.0) {
      vec3 flowView = (modelViewMatrix * vec4(uFlowWorld.x, 0.0, uFlowWorld.y, 0.0)).xyz;
      float fl = length(flowView.xy);
      if (fl > 1e-5) {
        vec2 f = flowView.xy / fl;
        vec2 perp = vec2(-f.y, f.x);
        q = f * (dot(q, f) * stretch) + perp * dot(q, perp);
      } else {
        stretch = 1.0;
      }
    }
    vec4 viewPos = viewCenter + vec4(q * worldSize, 0.0, 0.0);
    gl_Position = projectionMatrix * viewPos;
    vUv = position.xy * 0.5 + 0.5;
    vColor = aColor;
    vRotation = aRotation;
    // Additive blending again: conserve energy so a smeared flare spreads instead of blooming.
    vDim = 1.0 / stretch;
  }
`;
const FLARE_FRAG = /* glsl */`
  precision highp float;
  uniform sampler2D uMap;
  uniform vec3 uTint;
  uniform float uIntensity;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vRotation;
  varying float vDim;
  void main() {
    vec2 p = vUv - 0.5;
    float c = cos(vRotation), s0 = sin(vRotation);
    vec2 uv = mat2(c, -s0, s0, c) * p + 0.5;
    vec4 s = texture2D(uMap, uv);
    if (s.a < 0.01) discard;
    gl_FragColor = vec4(vColor * uTint * s.rgb, s.a * uIntensity * vDim);
  }
`;

// ----------------------------------------------------------------------------
// L5 — planet impostor bake. Full sphere shading on a quad: surface FBM per type,
// crescent lighting with soft terminator + limb darkening, fresnel atmosphere with
// a lit outer glow, and an analytic tilted ring (front half over the disc, back
// half behind it, shadowed opposite the sun). Baked once to a 512 RT per planet.
// ----------------------------------------------------------------------------
const PLANET_FRAG = /* glsl */`
  precision highp float;
  uniform float uSeed;
  uniform float uType;          // 0 gas giant, 1 rocky, 2 ice
  uniform vec2 uLightDir;       // normalized, in impostor plane
  uniform float uRing;          // 0/1
  uniform float uRingTilt;      // radians
  uniform vec3 uColA, uColB, uColC;   // surface ramp
  uniform vec3 uAtm;            // atmosphere color
  varying vec2 vUv;
  ${NOISE_GLSL}

  // planet radius as fraction of the quad half-extent (leaves room for ring + glow)
  const float R = 0.42;
  const float AA = 0.006;

  vec3 surfaceColor(vec2 q, vec3 n) {
    float type = uType;
    if (type < 0.5) {
      // Gas giant: nested zonal flow. Broad circulation establishes the bands; a separate
      // sheared octave adds weather-scale turbulence so the result is not smooth painted stripes.
      float circulation = fbm(vec2(q.x * 0.72, q.y * 5.4) + 0.5, 4, 5.0, uSeed + 9.0);
      float shear = fbm(vec2(q.x * 2.6 + circulation * 0.34, q.y * 17.0) + 0.5,
        4, 7.0, uSeed + 13.0);
      float lat = q.y + (circulation - 0.5) * 0.11 + (shear - 0.5) * 0.028;
      float zonal = 0.5 + 0.5 * sin(lat * 30.0 + circulation * 4.8 + sin(q.x * 7.0) * 0.42);
      float fineBands = 0.5 + 0.5 * sin(lat * 78.0 + shear * 7.0);
      float cells = fbm(vec2(q.x * 4.2 + shear * 0.25, q.y * 8.5) + 0.5,
        4, 8.0, uSeed + 21.0);
      float storm = smoothstep(0.72, 0.90, cells) * smoothstep(0.18, 0.92, n.z);
      vec3 c = mix(uColA, uColB, smoothstep(0.18, 0.82, zonal));
      c = mix(c, uColC, smoothstep(0.58, 0.94, fineBands) * 0.46);
      c *= 0.88 + (shear - 0.5) * 0.24 + cells * 0.14;
      c = mix(c, uColC * 1.18, storm * 0.42);
      return c;
    } else if (type < 1.5) {
      // rocky: mottled terrain + crater speckle + dark maria
      float terrain = fbm(q * 0.8 + 0.5, 5, 6.0, uSeed + 3.0);
      float maria = smoothstep(0.50, 0.72, fbm(q * 0.5 + 0.5, 3, 3.0, uSeed + 7.0));
      float crater = smoothstep(0.84, 0.96, vnoise((q + 1.0) * 24.0, 48.0));
      vec3 c = mix(uColA * 0.75, uColB, terrain);
      c = mix(c, uColA * 0.40, maria * 0.75);
      c *= 1.0 - crater * 0.45;
      c = mix(c, uColC, smoothstep(0.80, 0.95, terrain) * 0.5);
      return pow(c, vec3(1.18));
    }
    // ice: layered flow, fracture-scale response, and bright polar caps
    float bands = fbm(vec2(q.x * 1.2, q.y * 5.4) + 0.5, 5, 6.0, uSeed + 4.0);
    float fracture = smoothstep(0.55, 0.83,
      fbm(vec2(q.x * 5.0 + bands * 0.3, q.y * 7.0) + 0.5, 3, 9.0, uSeed + 18.0));
    float caps = smoothstep(0.55, 0.85, abs(q.y));
    vec3 c = mix(uColA, uColB, bands);
    c = mix(c, uColA * 0.72, fracture * 0.24);
    c = mix(c, uColC, caps * 0.85);
    return c;
  }

  void main() {
    vec2 pq = (vUv * 2.0 - 1.0);          // -1..1 quad space
    vec2 q = pq / R;                       // planet space: |q| == 1 at the limb
    float r = length(q);
    // sun mostly overhead (we're painting a lit background object, not a mystery
    // silhouette) — the planar component only steers WHERE the crescent falls
    vec3 L = normalize(vec3(uLightDir * 0.62, 0.72));
    // rocky worlds have thin air — halve their atmosphere terms
    float atmK = (uType > 0.5 && uType < 1.5) ? 0.5 : 1.0;

    vec3 col = vec3(0.0);
    float alpha = 0.0;

    // ---- ring geometry (computed for both halves) --------------------------------
    float ringA = 0.0;
    vec3 ringCol = vec3(0.0);
    float ringFront = 0.0;
    if (uRing > 0.5) {
      float ca = cos(uRingTilt), sa = sin(uRingTilt);
      vec2 rp = vec2(q.x * ca + q.y * sa, -q.x * sa + q.y * ca);
      float rr = length(vec2(rp.x, rp.y / 0.30));
      float t = smoothstep(1.45, 1.55, rr) * (1.0 - smoothstep(2.05, 2.18, rr));
      if (t > 0.001) {
        float pattern = vnoise(vec2(rr * 9.0, 0.5) + uSeed, 64.0);
        float gaps = smoothstep(0.25, 0.45, pattern);
        // planet shadow across the ring, opposite the sun
        vec2 rdir = normalize(q);
        float behindSun = smoothstep(0.35, 0.85, dot(rdir, -normalize(uLightDir)));
        float shadow = behindSun * (1.0 - smoothstep(1.7, 2.4, rr));
        ringA = t * gaps * 0.62 * (1.0 - shadow * 0.85);
        float bright = 0.55 + 0.45 * vnoise(vec2(rr * 21.0, 3.5) + uSeed, 128.0);
        ringCol = mix(uColB, uColC, 0.5) * bright * (0.35 + 0.65 * (1.0 - shadow));
        ringFront = step(0.0, rp.y);   // lower half (screen) passes in front of the disc
      }
    }

    // ---- ring behind the planet ----------------------------------------------------
    float discMask = 1.0 - smoothstep(1.0 - AA, 1.0 + AA, r);
    float behindA = ringA * (1.0 - ringFront) * (1.0 - discMask);
    col += ringCol * behindA;
    alpha = max(alpha, behindA);

    // ---- planet disc ---------------------------------------------------------------
    if (r < 1.0 + AA) {
      float z2 = max(0.0, 1.0 - r * r);
      vec3 n = vec3(q.x, q.y, sqrt(z2));
      float diff = clamp(dot(n, L), 0.0, 1.0);
      // soft terminator + gentle gamma so the crescent reads painterly
      float lit = smoothstep(0.0, 0.16, diff) * pow(max(diff, 0.0), 0.85);
      float limb = 0.55 + 0.45 * pow(max(n.z, 0.0), 0.5);
      vec3 surf = surfaceColor(q, n);
      vec3 day = surf * lit * limb * vec3(1.03, 1.0, 0.96);
      vec3 night = surf * 0.055 + vec3(0.014, 0.018, 0.030);
      vec3 body = day + night * (1.0 - lit);
      // interior fresnel atmosphere, stronger on the lit side
      float fres = pow(1.0 - max(n.z, 0.0), 2.6);
      body += uAtm * fres * (0.22 + 0.78 * lit) * 1.25 * atmK;
      col = mix(col, body, discMask);
      alpha = max(alpha, discMask);
    }

    // ---- outer atmosphere glow (lit crescent only — avoid perfect bright ring read) ----
    if (r >= 1.0 - AA) {
      float g = exp(-(r - 1.0) * 22.0) * step(1.0, r + AA);
      float litSide = clamp(dot(normalize(q + 1e-5), normalize(uLightDir)) * 0.5 + 0.5, 0.0, 1.0);
      // Strongly bias atmosphere to the day side so the silhouette is a crescent, not a hoop.
      float glow = g * (0.04 + 0.9 * pow(litSide, 1.35)) * atmK;
      col += uAtm * glow;
      alpha = max(alpha, glow * 0.7);
    }

    // ---- ring in front of the planet -------------------------------------------------
    float frontA = ringA * ringFront;
    col = mix(col, ringCol, frontA);
    alpha = max(alpha, frontA);

    col += (hash2(gl_FragCoord.xy) - 0.5) * (2.0 / 255.0);
    gl_FragColor = vec4(max(col, vec3(0.0)), alpha);
  }
`;

// ----------------------------------------------------------------------------
// L5b — wormhole. The single live-animated shader; cost bounded by its small quad.
// Counter-rotating log-spiral streaks, dark core, doppler-bright accretion rim,
// and true-feeling lensing that pulls the ALREADY-BAKED L1 nebula tile inward.
// ----------------------------------------------------------------------------
const WORMHOLE_FRAG = /* glsl */`
  precision highp float;
  uniform sampler2D uL1;
  uniform float uTime;
  uniform vec3 uColor;
  uniform vec3 uCore;
  uniform float uIntensity;
  uniform float uLensing;
  uniform float uChromatic;
  varying vec2 vUv;
  ${NOISE_GLSL}
  void main() {
    vec2 c = vUv - 0.5;
    float r = length(c) * 2.0;              // 0 at center, ~1 at quad edge midpoints
    float theta = atan(c.y, c.x);
    float fade = 1.0 - smoothstep(0.72, 0.98, r);
    if (fade < 0.002) discard;

    // pulse: slow breathing, +-8%
    float pulse = 1.0 + 0.08 * sin(uTime * 0.9);

    // counter-rotating spiral streak layers
    float lr = log(r + 0.05);
    float s1 = fbm(vec2(theta * 1.11 + uTime * 0.055, lr * 1.4 - uTime * 0.03) * 2.0, 3, 4.0, 11.0);
    float s2 = fbm(vec2(theta * -0.79 - uTime * 0.045, lr * 1.2 + uTime * 0.024) * 2.0, 3, 4.0, 19.0);
    float streaks = pow(clamp((s1 + s2) * 0.62, 0.0, 1.0), 1.6);

    // dark throat + doppler-beamed accretion rim
    float core = 1.0 - smoothstep(0.16, 0.28, r);
    float rim = smoothstep(0.22, 0.28, r) * (1.0 - smoothstep(0.28, 0.37, r));
    float beam = 1.0 + 0.65 * cos(theta - 0.8);

    // lensing: sample the baked nebula pulled radially toward the throat
    vec3 lens = vec3(0.0);
    if (uLensing > 0.5) {
      float bend = 0.22 / max(r, 0.14);
      vec2 lensUv = vec2(0.5) + c * (1.0 + bend);
      lens = texture2D(uL1, fract(lensUv)).rgb * 1.4;
      if (uChromatic > 0.5) {
        vec2 lensUvR = vec2(0.5) + c * (1.0 + bend * 1.06);
        lens.r = texture2D(uL1, fract(lensUvR)).r * 1.4;
      }
    }

    vec3 col = uColor * streaks * 0.85 * (1.0 - core);
    col += uCore * rim * beam * 2.4 * pulse;
    col += lens * (1.0 - core) * (1.0 - rim) * 0.5 * uLensing;
    col += uColor * exp(-r * 5.5) * 0.45 * (1.0 - core);   // inner haze just outside the throat
    col *= fade * uIntensity;
    // throat is BLACK — punch it out of everything
    col *= (1.0 - core * 0.97);

    float a = fade * max(max(streaks * 0.5, rim * beam * 0.8), core * 0.95);
    gl_FragColor = vec4(max(col, vec3(0.0)), clamp(a, 0.0, 1.0));
  }
`;

export function createWormholePipelineMesh({
  size = 1,
  l1Texture = null,
  palette = PALETTES.AZURE,
  intensity = 1,
  lowTier = false,
  tierName = 'high',
  name = 'L5b_wormhole',
} = {}) {
  const geometry = new THREE.PlaneGeometry(size, size);
  const material = new THREE.ShaderMaterial({
    vertexShader: QUAD_VERT,
    fragmentShader: WORMHOLE_FRAG,
    uniforms: {
      uL1: { value: l1Texture },
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(palette.emission) },
      uCore: { value: new THREE.Color(palette.core) },
      uIntensity: { value: intensity },
      uLensing: { value: lowTier ? 0 : 1 },
      uChromatic: { value: tierName === 'high' ? 1 : 0 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    fog: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = -55;
  mesh.frustumCulled = false;
  mesh.position.y = HERO_DEPTH + 1;
  return mesh;
}

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------
const _plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _ray = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _hit = new THREE.Vector3();

function castToPlane(camera, ndcX, ndcY, planeY, out) {
  _plane.constant = -planeY;
  _ndc.set(ndcX, ndcY);
  _ray.setFromCamera(_ndc, camera);
  const ok = _ray.ray.intersectPlane(_plane, out);
  return ok ? out : null;
}

// world-units-per-screen-height at the play plane (y=0) for the current camera pose.
// Design target for the matched GAME_CAMERA pose is ~96. A raw top/bottom plane cast on a
// strongly tilted perspective camera can report multi-screen spans (far-horizon stretch);
// clamp to a stable gameplay screen height so stars/heroes/composition stay readable.
function measureScreenHeightWorld(camera) {
  const top = castToPlane(camera, 0, 1, 0, new THREE.Vector3());
  const bottom = castToPlane(camera, 0, -1, 0, new THREE.Vector3());
  if (!top || !bottom) return 96;
  const raw = Math.max(1, top.distanceTo(bottom));
  // Keep composition metrics in the authored gameplay band; prevent sparse blow-up.
  return Math.min(120, Math.max(72, raw > 200 ? 96 : raw));
}

// ----------------------------------------------------------------------------
// Main class
// ----------------------------------------------------------------------------
// HITCH-HUNT-2: the L3 star field's arrays, built by one generator so the title's idle-time prepare
// can run it in slices and the synchronous path runs the same code to completion. The RNG streams,
// their order and every formula are the shipped ones; yields never sit between draws of one star.
// Sizes leave here unscaled (Float64, so applying the world scale at adoption rounds exactly once,
// as the one-step build did).
const STAR_PREP_YIELD_EVERY = 256;
const STAR_PREP_SLICE_MS = 4;
let starPrepIntake = null;
/** Injected by the title dwell runner's owner: take a star-prep slice into the runner, or return false. */
export function setStarPrepIntake(fn) { starPrepIntake = typeof fn === 'function' ? fn : null; }
const STAR_PREP_MAX_JOBS = 3;
const starPrepNow = () => ((typeof performance !== 'undefined' && typeof performance.now === 'function')
  ? performance.now() : Date.now());

function* starFieldSteps(plan) {
  const { count, faintCount, deepCount, cell, clusters, lowTier, voidFloor } = plan;
  const total = count + faintCount + deepCount;
  const positions = new Float32Array(total * 3);
  const colors = new Float32Array(total * 3);
  const unitSizes = new Float64Array(total);
  const pars = new Float32Array(total);
  const bases = new Float32Array(total);
  const twinklePhase = new Float32Array(total);
  const twinkleSpeed = new Float32Array(total);

  const rnd = mulberry32(plan.skySeed + 101);
  const tmp = new THREE.Color();
  // Extra twinkle coverage without touching the shipped RNG stream: the doTwinkle draw below
  // sits inside the main mulberry32 stream, so raising that threshold would reshuffle every
  // later star's position, color and size versus the shipped seeds. An independent skySeed-keyed
  // stream converts a further ~0.235 share of the static pool (0.15 + 0.85 * 0.235 ~= 0.35 total
  // coverage on medium+ tiers; low tier stays fully static). Shader cost is unchanged - the
  // vertex shader evaluates the twinkle sine for every star either way.
  const twinkleTopUp = lowTier ? null : mulberry32((plan.skySeed ^ 0x5f356495) >>> 0);

  let accepted = 0;
  let attempts = 0;
  while (accepted < count && attempts < count * 10) {
    attempts++;
    if (attempts % STAR_PREP_YIELD_EVERY === 0) yield;
    const x = (rnd() - 0.5) * cell;
    const z = (rnd() - 0.5) * cell;
    let density = voidFloor;
    for (const cl of clusters) {
      const d2 = (x - cl.x) ** 2 + (z - cl.z) ** 2;
      density += cl.strength * Math.exp(-d2 / (2 * cl.r * cl.r));
    }
    if (rnd() > Math.min(1, density)) continue;

    const i = accepted;
    positions[i * 3] = x;
    positions[i * 3 + 1] = 0;
    positions[i * 3 + 2] = z;

    pickBlackbody(rnd, tmp);
    colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;

    // continuous parallax depth; nearer stars are a touch bigger and brighter
    // Three magnitude tiers: faint field / mid cluster / sparse bright heads.
    const par = 0.10 + Math.pow(rnd(), 1.4) * 0.35;
    pars[i] = par;
    const parNorm = (par - 0.10) / 0.35;
    // Bias mid/bright tiers slightly higher near cluster cores for depth hierarchy.
    let nearCluster = 0;
    for (const cl of clusters) {
      const d2 = (x - cl.x) ** 2 + (z - cl.z) ** 2;
      nearCluster = Math.max(nearCluster, Math.exp(-d2 / (2 * cl.r * cl.r)));
    }
    const tier = rnd();
    let mag;
    const midCut = 0.62 - nearCluster * 0.12;
    const brightCut = 0.88 - nearCluster * 0.06;
    if (tier < midCut) mag = Math.pow(rnd(), 2.5) * 0.42;              // faint field
    else if (tier < brightCut) mag = 0.46 + Math.pow(rnd(), 1.25) * 0.40; // mid
    else mag = 0.82 + Math.pow(rnd(), 0.8) * 0.24;                      // bright head
    unitSizes[i] = (1.25 + mag * 6.6) * (0.78 + 0.55 * parNorm);
    bases[i] = (0.52 + mag * 0.68) * (0.8 + 0.35 * parNorm);

    const doTwinkle = !lowTier && rnd() < 0.15;
    twinklePhase[i] = rnd() * Math.PI * 2;
    twinkleSpeed[i] = doTwinkle ? (0.8 + rnd() * 1.4) : 0;
    if (twinkleTopUp && !doTwinkle && twinkleTopUp() < 0.235) {
      // Converted star: speed from the top-up stream; its phase is already set above.
      twinkleSpeed[i] = 0.8 + twinkleTopUp() * 1.4;
    }
    accepted++;
  }

  // Fill the faint haze tail from its own stream AFTER the rejection loop: that loop and its
  // RNG stream stay untouched. Every attribute is initialized; the draw range is the only gate.
  if (faintCount > 0) {
    const faintRnd = mulberry32(plan.skySeed + 404);
    for (let f = 0; f < faintCount; f++) {
      if (f > 0 && f % STAR_PREP_YIELD_EVERY === 0) yield;
      const i = accepted + f;
      positions[i * 3] = (faintRnd() - 0.5) * cell;
      positions[i * 3 + 1] = 0;
      positions[i * 3 + 2] = (faintRnd() - 0.5) * cell;
      pickBlackbody(faintRnd, tmp);
      colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
      pars[i] = 0.10 + faintRnd() * 0.18;      // the far half of the existing depth band
      // 0.7-1.0 displayed px (the vertex clamp floors at 1.0); brightness below the faint
      // field tier's ~0.42 floor. Speed 0: a calm haze tier, no shimmer of its own.
      unitSizes[i] = (0.7 + faintRnd() * 0.3);
      bases[i] = 0.16 + faintRnd() * 0.14;
      twinklePhase[i] = faintRnd() * Math.PI * 2;
      twinkleSpeed[i] = 0;
    }
  }

  // Deep star floor fill (see the deepCount note in _starFieldPlan). Own stream, filled after
  // both shipped RNG loops: the shipped star attribute sequences stay byte-identical. Gently
  // varied acceptance (clustered at 0.35 strength over a 0.6 floor) so the deep field has
  // the same soft large-scale structure as the shipped field without repeating its voids.
  if (deepCount > 0) {
    const deepRnd = mulberry32((plan.skySeed + 505) >>> 0);
    for (let d = 0; d < deepCount; d++) {
      if (d > 0 && d % STAR_PREP_YIELD_EVERY === 0) yield;
      const i = accepted + faintCount + d;
      // Rejection sample against the SAME clusters (weakly weighted) so the deep floor
      // inherits the sector's composition rather than an alien uniform grid.
      let x = 0;
      let z = 0;
      for (let tries = 0; tries < 8; tries++) {
        x = (deepRnd() - 0.5) * cell;
        z = (deepRnd() - 0.5) * cell;
        let density = 0.6;
        for (const cl of clusters) {
          const d2 = (x - cl.x) ** 2 + (z - cl.z) ** 2;
          density += cl.strength * 0.35 * Math.exp(-d2 / (2 * cl.r * cl.r));
        }
        if (deepRnd() <= Math.min(1, density)) break;
      }
      positions[i * 3] = x;
      positions[i * 3 + 1] = -DEEP_STAR_DROP;
      positions[i * 3 + 2] = z;
      pickBlackbody(deepRnd, tmp);
      colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
      pars[i] = 0.02 + deepRnd() * 0.07;
      const mag = deepRnd();
      unitSizes[i] = (1.0 + mag * 2.0);
      // DUST P3: brighter with the denser floor — the deep tier must survive the composite's
      // tone-mapped haze and the sector intensity dial as individual readable points.
      bases[i] = 0.42 + mag * 0.34;
      twinklePhase[i] = deepRnd() * Math.PI * 2;
      twinkleSpeed[i] = 0;
    }
  }
  return { accepted, faintCount, deepCount, positions, colors, unitSizes, pars, bases, twinklePhase, twinkleSpeed };
}

function runStarFieldSteps(iter) {
  let step = iter.next();
  while (!step.done) step = iter.next();
  return step.value;
}

export class SpaceBackground {
  constructor(scene, state, opts = {}) {
    this.scene = scene;
    this.state = state;
    this.renderer = opts.renderer;
    this.camera = opts.camera;
    this.debug = !!opts.debug;
    this.createCanvas = opts.createCanvas;
    this.seed = (state && state.meta && Number.isFinite(state.meta.seed)) ? (state.meta.seed >>> 0) : 0xC0FFEE;
    // skySeed = world seed ⊕ sector hash: every sector gets its own nebula/starfield.
    // Until the first sector:enter it equals the world seed.
    this.skySeed = this.seed;
    this._sectorId = null;
    this.rng = mulberry32(this.seed ^ 0x9e3779b9);

    // ---- measured world scale (everything sizes off these) ----------------------
    this.H = measureScreenHeightWorld(this.camera);
    this.bgY = -this.H * 2.2;

    // ---- quality tier -------------------------------------------------------------
    // renderer.js runs detectGpu() and publishes state.render.gpu BEFORE constructing us, so this
    // resolves the TRUE tier and everything below is built once at the right size. (It used to
    // detect afterwards, which meant a guessed 'mid' build followed by a full applyGpuTier rebuild.)
    this._resolveTier();

    this.group = new THREE.Group();
    applySpaceBackgroundRootContract(this.group, this.bgY);
    scene.add(this.group);

    // DUST P3a — the resident hero planet's bounce is a CPU record (colour, intensity, level), not a
    // light: the scene's light census is the key, rim, one hemisphere, the dynamic pool's 2 points and two player cones
    // (src/render/dynamicLightPool.js). Consumers read `planetLight` to tint the world's fill.
    this.planetLight = {
      name: 'SF_PlanetLight', color: new THREE.Color(0xffffff), position: new THREE.Vector3(),
      intensity: 0, visible: true, castShadow: false, dispose() {},
    };
    this._planetLightTarget = null;
    this._planetLightLevel = 0;

    this.layers = [];
    this.layerGeometry = null;
    this.layerMaterial = null;
    this.layerMesh = null;
    this.stars = null;
    this.flares = null;
    this.planets = [];
    this.wormhole = null;
    this.structureCard = null; // retired primary; kept null for legacy stats consumers
    this.structureMacro = null; // explicit ribbon/geometry phenomenon (not L1b card)
    this.comet = null;

    this.bgTime = 0;
    this.camX = 0;
    this.camZ = 0;
    // single user-facing dial for backdrop strength (also SF.bg.setIntensity in debug)
    this.bgIntensity = 0.75;
    // The first frame must preserve the same black-space contract as resolved sector profiles.
    // Sector-owned structure is applied explicitly; loading must never start with a global veil.
    this.nebulaOpacity = 0;
    this.currentPaletteName = 'EMBER';
    this.backgroundComposition = resolveBackgroundComposition(null);
    this.backgroundStructure = resolveBackgroundStructure(null);
    this.deepFieldRecipe = resolveDeepFieldStructureRecipe(this.backgroundStructure);
    this._structureCoverage = estimatePhenomenonCoverage(this.backgroundStructure);
    this._visualProfile = null;
    this._signatureHeroAnchor = null;
    this.regionPaletteT = 0;
    this.regionLockUntil = 0;
    // World-streaming accumulator state (D7 band 2). `_streamPrimed` false means "no previous camera
    // position yet", so the first frame contributes no delta rather than integrating against 0.
    this._streamPrimed = false;
    this._streamCamX = 0;
    this._streamCamZ = 0;
    // Latched along-flow smear axis (D7 band 2). Deliberately NOT reset by `onSectorEnter` alongside
    // the streaming accumulator: re-priming the accumulator prevents an arrival delta from shoving
    // the background, but the smear axis is a pure direction with no accumulated history, and
    // zeroing it would make the starfield pivot for one frame on every sector entry — reintroducing
    // the cut that region volumes exist to remove.
    this._flowX = 0;
    this._flowZ = 1;
    this.regionNoiseScale = 1 / (this.H * 55);

    // zero-alloc scratch for the per-frame tint math
    this._c0 = new THREE.Color();
    this._c1 = new THREE.Color();
    this._tintA = new THREE.Color(1, 1, 1);
    this._tintB = new THREE.Color(1, 1, 1);
    // DUST P3a deep-space floor tone (set per palette in bakeAll; EMBER until the first bake).
    this._deepTone = deepToneFor(PALETTES.EMBER, new THREE.Color());
    this._starTint = new THREE.Color(1, 1, 1);
    this._sectorTintStart = new THREE.Color(PALETTES.EMBER.emission);
    this._sectorTintTarget = new THREE.Color(PALETTES.EMBER.emission);
    this._sectorTintCurrent = new THREE.Color(PALETTES.EMBER.emission);
    this._sectorTransition = {
      active: false,
      elapsed: SECTOR_BACKGROUND_TRANSITION_SECONDS,
      startIntensity: 0.75,
      targetIntensity: 0.75,
      startNebulaOpacity: 0,
      targetNebulaOpacity: 0,
      targetPaletteName: 'EMBER',
    };
    this._dbs = new THREE.Vector2();
    this._smearFit = { stretch: 1, dim: 1 };

    // Authored deep-field structure LRU: one baked CanvasTexture per (recipe, structure, tier).
    // Same shape as planetCache — bake once, keep while it can still be seen, dispose on eviction.
    // Structures are static backdrop art, so this replaces per-frame plate shading entirely.
    this.structureTexCache = new Map();
    this.structureTexOrder = [];
    this.maxStructureCache = 8;

    // planet texture LRU (render targets, disposed when evicted)
    this.planetCache = new Map();
    const hasDocumentTextureLoader = typeof document !== 'undefined' && typeof document.createElementNS === 'function';
    this.paintedPlanets = hasDocumentTextureLoader || opts.textureLoader
      ? new PaintedPlanets(opts.textureLoader || null, {
        renderer: this.renderer, fixedRingedPlanet: opts.fixedRingedPlanet,
        onTextureReady: (texture) => this._promotePaintedPlanet(texture),
      }) : null;
    // Regional far-sky plates. This used to be one unconditional TextureLoader call for the Helios
    // plate, resident in every sector including the four that never sampled it, and uploaded to the
    // GPU by whichever frame first drew it. Both are now bounded: see src/render/deepSkyPlates.js.
    this.paintedSky = null;            // the ACTIVE plate texture, or null
    this._paintedSkyReady = false;
    this._paintedSkyStrength = 0;
    this._paintedSkyArt = null;        // resolved { plate, strength, parallax } for this region
    this._paintedSkyAnchorX = 0;       // region-entry anchor: plate parallax is local and bounded
    this._paintedSkyAnchorZ = 0;
    this._paintedSkyAnchorPending = false;
    const deepSkyLoader = opts.textureLoader || (hasDocumentTextureLoader ? new THREE.TextureLoader() : null);
    const configureDeepSkyTexture = (prefix) => (texture, plate) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      // ClampToEdge, not Repeat. The sampler offset reaches past 1.0 at large world coordinates,
      // and a wrap there folds the far edge of the plate onto screen. Every plate is baked with
      // an edge fade back to its own floor, so clamping is invisible where wrapping was a seam.
      texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
      // Anisotropic sampling for the shallow grazing angle these plates are viewed at: 4x where
      // the GPU supports it, floored at 1 (three reports 0 without the ext) and clamped to the
      // driver maximum. Same clamp precedent as _makeRT below.
      texture.anisotropy = 1;
      try {
        const maxAniso = this.renderer && this.renderer.capabilities
          ? this.renderer.capabilities.getMaxAnisotropy() : 1;
        texture.anisotropy = Math.max(1, Math.min(4, maxAniso || 1));
      } catch (_) { /* anisotropy optional */ }
      texture.name = `${prefix}_${plate.id}`;
    };
    this.deepSkyPlates = new DeepSkyPlateResidency({
      loader: deepSkyLoader,
      renderer: this.renderer,
      state: this.state,
      configure: configureDeepSkyTexture('DeepSkyPlate'),
    });
    // §22.5 C6 — the sector's baked sky BASE (profile background.sky), a separate bounded channel
    // from the accent plates above: the backdrop replaces the procedural composite under the
    // accent plate and the live star/body draws. Same bounded-residency contract: at most one
    // active base plus one incoming, upload gated on a frame with room.
    this.skyBase = null;               // the ACTIVE base texture, or null
    this._skyBaseStrength = 0;
    this._skyBaseArt = null;           // resolved { plate, strength, parallax } for this region
    this.deepSkyBases = new DeepSkyPlateResidency({
      loader: deepSkyLoader,
      renderer: this.renderer,
      state: this.state,
      configure: configureDeepSkyTexture('DeepSkyBase'),
    });
    // Shared sprite materials, one per baked texture — never disposed during flight. Disposing a
    // sprite material releases the shared sprite GL program once its last user dies; the next
    // impostor spawn then re-links it inside renderBufferDirect (a 50-300 ms draw-time stall).
    // noDispose matches the materialLibrary/visualFactory shared-material pattern; real disposal
    // happens only in dispose() at module teardown.
    this._spriteMatCache = new Map();
    this._installPlanetWarmSprite();
    this._cometMat = null;
    this._cometTex = null;
    this.planetCacheOrder = [];
    // Must comfortably exceed the number of distinct planets a travel session revisits, or the LRU
    // thrashes and every grid crossing re-bakes a 512² procedural planet on the GPU mid-flight.
    this.maxPlanetCache = 16;
    this.heroPlacement = [];
    this._lastPlanetGX = null; this._lastPlanetGZ = null;
    this._lastWormGX = null; this._lastWormGZ = null;
    // Deferred-nebula admission bookkeeping (see _pumpDeferredNebulaBake / _spawnWormhole):
    // late-frame skip counters for the budgeted promotion, plus a wormhole spec whose spawn is
    // waiting on the L1 tile bake rather than stalling its own presented frame.
    this._nebulaBakeSkips = 0;
    this._wormholeBakeSkips = 0;
    this._deferredWormhole = null;

    // ---- bake rig -----------------------------------------------------------------
    this.bakeScene = new THREE.Scene();
    this.bakeCam = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.1, 10);
    // Planet hero admission may happen during an ordinary-flight grid crossing. Keep its exact
    // bake material alive for the background lifetime so Three retains the compiled program; a
    // create/render/dispose cycle here otherwise releases the only owner and re-links on the next
    // uncached planet draw.
    this._planetBakeEmission = new THREE.Color();
    this._planetBakeMaterial = this._createPlanetBakeMaterial();
    this.bakePlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this._planetBakeMaterial);
    this.bakePlane.position.z = -1;
    this.bakeScene.add(this.bakePlane);
    if (!this.paintedPlanets) this._warmPlanetBakePipeline();

    this._measureGeometry();
    this.flareAtlas = this._bakeFlareAtlas();
    this.bakeTimer = 0;
    this.bakeAll();
    this._createStars();
    this._createFlares();
    this._createComet();
    // The fixed packet sky installs its authenticated sector immediately.
    // Provisional default-sector heroes must not choose the retained atlas.
    if (!this.paintedPlanets?.fixedRingedPlanet) this._refreshHeroes(true);
    this._publishOpeningSubmissionPackage();

    if (this.debug && typeof window !== 'undefined') {
      const bg = this;
      window.SF = window.SF || {};
      window.SF.bg = {
        rebake: (s) => bg.rebake(s),
        setPalette: (name) => bg.setPalette(name),
        setIntensity: (x) => bg.setIntensity(x),
        stats: () => bg.stats(),
        teleport: () => { bg._lastPlanetGX = null; bg._lastWormGX = null; },
        forceTier: (name) => { bg.tierOverride = name || null; const was = bg.tierName; bg._resolveTier(); if (bg.tierName !== was) { bg.bakeAll(); bg._rebuildStarsAndFlares(); bg._createComet(); bg._refreshHeroes(true); bg._publishOpeningSubmissionPackage(); } },
      };
    }
  }

  _resolveTier() {
    const state = this.state;
    const gpu = (state && state.render && state.render.gpu) || {};
    const particleQuality = (state && state.settings && state.settings.video && state.settings.video.particleQuality) || 'medium';
    let tier;
    if (this.tierOverride) {
      tier = this.tierOverride === 'default' ? 'high' : this.tierOverride;
    } else if (gpu.tier === 'software' || !!gpu.software || particleQuality === 'low') {
      tier = 'low';
    } else if (gpu.tier === 'integrated' || gpu.tier === 'unknown' || !gpu.tier) {
      // measured on Intel iGPU: full tier tips the frame over vsync (30fps lock); either
      // half alone holds 60 — so mid keeps the hero L1 tile crisp and trims the rest
      tier = 'mid';
    } else {
      tier = 'high';
    }
    this.tierName = tier;
    this.lowTier = tier === 'low';
    // per-layer bake sizes: L1 carries the nebula detail, L0/L2 tolerate half res
    this.bakeSizes = tier === 'low'
      ? { L0_void: 512, L1_nebula: 1024, L2_wisps: 512 }
      : tier === 'mid'
        ? { L0_void: 1024, L1_nebula: 2048, L2_wisps: 1024 }
        : { L0_void: 2048, L1_nebula: 2048, L2_wisps: 2048 };
    this.bakeSize = this.bakeSizes.L1_nebula; // L0 micro-star density keys off this
    // star counts look sparse relative to the wrap cell (sized for max zoom-out), so they
    // run higher than "visible stars": at default zoom only ~2-6% of the cell is on screen.
    // Counts sized for wrap cell (~18H); higher density so default zoom still shows clusters.
    this.starCount = tier === 'low' ? 6000 : tier === 'mid' ? 10000 : 16000;
    this.flareCount = tier === 'low' ? 36 : tier === 'mid' ? 56 : 72;
  }

  _publishOpeningSubmissionPackage() {
    if (!this.group) return null;
    const stats = typeof this.stats === 'function' ? this.stats() : {};
    const composition = this.backgroundComposition || {};
    const structure = this.backgroundStructure || {};
    const recipe = this.deepFieldRecipe || {};
    return stampOpeningSubmissionPackage(this.group, {
      schema: 'spaceface.spaceBackgroundProducerManifest.v1',
      producer: 'space-background',
      version: 1,
      seed: Number(this.seed) >>> 0,
      skySeed: Number(this.skySeed) >>> 0,
      tier: this.tierName || null,
      bakeSizes: this.bakeSizes || null,
      starCount: Number(this.starCount) || 0,
      flareCount: Number(this.flareCount) || 0,
      quadSize: Number(this.quadSize) || 0,
      structureId: structure.id || null,
      structureRecipeId: recipe.id || null,
      palette: this.currentPaletteName || null,
      sectorId: this._sectorId || null,
      composition: {
        planetChance: composition.planetChance,
        ringChance: composition.ringChance,
        wormholeChance: composition.wormholeChance,
        cometInterval: composition.cometInterval,
      },
      producerStats: {
        stars: Number(stats.stars) || 0,
        flares: Number(stats.flares) || 0,
        planets: Number(stats.planets) || 0,
        wormhole: stats.wormhole === true,
        structureMacro: stats.structureMacro === true,
        structureMacroMeshes: Number(stats.structureMacroMeshes) || 0,
        layerGeometries: Number(stats.layerGeometries) || 0,
      },
    }, {
      producer: 'space-background',
      assetId: this.group.userData.assetId || 'SPACE_BACKGROUND',
      replace: true,
    });
  }

  // Live re-tier entry point. renderer.js detects the GPU before constructing us, so its call right
  // after construction is a no-op safety net; this exists for an actual tier CHANGE (SF.bg.forceTier,
  // a future settings-driven quality switch). Rebuilds only if the tier actually changed.
  //
  // planetCache needs no explicit purge: _planetCacheKey carries tierName, so a live re-tier
  // simply stops matching the previous resolution's impostors and the LRU retires them. (A stale
  // cache used to bite every boot on a software renderer — the guessed 'mid' build baked 512²
  // planets and the cache kept them after the drop to 'low' — which the detect-first ordering
  // removes at its source.)
  applyGpuTier() {
    const was = this.tierName;
    this._resolveTier();
    if (this.tierName === was) return;
    this.bakeAll();
    this._rebuildStarsAndFlares();
    this._createComet();
    this._refreshHeroes(true);
    this._publishOpeningSubmissionPackage();
  }

  // ---- measured geometry: footprints, distances, pixel scale -----------------------
  _measureGeometry() {
    const cam = this.camera;
    // distance to play plane vs. layer planes through the view center → size correction
    const c0 = castToPlane(cam, 0, 0, 0, new THREE.Vector3());
    const distPlay = c0 ? cam.position.distanceTo(c0) : this.H;
    const heroPlaneY = this.bgY + HERO_DEPTH;
    const cH = castToPlane(cam, 0, 0, heroPlaneY, new THREE.Vector3());
    this.heroDist = cH ? cam.position.distanceTo(cH) : distPlay * 4;
    this.heroSizeK = this.heroDist / Math.max(1, distPlay);   // screen-fraction -> world multiplier

    // footprint on the deepest plane: cast the 4 screen corners, take the max extent.
    // zoomHeadroom covers max manual zoom plus dynamic speed/context zoom, shake, and lookahead.
    const camState = this.state && this.state.camera;
    const zoomNow = Math.max(45, (camState && Number.isFinite(camState.zoom)) ? camState.zoom : 88);
    const zoomHeadroom = (CAMERA_ZOOM_MAX * SPEED_ZOOM_MAX * (1 + CONTEXT_ZOOM_MAX)) / zoomNow;
    let ext = 0;
    const deepY = this.bgY + LAYER_DEFS[0].depth;
    for (const [nx, ny] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const p = castToPlane(cam, nx, ny, deepY, _hit);
      if (!p) continue;
      ext = Math.max(ext, Math.abs(p.x - cam.position.x), Math.abs(p.z - cam.position.z));
    }
    if (!(ext > 0)) ext = this.H * 8;
    this.quadSize = ext * 2 * Math.max(1.5, zoomHeadroom) * 1.35;

    // star/flare wrap cell: cover the actual footprint on both star planes at max zoom (with the
    // boost opening) plus the +Z window bias. Deriving it from the much deeper nebula quad would
    // over-size the star cell and force a needless 4-5x star-vertex increase at the 720 ceiling.
    const maxCamY = cam.position.y * zoomHeadroom * BOOST_CAMERA_ZOOM_TARGET;
    let starMaxX = 0;
    let starMaxZ = 0;
    for (const planeY of [this.bgY + STAR_DEPTH, this.bgY + STAR_DEPTH - DEEP_STAR_DROP]) {
      const growth = Math.max(1, (maxCamY - planeY) / Math.max(1e-6, cam.position.y - planeY));
      for (const [nx, ny] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const p = castToPlane(cam, nx, ny, planeY, _hit);
        if (!p) continue;
        starMaxX = Math.max(starMaxX, Math.abs(p.x - cam.position.x) * growth);
        starMaxZ = Math.max(starMaxZ, Math.max(0, p.z - cam.position.z) * growth);
      }
    }
    const starCoverage = Math.max(
      this.H * 18,
      starMaxX * 2 * 1.08,
      (starMaxZ / (0.5 + LOOK_BIAS_Z * 0.5)) * 1.08,
    );
    this.starCell = Math.ceil(starCoverage / 40) * 40;
    // Preserve the sky's on-screen density at its authored 330 WU chase ceiling: the wrap cell
    // grows with the manual zoom allowance, so the star population scales with cell area instead
    // of thinning out across the larger cell. Synthetic measurement overrides leave scale at 1.
    const referenceZoomHeadroom = (330 * SPEED_ZOOM_MAX * (1 + CONTEXT_ZOOM_MAX)) / zoomNow;
    const referenceQuadSize = ext * 2 * Math.max(1.5, referenceZoomHeadroom) * 1.35;
    const referenceCell = Math.max(this.H * 18, referenceQuadSize * 0.75);
    this.starDensityScale = Math.max(1, (this.starCell / referenceCell) ** 2);
    this.windowBiasZ = this.starCell * LOOK_BIAS_Z * 0.5;

    // pixel scale for point/flare sizing (recomputed per frame — dynamic resolution changes it)
    this.perspScale = this._computePerspScale();
    // star world-size per on-screen pixel at the star plane
    const starPlaneY = this.bgY + STAR_DEPTH;
    const cS = castToPlane(cam, 0, 0, starPlaneY, new THREE.Vector3());
    const starDist = cS ? cam.position.distanceTo(cS) : distPlay * 4;
    this.starPxToWorld = starDist / Math.max(1, this.perspScale);
  }

  _computePerspScale() {
    let bufH = 973;
    if (this.renderer) {
      readWorldRasterSize(this.renderer, this._dbs);
      if (this._dbs.y > 0) bufH = this._dbs.y;
    }
    const proj = this.camera.projectionMatrix.elements[5]; // 1/tan(fov/2)
    return 0.5 * bufH * (Number.isFinite(proj) && proj > 0 ? proj : 2.14);
  }

  // --------------------------------------------------------------------------
  // Baking
  // --------------------------------------------------------------------------
  _makeRT(size) {
    const rt = new THREE.WebGLRenderTarget(size, size, {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      depthBuffer: false,
      stencilBuffer: false,
    });
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    try {
      const maxAniso = this.renderer && this.renderer.capabilities
        ? this.renderer.capabilities.getMaxAnisotropy() : 1;
      rt.texture.anisotropy = Math.min(4, maxAniso || 1);
    } catch (_) { /* anisotropy optional */ }
    return rt;
  }

  // 1x1 stand-in for a nebula tile that no consumer can currently see. Carries the same wrap/filter
  // configuration as a real tile so every sampler stays valid and no shader branches on tile state;
  // it simply costs ~4 bytes instead of ~16 MB. Never rendered into: an unwritten target reads as
  // transparent black, which is exactly what the composite already produces at zero opacity.
  _makeStubRT() {
    const rt = new THREE.WebGLRenderTarget(1, 1, {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      generateMipmaps: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      depthBuffer: false,
      stencilBuffer: false,
    });
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    rt.isNebulaStub = true;
    return rt;
  }

  _makePlanetRT(size) {
    const rt = new THREE.WebGLRenderTarget(size, size, {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    return rt;
  }

  _createPlanetBakeMaterial() {
    return new THREE.ShaderMaterial({
      name: 'SpaceBackgroundPlanetBake',
      vertexShader: QUAD_VERT,
      fragmentShader: PLANET_FRAG,
      uniforms: {
        uSeed: { value: 0 },
        uType: { value: 1 },
        uLightDir: { value: new THREE.Vector2(1, 0) },
        uRing: { value: 0 },
        uRingTilt: { value: 0 },
        uColA: { value: new THREE.Color('#4c443c') },
        uColB: { value: new THREE.Color('#7a6c5e') },
        uColC: { value: new THREE.Color('#a89684') },
        uAtm: { value: new THREE.Color('#93a8b8') },
      },
      transparent: true,
    });
  }

  _configurePlanetBakeMaterial(spec) {
    if (!this._planetBakeMaterial) this._planetBakeMaterial = this._createPlanetBakeMaterial();
    if (!this._planetBakeEmission) this._planetBakeEmission = new THREE.Color();

    const pal = PALETTES[this.currentPaletteName];
    const uniforms = this._planetBakeMaterial.uniforms;
    const colA = uniforms.uColA.value;
    const colB = uniforms.uColB.value;
    const colC = uniforms.uColC.value;
    const atm = uniforms.uAtm.value;
    this._planetBakeEmission.set(pal.emission);

    if (spec.type === 'gas') {
      colA.set('#6b4226'); colB.set('#b3793f'); colC.set('#e8c088'); atm.set('#ffb070');
    } else if (spec.type === 'ice') {
      colA.set('#7d97b0'); colB.set('#b8d0e4'); colC.set('#eef6ff'); atm.set('#9fd4ff');
    } else {
      colA.set('#4c443c'); colB.set('#7a6c5e'); colC.set('#a89684'); atm.set('#93a8b8');
    }
    colB.lerp(this._planetBakeEmission, 0.12);
    colC.lerp(this._planetBakeEmission, 0.08);
    atm.lerp(this._planetBakeEmission, 0.18);

    uniforms.uSeed.value = (spec.seed % 1000) * 0.13;
    uniforms.uType.value = spec.type === 'gas' ? 0 : (spec.type === 'rocky' ? 1 : 2);
    uniforms.uLightDir.value.set(Math.cos(spec.lightAngle), Math.sin(spec.lightAngle));
    uniforms.uRing.value = spec.ring ? 1 : 0;
    uniforms.uRingTilt.value = spec.ringTilt || 0;
    return this._planetBakeMaterial;
  }

  _warmPlanetBakePipeline() {
    const renderer = this.renderer;
    if (!renderer || typeof renderer.render !== 'function' ||
        typeof renderer.getRenderTarget !== 'function' || typeof renderer.setRenderTarget !== 'function') {
      return false;
    }
    const target = this._makePlanetRT(1);
    try {
      const material = this._configurePlanetBakeMaterial({
        type: 'rocky', seed: 0, lightAngle: 0, ring: false, ringTilt: 0,
      });
      // Use the shipping bake path and render-target color contract. The 1x1 pixels are discarded;
      // the retained material keeps the exact linked program ready for later 256/512px admissions.
      this._bakeLayer(material, target);
      return true;
    } finally {
      target.dispose();
    }
  }

  _disposePlanetBakeMaterial() {
    if (!this._planetBakeMaterial) return;
    const material = this._planetBakeMaterial;
    this._planetBakeMaterial = null;
    material.dispose();
  }

  _bakeLayer(material, rt) {
    const renderer = this.renderer;
    const prev = renderer.getRenderTarget();
    // Write the shader output RAW into the target: no blending against the clear color,
    // and a fully transparent clear — otherwise every tile inherits the renderer's opaque
    // clear color as its "empty" area (planet sprites become dark rectangles, the L1 quad
    // goes opaque and hides L0 entirely).
    if (!this._prevClearColor) this._prevClearColor = new THREE.Color();
    renderer.getClearColor(this._prevClearColor);
    const prevAlpha = renderer.getClearAlpha();
    material.blending = THREE.NoBlending;
    material.depthTest = false;
    material.depthWrite = false;
    this.bakePlane.material = material;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(rt);
    renderer.render(this.bakeScene, this.bakeCam);
    renderer.setRenderTarget(prev);
    renderer.setClearColor(this._prevClearColor, prevAlpha);
  }

  _paletteColors(name) {
    const pal = PALETTES[name] || PALETTES.EMBER;
    const u = {};
    for (const k of ['void', 'haze', 'gas', 'emission', 'core', 'dust', 'accent']) {
      u[k] = new THREE.Color(pal[k] || pal.emission);
    }
    return u;
  }


  _structureKindCode(kind) {
    switch (kind) {
      case 'void': return 0;
      case 'sparse_wisps': return 1;
      case 'galactic_band': return 2;
      case 'ion_filaments': return 3;
      case 'dust_lanes': return 4;
      default: return 1;
    }
  }

  _nebulaBakeUniforms(p, bakeSeed, layer) {
    const st = this.backgroundStructure || resolveBackgroundStructure(null);
    const isL2 = layer === 'L2';
    // Sector-stable anchor: place phenomenon where the tilted camera looks (+Z bias).
    const ax = 0.28 + ((this.skySeed % 17) * 0.012);
    const ay = 0.62 + (((this.skySeed >> 3) % 11) * 0.008);
    return {
      uHaze: { value: p.haze }, uGas: { value: p.gas }, uEmission: { value: p.emission },
      uCore: { value: p.core }, uDust: { value: p.dust }, uAccent: { value: p.accent },
      uSeed: { value: bakeSeed + (isL2 ? 61.0 : 29.0) },
      uAlpha: { value: isL2 ? st.l2Alpha : st.l1Alpha },
      uWarp: { value: isL2 ? st.warp * 1.35 : st.warp },
      uDustAmt: { value: isL2 ? st.dustAmt * 0.18 : st.dustAmt },
      uRegion: { value: new THREE.Vector2(st.regionLo + (isL2 ? 0.04 : 0), Math.min(0.99, st.regionHi + (isL2 ? 0.04 : 0))) },
      uStructure: { value: this._structureKindCode(st.structureKind) },
      uBandCenter: { value: st.bandCenter },
      uBandWidth: { value: st.bandWidth },
      uBandAngle: { value: st.bandAngle },
      uMaxCoverage: { value: st.maxCoverage },
      uAnchor: { value: new THREE.Vector2(isL2 ? ax + 0.06 : ax, isL2 ? ay - 0.04 : ay) },
    };
  }

  bakeAll(paletteName = this.currentPaletteName) {
    const t0 = (typeof performance !== 'undefined') ? performance.now() : 0;
    this._disposeBakeTargets();
    this.currentPaletteName = PALETTES[paletteName] ? paletteName : 'EMBER';
    const p = this._paletteColors(this.currentPaletteName);
    // DUST P3a: the deep-space floor follows the sector palette's haze hue.
    deepToneFor(PALETTES[this.currentPaletteName], this._deepTone);
    const sizes = this.bakeSizes;
    const bakeSeed = (this.skySeed % 100000) * 0.001;

    // L0 — deep field base
    const l0 = this._makeRT(sizes.L0_void);
    const l0Mat = this._l0BakeMaterial || (this._l0BakeMaterial = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: L0_FRAG,
      uniforms: {
        uVoid: { value: p.void }, uHaze: { value: p.haze }, uCore: { value: p.core },
        uSeed: { value: bakeSeed + 17.0 },
        uResolution: { value: sizes.L0_void },
      },
    }));
    l0Mat.uniforms.uVoid.value.copy(p.void);
    l0Mat.uniforms.uHaze.value.copy(p.haze);
    l0Mat.uniforms.uCore.value.copy(p.core);
    l0Mat.uniforms.uSeed.value = bakeSeed + 17.0;
    l0Mat.uniforms.uResolution.value = sizes.L0_void;
    this._bakeLayer(l0Mat, l0);
    this.l0Target = l0;

    // L1/L2 — nebula tiles, baked only when something can actually see them.
    //
    // LAYER_COMPOSITE_FRAG multiplies both through the resolved sector opacity
    // (`l1.a * uNebulaOpacity`, `l2.a * uNebulaOpacity`), so at nebulaOpacity 0 the two mix() calls
    // are identities and the tiles contribute exactly zero pixels. All five shipped sector profiles
    // currently resolve to 0, which made this the single largest piece of pure waste in the bake:
    // full-resolution tile residency plus the dominant share of bakeAll's cost, re-paid on every
    // sector change, for output that is provably byte-identical without it.
    //
    // The capability is deliberately NOT removed. Authored l1Alpha/l2Alpha stay live in the
    // profiles, and _ensureNebulaBake() promotes the stubs to real tiles the instant a consumer
    // appears — either the opacity is raised, or a wormhole spawns (the wormhole samples uL1
    // directly and does NOT go through uNebulaOpacity, so it needs a real tile at zero opacity).
    // _pumpDeferredNebulaBake() runs that promotion one tile per budgeted frame AHEAD of the
    // consumer, so the first wormhole or opacity rise does not pay a full-res bake plus the
    // first NEBULA_FRAG link inside a presented frame; the consumers stay as last-resort
    // fallbacks for paths that outran the pump.
    // Deferral is tracked PER LAYER because the two tiles have different consumers: the wormhole
    // lens samples L1 only. Promoting both for a wormhole would hand back the larger half of the
    // saving for a tile nothing reads.
    const nebulaVisible = this.nebulaOpacity > 0;
    // While the boot shell's movie is the picture, never bake the full-res nebula tiles
    // inline: one tile is a monster-shader first-use link plus a 2048² draw that froze the
    // intro for seconds. Keep the stubs pending; the per-frame pump promotes them (one
    // tile per admitted frame) once the shell is gone.
    const deferNebulaToPump = nebulaVisible && bootShellPacingActive();
    this._nebulaBakePending = { L1: !nebulaVisible || deferNebulaToPump, L2: !nebulaVisible || deferNebulaToPump };
    this.l1Target = (nebulaVisible && !deferNebulaToPump)
      ? this._bakeNebulaTarget(p, bakeSeed, 'L1', sizes.L1_nebula)
      : this._makeStubRT();
    this.l2Target = (nebulaVisible && !deferNebulaToPump)
      ? this._bakeNebulaTarget(p, bakeSeed, 'L2', sizes.L2_wisps)
      : this._makeStubRT();

    this.bakeTimer = ((typeof performance !== 'undefined') ? performance.now() : 0) - t0;
    this._buildLayers();
    if (this.wormhole) {
      this.wormhole.material.uniforms.uL1.value = this.l1Target.texture;
      this.wormhole.material.uniforms.uColor.value.set(PALETTES[this.currentPaletteName].emission);
      this.wormhole.material.uniforms.uCore.value.set(PALETTES[this.currentPaletteName].core);
    }
  }

  // WebGL context restoration: render-target textures retain their CPU wrapper identity but lose
  // their GPU pixels. Refill those targets IN PLACE so every layer/planet material keeps the exact
  // authored texture reference. Never dispose or rebuild the visible graph here: its dispose
  // listeners were registered by the previous GL generation and deleting through the restored
  // context produces wrong-context errors.
  contextLossResources() {
    const resources = [
      this.l0Target,
      this.l1Target,
      this.l2Target,
      ...this.planetCache.values(),
      // The bake rig is intentionally off-scene. Expose its retained compiled resources so the
      // context-loss lifecycle can detach Three's old-context dispose listeners before reuse.
      this._planetBakeMaterial,
      this._l0BakeMaterial,
      this.bakePlane?.geometry,
      // These owners retain resources outside the visible layer graph: one active and one pending
      // deep-sky plate per channel, painted-planet atlas views, and the flare atlas.
      ...(this.deepSkyPlates?.contextLossResources?.() || []),
      ...(this.deepSkyBases?.contextLossResources?.() || []),
      ...(this.paintedPlanets?.contextLossResources?.() || []),
      this.flareAtlas,
    ].filter(Boolean);
    return [...new Set(resources)];
  }

  onContextRestore() {
    // WebGL programs are context-owned. Re-admit the retained planet program during restoration so
    // the first post-restore grid crossing cannot turn into another in-flight link stall.
    this._warmPlanetBakePipeline();
    const p = this._paletteColors(this.currentPaletteName);
    const sizes = this.bakeSizes;
    const bakeSeed = (this.skySeed % 100000) * 0.001;
    const entries = [
      [this.l0Target, new THREE.ShaderMaterial({
        vertexShader: QUAD_VERT,
        fragmentShader: L0_FRAG,
        uniforms: {
          uVoid: { value: p.void }, uHaze: { value: p.haze }, uCore: { value: p.core },
          uSeed: { value: bakeSeed + 17.0 },
          uResolution: { value: sizes.L0_void },
        },
      })],
      [this.l1Target, new THREE.ShaderMaterial({
        vertexShader: QUAD_VERT,
        fragmentShader: NEBULA_FRAG,
        uniforms: this._nebulaBakeUniforms(p, bakeSeed, 'L1'),
        transparent: true,
      })],
      [this.l2Target, new THREE.ShaderMaterial({
        vertexShader: QUAD_VERT,
        fragmentShader: NEBULA_FRAG,
        uniforms: this._nebulaBakeUniforms(p, bakeSeed, 'L2'),
        transparent: true,
      })],
    ];
    for (const [target, material] of entries) {
      // Deferred nebula stubs hold no pixels by design, so there is nothing to refill. Rendering a
      // full nebula into a 1x1 stand-in would burn a program link during restoration and write a
      // colour the composite immediately multiplies away.
      if (target && !target.isNebulaStub) this._bakeLayer(material, target);
      material.dispose(); // fresh restored-context material; safe to retire immediately
    }

    const activePlanetKeys = new Set();
    for (const planet of this.planets) {
      const spec = planet && planet.spec;
      if (!spec) continue;
      const key = this._planetCacheKey(spec);
      const target = this.planetCache.get(key);
      if (!target) continue;
      activePlanetKeys.add(key);
      this._renderPlanetTarget(target, spec);
    }
    // Inactive cached render-target pixels are gone and have no visible consumers. Drop only their
    // JS cache references (no dispose); a later hero spawn creates a fresh target in this context.
    for (const key of [...this.planetCache.keys()]) {
      if (!activePlanetKeys.has(key)) this.planetCache.delete(key);
    }
    this.planetCacheOrder = this.planetCacheOrder.filter((key) => activePlanetKeys.has(key));
  }

  // Full-resolution bake of one nebula tile. Shared by bakeAll, onContextRestore and the deferred
  // promotion path so all three produce byte-identical tiles from the same seed and palette.
  _bakeNebulaTarget(p, bakeSeed, layer, size) {
    const rt = this._makeRT(size);
    const mat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: NEBULA_FRAG,
      uniforms: this._nebulaBakeUniforms(p, bakeSeed, layer),
      transparent: true,
    });
    this._bakeLayer(mat, rt);
    mat.dispose();
    return rt;
  }

  // Promote deferred nebula stubs to real tiles and rewire every live consumer.
  //
  // Call before ANY code path that samples l1Target/l2Target outside the opacity-gated composite.
  // Pass 'L1' or 'L2' to promote just that tile; omit to promote both. Idempotent and cheap when
  // nothing is pending, so calling it defensively is correct.
  _ensureNebulaBake(only) {
    const pending = this._nebulaBakePending;
    if (!pending) return;
    // The boot shell's movie outranks this bake (see bakeAll): a forced promotion while the
    // shell is live is exactly the inline full-res stall the pump exists to avoid. The
    // pending flags stay set; the pump promotes after the shell is gone.
    if (bootShellPacingActive()) return;
    const wantL1 = pending.L1 && only !== 'L2';
    const wantL2 = pending.L2 && only !== 'L1';
    if (!wantL1 && !wantL2) return;

    const p = this._paletteColors(this.currentPaletteName);
    const bakeSeed = (this.skySeed % 100000) * 0.001;
    const sizes = this.bakeSizes;

    if (wantL1) {
      const stub = this.l1Target;
      this.l1Target = this._bakeNebulaTarget(p, bakeSeed, 'L1', sizes.L1_nebula);
      pending.L1 = false;
      // The composite holds its sampler on BOTH the layer descriptor and the material uniform.
      // A stale reference is invisible in review and surfaces only as a tile that never appears.
      if (this.layers && this.layers.length >= 2) this.layers[1].tex = this.l1Target.texture;
      if (this.layerMaterial) this.layerMaterial.uniforms.uL1.value = this.l1Target.texture;
      if (this.wormhole) this.wormhole.material.uniforms.uL1.value = this.l1Target.texture;
      if (stub) stub.dispose();
    }

    if (wantL2) {
      const stub = this.l2Target;
      this.l2Target = this._bakeNebulaTarget(p, bakeSeed, 'L2', sizes.L2_wisps);
      pending.L2 = false;
      if (this.layers && this.layers.length >= 3) this.layers[2].tex = this.l2Target.texture;
      if (this.layerMaterial) this.layerMaterial.uniforms.uL2.value = this.l2Target.texture;
      if (stub) stub.dispose();
    }
  }

  // Deferred nebula promotion, budgeted like the deep-sky plate upload: at most one tile per
  // admitted frame, and never started on a frame that is already late. L1 goes first — it is
  // the composite's dominant tile and the wormhole lens input. Consumers that force a decision:
  //   wormholeChance > 0 (or a deferred wormhole already waiting) → L1
  //   nebulaOpacity > 0 (a sector transition eased the veil in)    → L1 then L2
  // Without this a sector whose opacity rose kept sampling transparent stubs forever, and the
  // first wormhole in a suppressed-nebula sector paid the bake inside its spawn frame.
  _pumpDeferredNebulaBake() {
    const pending = this._nebulaBakePending;
    if (!pending || (!pending.L1 && !pending.L2)) return;
    // The tile bake waits through the title cinematic as well as the boot veil. The existing
    // frame budget below resumes normal promotion after both startup pictures retire.
    if (!startupPictureRetired()) return;
    const opacityLive = this.nebulaOpacity > 0;
    const wormholeCapable = this.wormhole != null || this._deferredWormhole != null
      || !!(this.backgroundComposition && this.backgroundComposition.wormholeChance > 0);
    const wantL1 = pending.L1 && (opacityLive || wormholeCapable);
    const wantL2 = pending.L2 && opacityLive;
    if (!wantL1 && !wantL2) { this._nebulaBakeSkips = 0; return; }
    const lastPresentDtMs = this.state && this.state.render
      ? this.state.render.lastPresentDtMs : undefined;
    const gate = shouldStartHeavyAdmissionEventually(lastPresentDtMs, this._nebulaBakeSkips || 0);
    // A forced start still needs room on the forced wallet: the whole-tile
    // bake + program link must not land on a frame whose wallet is spent.
    // Forced-but-broke keeps the pending flag and the streak uncommitted.
    const startAllowed = gate.start && forcedFrameSpend() < FORCED_FRAME_BUDGET_MS;
    if (!startAllowed) {
      if (!gate.start) this._nebulaBakeSkips = gate.skippedCount;
      return;
    }
    this._nebulaBakeSkips = gate.skippedCount;
    // The consult that released this bake honored the forced wallet — debit
    // the measured span so sibling forced lanes read this frame as spent.
    const bakeStarted = (typeof performance !== 'undefined') ? performance.now() : 0;
    if (wantL1) this._ensureNebulaBake('L1');
    else if (wantL2) this._ensureNebulaBake('L2');
    noteForcedFrameSpend(Math.min(
      ((typeof performance !== 'undefined') ? performance.now() : 0) - bakeStarted,
      FORCED_FRAME_BUDGET_MS));
  }

  _disposeBakeTargets() {
    for (const t of [this.l0Target, this.l1Target, this.l2Target]) { if (t) t.dispose(); }
    this.l0Target = this.l1Target = this.l2Target = null;
  }

  _buildLayers() {
    if (this.layerMesh) this.group.remove(this.layerMesh);
    if (this.layerMaterial) this.layerMaterial.dispose();
    if (this.layerGeometry) this.layerGeometry.dispose();
    this.layers = [];
    this.layerMesh = null;
    this.layerMaterial = null;
    const targets = { L0_void: this.l0Target, L1_nebula: this.l1Target, L2_wisps: this.l2Target };

    this.layerGeometry = new THREE.PlaneGeometry(this.quadSize, this.quadSize);
    for (const def of LAYER_DEFS) {
      const tile = def.tileH * this.H;
      const size = this.quadSize;
      const tex = targets[def.name].texture;
      tex.repeat.set(size / tile, size / tile);
      // streamU/streamV: the integrated world-streaming phase (D7 band 2). Starting at 0 on a
      // rebuild is invisible because a rebuild only happens at a sector bake, which is already a
      // wholesale visual change.
      this.layers.push({
        mesh: null, tex, par: def.par, tile, def,
        offset: new THREE.Vector2(), streamU: 0, streamV: 0,
      });
    }

    const [l0, l1, l2] = this.layers;
    this.layerMaterial = new THREE.ShaderMaterial({
      vertexShader: LAYER_COMPOSITE_VERT,
      fragmentShader: LAYER_COMPOSITE_FRAG,
      uniforms: {
        uL0: { value: l0.tex },
        uL1: { value: l1.tex },
        uL2: { value: l2.tex },
        uPaintedSky: { value: this.paintedSky || l0.tex },
        uPaintedSkyNext: { value: this.paintedSky || l0.tex },
        uPaintedSkyStrength: { value: this._paintedSkyStrength },
        uPaintedSkyBlend: { value: 0 },
        uPaintedSkyOffset: { value: new THREE.Vector2() },
        uPaintedSkyScale: { value: new THREE.Vector2(0.88, 0.88) },
        uPaintedSkySat: { value: this._paintedSkyArt?.saturation ?? 1 },
        uSkyBase: { value: this.skyBase || l0.tex },
        uSkyBaseLift: { value: new THREE.Vector3(...(DEEP_SKY_PLATES[this.deepSkyBases?.readyId]?.lift || [])) },
        uSkyBaseStrength: { value: this._skyBaseStrength || 0 },
        uSkyBaseOffset: { value: new THREE.Vector2() },
        uSkyBaseScale: { value: new THREE.Vector2(0.88, 0.88) },
        uRepeat0: { value: new THREE.Vector2(this.quadSize / l0.tile, this.quadSize / l0.tile) },
        uRepeat1: { value: new THREE.Vector2(this.quadSize / l1.tile, this.quadSize / l1.tile) },
        uRepeat2: { value: new THREE.Vector2(this.quadSize / l2.tile, this.quadSize / l2.tile) },
        uOffset0: { value: l0.offset },
        uOffset1: { value: l1.offset },
        uOffset2: { value: l2.offset },
        uGroupOrigin: { value: this.group.position.clone() },
        uDepths: { value: new THREE.Vector3(l0.def.depth, l1.def.depth, l2.def.depth) },
        uPlaneSize: { value: this.quadSize },
        uBiasZ: { value: this.quadSize * 0.14 },
        uTintA: { value: this._tintA },
        uTintB: { value: this._tintB },
        uNebulaOpacity: { value: this.nebulaOpacity },
        uDeepTone: { value: this._deepTone },
        uDeepGain: { value: DUST_DEEP_TONE_GAIN },
      },
      transparent: false,
      blending: THREE.NoBlending,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: true,
    });
    const mesh = new THREE.Mesh(this.layerGeometry, this.layerMaterial);
    mesh.name = 'L0-L2_deep-field-composite';
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = l0.def.depth;
    // bias the quad toward where the tilted camera actually looks (+Z, it never yaws)
    mesh.position.z = this.quadSize * 0.14;
    mesh.renderOrder = -95;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    this.layerMesh = mesh;
    for (const layer of this.layers) layer.mesh = mesh;
  }

  _createArtCanvas(width, height) {
    if (this.createCanvas) return this.createCanvas(width, height);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  // --------------------------------------------------------------------------
  // Flare atlas (canvas — compact Airy-like core plus restrained anisotropic lens response).
  // --------------------------------------------------------------------------
  _bakeFlareAtlas() {
    const c = this._createArtCanvas(256, 256);
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 256, 256);
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 104);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.08, 'rgba(255,255,255,0.72)');
    g.addColorStop(0.22, 'rgba(255,255,255,0.20)');
    g.addColorStop(0.52, 'rgba(255,255,255,0.025)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(128, 128, 104, 0, Math.PI * 2); ctx.fill();
    // One long, low-energy lens axis and one much shorter cross-axis replace the repeated large
    // four-spike crosses. Per-instance rotation below prevents a wallpaper of identical symbols.
    const drawSpike = (angle, length, width, alpha) => {
      ctx.save();
      ctx.translate(128, 128);
      ctx.rotate(angle);
      const sg = ctx.createLinearGradient(0, 0, length, 0);
      sg.addColorStop(0, `rgba(255,255,255,${alpha})`);
      sg.addColorStop(0.42, `rgba(255,255,255,${alpha * 0.22})`);
      sg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.moveTo(0, -width); ctx.lineTo(length, 0); ctx.lineTo(0, width); ctx.closePath();
      ctx.fill();
      ctx.restore();
    };
    drawSpike(0, 116, 1.25, 0.18);
    drawSpike(Math.PI, 116, 1.25, 0.18);
    drawSpike(Math.PI / 2, 44, 0.75, 0.07);
    drawSpike(-Math.PI / 2, 44, 0.75, 0.07);
    ctx.strokeStyle = 'rgba(255,255,255,0.055)';
    ctx.lineWidth = 1;
    for (const radius of [34, 57]) {
      ctx.beginPath(); ctx.arc(128, 128, radius, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  // The inputs that decide the star field's arrays: everything except the two world-size scales
  // (starPxToWorld, and the camera-dependent deep-plane scale), which _createStars applies when it
  // adopts the arrays. The key names a field exactly, so a prepared field is only ever adopted by
  // the entry that would have built the very same one.
  _starFieldPlan(skySeed = this.skySeed, structure = this.backgroundStructure, recipe = this.deepFieldRecipe) {
    const st = structure || resolveBackgroundStructure(null);
    const densityScale = Number.isFinite(this.starDensityScale) && this.starDensityScale > 0
      ? this.starDensityScale : 1;
    const count = Math.max(200, Math.floor(this.starCount * st.starDensity * densityScale));
    // Haze-star tier: a tail of very faint sub-pixel stars reserved in the SAME typed arrays and
    // drawn by the SAME Points call, so L3's draw count is unchanged. Medium+ tiers only - low
    // tier reserves none and its allocation stays identical to the shipped field.
    const faintCount = this.lowTier ? 0 : Math.max(2048, Math.round(2048 * densityScale));
    // DUST P3a — deep star floor. The star plane foreshortens under the tilted chase camera:
    // uniform world density projects into ~1/d^2 screen density, which collapses toward the
    // nadir. Default flight captures measured the near half of the frame at effectively zero
    // visible stars (0.00-0.14% bright pixels, bottom bands) while the far half kept its field.
    // A second population on a plane DEEP_STAR_DROP below the shipped star plane tiles the SAME
    // wrap cell in the SAME Points draw (no new pass) and redensifies exactly where the shallow
    // plane thins, because the same screen pixel samples ~(deepDist/nearDist)^2 more world area
    // down there. Faint and low-parallax so it reads as depth, not a second starfield.
    // DUST P3 (2026-11-01 gate follow-up): the count is now sized by the cell AREA, not fixed.
    // The wrap cell tracks the zoom-headroom geometry (H*18 .. quadSize*0.75 — measured up to
    // ~5900 wu in flight), and a fixed 2300-3000 over that area still left the nadir half of
    // default frames at 0-1 deep stars per ~120x112 px screen cell (probe: bottom rows 0-1 vs
    // top rows 3-8) — the banded starless floor the look gate rejected. ~4.8e-4/wu^2 puts 4-6
    // faint points in the WORST bottom-row cell at the default chase zoom; tiers cap the
    // vertex load (one Points draw either way).
    const cell = this.starCell;
    const deepArea = cell * cell;
    const deepCount = this.lowTier
      ? Math.max(1024, Math.min(Math.round(3584 * densityScale), Math.round(deepArea * 2.4e-4)))
      : Math.min(
        Math.round((this.tierName === 'mid' ? 11000 : 16000) * densityScale),
        Math.round(deepArea * 4.8e-4),
      );
    // gaussian clusters give the 6:1 dense/sparse contrast; a floor keeps voids from being empty
    const clusterRnd = mulberry32(skySeed + 202);
    const clusters = [];
    const nClusters = st.clusterCount;
    for (let i = 0; i < nClusters; i++) {
      clusters.push({
        x: (clusterRnd() - 0.5) * cell,
        z: (clusterRnd() - 0.5) * cell,
        r: this.H * (0.5 + clusterRnd() * 1.6),
        strength: (0.55 + clusterRnd() * 0.65) * st.clusterStrength,
      });
    }
    // Authored stellar associations establish sector composition independently from color.
    // A randomized low-frequency blob layout made unrelated sectors read as the same sky tinted
    // differently; the recipe owns the visible density knots and deliberate negative-space corridor.
    const rec = recipe || resolveDeepFieldStructureRecipe(st);
    for (const association of rec.starAssociations || []) {
      clusters.push({
        x: cell * association.x,
        z: cell * association.z,
        r: this.H * association.radiusH,
        strength: association.strength * st.clusterStrength,
        authored: true,
      });
    }
    const lowTier = !!this.lowTier;
    const plan = { skySeed, count, faintCount, deepCount, cell, voidFloor: st.voidFloor, lowTier, clusters, key: '' };
    plan.key = JSON.stringify([skySeed, count, faintCount, deepCount, cell, st.voidFloor, lowTier,
      clusters.map((c) => [c.x, c.z, c.r, c.strength])]);
    return plan;
  }

  /**
   * HITCH-HUNT-2. The first sector entry of a session builds the whole star field (34k stars on
   * the high tier) inside the launch press's task: ~150 ms of a 386 ms freeze between "Launch
   * round 1" and the loading picture. Everything that field depends on is known at the title, so
   * the title builds it ahead in idle time — small slices, never inside a busy frame — and the
   * entry adopts the finished arrays. A sector, profile or tier that was not prepared (or a press
   * faster than the idle time) builds now exactly as before. Only the first entry ever builds a
   * field from a sector (later entries ease the palette), so nothing is prepared after it.
   */
  prepareSectorStars(sectorId, visualProfile = null) {
    if (!sectorId || this._sectorId != null) return false;
    const id = String(sectorId);
    const skySeed = (this.seed ^ hash32(id)) >>> 0;
    const structure = resolveBackgroundStructure(visualProfile);
    const recipe = withSectorLandmark(resolveDeepFieldStructureRecipe(structure), id);
    const plan = this._starFieldPlan(skySeed, structure, recipe);
    const jobs = this._starPrepJobs || (this._starPrepJobs = new Map());
    if (jobs.has(plan.key)) return true;
    if (jobs.size >= STAR_PREP_MAX_JOBS) return false;
    jobs.set(plan.key, { iter: starFieldSteps(plan), field: null });
    this._scheduleStarPrep();
    return true;
  }

  /** Advance the prepared fields for up to budgetMs. True while work remains. */
  pumpStarPrep(budgetMs = STAR_PREP_SLICE_MS) {
    const jobs = this._starPrepJobs;
    if (!jobs || !jobs.size) return false;
    if (this._sectorId != null) { jobs.clear(); return false; }
    const started = starPrepNow();
    for (const job of jobs.values()) {
      while (!job.field) {
        const step = job.iter.next();
        if (step.done) job.field = step.value;
        else if (starPrepNow() - started >= budgetMs) return true;
      }
    }
    return false;
  }

  _scheduleStarPrep() {
    if (this._starPrepScheduled) return;
    const host = globalThis;
    const self = this;
    const ric = typeof host.requestIdleCallback === 'function' ? host.requestIdleCallback.bind(host) : null;
    const tick = (deadline) => {
      this._starPrepScheduled = false;
      let budget = STAR_PREP_SLICE_MS;
      try {
        if (deadline && typeof deadline.timeRemaining === 'function') {
          budget = Math.max(1, Math.min(STAR_PREP_SLICE_MS, deadline.timeRemaining() - 1));
        }
      } catch (_) { budget = STAR_PREP_SLICE_MS; }
      if (this.pumpStarPrep(budget)) this._scheduleStarPrep();
    };
    this._starPrepScheduled = true;
    const legacy = () => {
      if (ric) { ric(tick); return; }
      if (typeof host.setTimeout === 'function') {
        const timer = host.setTimeout(tick, 16);
        if (timer && typeof timer.unref === 'function') timer.unref();
        return;
      }
      self._starPrepScheduled = false;
    };
    // While the title dwell runner runs it spends this slice inside its own 4 ms tick, not on an
    // idle callback of its own; on hand-over the slice goes back to the idle path.
    if (starPrepIntake && starPrepIntake(tick, legacy)) return;
    legacy();
  }

  // The prepared field for this plan, finished now if its slices had not completed; null when
  // nothing matching was prepared. Every prepared field is released either way: only the first
  // sector entry builds stars from a sector, so none can be used later.
  _takePreparedStarField(plan) {
    const jobs = this._starPrepJobs;
    if (!jobs || !jobs.size) return null;
    const job = jobs.get(plan.key) || null;
    jobs.clear();
    if (!job) return null;
    return job.field || runStarFieldSteps(job.iter);
  }

  // --------------------------------------------------------------------------
  // L3 — stars
  // --------------------------------------------------------------------------
  _createStars() {
    const plan = this._starFieldPlan();
    const prepared = this._takePreparedStarField(plan);
    const field = prepared || runStarFieldSteps(starFieldSteps(plan));
    this.starFieldSource = prepared ? 'prepared' : 'built';
    const { accepted, faintCount, deepCount, positions, colors, unitSizes, pars, bases, twinklePhase, twinkleSpeed } = field;
    const cell = plan.cell;
    // World-size per pixel at the deep plane: sizes must scale by the distance ratio or the
    // deeper stars would render ~3x smaller than intended (the vertex shader divides by
    // view-space z, which grew by the same drop). Camera-dependent, so it is applied here at
    // adoption and never baked into a prepared field.
    let deepPxToWorld = this.starPxToWorld * 2.3;
    if (deepCount > 0 && this.camera && this.camera.isCamera) {
      const deepY = this.bgY + STAR_DEPTH - DEEP_STAR_DROP;
      const cD = castToPlane(this.camera, 0, 0, deepY, new THREE.Vector3());
      const starPlaneY = this.bgY + STAR_DEPTH;
      const cS = castToPlane(this.camera, 0, 0, starPlaneY, new THREE.Vector3());
      if (cD && cS) {
        const ratio = this.camera.position.distanceTo(cD) / Math.max(1, this.camera.position.distanceTo(cS));
        if (Number.isFinite(ratio) && ratio > 0.5 && ratio < 12) deepPxToWorld = this.starPxToWorld * ratio;
      }
    }
    const sizes = new Float32Array(unitSizes.length);
    const shallowEnd = accepted + faintCount;
    for (let i = 0; i < shallowEnd; i++) sizes[i] = unitSizes[i] * this.starPxToWorld;
    const deepEnd = shallowEnd + deepCount;
    for (let i = shallowEnd; i < deepEnd; i++) sizes[i] = unitSizes[i] * deepPxToWorld;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aPar', new THREE.BufferAttribute(pars, 1));
    geo.setAttribute('aBase', new THREE.BufferAttribute(bases, 1));
    geo.setAttribute('aTwinklePhase', new THREE.BufferAttribute(twinklePhase, 1));
    geo.setAttribute('aTwinkleSpeed', new THREE.BufferAttribute(twinkleSpeed, 1));
    geo.setDrawRange(0, accepted + faintCount + deepCount);

    const mat = new THREE.ShaderMaterial({
      vertexShader: STAR_VERT,
      fragmentShader: STAR_FRAG,
      uniforms: {
        uCamPos: { value: new THREE.Vector2(0, 0) },
        uCellSize: { value: cell },
        uWindowBias: { value: new THREE.Vector2(0, this.windowBiasZ) },
        uTime: { value: 0 },
        uTint: { value: this._starTint },
        uIntensity: { value: this.bgIntensity },
        uPerspScale: { value: this.perspScale },
        // Inert defaults: stretch 1.0 is "no smear", so a freshly built starfield renders exactly
        // as it did before this cue existed until update() raises it.
        uFlowWorld: { value: new THREE.Vector2(0, 1) },
        uSmearStretch: { value: 1 },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      fog: false,
    });
    const pts = new THREE.Points(geo, mat);
    pts.name = 'L3_stars';
    pts.frustumCulled = false;
    pts.renderOrder = -80;
    pts.position.y = STAR_DEPTH;
    this.group.add(pts);
    this.stars = { pts, mat, count: accepted + faintCount + deepCount, cell };
  }

  // --------------------------------------------------------------------------
  // L4 — hero flares
  // --------------------------------------------------------------------------
  _createFlares() {
    const stF = this.backgroundStructure || resolveBackgroundStructure(null);
    const count = Math.max(4, Math.floor(this.flareCount * stF.flareDensity));
    const cell = this.starCell;
    const colors = new Float32Array(count * 3);
    const sizesPx = new Float32Array(count);
    const pars = new Float32Array(count);
    const rotations = new Float32Array(count);
    const rnd = mulberry32(this.skySeed + 303);
    const tmp = new THREE.Color();
    const white = new THREE.Color(1, 1, 1);

    const geo = new THREE.PlaneGeometry(2, 2);
    const mat = new THREE.ShaderMaterial({
      vertexShader: FLARE_VERT,
      fragmentShader: FLARE_FRAG,
      uniforms: {
        uMap: { value: this.flareAtlas },
        uCamPos: { value: new THREE.Vector2(0, 0) },
        uCellSize: { value: cell },
        uWindowBias: { value: new THREE.Vector2(0, this.windowBiasZ) },
        uPerspScale: { value: this.perspScale },
        uTint: { value: this._starTint },
        uIntensity: { value: this.bgIntensity },
        uFlowWorld: { value: new THREE.Vector2(0, 1) },
        uSmearStretch: { value: 1 },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      fog: false,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      dummy.position.set((rnd() - 0.5) * cell, 0, (rnd() - 0.5) * cell);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      pickBlackbody(rnd, tmp);
      // hero stars trend hotter/whiter — mix toward white
      tmp.lerp(white, 0.35);
      colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
      sizesPx[i] = 7 + Math.pow(rnd(), 2) * 12;    // 7..19 px, rare punctuation not screen symbols
      pars[i] = 0.24 + rnd() * 0.21;               // near-depth range
      rotations[i] = rnd() * Math.PI;
    }
    geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(colors, 3));
    geo.setAttribute('aSizePx', new THREE.InstancedBufferAttribute(sizesPx, 1));
    geo.setAttribute('aPar', new THREE.InstancedBufferAttribute(pars, 1));
    geo.setAttribute('aRotation', new THREE.InstancedBufferAttribute(rotations, 1));

    mesh.name = 'L4_flares';
    mesh.frustumCulled = false;
    mesh.renderOrder = -75;
    mesh.position.y = STAR_DEPTH + 1;
    mesh.instanceMatrix.needsUpdate = true;
    this.group.add(mesh);
    this.flares = { mesh, mat, cell };
  }

  _rebuildStarsAndFlares() {
    if (this.stars) {
      this.group.remove(this.stars.pts);
      this.stars.pts.geometry.dispose();
      this.stars.mat.dispose();
    }
    if (this.flares) {
      this.group.remove(this.flares.mesh);
      this.flares.mesh.geometry.dispose();
      this.flares.mat.dispose();
    }
    this._createStars();
    this._createFlares();
  }

  // --------------------------------------------------------------------------
  // L5 — hero objects. Hashed on grids in PARALLAX-SCALED background space so
  // placement is stable and heroes keep arriving forever. Render offset for a
  // hero at bg-coord b is simply (b - camPos*par) — correct parallax by construction.
  // --------------------------------------------------------------------------
  _refreshHeroes(force = false) {
    const planetCellW = this.H * 5.0;
    const wormCellW = this.H * 7.0;
    const pgx = Math.floor((this.camX * PLANET_PAR) / planetCellW);
    const pgz = Math.floor((this.camZ * PLANET_PAR) / planetCellW);
    const wgx = Math.floor((this.camX * WORM_PAR) / wormCellW);
    const wgz = Math.floor((this.camZ * WORM_PAR) / wormCellW);
    if (!force && pgx === this._lastPlanetGX && pgz === this._lastPlanetGZ &&
        wgx === this._lastWormGX && wgz === this._lastWormGZ) return;
    this._lastPlanetGX = pgx; this._lastPlanetGZ = pgz;
    this._lastWormGX = wgx; this._lastWormGZ = wgz;
    // A forced rebuild (rebake, palette switch, re-tier, initial sector) re-derives hero
    // placement from the new seed/composition; a wormhole spec parked under the old one is stale.
    if (force) this._deferredWormhole = null;

    const windowR = this.quadSize * 0.5;
    // Membership changes may introduce candidates; they must never replace a still-visible
    // landmark (including when only the unrelated wormhole grid changes). Retire offscreen.
    for (let i = this.planets.length - 1; i >= 0; i--) {
      const p = this.planets[i];
      const margin = p.sprite.scale.x;
      if (!force && Math.abs(p.spec.bx - this.camX * PLANET_PAR) < windowR + margin
          && Math.abs(p.spec.bz - this.camZ * PLANET_PAR) < windowR + margin) continue;
      this.group.remove(p.sprite);
      this.planets.splice(i, 1);
    }
    if (this.wormhole && (force
        || Math.abs(this.wormhole.spec.bx - this.camX * WORM_PAR) > windowR * 1.2
        || Math.abs(this.wormhole.spec.bz - this.camZ * WORM_PAR) > windowR * 1.2)) {
      this.group.remove(this.wormhole.mesh);
      this.wormhole.mesh.geometry.dispose();
      this.wormhole.material.dispose();
      this.wormhole = null;
    }

    const list = [];

    // A sector may declare one signature celestial anchor. It is fixed in parallax-space when the
    // sector is entered (not camera-locked), so it provides memorable geography and then recedes
    // naturally during travel. Procedural heroes remain the infinite continuation beyond it.
    if (this._signatureHeroAnchor) list.push(this._signatureHeroAnchor);

    // planets
    for (let cx = pgx - 2; cx <= pgx + 2; cx++) {
      for (let cz = pgz - 2; cz <= pgz + 2; cz++) {
        const h = hash32(`p:${cx},${cz}:${this.skySeed}`);
        const r = mulberry32(h);
        if (r() >= this.backgroundComposition.planetChance) continue;
        const bx = (cx + r()) * planetCellW;
        const bz = (cz + r()) * planetCellW;
        // A sector may restrict the procedural body grammar (planetTypes) — e.g. a debris belt
        // rolls only rocky planetoids so the clip-art ringed giant stays Helios's signature.
        const allowedTypes = this.backgroundComposition && this.backgroundComposition.planetTypes;
        const typeRoll = r();
        const type = allowedTypes && allowedTypes.length
          ? allowedTypes[Math.min(allowedTypes.length - 1, Math.floor(typeRoll * allowedTypes.length))]
          : (typeRoll < 0.45 ? 'gas' : (typeRoll < 0.80 ? 'rocky' : 'ice'));
        const giant = r() < 0.03;
        const frac = giant ? 0.34 : (0.09 + r() * 0.10);
        const seed = (r() * 99999) | 0;
        const lightAngle = r() * Math.PI * 2;
        const ring = type === 'gas' && r() < this.backgroundComposition.ringChance;
        const ringTilt = (r() - 0.5) * 0.9;
        list.push({ kind: 'planet', bx, bz, type, frac, seed, lightAngle, ring, ringTilt });
      }
    }
    // wormholes
    for (let cx = wgx - 2; cx <= wgx + 2; cx++) {
      for (let cz = wgz - 2; cz <= wgz + 2; cz++) {
        const h = hash32(`w:${cx},${cz}:${this.skySeed}`);
        const r = mulberry32(h);
        if (r() >= this.backgroundComposition.wormholeChance) continue;
        const bx = (cx + r()) * wormCellW;
        const bz = (cz + r()) * wormCellW;
        const frac = 0.11 + r() * 0.09;
        list.push({ kind: 'wormhole', bx, bz, frac });
      }
    }
    this.heroPlacement = list;
    this._admitHero();
  }

  // Approximate drawn body radius for a not-yet-spawned spec (world units at the hero plane).
  _specRadiusWorld(spec) {
    if (!spec || !Number.isFinite(spec.frac)) return 0;
    const k = Math.max(1.15, Number.isFinite(this.heroSizeK) ? this.heroSizeK : 1.15);
    if (spec.kind === 'wormhole') return spec.frac * this.H * k * 1.1;
    if (spec.arrival) return spec.arrival.diameter * 0.5 / 0.42;
    return spec.frac * this.H * k * 0.29 / 0.42;
  }

  // Project a hero body's world bounds through the live chase camera and answer whether any of
  // it touches the viewport. Harnesses without a camera keep the previous wide-window check as
  // the conservative fallback, so "offscreen" is still judged rather than assumed.
  _heroOnGlass(spec, par, radiusWorld) {
    if (!spec) return false;
    const cam = this.camera;
    if (!cam || !cam.isCamera) {
      const windowR = this.quadSize * 0.5;
      return Math.abs(spec.bx - this.camX * par) <= windowR
        && Math.abs(spec.bz - this.camZ * par) <= windowR;
    }
    const v = this._heroProjA || (this._heroProjA = new THREE.Vector3());
    const e = this._heroProjB || (this._heroProjB = new THREE.Vector3());
    const g = this.group ? this.group.position : { x: 0, y: 0, z: 0 };
    const r = Number.isFinite(radiusWorld) && radiusWorld > 0 ? radiusWorld : 0;
    // During bridged updates the rig is temporarily global while the real camera stays local.
    // Sector/resize projections instead move both rig and camera global in the bridge.
    const localProjection = this._spaceBackgroundGlobalUpdate && !this._spaceBackgroundGlobalProjection;
    const gx = localProjection ? this.localCamX : g.x;
    const gz = localProjection ? this.localCamZ : g.z;
    v.set(gx + spec.bx - this.camX * par, g.y + HERO_DEPTH, gz + spec.bz - this.camZ * par);
    e.copy(v);
    const me = cam.matrixWorld.elements;
    e.x += me[0] * r; e.y += me[1] * r; e.z += me[2] * r;
    v.applyMatrix4(cam.matrixWorldInverse);
    if (v.z >= 0) return false;
    e.applyMatrix4(cam.matrixWorldInverse);
    v.applyMatrix4(cam.projectionMatrix);
    e.applyMatrix4(cam.projectionMatrix);
    if (!Number.isFinite(v.x) || !Number.isFinite(v.y)) return false;
    const rNdc = Math.hypot(e.x - v.x, e.y - v.y);
    return Math.abs(v.x) <= 1 + rNdc && Math.abs(v.y) <= 1 + rNdc;
  }

  _residentOnGlass() {
    for (const p of this.planets) {
      const r = p.sprite && p.sprite.scale ? p.sprite.scale.x * 0.5 : this._specRadiusWorld(p.spec);
      if (this._heroOnGlass(p.spec, PLANET_PAR, r) !== false) return true;
    }
    const w = this.wormhole;
    if (w && this._heroOnGlass(w.spec, WORM_PAR,
        Number.isFinite(w.radius) ? w.radius : this._specRadiusWorld(w.spec)) !== false) return true;
    return false;
  }

  _candidateVisible(spec) {
    if (!spec) return false;
    const par = spec.kind === 'planet' ? PLANET_PAR : WORM_PAR;
    return this._heroOnGlass(spec, par, this._specRadiusWorld(spec));
  }

  // The one shared slot: a parked deferred wormhole holds it only while its spec is on-glass,
  // a resident holds it while any of its body projects into the frame. Otherwise the signature
  // anchor wins when it actually intersects the frame, else the nearest projected-visible
  // candidate. An offscreen survivor is retired as the replacement lands, never while visible.
  _admitHero() {
    const deferred = this._deferredWormhole;
    if (deferred) {
      if (this._heroOnGlass(deferred, WORM_PAR, this._specRadiusWorld(deferred)) !== false) return;
      this._deferredWormhole = null;
    }
    if (this._residentOnGlass()) return;
    const sig = this._signatureHeroAnchor;
    let pick = this._candidateVisible(sig) ? sig : null;
    let pickDist = pick ? -1 : Infinity;
    for (const spec of this.heroPlacement || []) {
      if (spec === sig || !this._candidateVisible(spec)) continue;
      const par = spec.kind === 'planet' ? PLANET_PAR : WORM_PAR;
      const d = Math.hypot(spec.bx - this.camX * par, spec.bz - this.camZ * par);
      if (d < pickDist) { pickDist = d; pick = spec; }
    }
    if (!pick) return;
    this._clearResidentHeroes();
    if (pick.kind === 'planet') this._spawnPlanet(pick);
    else this._spawnWormhole(pick);
  }

  // Between grid crossings the camera still moves; at a bounded cadence re-check the projected
  // slot so a departed resident yields and an arriving candidate lands without a cell boundary.
  _reconcileHeroViewport() {
    const bound = (Number.isFinite(this.H) ? this.H : 96) * 0.5;
    const lx = Number.isFinite(this._heroVisCamX) ? this._heroVisCamX : this.camX - bound;
    const lz = Number.isFinite(this._heroVisCamZ) ? this._heroVisCamZ : this.camZ;
    const dx = this.camX - lx, dz = this.camZ - lz;
    if (dx * dx + dz * dz < bound * bound) return;
    this._heroVisCamX = this.camX; this._heroVisCamZ = this.camZ;
    this._admitHero();
  }

  // Remove every resident hero. The shared slot is one body wide, so admission of a replacement
  // starts by retiring whatever offscreen survivors the margin rules kept.
  _clearResidentHeroes() {
    for (const p of this.planets) this.group.remove(p.sprite);
    this.planets.length = 0;
    if (this.wormhole) {
      this.group.remove(this.wormhole.mesh);
      this.wormhole.mesh.geometry.dispose();
      this.wormhole.material.dispose();
      this.wormhole = null;
    }
  }

  // Shared sprite material per planet texture: identical program for every impostor, so
  // one cache entry per texture; all entries share (and pin) the single sprite GL program.
  // Compile the planet shader even on a launch without a planet. The touch
  // pass samples the map, so an empty Texture aborts the entire first picture.
  _installPlanetWarmSprite() {
    const map = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    map.name = 'L5_planet_GPU_warm_texture';
    map.colorSpace = THREE.SRGBColorSpace;
    map.needsUpdate = true;
    const sprite = new THREE.Sprite(this._getPlanetSpriteMaterial(map));
    sprite.name = 'L5_planet_GPU_warm';
    sprite.visible = false;
    sprite.frustumCulled = false;
    this.group.add(sprite);
    this._planetSpriteWarmTexture = map;
  }

  _getPlanetSpriteMaterial(tex) {
    // Lazy-init: focused tests build this module via Object.create(prototype) with no constructor.
    if (!this._spriteMatCache) this._spriteMatCache = new Map();
    let mat = this._spriteMatCache.get(tex);
    if (!mat) {
      mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        fog: false,
      });
      mat.dispose = () => {}; // cache-owned; the hero-clear path must not release the program
      const { paintedPlanet, paintedPlanetDiameter, paintedBodyDiameter, paintedRing } = tex.userData;
      const ringAngle = paintedRing?.angle || 0;
      mat.userData.sfPlanetStyle = {
        uPBandPhase: { value: -1 },
        uPLightDir: { value: new THREE.Vector2(1, 0) },
        uPDiscCenter: { value: new THREE.Vector2(...(paintedRing?.discCenter || [0.5, 0.5])) },
        uPDiscR: { value: paintedPlanet ? (paintedBodyDiameter || paintedPlanetDiameter) * 0.5 : 0 },
        uPRingCenter: { value: new THREE.Vector2(...(paintedRing?.ringCenter || [0.5, 0.5])) },
        uPRingAxis: { value: new THREE.Vector2(Math.cos(ringAngle), Math.sin(ringAngle)) },
        uPRingShape: { value: new THREE.Vector3(paintedRing?.opening, paintedRing?.innerRadius, paintedRing?.outerRadius) },
      };
      stylePlanetMaterial(mat);
      applyBackgroundMaterialDepth(mat);
      this._spriteMatCache.set(tex, mat);
    }
    return mat;
  }

  _promotePaintedPlanet(texture) {
    const planet = this.planets?.[0];
    if (!planet || planet.mat.map.userData.paintedPlanet) return;
    const painted = this.paintedPlanets.get(planet.spec);
    if (painted && painted.source === texture?.source) {
      this._applyPlanetMaterial(planet, this._getPlanetSpriteMaterial(painted));
    }
  }

  _sizePlanet(planet) {
    const { spec, sprite, mat } = planet;
    // Keep the authored diameter as the procedural fallback and painted quad trade places.
    const diameter = spec.arrival?.diameter ?? spec.frac * this.H * Math.max(1.15, this.heroSizeK) * 0.58;
    const quad = diameter / (mat.map.userData.paintedPlanetDiameter || 0.42);
    sprite.scale.set(quad, quad, 1);
    planet.radius = quad * 0.5;
  }

  _applyPlanetMaterial(planet, mat) {
    const { spec, sprite } = planet;
    const angle = Number.isFinite(spec.lightAngle) ? spec.lightAngle : 0;
    mat.userData.sfPlanetStyle.uPLightDir.value.set(Math.cos(angle), Math.sin(angle));
    mat.opacity = planet.mat?.opacity ?? 1;
    sprite.material = mat;
    planet.mat = mat;
    this._sizePlanet(planet);
    // Admit this sprite through the renderer's existing late pipeline lane. Queuing the whole
    // backdrop for one changed material can keep the cold sprite masked behind the sky cook.
    observePipelineAdmission(this.renderer?.userData?.spacefaceQueuePipelineAdmission?.(sprite));
  }

  _spawnPlanet(spec) {
    const texture = this._getPlanetTexture(spec);
    const mat = this._getPlanetSpriteMaterial(texture);
    const sprite = new THREE.Sprite(mat);
    const planet = { sprite, spec };
    sprite.name = 'L5_planet';
    // ...and the resident planet becomes a faint real light source (see the constructor note).
    if (this.planetLight) {
      this.planetLight.color.set(PLANET_LIGHT_COLORS[spec.type] || PLANET_LIGHT_COLORS.rocky);
    }
    sprite.renderOrder = -60;
    sprite.frustumCulled = false;
    sprite.position.y = HERO_DEPTH;
    sprite.position.x = spec.bx - this.camX * PLANET_PAR;
    sprite.position.z = spec.bz - this.camZ * PLANET_PAR;
    sprite.userData = spec;
    this.group.add(sprite);
    this._applyPlanetMaterial(planet, mat);
    this.planets.push(planet);
  }

  /** Dispose retired card or geometry macro structure. */
  _disposeStructureMacro() {
    if (this.structureCard) {
      this.group.remove(this.structureCard.mesh);
      this.structureCard.mesh.geometry.dispose();
      this.structureCard.material.dispose();
      this.structureCard = null;
    }
    if (this.structureMacro) {
      this.group.remove(this.structureMacro.group);
      for (const geo of this.structureMacro.geometries) geo.dispose();
      for (const mat of this.structureMacro.materials) mat.dispose();
      this.structureMacro = null;
    }
  }

  /**
   * Build a tapered ribbon strip along a spine with aAlong/aAcross attributes for
   * geometry-aware transverse feathering. Silhouette is mesh-authored.
   * Optional widthProfile(t, i) overrides linear half-width interpolation.
   */
  _buildTaperedRibbonGeometry(spine, halfWidthStart, halfWidthEnd, widthProfile = null) {
    const n = spine.length;
    if (n < 2) return new THREE.BufferGeometry();
    const positions = new Float32Array(n * 2 * 3);
    const along = new Float32Array(n * 2);
    const across = new Float32Array(n * 2);
    const indices = [];
    for (let i = 0; i < n; i++) {
      const p = spine[i];
      const prev = spine[Math.max(0, i - 1)];
      const next = spine[Math.min(n - 1, i + 1)];
      let tx = next.x - prev.x;
      let tz = next.z - prev.z;
      const tlen = Math.hypot(tx, tz) || 1;
      tx /= tlen; tz /= tlen;
      const nx = -tz;
      const nz = tx;
      const t = i / (n - 1);
      const hw = typeof widthProfile === 'function'
        ? widthProfile(t, i)
        : halfWidthStart + (halfWidthEnd - halfWidthStart) * t;
      const y = p.y || 0;
      positions[(i * 2) * 3] = p.x + nx * hw;
      positions[(i * 2) * 3 + 1] = y;
      positions[(i * 2) * 3 + 2] = p.z + nz * hw;
      positions[(i * 2 + 1) * 3] = p.x - nx * hw;
      positions[(i * 2 + 1) * 3 + 1] = y;
      positions[(i * 2 + 1) * 3 + 2] = p.z - nz * hw;
      along[i * 2] = t;
      along[i * 2 + 1] = t;
      across[i * 2] = 1;
      across[i * 2 + 1] = -1;
      if (i < n - 1) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aAlong', new THREE.BufferAttribute(along, 1));
    geo.setAttribute('aAcross', new THREE.BufferAttribute(across, 1));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  _makeRibbonMaterial(sheath, ridge, opacity, seed, style = 0) {
    return new THREE.ShaderMaterial({
      vertexShader: RIBBON_VERT,
      fragmentShader: RIBBON_FRAG,
      uniforms: {
        uSheath: { value: sheath.clone() },
        uRidge: { value: ridge.clone() },
        uOpacity: { value: opacity },
        uSeed: { value: seed },
        uStyle: { value: style },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: true,
    });
  }

  /**
   * Macro far-structure from explicit tapered ribbons + bounded subordinate dust.
   * Retires L1b card. Helios/void: no macro. Frontier ion: one asymmetric sheath +
   * at most one discontinuous subordinate filament (not dual parallel arcs).
   */
  _spawnStructureCard() {
    this._spawnMacroStructure();
  }

  _spawnMacroStructure() {
    this._disposeStructureMacro();
    const st = this.backgroundStructure || resolveBackgroundStructure(null);
    const recipe = this.deepFieldRecipe || resolveDeepFieldStructureRecipe(st);
    this.deepFieldRecipe = recipe;
    // Void/core recipes intentionally use stars + landmarks only. This is negative-space art
    // direction, not a missing or disabled layer.
    const hasRibbons = !!(recipe && recipe.ribbons && recipe.ribbons.length);
    const hasStructures = !!(recipe && recipe.structures && recipe.structures.length);
    if (!st || !recipe || (!hasRibbons && !hasStructures)) return;
    if (st.maxCoverage < 0.02) return;

    const group = new THREE.Group();
    group.name = `L1b_authored_${recipe.id}`;
    group.renderOrder = SPACE_BACKGROUND_GROUP_ORDER;
    group.userData.deepFieldRecipeId = recipe.id;
    const geometries = [];
    const materials = [];
    const H = this.H;
    // Recipe points are normalized source art. Keep the apparent scale below the old procedural
    // sheath, which routinely covered the top half of the frame and resembled a fog overlay.
    const scale = H * Math.max(1.24, this.heroSizeK * 0.38) * recipe.apparentScale;

    for (let si = 0; si < (recipe.ribbons || []).length; si++) {
      const ribbon = recipe.ribbons[si];
      const controls = ribbon.points.map((point) => new THREE.Vector3(
        point[0] * scale,
        point[1] * scale,
        point[2] * scale,
      ));
      // The recipe remains the editable source of truth; centripetal resampling removes visible
      // polygon elbows without allowing the curve to overshoot narrow gaps or fold back on itself.
      const curve = new THREE.CatmullRomCurve3(controls, false, 'centripetal', 0.5);
      const spine = curve.getPoints(Math.max(40, (controls.length - 1) * 6));
      const widthProfile = (t) => Math.max(scale * 0.0035,
        sampleAuthoredWidth(ribbon.widths, t) * scale);
      const geo = this._buildTaperedRibbonGeometry(spine, widthProfile(0), widthProfile(1), widthProfile);
      geo.userData.deepFieldRecipeId = recipe.id;
      geo.userData.deepFieldRibbonId = ribbon.id;
      geometries.push(geo);
      const mat = this._makeRibbonMaterial(
        new THREE.Color(ribbon.colors[0]),
        new THREE.Color(ribbon.colors[1]),
        Math.min(0.86, ribbon.opacity),
        (this.skySeed % 1000) * 0.01 + si * 1.37,
        ribbon.style,
      );
      mat.name = `SF_DeepField_${recipe.id}_${ribbon.id}`;
      mat.userData.deepFieldRecipeId = recipe.id;
      mat.userData.deepFieldRibbonId = ribbon.id;
      materials.push(mat);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `DeepField_${ribbon.id}`;
      mesh.renderOrder = -72;
      mesh.frustumCulled = false;
      group.add(mesh);
    }

    // ---- authored structure art, baked once ------------------------------------------------------
    // Independent review's background note, in every round, is that the frame has "almost no middle
    // layer", and its reference frames build one from DISTANT SOLID FORMS — wrecks, stations, broken
    // hulls — not from more particulate. Ribbons are thin dust and cannot supply that: a dust lane has
    // no silhouette.
    //
    // Each structure is authored art (see `deepFieldStructureArt.js`) rasterized ONCE into an
    // offscreen canvas and submitted as one textured quad. It reads as a distant object because it
    // OCCLUDES the starfield behind it and because its own lit/shadow planes describe a volume — not
    // because it glows. Cost is one quad and one cached texture per structure, and no per-frame
    // shading at all: the previous version shaded every structure pixel every frame.
    for (let ki = 0; ki < (recipe.structures || []).length; ki++) {
      const st2 = recipe.structures[ki];
      if (!st2 || !st2.art) continue;
      const tex = this._getStructureTexture(recipe, st2);
      if (!tex) continue;                        // headless/unknown art: degrade to ribbons only
      const sScale = scale * (Number.isFinite(st2.scale) ? st2.scale : 0.2);
      const quadH = sScale;
      const quadW = sScale * structureArtAspect(st2);
      const geo = new THREE.PlaneGeometry(quadW, quadH);
      // Deep field lies in the XZ plane. rotateX(+90) sends the quad's local +y to world +z (high in
      // frame) so the texture's top row is the object's top; the x mirror puts the canvas's right
      // edge on the screen's right, because world +x is screen-LEFT in this camera rig.
      geo.rotateX(Math.PI / 2);
      geo.scale(-1, 1, 1);
      const off = st2.offset || [0, 0];
      geo.translate(off[0] * scale, 0, off[1] * scale);
      geo.userData.deepFieldRecipeId = recipe.id;
      geo.userData.deepFieldStructureId = st2.id;
      geometries.push(geo);
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: Number.isFinite(st2.opacity) ? st2.opacity : 0.92,
        depthWrite: false,
        depthTest: true,
        // The mirrored quad flips face winding; a flat backdrop plate has no back face to hide.
        side: THREE.DoubleSide,
        // Double-sided TRANSPARENT materials are otherwise split into a back-face pass and a
        // front-face pass — two submissions per structure for no visual gain on a flat quad.
        forceSinglePass: true,
        fog: false,
      });
      mat.name = `SF_DeepFieldStructure_${recipe.id}_${st2.id}`;
      mat.userData.deepFieldRecipeId = recipe.id;
      mat.userData.deepFieldStructureId = st2.id;
      materials.push(mat);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `DeepFieldStructure_${st2.id}`;
      mesh.renderOrder = -71;                    // in front of the ribbons, still behind everything else
      mesh.frustumCulled = false;
      group.add(mesh);
    }

    group.position.y = STAR_DEPTH - 1.5;

    const par = recipe.parallax;
    const ndc = recipe.anchorNdc;
    let bx = this.camX * par + 0.2 * H;
    let bz = this.camZ * par + 0.22 * H;
    if (this.camera) {
      const anchor = screenNdcToParallaxAnchor(
        this.camera, ndc[0], ndc[1],
        { x: this.camX, z: this.camZ },
        { bgY: this.bgY, heroDepth: STAR_DEPTH - 1.5 },
      );
      if (anchor) {
        bx = anchor.worldX - this.camX * (1 - par);
        bz = anchor.worldZ - this.camZ * (1 - par);
      }
    }

    this.structureMacro = {
      group,
      geometries,
      materials,
      par,
      bx,
      bz,
      recipeId: recipe.id,
    };
    this.group.add(group);
  }

  // Bake-once structure art, cached like the planets: one CanvasTexture per (recipe, structure,
  // tier), disposed when the LRU evicts it. Canvas antialiasing gives the soft edge the old
  // ShapeGeometry plates never had, and the authored ramp gives internal value structure that a
  // bounding-box-normalized shader could not hold on a thin shape.
  _getStructureTexture(recipe, structure) {
    // Lazy-init: focused tests build this module via Object.create(prototype) with no constructor.
    if (!this.structureTexCache) {
      this.structureTexCache = new Map();
      this.structureTexOrder = [];
      this.maxStructureCache = this.maxStructureCache || 8;
    }
    const key = `${recipe.id}|${structure.id}|${this.tierName}`;
    const cached = this.structureTexCache.get(key);
    if (cached) return cached;
    const height = STRUCTURE_BAKE_HEIGHT[this.tierName] || STRUCTURE_BAKE_HEIGHT.high;
    const canvas = bakeDeepFieldStructure(structure, height, this.createCanvas);
    if (!canvas) return null;
    const tex = new THREE.CanvasTexture(canvas);
    tex.name = `SF_DeepFieldStructureArt_${key}`;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    try {
      const maxAniso = this.renderer && this.renderer.capabilities
        ? this.renderer.capabilities.getMaxAnisotropy() : 1;
      tex.anisotropy = Math.min(8, maxAniso || 1);
    } catch (_) { /* anisotropy optional */ }
    tex.needsUpdate = true;
    this.structureTexCache.set(key, tex);
    this.structureTexOrder.push(key);
    if (this.structureTexOrder.length > this.maxStructureCache) {
      const old = this.structureTexOrder.shift();
      const oldTex = this.structureTexCache.get(old);
      if (oldTex) oldTex.dispose();
      this.structureTexCache.delete(old);
    }
    return tex;
  }

  _disposeStructureTextures() {
    if (!this.structureTexCache) return;
    for (const [, tex] of this.structureTexCache) tex.dispose();
    this.structureTexCache.clear();
    this.structureTexOrder.length = 0;
  }

  // Bake resolution is tier-owned (256² on low, 512² otherwise — see _bakePlanetTarget), so the
  // tier travels in the key. A live re-tier then simply stops matching the previous resolution's
  // impostors instead of serving them under a key that ignores the tier, and the LRU retires them.
  _planetCacheKey(spec) {
    return `${spec.type}_${spec.seed}_${spec.ring ? 1 : 0}_${this.tierName}`;
  }

  _getPlanetTexture(spec) {
    const painted = this.paintedPlanets?.get(spec);
    if (painted) return painted;
    const key = this._planetCacheKey(spec);
    if (this.planetCache.has(key)) return this.planetCache.get(key).texture;
    const rt = this._bakePlanetTarget(spec);
    this.planetCache.set(key, rt);
    this.planetCacheOrder.push(key);
    if (this.planetCacheOrder.length > this.maxPlanetCache) {
      const old = this.planetCacheOrder.shift();
      const oldRt = this.planetCache.get(old);
      if (oldRt) oldRt.dispose();
      this.planetCache.delete(old);
      // Retire the evicted texture's material slot without disposing it: the wrapper makes dispose
      // a no-op anyway; dropping our reference lets GC take the JS object while the shared sprite
      // program stays pinned by the remaining live entries.
      if (oldRt && this._spriteMatCache) this._spriteMatCache.delete(oldRt.texture);
    }
    return rt.texture;
  }

  _bakePlanetTarget(spec) {
    const size = this.lowTier ? 256 : 512;
    const rt = this._makePlanetRT(size);

    this._renderPlanetTarget(rt, spec);
    return rt;
  }

  _renderPlanetTarget(rt, spec) {
    if (!rt || !spec) return;
    const material = this._configurePlanetBakeMaterial(spec);
    this._bakeLayer(material, rt);
  }

  _spawnWormhole(spec) {
    // The wormhole lens samples uL1 directly and never multiplies by uNebulaOpacity, so it is the
    // one consumer that needs a real nebula tile even in a sector whose nebula is fully suppressed.
    // Promote before reading the texture; the mesh captures the reference at construction.
    // L1 ONLY — the lens never reads L2, so L2 stays deferred and keeps its share of the saving.
    //
    // That promotion is a full-res tile bake plus the first NEBULA_FRAG link and mip chain. When it
    // is still pending on a frame that is already late, do not pay it inside this present: park the
    // spec and let update() retry on a frame the heavy-admission budget accepts — the wormhole
    // arrives a few frames late instead of stalling the one it rolled into. The budgeted pump in
    // update() normally promotes L1 before a spawn ever reaches this point.
    let promoteStarted = -1;
    if (this._nebulaBakePending && this._nebulaBakePending.L1) {
      const lastPresentDtMs = this.state && this.state.render
        ? this.state.render.lastPresentDtMs : undefined;
      const gate = shouldStartHeavyAdmissionEventually(lastPresentDtMs, this._wormholeBakeSkips || 0);
      // Forced-but-broke re-pends the spec exactly like !gate.start — the L1
      // bake must not land inside a present whose forced wallet is spent.
      const startAllowed = gate.start && forcedFrameSpend() < FORCED_FRAME_BUDGET_MS;
      if (!startAllowed) {
        if (!gate.start) this._wormholeBakeSkips = gate.skippedCount;
        this._deferredWormhole = spec;
        return;
      }
      promoteStarted = (typeof performance !== 'undefined') ? performance.now() : 0;
    }
    this._wormholeBakeSkips = 0;
    this._deferredWormhole = null;
    this._ensureNebulaBake('L1');
    const size = spec.frac * this.H * this.heroSizeK * 2.2;
    const pal = PALETTES[this.currentPaletteName];
    const mesh = createWormholePipelineMesh({
      size,
      l1Texture: this.l1Target.texture,
      palette: pal,
      intensity: this.bgIntensity,
      lowTier: this.lowTier,
      tierName: this.tierName,
    });
    this.wormhole = { mesh, material: mesh.material, spec, radius: size * 0.5 };
    // The forced consult released the L1 promote + mesh mint — debit its
    // measured span on the forced wallet it consulted.
    if (promoteStarted >= 0) {
      noteForcedFrameSpend(Math.min(
        ((typeof performance !== 'undefined') ? performance.now() : 0) - promoteStarted,
        FORCED_FRAME_BUDGET_MS));
    }
    mesh.position.x = spec.bx - this.camX * WORM_PAR;
    mesh.position.z = spec.bz - this.camZ * WORM_PAR;
    this.group.add(mesh);
  }

  // --------------------------------------------------------------------------
  // L6 — comet streak (life; rare, subtle, deep parallax)
  // --------------------------------------------------------------------------
  _createComet() {
    if (this.comet) {
      this.group.remove(this.comet.sprite);
      // Shared material/texture survive rebuilds: disposing them released the shared sprite
      // program alongside the planet clear (same draw-time relink class).
      this.comet = null;
    }
    if (this.lowTier) return;
    // Comet texture/material content is constant across rebuilds — create both exactly once and
    // keep them for the module's lifetime (noDispose, same shared-program pinning as planets).
    // Authored comet art: a compact flaring head, two braided ion-tail filaments in cold blues,
    // and a broader faint dust fan. A smeared one-dimensional gradient reads as a scratched card,
    // not a comet, so the tail carries internal structure that tapers and breaks up (VFX standard).
    if (!this._cometTex) {
      const c = this._createArtCanvas(256, 64);
      const ctx = c.getContext('2d');
      const headX = 242;
      const headY = 32;
      ctx.globalCompositeOperation = 'lighter';
      // Dust fan: broad, warm-neutral, widest just behind the head, dissolving tailward.
      let g = ctx.createLinearGradient(headX, headY, 40, headY + 10);
      g.addColorStop(0, 'rgba(210,220,240,0.34)');
      g.addColorStop(0.45, 'rgba(180,200,235,0.10)');
      g.addColorStop(1, 'rgba(160,185,225,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(headX, headY - 7);
      ctx.quadraticCurveTo(140, headY - 20, 34, headY - 13);
      ctx.quadraticCurveTo(120, headY + 2, 34, headY + 15);
      ctx.quadraticCurveTo(150, headY + 16, headX, headY + 7);
      ctx.closePath();
      ctx.fill();
      // Ion tail filaments: thin, sharply defined, two braided strands with knots — bright along
      // their length, dimming tailward, each on its own slight arc so the tail is not one ribbon.
      const filaments = [
        { drift: -14, width: 2.1, alpha: 0.62, knotPhase: 0.0 },
        { drift: -5, width: 1.4, alpha: 0.48, knotPhase: 2.1 },
        { drift: 6, width: 1.1, alpha: 0.34, knotPhase: 4.2 },
      ];
      for (const f of filaments) {
        for (let pass = 0; pass < 2; pass++) {
          // Two passes per filament: a soft base stroke, then bright knots on top.
          ctx.strokeStyle = pass === 0
            ? `rgba(140,185,255,${f.alpha * 0.4})`
            : `rgba(205,230,255,${f.alpha})`;
          ctx.lineWidth = pass === 0 ? f.width * 2.2 : f.width * 0.8;
          ctx.beginPath();
          ctx.moveTo(headX - 4, headY + f.drift * 0.12);
          // Piecewise segments let knot brightness vary along one path via segment alpha.
          const steps = 14;
          let prevX = headX - 4;
          let prevY = headY + f.drift * 0.12;
          for (let s = 1; s <= steps; s++) {
            const t = s / steps;
            const x = headX - 4 - t * (headX - 40);
            const y = headY + f.drift * t * t
              + Math.sin(t * 9.0 + f.knotPhase) * 2.4 * t;
            ctx.globalAlpha = pass === 0 ? 1 : (0.35 + 0.65 * Math.abs(Math.sin(t * 9.0 + f.knotPhase)))
              * (1 - t * 0.75);
            ctx.beginPath();
            ctx.moveTo(prevX, prevY);
            ctx.lineTo(x, y);
            ctx.stroke();
            prevX = x; prevY = y;
          }
          ctx.globalAlpha = 1;
        }
      }
      // Head: compact coma with a tiny cross-spike flare — the only near-white region.
      g = ctx.createRadialGradient(headX, headY, 0, headX, headY, 14);
      g.addColorStop(0, 'rgba(255,255,255,0.98)');
      g.addColorStop(0.3, 'rgba(220,235,255,0.55)');
      g.addColorStop(1, 'rgba(170,205,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(headX, headY, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillRect(headX - 16, headY - 0.6, 32, 1.2);
      ctx.fillRect(headX - 0.6, headY - 12, 1.2, 24);
      this._cometTex = new THREE.CanvasTexture(c);
      this._cometTex.colorSpace = THREE.SRGBColorSpace;
    }
    if (!this._cometMat) {
      this._cometMat = new THREE.SpriteMaterial({
        map: this._cometTex, transparent: true, blending: THREE.AdditiveBlending,
        depthWrite: false, depthTest: true, fog: false,
      });
      this._cometMat.dispose = () => {};
    }
    const tex = this._cometTex;
    const mat = this._cometMat;
    const sprite = new THREE.Sprite(mat);
    sprite.name = 'L6_comet';
    sprite.renderOrder = -50;
    sprite.frustumCulled = false;
    sprite.visible = false;
    sprite.position.y = HERO_DEPTH + 4;
    const len = this.H * this.heroSizeK * 0.5;
    sprite.scale.set(len, len * 0.16, 1);
    this.group.add(sprite);
    this.comet = {
      sprite, mat, tex,
      state: 'idle', timer: this._nextCometDelay(0.45), progress: 0, duration: 2,
      start: new THREE.Vector3(), end: new THREE.Vector3(),
    };
  }

  _nextCometDelay(scale = 1) {
    const range = this.backgroundComposition.cometInterval;
    return (range[0] + this.rng() * (range[1] - range[0])) * scale;
  }

  syncBackdropVisibility() {
    if (!this._backdropMemo) this._backdropMemo = { hidden: null };
    const memo = this._backdropMemo;
    const suppressed = backdropSuppressed();
    if (suppressed === !!memo.hidden) return suppressed;

    applyBackdropSuppression(this.group, suppressed, memo);
    const light = this.planetLight;
    if (light) {
      if (suppressed) memo.planetLightVisible = light.visible;
      const visible = !suppressed && memo.planetLightVisible;
      light.intensity = suppressed ? 0 : PLANET_LIGHT_INTENSITY * this._planetLightLevel;
      // An enclosed room has no planet bounce. Exclude it from both Three's compile and draw
      // light lists for the entire room lifetime, then restore its open-sky visibility.
      if (light.visible !== visible) {
        light.visible = visible;
        noteShadowCensusLightMutation();
      }
    }
    return suppressed;
  }

  applyStaticSectorVisibility(camera) {
    const harbour = this._harbourUnderlay;
    if (!harbour || (camera && !harbour.group.visible)) return false;
    return harbour.staticCells?.publish(camera) ?? false;
  }

  // --------------------------------------------------------------------------
  // Per-frame update — uniform writes and closed-form offsets only; zero allocation.
  // --------------------------------------------------------------------------
  update(frameDt, bgTime, camPos) {
    // A closed hall has no sky or planet bounce.
    const backdropHidden = this.syncBackdropVisibility();
    const harbour = this._harbourUnderlay;
    if (harbour) harbour.group.visible = !backdropHidden && this.state?.run?.kind !== 'survival';
    if (backdropHidden) return;
    const dt = Number.isFinite(frameDt) ? Math.min(frameDt, 0.1) : 0;
    this.bgTime = Number.isFinite(bgTime) ? bgTime : this.bgTime;
    if (harbour?.group.visible) updateHarbourUnderlay(harbour, dt,
      this.scene && this.scene.fog ? this.scene.fog.color : null,
      this.state?.world?.frameOrigin, this.state, this.bgTime);
    const cx = Number.isFinite(camPos.x) ? camPos.x : 0;
    const cz = Number.isFinite(camPos.z) ? camPos.z : 0;
    this.camX = cx; this.camZ = cz;
    const arenaRun = this.state && this.state.run;
    const arenaTarget = arenaRun && arenaRun.kind === 'survival' && this.state.mode === 'flight'
      ? (ENCLOSED_SKY_ARENA_IDS.has(arenaRun.arenaId) ? 0 : ARENA_BACKDROP_FOCUS)
      : 1;
    this.arenaFocus = Number.isFinite(this.arenaFocus)
      ? this.arenaFocus + (arenaTarget - this.arenaFocus) * (1 - Math.exp(-dt / 0.6))
      : arenaTarget;
    // The resident planet is a sprite at the play-layer scale: dimmed to 0.22 in a Swarm arena it still
    // read as an object among the rocks (lead census, round 20). In an arena the backdrop is far away or
    // absent, never in the fight layer, so the planet (and its bounce light) fades out; stars, nebula and
    // the rest of the deep field keep arenaFocus.
    this.arenaPlanetFocus = Number.isFinite(this.arenaPlanetFocus)
      ? this.arenaPlanetFocus + ((arenaRun && arenaRun.kind === 'survival' && this.state.mode === 'flight' ? 0 : 1) - this.arenaPlanetFocus) * (1 - Math.exp(-dt / 0.6))
      : (arenaRun && arenaRun.kind === 'survival' && this.state.mode === 'flight' ? 0 : 1);
    const sectorTransitionActive = this._sectorTransition.active;
    this._updateSectorVisualTransition(dt);

    // lock the rig to the camera (X/Z only; fixed depth)
    this.group.position.set(cx, this.bgY, cz);

    // ---- velocity language: the world becomes the speed signal (ADR D7, band 2) ----------------
    // At 2-5x combat speed the streak overlay deliberately stops growing and the LOAD-BEARING cue
    // migrates here: the deep-field tile layers stream faster, so what reads as speed is the world
    // going past rather than particles being drawn. Above 5x this holds at full gain while the
    // particles fade out entirely — the inversion D7 is built on.
    //
    // The gain is INTEGRATED, never multiplied into the closed-form term below. That term is
    // `camPos * par / tile` — an absolute position, thousands of WU in magnitude — so scaling `par`
    // by a gain would jump the sky by `camPos * dPar / tile` the instant the gain moved: a violent
    // snap at exactly the moment the player is going fastest. Accumulating `gain * dCam` instead is
    // continuous by construction, and a gain returning to 0 simply stops the accumulator growing.
    const vl = readVelocityLanguage(this.state);
    const gain = vl && vl.drive && Number.isFinite(vl.drive.parallaxGain) ? vl.drive.parallaxGain : 0;
    let dcx = 0, dcz = 0;
    if (this._streamPrimed) {
      const rawX = cx - this._streamCamX;
      const rawZ = cz - this._streamCamZ;
      // A frame rebase relocates the whole render frame by up to FRAME_REBASE_THRESHOLD_WU, and a
      // jump relocates it arbitrarily. Either produces a delta that is travel-per-frame in name
      // only, so anything implausible for one frame is discarded rather than integrated.
      if (isPlausibleCameraStep(rawX, rawZ)) { dcx = rawX; dcz = rawZ; }
    }
    this._streamCamX = cx; this._streamCamZ = cz; this._streamPrimed = true;

    // Tile parallax remains closed-form from absolute camera position. The extra high-speed phase is
    // integrated from plausible camera deltas; there is deliberately no time-based UV drift, which
    // would make distant structure crawl or swim while the ship is stationary.
    for (let i = 0; i < this.layers.length; i++) {
      const L = this.layers[i];
      // Same per-WU rate as the natural term, so `gain = 1` reads as exactly "twice the streaming"
      // rather than as an unrelated second motion the eye can separate out. The step itself lives in
      // velocityLanguage.js so the probe pins the integration the renderer actually runs.
      L.streamU = streamPhaseStep(L.streamU, dcx, L.par, L.tile, gain);
      L.streamV = streamPhaseStep(L.streamV, -dcz, L.par, L.tile, gain);
      const u = (cx * L.par / L.tile + (L.streamU || 0)) % 1;
      const v = (-cz * L.par / L.tile + (L.streamV || 0)) % 1;
      L.offset.set(u < 0 ? u + 1 : u, v < 0 ? v + 1 : v);
    }
    if (this.layerMaterial) {
      const un = this.layerMaterial.uniforms;
      un.uGroupOrigin.value.copy(this.group.position);
      un.uNebulaOpacity.value = this.nebulaOpacity;
      // The plate's parallax anchor is the camera position at region entry, but onSectorEnter can
      // run before the first update() has supplied one (boot, and any entry that precedes a frame).
      // Anchoring on 0 there would hand the opening region a frame pinned to its margin instead of
      // the composition the plate was authored for.
      //
      // Focused fixtures build this class with Object.create(prototype) and no constructor, so the
      // anchor has to survive being absent: default it to the world origin rather than propagating
      // NaN into a uniform, which is a black frame rather than a wrong one.
      if (!Number.isFinite(this._paintedSkyAnchorX)) this._paintedSkyAnchorX = 0;
      if (!Number.isFinite(this._paintedSkyAnchorZ)) this._paintedSkyAnchorZ = 0;
      if (this._paintedSkyAnchorPending) {
        this._paintedSkyAnchorX = cx;
        this._paintedSkyAnchorZ = cz;
        this._paintedSkyAnchorPending = false;
      }
      this._updateSkyPlateTransition(dt, un);
      const { _paintedSkyArt: skyArt, _skyBaseArt: baseArt } = this;
      const skyParallax = skyArt?.parallax || 0.003;
      // Cover the viewport without stretching the painted forms on wide or tall displays.
      const canvas = this.renderer?.domElement;
      const aspect = canvas?.height ? canvas.width / canvas.height : 16 / 9;
      const skyImage = this.paintedSky?.image;
      const imageAspect = skyImage?.height ? skyImage.width / skyImage.height : 16 / 9;
      const scaleX = 0.88 * Math.min(1, aspect / imageAspect);
      const scaleY = 0.88 * Math.min(1, imageAspect / aspect);
      un.uPaintedSkyScale.value.set(scaleX, scaleY);
      // Plate parallax is LOCAL to the region and BOUNDED by the plate's own unseen margin.
      //
      // It used to be `(cx * parallax / H) % 1` from the absolute world position. Two defects
      // followed. The modulo wrapped, so at a large enough coordinate the far edge of the plate
      // folded onto the screen as a hard seam — and with a per-region plate it would have folded
      // an authored landmark in beside itself. And the absolute position meant an arbitrary
      // starting offset per region, so the composition a plate was authored for was never the one
      // the player arrived at. Anchoring at region entry and clamping to the margin the scale
      // leaves unseen gives a sky that slides with travel, always shows the authored frame, and
      // can neither wrap nor smear a clamped edge across the view.
      const marginX = Math.max(0, (1 - scaleX) * 0.5);
      const marginY = Math.max(0, (1 - scaleY) * 0.5);
      const skyDx = (cx - this._paintedSkyAnchorX) * skyParallax / this.H;
      const skyDz = -(cz - this._paintedSkyAnchorZ) * skyParallax / this.H;
      un.uPaintedSkyOffset.value.set(
        Math.max(-marginX, Math.min(marginX, skyDx)),
        Math.max(-marginY, Math.min(marginY, skyDz)),
      );
      // The sky base shares the region-entry anchor and the same cover/margin law; only its own
      // parallax and aspect differ. Same unwrapped, clamped treatment — the backdrop can never
      // fold its edge into the frame.
      if (un.uSkyBaseOffset && un.uSkyBaseScale) {
        const baseParallax = baseArt?.parallax || 0.002;
        const baseImage = this.skyBase?.image;
        const baseAspect = baseImage?.height ? baseImage.width / baseImage.height : 16 / 9;
        const baseScaleX = 0.88 * Math.min(1, aspect / baseAspect);
        const baseScaleY = 0.88 * Math.min(1, baseAspect / aspect);
        un.uSkyBaseScale.value.set(baseScaleX, baseScaleY);
        const baseMarginX = Math.max(0, (1 - baseScaleX) * 0.5);
        const baseMarginY = Math.max(0, (1 - baseScaleY) * 0.5);
        un.uSkyBaseOffset.value.set(
          Math.max(-baseMarginX, Math.min(baseMarginX,
            (cx - this._paintedSkyAnchorX) * baseParallax / this.H)),
          Math.max(-baseMarginY, Math.min(baseMarginY,
            -(cz - this._paintedSkyAnchorZ) * baseParallax / this.H)),
        );
      }
    }

    // pixel scale can change with dynamic resolution — one scalar, cheap to refresh
    this.perspScale = this._computePerspScale();

    // ---- velocity language: along-flow smear on bright points (ADR D7, band 2, cue b) -----------
    // The flow AXIS comes from the same plausibility-screened camera delta the streaming
    // accumulator uses, so a frame rebase or a jump can never spin the smear direction: an
    // implausible step contributes nothing here exactly as it contributes nothing there.
    //
    // The direction is LATCHED rather than recomputed from scratch each frame. `dcx/dcz` is zero on
    // the priming frame, on any rejected step, and whenever the ship is briefly stationary, and a
    // smear axis that snapped back to a default on those frames would make the whole starfield pivot
    // for one frame. Holding the last real heading means the axis only ever changes when the ship
    // actually turns.
    const stepLen = Math.hypot(dcx, dcz);
    if (stepLen > 1e-6) { this._flowX = dcx / stepLen; this._flowZ = dcz / stepLen; }
    const smear = vl && vl.drive && Number.isFinite(vl.drive.smear) ? vl.drive.smear : 0;
    // `drive.smear` is already motionReduce-scaled inside velocityBandDrive, so reading the record
    // rather than the raw band gets reduced-motion handling for free — and, more to the point, makes
    // it impossible for this consumer to drift from the reduction the rest of the language applies.
    const smearFit = smearStretch(smear, this._smearFit);

    if (this.stars) {
      const un = this.stars.mat.uniforms;
      un.uCamPos.value.set(cx, cz);
      un.uTime.value = this.bgTime;
      un.uIntensity.value = this.bgIntensity;
      un.uPerspScale.value = this.perspScale;
      un.uFlowWorld.value.set(this._flowX || 0, this._flowZ || 1);
      un.uSmearStretch.value = smearFit.stretch;
    }
    if (this.flares) {
      const un = this.flares.mat.uniforms;
      un.uCamPos.value.set(cx, cz);
      un.uIntensity.value = this.bgIntensity * 0.9;
      un.uPerspScale.value = this.perspScale;
      un.uFlowWorld.value.set(this._flowX || 0, this._flowZ || 1);
      un.uSmearStretch.value = smearFit.stretch;
    }

    // hero parallax: render offset = bgCoord - camPos*par (stable by construction)
    for (const p of this.planets) {
      if (this.paintedPlanets?.failed && p.mat.map?.userData?.paintedPlanet) {
        // Failed authored loads are reported by the library; preserve a visible landmark.
        this._applyPlanetMaterial(p, this._getPlanetSpriteMaterial(this._getPlanetTexture(p.spec)));
      }
      if (p.spec.arrival) this._followArrivalDolly(p);
      p.sprite.position.x = p.spec.bx - cx * PLANET_PAR;
      p.sprite.position.z = p.spec.bz - cz * PLANET_PAR;
      p.mat.userData.sfPlanetStyle.uPBandPhase.value = p.spec.bandSpeed > 0
        ? (this.bgTime * p.spec.bandSpeed) % (2 * Math.PI) : -1;
      // Fully integrated landmark (not a washed overlay).
      p.mat.opacity = Number.isFinite(this.arenaPlanetFocus) ? this.arenaPlanetFocus : 1.0;
    }
    // DUST P3a — drive the planet light from the (single) resident hero. Eased, so admission
    // and retirement of the impostor never pop the scene lighting. The light sits at the
    // sprite's group-local pose and aims at the play-plane point under the camera; both move
    // with the camera-locked group, so the direction tracks the visible planet exactly.
    if (this.planetLight) {
      const resident = this.planets[0];
      const wantLevel = resident
        ? Math.max(0, Math.min(1, (Number.isFinite(this.arenaPlanetFocus) ? this.arenaPlanetFocus : 1) * this.bgIntensity))
        : 0;
      this._planetLightLevel += (wantLevel - this._planetLightLevel) * Math.min(1, dt * 1.5);
      if (this._planetLightLevel < 0.002 && !resident) this._planetLightLevel = 0;
      if (resident) this.planetLight.position.copy(resident.sprite.position);
      this.planetLight.intensity = PLANET_LIGHT_INTENSITY * this._planetLightLevel;
    }
    if (this.wormhole) {
      this.wormhole.mesh.position.x = this.wormhole.spec.bx - cx * WORM_PAR;
      this.wormhole.mesh.position.z = this.wormhole.spec.bz - cz * WORM_PAR;
      this.wormhole.material.uniforms.uTime.value = this.bgTime;
      this.wormhole.material.uniforms.uIntensity.value = this.bgIntensity;
    }
    if (this.structureMacro) {
      const sc = this.structureMacro;
      sc.group.position.x = sc.bx - cx * sc.par;
      sc.group.position.z = sc.bz - cz * sc.par;
    } else if (this.structureCard) {
      const sc = this.structureCard;
      sc.mesh.position.x = sc.bx - cx * sc.par;
      sc.mesh.position.z = sc.bz - cz * sc.par;
    }

    // Promote deferred nebula tiles on a budgeted frame, BEFORE a consumer reaches for one:
    // a wormhole-capable sector needs L1 for the lens even at zero opacity, and a positive
    // uNebulaOpacity (eased in by the sector transition above) needs both layers. Ordered ahead
    // of _refreshHeroes so an admitted bake lands before a wormhole roll can force it.
    this._pumpDeferredNebulaBake();
    // A wormhole that outran its tile promotion waits here instead of stalling its spawn frame.
    // Re-check the ordinary offscreen-retirement rule so a spec that scrolled past while it
    // waited retires instead of landing somewhere it no longer belongs. The reservation shares
    // the one-sky slot: it holds only while its own spec is on-glass — a stale request clears
    // so it can never starve a visible candidate.
    if (this._deferredWormhole) {
      const deferredSpec = this._deferredWormhole;
      if (!this._heroOnGlass(deferredSpec, WORM_PAR, this._specRadiusWorld(deferredSpec))) {
        this._deferredWormhole = null;
      } else if (!this._residentOnGlass()) {
        this._deferredWormhole = null;
        this._clearResidentHeroes();
        this._spawnWormhole(deferredSpec);
      }
    }

    this._updateRegionTint(cx, cz, dt, vl && vl.region);
    this._updateComet(dt);
    // A sector seam must not compete with the frame that is easing into it. The existing
    // world-space hero window still refreshes naturally on the next settled frame, so a jump or
    // membership change never forces the old synchronous hero rebuild into the boundary frame.
    if (!sectorTransitionActive) {
      this._refreshHeroes(false);
      this._reconcileHeroViewport();
    }
  }

  _updateSectorVisualTransition(dt) {
    const transition = this._sectorTransition;
    if (!transition || !transition.active) return;
    transition.elapsed = Math.min(
      SECTOR_BACKGROUND_TRANSITION_SECONDS,
      transition.elapsed + (Number.isFinite(dt) ? Math.max(0, dt) : 0),
    );
    const rawT = SECTOR_BACKGROUND_TRANSITION_SECONDS > 0
      ? transition.elapsed / SECTOR_BACKGROUND_TRANSITION_SECONDS
      : 1;
    const t = easeSectorTransition(rawT);
    this.bgIntensity = transition.startIntensity
      + (transition.targetIntensity - transition.startIntensity) * t;
    // A positive opacity makes the deferred nebula tiles visible — _pumpDeferredNebulaBake() in
    // update() sees it and promotes the stubs on a budgeted frame. Do NOT call _ensureNebulaBake
    // here: the promotion is a full-res bake and this transition runs inside presented frames.
    this.nebulaOpacity = transition.startNebulaOpacity
      + (transition.targetNebulaOpacity - transition.startNebulaOpacity) * t;
    this._sectorTintCurrent.lerpColors(this._sectorTintStart, this._sectorTintTarget, t);
    if (rawT >= 1) {
      transition.active = false;
      this.bgIntensity = transition.targetIntensity;
      this.nebulaOpacity = transition.targetNebulaOpacity;
      this._sectorTintCurrent.copy(this._sectorTintTarget);
    }
  }

  // Region palette drift: a huge-scale world-position noise slides a tint between
  // adjacent palettes so the universe changes hue over tens of screens of travel.
  //
  // REGION VOLUMES (ADR D7). Without the crossfade term below, a region change is a CUT: the sky is
  // static right up to the Voronoi boundary and then `onSectorEnter` hard-assigns a new palette and
  // rebakes. `crossfade.blend` runs 0 -> 0.5 -> 1 across a ±1500 WU window centred on the boundary,
  // so the sky begins moving 1500 WU out and is already in motion when the bake lands — the region
  // stops being a switch and becomes a volume you approach, enter, cross and leave.
  _updateRegionTint(cx, cz, dt, crossfade) {
    const names = PALETTE_NAMES;
    const target = this._valueNoise(cx * this.regionNoiseScale, cz * this.regionNoiseScale) * names.length;
    if (!Number.isFinite(this.regionPaletteT)) this.regionPaletteT = target;
    // Approach rate rises with proximity to the boundary: far inside a region the hue drifts at its
    // usual geological pace, and inside the crossfade window it converges several times faster so
    // the transition actually completes across the window rather than lagging behind the player.
    const blend = crossfade && Number.isFinite(crossfade.blend) ? crossfade.blend : 0;
    const approach = 0.35 + 1.05 * blend;
    const k = Math.min(1, dt * approach);
    this.regionPaletteT += (target - this.regionPaletteT) * k;

    let t = this.regionPaletteT % names.length;
    if (t < 0) t += names.length;
    const idx = Math.floor(t) % names.length;
    const next = (idx + 1) % names.length;
    const localT = t - Math.floor(t);
    this._c0.copy(paletteEmissionColor(names[idx]));
    this._c1.copy(paletteEmissionColor(names[next]));
    this._c0.lerp(this._c1, localT);

    const sectorTransition = this._sectorTransition;
    if (sectorTransition && sectorTransition.active) {
      // The old graph remains resident while the new sector identity arrives. Blend the live
      // palette colour itself, rather than replacing the star/tint graph at the seam.
      this._c0.lerp(this._sectorTintCurrent, 0.72);
    }

    const locked = this.bgTime < this.regionLockUntil;
    // Ambient crossfade through the crossing. The tint eases toward neutral as the boundary is
    // approached and back out on the far side, so the two regions' ambients MEET rather than cut.
    // The term is a bell peaking exactly at blend 0.5 (the boundary) and vanishing at both window
    // edges, which makes it continuous through the crossing — the membership flip that swaps home
    // and neighbour negates the signed distance, and the bell is symmetric, so it does not notice.
    const bell = 1 - 4 * (blend - 0.5) * (blend - 0.5);   // 0 at blend 0 and 1, 1 at blend 0.5
    const crossing = blend > 0 ? Math.max(0, Math.min(1, bell)) : 0;
    const strength = locked ? 0.0 : 0.16 * (1 - 0.55 * crossing);
    this._tintA.setRGB(1, 1, 1).lerp(this._c0, strength);
    this._tintB.setRGB(1, 1, 1).lerp(this._c0, strength * 0.7);
    this._starTint.setRGB(1, 1, 1).lerp(this._c0, strength * 0.35);

    if (this.layerMaterial) this.layerMaterial.uniforms.uNebulaOpacity.value = this.nebulaOpacity;
  }

  _valueNoise(x, z) {
    const i = Math.floor(x), j = Math.floor(z);
    const f = x - i, g = z - j;
    const u = f * f * (3 - 2 * f);
    const v = g * g * (3 - 2 * g);
    const seed = this.seed;
    const a = valueNoiseCorner(i, j, seed);
    const b = valueNoiseCorner(i + 1, j, seed);
    const c = valueNoiseCorner(i, j + 1, seed);
    const d = valueNoiseCorner(i + 1, j + 1, seed);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  _updateComet(dt) {
    if (!this.comet) return;
    const c = this.comet;
    if (c.state === 'idle') {
      c.timer -= dt;
      if (c.timer <= 0) {
        c.state = 'active';
        c.duration = 1.6 + this.rng() * 1.6;
        c.progress = 0;
        const angle = this.rng() * Math.PI * 2;
        const reach = this.quadSize * 0.22;
        const mx = (this.rng() - 0.5) * reach * 0.8;
        const mz = (this.rng() - 0.5) * reach * 0.8 + this.windowBiasZ;
        c.start.set(mx + Math.cos(angle) * reach * 0.5, HERO_DEPTH + 4, mz + Math.sin(angle) * reach * 0.5);
        c.end.set(mx - Math.cos(angle) * reach * 0.5, HERO_DEPTH + 4, mz - Math.sin(angle) * reach * 0.5);
        c.sprite.visible = true;
        c.sprite.position.copy(c.start);
        c.mat.rotation = -angle;
      }
    } else {
      c.progress += dt / c.duration;
      if (c.progress >= 1) {
        c.state = 'idle';
        c.timer = this._nextCometDelay();
        c.sprite.visible = false;
      } else {
        c.sprite.position.lerpVectors(c.start, c.end, c.progress);
        const fade = Math.sin(c.progress * Math.PI);
        c.mat.opacity = fade * this.bgIntensity * 0.55;
      }
    }
  }

  // --------------------------------------------------------------------------
  // Public controls (debug API + settings)
  // --------------------------------------------------------------------------
  // Only the opening dolly needs perspective compensation. Use its actual
  // descent, including early input cancellation, then keep the settled
  // parallax anchor. Later zooms must never replay the wide shot.
  _followArrivalDolly(planet) {
    const { spec } = planet;
    const a = spec.arrival;
    // During the establishing look the director publishes its own pose as
    // both zooms. Once the spring takes over, follow its live target, which
    // includes manual zoom, boost and combat framing. Keep the anchor fixed.
    const { zoom, displayedZoom, composedZoom } = this.state.camera;
    const target = composedZoom === displayedZoom ? zoom : composedZoom;
    const remaining = displayedZoom - target;
    const t = remaining <= 1 ? 1 : Math.max(a.progress, 1 - remaining / a.zoomRange);
    if (t === a.progress) return;
    a.progress = t;
    spec.bx = a.bx - t * a.dx;
    spec.bz = a.bz - t * a.dz;
    a.diameter = THREE.MathUtils.lerp(a.wide, a.chase, t);
    if (t === 1) spec.arrival = null;
    this._sizePlanet(planet);
  }

  placeSignaturePlanet(camera, screenX) {
    const hero = this._signatureHeroAnchor;
    if (hero?.kind !== 'planet' || !hero.screenNdc) return false;
    const anchor = screenNdcToParallaxAnchor(camera, 2 * screenX - 1, hero.screenNdc[1],
      camera.position, { bgY: this.bgY, heroDepth: HERO_DEPTH });
    if (!anchor) return false;
    hero.bx = anchor.bx;
    hero.bz = anchor.bz;
    // Project the same ray at the two camera heights. Only its length
    // changes during the dolly, lateral travel keeps the usual parallax.
    const view = camera.matrixWorldInverse.elements;
    const depth = -(view[2] * anchor.worldX + view[6] * anchor.worldY + view[10] * anchor.worldZ + view[14]);
    const wide = hero.frac * 2 * depth / camera.projectionMatrix.elements[5];
    const height = camera.position.y;
    const chaseHeight = this.state.camera.zoom * camera.matrixWorld.elements[9];
    const descent = height - chaseHeight;
    const fraction = descent / (height - anchor.worldY);
    if (descent > 0) hero.arrival = {
      zoomRange: this.state.camera.displayedZoom - this.state.camera.zoom,
      progress: 0, bx: hero.bx, bz: hero.bz,
      dx: (anchor.worldX - camera.position.x) * fraction,
      dz: (anchor.worldZ - camera.position.z) * fraction,
      diameter: wide, wide, chase: hero.frac * this.H * Math.max(1.15, this.heroSizeK) * 0.58,
    };
    if (this.planets[0]?.spec !== hero) {
      this._clearResidentHeroes();
      this._spawnPlanet(hero);
    } else {
      this._sizePlanet(this.planets[0]);
    }
    return true;
  }

  // Keep the visible sky continuous across sector seams while the palette eases.
  onSectorEnter(sector, visualProfile = null) {
    const id = sector && sector.id;
    if (!id) return;
    // A sector entry can coincide with a jump or frame relocation. Re-prime the integrated speed
    // phase so the arrival delta cannot shove the background, even when the destination keeps the
    // same sector id.
    this._streamPrimed = false;
    this._streamCamX = this.camX;
    this._streamCamZ = this.camZ;
    // Keep accumulated UV phase: re-priming rejects the arrival delta without snapping the
    // existing image back to its unstreamed position at an ordinary sector boundary.
    if (id === this._sectorId) return;
    const initialSector = this._sectorId == null;
    this._sectorId = id;
    this._visualProfile = visualProfile || null;
    this._requestSkyPlate(visualProfile);
    this.backgroundComposition = resolveBackgroundComposition(visualProfile);
    this.backgroundStructure = resolveBackgroundStructure(visualProfile);
    this.deepFieldRecipe = withSectorLandmark(resolveDeepFieldStructureRecipe(this.backgroundStructure), id);
    // Harbour depth dressing (render-only, world-anchored): mounts the sector's
    // underlay row when it has one, disposes it when the sector moves on.
    this._harbourUnderlay = syncHarbourUnderlay(this.scene, id, {
      state: this.state,
      previous: this._harbourUnderlay,
      frameOrigin: this.state && this.state.world ? this.state.world.frameOrigin : null,
      backgroundColor: this.scene && this.scene.fog ? this.scene.fog.color : null,
      loadPart: this.renderer ? (part) => loadAuthoredPart(
        `${HARBOUR_UNDERLAY_RELEASE_ROOT}${part.file}`, {
          renderer: this.renderer, slot: 'place', optional: true,
          residencyRole: 'packaged-decode-runway', sectorId: id,
        }) : null,
    });
    this._structureCoverage = estimatePhenomenonCoverage(this.backgroundStructure);
    const targetNebulaOpacity = Math.max(0, Math.min(0.45,
      Number(visualProfile && visualProfile.background && visualProfile.background.nebulaOpacity) || 0));
    const targetIntensity = visualProfile && visualProfile.background
      && Number.isFinite(visualProfile.background.intensity)
      ? Math.max(0.08, Math.min(0.85, visualProfile.background.intensity))
      : this.bgIntensity;
    this._signatureHeroAnchor = buildSignatureHeroAnchor(
      this.backgroundComposition,
      { x: this.camX, z: this.camZ },
      {
        screenHeight: this.H,
        camera: this.camera,
        bgY: this.bgY,
        heroDepth: HERO_DEPTH,
        safeNdcMargin: 0.22,
      },
      this.seed,
      id,
    );
    if (this.comet && this.comet.state === 'idle') this.comet.timer = this._nextCometDelay(0.45);
    this.skySeed = (this.seed ^ hash32(String(id))) >>> 0;
    const pal = visualProfile && PALETTES[visualProfile.skyPalette]
      ? visualProfile.skyPalette
      : this._skyPaletteForSector(sector)
      || PALETTE_NAMES[this.skySeed % PALETTE_NAMES.length];
    this.regionPaletteT = PALETTE_NAMES.indexOf(pal);
    this.regionLockUntil = 0;
    this.currentPaletteName = pal;

    if (initialSector) {
      // Boot is still in the loading route, so admit the authored opening composition before the
      // first playable frame. This branch is intentionally separate from a live sector seam.
      this.nebulaOpacity = targetNebulaOpacity;
      this.bgIntensity = targetIntensity;
      this._sectorTintCurrent.set(PALETTES[pal].emission);
      this._sectorTintStart.copy(this._sectorTintCurrent);
      this._sectorTintTarget.copy(this._sectorTintCurrent);
      this._sectorTransition.active = false;
      this.bakeAll(pal);
      // A wormhole-capable opening sector will need the real L1 tile for the lens even while the
      // nebula itself is suppressed — admit that promotion inside the loading route rather than
      // inside whichever early flight frame first rolls a wormhole.
      if (this.backgroundComposition.wormholeChance > 0) this._ensureNebulaBake('L1');
      this._rebuildStarsAndFlares();
      this._spawnStructureCard();
      this._refreshHeroes(true);
      this._publishOpeningSubmissionPackage();
      return;
    }

    const transition = this._sectorTransition;
    transition.startIntensity = this.bgIntensity;
    transition.targetIntensity = targetIntensity;
    transition.startNebulaOpacity = this.nebulaOpacity;
    transition.targetNebulaOpacity = targetNebulaOpacity;
    transition.elapsed = 0;
    transition.active = true;
    transition.targetPaletteName = pal;
    this._sectorTintStart.copy(this._sectorTintCurrent);
    this._sectorTintTarget.set(PALETTES[pal].emission);
    this._publishOpeningSubmissionPackage();
  }

  /**
   * Bind this region's painted plate and baked sky base. Called on every sector entry, including
   * the opening one. A region with no plate releases whatever was held: the feature costs a
   * plateless region zero, on both channels.
   */
  _requestSkyPlate(visualProfile) {
    if (!this.deepSkyPlates) return;
    const art = resolveBackgroundPaintedSky(visualProfile);
    this._paintedSkyArt = art;
    const skyUniforms = this.layerMaterial && this.layerMaterial.uniforms;
    if (skyUniforms && skyUniforms.uPaintedSkySat) {
      skyUniforms.uPaintedSkySat.value = art && Number.isFinite(art.saturation) ? art.saturation : 1;
    }
    // Anchor the plate's parallax where the player entered, so every region presents the frame it
    // was authored for rather than an arbitrary slice chosen by the world coordinate. The camera
    // position is only trustworthy once update() has run, so latch the intent and take it there.
    this._paintedSkyAnchorX = this.camX;
    this._paintedSkyAnchorZ = this.camZ;
    this._paintedSkyAnchorPending = true;
    this.deepSkyPlates.request(art ? art.plate : null);
    // The requested plate is not the live one yet. Only pump() promotes it, and only after upload.
    if (!art || this.deepSkyPlates.readyId !== art.plate) this._adoptActiveSkyPlate();
    // §22.5 C6 — the region's baked sky base rides the same contract through its own residency:
    // request on entry, hold at zero strength until the upload lands, release everything for a
    // region with no base.
    if (this.deepSkyBases) {
      const base = resolveBackgroundSky(visualProfile);
      this._skyBaseArt = base;
      this.deepSkyBases.request(base ? base.plate : null);
      if (!base || this.deepSkyBases.readyId !== base.plate) this._adoptActiveSkyBase();
    }
  }

  _updateSkyPlateTransition(dt, un) {
    const skyArt = this._paintedSkyArt;
    const plates = this.deepSkyPlates;
    const jump = this.state?.jump;
    let jumpPlate = null;
    if (un.uPaintedSkyBlend && plates?.readyId && this._paintedSkyStrength > 0
        && !this.state?.settings?.video?.motionReduce && jump?.state === 'JUMPING' && jump.blend > 0) {
      const target = this.state.world?.sectors?.[jump.targetSectorId];
      const targetPlate = target && resolveSectorVisualProfile(target).background?.paintedSky?.plate;
      if (targetPlate && targetPlate !== plates.readyId) {
        jumpPlate = targetPlate;
        plates.request(jumpPlate);
      }
    }
    // Preview uploads keep the outgoing plate. Ordinary promotion waits for its fade-out.
    // The accent and base share one scheduled upload per frame.
    let plateUploaded = false;
    if (jumpPlate) {
      plateUploaded = plates.pump(PREPARE_JUMP_SKY);
    } else if (plates && this._paintedSkyStrength < 0.01 && plates.pump()) {
      this._adoptActiveSkyPlate();
      plateUploaded = true;
    }
    if (!plateUploaded && this.deepSkyBases && this._skyBaseStrength < 0.01
      && this.deepSkyBases.pump()) {
      this._adoptActiveSkyBase();
    }
    const skyLive = !!skyArt && plates?.readyId === skyArt.plate;
    this._paintedSkyReady = skyLive;
    const skyTarget = skyLive ? skyArt.strength : 0;
    this._paintedSkyStrength += (skyTarget - this._paintedSkyStrength) * Math.min(1, dt * 1.8);
    // An exponential approach never actually reaches zero, so a plateless region would keep the
    // `uPaintedSkyStrength > 0.0` branch taken forever and pay a texture fetch per sky pixel for
    // a contribution of nothing. Snap the tail: the fringe costs exactly one fetch, as it did
    // before plates existed.
    if (skyTarget === 0 && this._paintedSkyStrength < 0.002) this._paintedSkyStrength = 0;
    un.uPaintedSkyStrength.value = this._paintedSkyStrength;
    // The baked sky base obeys the same fade law: hold at zero until its upload has landed,
    // fade out the outgoing base on a region seam, fade the new one in after promotion.
    const baseArt = this._skyBaseArt;
    const baseLive = !!baseArt && this.deepSkyBases
      && this.deepSkyBases.readyId === baseArt.plate;
    const baseTarget = baseLive ? baseArt.strength : 0;
    const baseNow = this._skyBaseStrength || 0;
    this._skyBaseStrength = baseNow + (baseTarget - baseNow) * Math.min(1, dt * 1.8);
    if (baseTarget === 0 && this._skyBaseStrength < 0.002) this._skyBaseStrength = 0;
    // Focused fixtures hand a partial uniforms map; the key check mirrors uPaintedSkyBlend's.
    if (un.uSkyBaseStrength) un.uSkyBaseStrength.value = this._skyBaseStrength;
    if (un.uPaintedSkyBlend) {
      const incoming = jumpPlate && plates.pendingId === jumpPlate && plates.pendingUploaded
        ? plates.pendingTexture : null;
      un.uPaintedSkyBlend.value = incoming ? jump.blend : 0;
      if (incoming || un.uPaintedSky) {
        un.uPaintedSkyNext.value = incoming || un.uPaintedSky.value;
      }
    }
  }

  /** Admit the authored sky at full resolved strength before the first flight frame. */
  completeOpeningSky() {
    const plate = this._paintedSkyArt;
    const base = this._skyBaseArt;
    const plateMissing = !!plate && this.deepSkyPlates?.readyId !== plate.plate;
    const baseMissing = !!base && this.deepSkyBases?.readyId !== base.plate;
    if ((plateMissing && this.deepSkyPlates?.pendingId !== plate.plate)
        || (baseMissing && this.deepSkyBases?.pendingId !== base.plate)) return 'failed';
    if (plateMissing || baseMissing) return 'pending';

    this._adoptActiveSkyPlate();
    this._adoptActiveSkyBase();
    this._paintedSkyReady = !!plate;
    // The first worker snapshot advances by zero seconds. Seed the strengths instead of
    // relying on the live transition fade to make the opening art visible.
    this._paintedSkyStrength = plate?.strength ?? 0;
    this._skyBaseStrength = base?.strength ?? 0;
    const un = this.layerMaterial?.uniforms;
    if (un?.uPaintedSkyStrength) un.uPaintedSkyStrength.value = this._paintedSkyStrength;
    if (un?.uSkyBaseStrength) un.uSkyBaseStrength.value = this._skyBaseStrength;
    return 'ready';
  }

  /** Point the sky sampler at whatever the residency currently holds. */
  _adoptActiveSkyPlate() {
    this.paintedSky = this.deepSkyPlates ? this.deepSkyPlates.activeTexture : null;
    const un = this.layerMaterial && this.layerMaterial.uniforms;
    if (!un || !un.uPaintedSky) return;
    // A sampler always needs a bound texture even at zero strength; the void tile is the stand-in.
    un.uPaintedSky.value = this.paintedSky || (this.layers[0] && this.layers[0].tex) || un.uPaintedSky.value;
  }

  /** Point the base-sky sampler at whatever the base residency currently holds. */
  _adoptActiveSkyBase() {
    this.skyBase = this.deepSkyBases ? this.deepSkyBases.activeTexture : null;
    const un = this.layerMaterial && this.layerMaterial.uniforms;
    if (!un || !un.uSkyBase) return;
    const lift = DEEP_SKY_PLATES[this.deepSkyBases?.readyId]?.lift;
    if (un.uSkyBaseLift) {
      if (lift) un.uSkyBaseLift.value.fromArray(lift);
      else un.uSkyBaseLift.value.setScalar(0);
    }
    un.uSkyBase.value = this.skyBase || (this.layers[0] && this.layers[0].tex) || un.uSkyBase.value;
  }

  _skyPaletteForSector(sector) {
    // Match by nebulaTint VALUE, not object identity — sector objects get shallow-copied
    // (world init) and can round-trip through JSON (saves), so references don't survive.
    const tint = sector && sector.palette && sector.palette.nebulaTint;
    if (tint == null) return null;
    for (const name of Object.keys(SECTOR_PALETTE_CLASSES)) {
      if (SECTOR_PALETTE_CLASSES[name].nebulaTint === tint) return SECTOR_CLASS_TO_SKY[name] || null;
    }
    return null;
  }

  rebake(seed) {
    if (Number.isFinite(seed)) this.seed = (seed >>> 0);
    this.skySeed = this.seed;
    this.rng = mulberry32(this.seed ^ 0x9e3779b9);
    this.bakeAll();
    this._rebuildStarsAndFlares();
    for (const [, rt] of this.planetCache) rt.dispose();
    this.planetCache.clear();
    this.planetCacheOrder.length = 0;
    this._spriteMatCache.clear();
    this._refreshHeroes(true);
    this._publishOpeningSubmissionPackage();
  }

  setPalette(name) {
    if (!PALETTES[name]) return;
    this.regionPaletteT = PALETTE_NAMES.indexOf(name);
    this.regionLockUntil = this.bgTime + 6.0;
    this.bakeAll(name);
    for (const [, rt] of this.planetCache) rt.dispose();
    this.planetCache.clear();
    this.planetCacheOrder.length = 0;
    this._spriteMatCache.clear();
    this._refreshHeroes(true);
    this._publishOpeningSubmissionPackage();
  }

  setIntensity(x) {
    this.bgIntensity = Math.max(0.08, Math.min(0.75, Number(x) || 0.46));
  }

  stats() {
    // Measure ACTUAL tile residency, not the configured tier sizes. The nebula tiles are deferred
    // to 1x1 stand-ins while no consumer can see them, so a figure derived from bakeSizes reports
    // memory that is not allocated — a counter blind to the exact thing it exists to measure, and
    // one that would keep reading "32.2 MB" no matter how much was reclaimed. 1.34 is the mip tail.
    const texMB = [this.l0Target, this.l1Target, this.l2Target]
      .reduce((bytes, t) => bytes + (t ? t.width * t.height * 4 * 1.34 : 0), 0) / (1024 * 1024);
    // Regional plate residency is reported from the registry's exact RGBA8 + mip figure, not from
    // the decoded image, so the number is the same before and after the upload lands.
    const plateStats = this.deepSkyPlates ? this.deepSkyPlates.stats() : null;
    const baseStats = this.deepSkyBases ? this.deepSkyBases.stats() : null;
    const paintedSkyMB = plateStats ? plateStats.residentMB : 0;
    const skyBaseMB = baseStats ? baseStats.residentMB : 0;
    return {
      tier: this.tierName,
      H_world: this.H,
      quadSize: this.quadSize,
      bakeMs: this.bakeTimer,
      drawCalls: 1 + 1 + 1 + this.planets.length + (this.wormhole ? 1 : 0) +
        (this.structureMacro ? (this.structureMacro.group.children.length) : (this.structureCard ? 1 : 0)) +
        (this.comet && this.comet.sprite.visible ? 1 : 0),
      structureCard: false,
      structureMacro: !!this.structureMacro,
      structureMacroMeshes: this.structureMacro ? this.structureMacro.group.children.length : 0,
      structureRecipeId: this.deepFieldRecipe ? this.deepFieldRecipe.id : null,
      layerGeometries: this.layerGeometry ? 1 : 0,
      stars: this.stars ? this.stars.count : 0,
      flares: this.flares ? this.flares.mesh.count : 0,
      planets: this.planets.length,
      wormhole: !!this.wormhole,
      heroCandidates: this.heroPlacement.length,
      bakedTexMB: Math.round(texMB * 10) / 10,
      paintedSkyTexMB: Math.round(paintedSkyMB * 10) / 10,
      paintedSkyPlate: plateStats ? plateStats.activePlate : null,
      paintedSkyIncoming: plateStats ? plateStats.incomingPlate : null,
      paintedSkyResidentPlates: plateStats ? plateStats.residentPlates : 0,
      paintedSkyUploads: plateStats ? plateStats.uploads : 0,
      paintedSkyLastUploadMs: plateStats ? plateStats.lastUploadMs : 0,
      paintedSkyPeakMB: Math.round((deepSkyPeakResidentBytes() / 1048576) * 10) / 10,
      skyBaseTexMB: Math.round(skyBaseMB * 10) / 10,
      skyBasePlate: baseStats ? baseStats.activePlate : null,
      skyBaseIncoming: baseStats ? baseStats.incomingPlate : null,
      skyBaseResidentPlates: baseStats ? baseStats.residentPlates : 0,
      skyBaseUploads: baseStats ? baseStats.uploads : 0,
      skyBaseLastUploadMs: baseStats ? baseStats.lastUploadMs : 0,
      nebulaDeferred: this._nebulaBakePending
        ? [this._nebulaBakePending.L1 ? 'L1' : null, this._nebulaBakePending.L2 ? 'L2' : null].filter(Boolean)
        : [],
      palette: this.currentPaletteName,
      intensity: this.bgIntensity,
    };
  }

  onResize() {
    // Placement metrics belong to the sky's lifetime, not the current window/zoom. The
    // fullscreen carrier already uses the live projection; rebuilding here moved every star
    // and planet on resolution changes. Only projected pixel size needs refreshing.
    this.perspScale = this._computePerspScale();
    this._publishOpeningSubmissionPackage();
  }

  dispose() {
    this._disposed = true;
    disposeHarbourUnderlay(this._harbourUnderlay);
    this._harbourUnderlay = null;
    this._l0BakeMaterial?.dispose();
    this._l0BakeMaterial = null;
    this.deepSkyPlates?.dispose();
    this.deepSkyBases?.dispose();
    this.paintedSky = null;
    this.skyBase = null;
    this.paintedPlanets?.dispose();
    this._disposeStructureMacro();
    this._disposeStructureTextures();
    this._disposeBakeTargets();
    if (this.flareAtlas) this.flareAtlas.dispose();
    for (const [, rt] of this.planetCache) rt.dispose();
    this.planetCache.clear();
    // Really dispose the cache-owned shared sprite materials: their dispose() is a deliberate
    // no-op during flight (shared-program pinning), so the group walk below cannot free them.
    for (const [, mat] of this._spriteMatCache) THREE.Material.prototype.dispose.call(mat);
    this._spriteMatCache.clear();
    if (this._cometMat) { THREE.Material.prototype.dispose.call(this._cometMat); this._cometMat = null; }
    if (this._cometTex) { this._cometTex.dispose(); this._cometTex = null; }
    if (this._planetSpriteWarmTexture) { this._planetSpriteWarmTexture.dispose(); this._planetSpriteWarmTexture = null; }
    this._disposePlanetBakeMaterial();
    const layerGeometry = this.layerGeometry;
    this.group.traverse((o) => {
      if (o.geometry && o.geometry !== layerGeometry) o.geometry.dispose();
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) m.dispose();
      }
    });
    if (layerGeometry) layerGeometry.dispose();
    this.layerGeometry = null;
    this.layerMaterial = null;
    this.layerMesh = null;
    if (this.planetLight) { this.planetLight.dispose(); this.planetLight = null; }
    this._planetLightTarget = null;
    this.scene.remove(this.group);
    if (this.bakePlane) this.bakePlane.geometry.dispose();
  }
}

export function createSpaceBackground(scene, state, opts = {}) {
  return new SpaceBackground(scene, state, opts);
}


export { mulberry32, hash32, PALETTES, LAYER_DEFS, PLANET_PAR, HERO_DEPTH, STAR_DEPTH };

/** Deterministic star-field sample for unit tests (no WebGL). */
export function generateStarFieldSample(seed, count, opts = {}) {
  const rnd = mulberry32((seed >>> 0) || 1);
  const clusterRnd = mulberry32(((seed >>> 0) + 202) || 1);
  const cell = opts.cell || 1000;
  const H = opts.H || 96;
  const voidFloor = opts.voidFloor ?? 0.1;
  const clusterCount = opts.clusterCount ?? 6;
  const clusterStrength = opts.clusterStrength ?? 1;
  const clusters = [];
  for (let i = 0; i < clusterCount; i++) {
    clusters.push({
      x: (clusterRnd() - 0.5) * cell,
      z: (clusterRnd() - 0.5) * cell,
      r: H * (0.5 + clusterRnd() * 1.6),
      strength: (0.55 + clusterRnd() * 0.65) * clusterStrength,
    });
  }
  const stars = [];
  let attempts = 0;
  while (stars.length < count && attempts < count * 10) {
    attempts++;
    const x = (rnd() - 0.5) * cell;
    const z = (rnd() - 0.5) * cell;
    let density = voidFloor;
    for (const cl of clusters) {
      const d2 = (x - cl.x) ** 2 + (z - cl.z) ** 2;
      density += cl.strength * Math.exp(-d2 / (2 * cl.r * cl.r));
    }
    if (rnd() > Math.min(1, density)) continue;
    stars.push({ x, z, par: 0.10 + Math.pow(rnd(), 1.4) * 0.35 });
  }
  return { stars, clusters, accepted: stars.length };
}

/** Closed-form layer UV offset (no time term) — used by parallax stability tests. */
export function layerUvOffset(camX, camZ, par, tile) {
  const u = (camX * par / tile) % 1;
  const v = (-camZ * par / tile) % 1;
  return {
    u: u < 0 ? u + 1 : u,
    v: v < 0 ? v + 1 : v,
  };
}
