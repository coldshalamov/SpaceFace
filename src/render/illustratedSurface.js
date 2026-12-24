// Illustrated industrial surfaces: shape the light, never quantize the texture.
// Runs inside the existing opaque material pass, with no targets, extra draws or textures.
//
// v10-v17 (the Look): every constant that decides the vibe is a shared Look
// uniform owned by src/render/look.js (authored in src/data/lookMoods.js), and smooth paint
// gains a clear coat — a sharp second specular lobe (sun glint + mirrored environment) and a
// coloured grazing rim. The pastel albedo lift is gone: paint shows its authored value.
import { Color, Material, ShaderChunk, Vector3, Vector4 } from 'three';
import { DIRECT_LIGHT_CALL, LOCAL_LIGHT_CHUNK } from './localLightShader.js';
import { HULL_LAYOUT_GLSL } from './illustratedHullLayout.js';
import { STENCIL_GLSL, stencilFallbackTexture } from './illustratedStencils.js';
import { WEAR_GLSL } from './illustratedWear.js';
import { LOOK_SURFACE_UNIFORMS } from './look.js';
import { installNocturneProbeShader, NOCTURNE_PROBE_UNIFORMS } from './nocturne/probes.js';
import { SHADE_REGION_GAIN_GLSL, SHADE_REGION_UNIFORMS, installShadeRegionShader } from './nocturne/shadeRegions.js';
import { isKnownGeometryPreservingShaderHook, registerGeometryPreservingShaderHook } from './shaderPoseProvenance.js';
import { PLOW_RIM_COLOR_UNIFORM, PLOW_RIM_GAIN, PLOW_RIM_POWER } from './forceLanguage/plowRim.js';
// Hostile hulls read against black space: a linear albedo floor on the paint and a warm
// fresnel rim on the key side. The hull builder flags the hostile clone (userData.sfHostile =
// true, plus sfHostileWeight 'light' | 'medium' | 'heavy' | 'boss'); every other material gets
// zero strength and an untouched surface. Read live, so a flag set after first compile lands.
// The floor scales the paint, never adds grey: a dark red hull becomes a lighter red, not a pink one. The square root keeps half the contrast between panels; the rim carries the heat and the facing.
export const HOSTILE_ALBEDO_FLOOR = 0.28;
export const HOSTILE_RIM_COLOR = 0xff6a2a;
export const HOSTILE_RIM_STRENGTH = Object.freeze({ light: 0.85, medium: 0.72, heavy: 0.54, boss: 0.54 });
export function hostileRimParams(userData) {
  if (!userData || !userData.sfHostile) return { floor: 0, rim: 0 };
  return { floor: HOSTILE_ALBEDO_FLOOR, rim: HOSTILE_RIM_STRENGTH[userData.sfHostileWeight] ?? HOSTILE_RIM_STRENGTH.medium };
}

export const ILLUSTRATED_SURFACE_KEY = 'spaceface-illustrated-surface-v23-nocturne';
const TAG = 'spacefaceIllustratedSurfaceHook';
const LIGHT_NEEDLE = '#include <lights_fragment_end>';
const OUTPUT_NEEDLE = 'vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;';
const rimOnlyRenderHooks = new WeakSet();
// All values are numeric and owned by the pass. Samplers and per-object
// uniforms must always go through the ordinary draw bindings.
const PASS_UNIFORMS = Object.freeze({
  ...LOOK_SURFACE_UNIFORMS, ...NOCTURNE_PROBE_UNIFORMS, ...SHADE_REGION_UNIFORMS,
});
// Values the draw hook writes for each ship. The renderer sends these on every draw: two ships that
// share one paint are otherwise drawn with the first one's.
const PER_SHIP_UNIFORMS = Object.freeze(['sfPlowRim', 'sfFrost']);

export function hasAttestedIllustratedPlowRimHook(material) {
  return rimOnlyRenderHooks.has(material.onBeforeRender)
    && isKnownGeometryPreservingShaderHook(material.onBeforeCompile);
}

// Capture local RGB after Three has evaluated point/spot attenuation, material response and
// real shadow visibility. Reuse the existing directional loop for the smooth geometric term;
// rebuilding it from raw light colors would put unoccluded sunlight back into a shadow.
function nocturnePhysicalLightChunk() {
  const chunk = LOCAL_LIGHT_CHUNK;
  const directional = '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )';
  const end = '#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )';
  const call = DIRECT_LIGHT_CALL;
  const startIndex = chunk.indexOf(directional), endIndex = chunk.indexOf(end);
  const localLights = chunk.slice(0, startIndex);
  if (startIndex < 0 || endIndex < startIndex || !chunk.slice(startIndex, endIndex).includes(call)) {
    throw new Error('[render] NOCTURNE physical light shader contract changed');
  }
  const sun = chunk.slice(startIndex, endIndex).replace(call, `
    sfShadowedDirectional[ i ] = directLight.color;
    ${call}
    sfDirectionalGeometricDiffuse += directLight.color
      * saturate(dot(nonPerturbedNormal, directLight.direction)) * BRDF_Lambert(material.diffuseColor);`);
  return localLights + `
    vec3 sfLocalPhysicalDiffuse = reflectedLight.directDiffuse;
    vec3 sfLocalPhysicalSpecular = reflectedLight.directSpecular;
    #ifdef USE_SHEEN
    vec3 sfLocalPhysicalSheen = sheenSpecularDirect;
    #endif
    #ifdef USE_CLEARCOAT
    vec3 sfLocalPhysicalClearcoat = clearcoatSpecularDirect;
    #endif
    vec3 sfDirectionalGeometricDiffuse = vec3(0.0);
    // Capture each source after Three applies its own shadow; the coat reuses this color.
    #if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
    vec3 sfShadowedDirectional[ NUM_DIR_LIGHTS ];
    #endif
  ` + sun + chunk.slice(endIndex);
}
const NOCTURNE_PHYSICAL_LIGHT_CHUNK = nocturnePhysicalLightChunk();

export const ILLUSTRATED_SURFACE_GLSL = /* glsl */`
  // Recover illumination independently of painted colour. This leaves markings, texture
  // gradients and material differences intact instead of posterizing final RGB.
  float sfPaintPigmentY = dot(max(diffuseColor.rgb * (1.0 - metalnessFactor), vec3(0.0)),
    vec3(0.2126, 0.7152, 0.0722));
  float sfPaintLuma = max(sfPaintPigmentY, 0.025);
  vec3 sfLightRgb = max(reflectedLight.directDiffuse - sfLocalPhysicalDiffuse, vec3(0.0))
    + reflectedLight.indirectDiffuse;
  float sfLight = dot(sfLightRgb, vec3(0.2126, 0.7152, 0.0722)) / sfPaintLuma;
  // Only the broad sun/ambient response receives the graphic Look. Both smooth and detailed
  // sunlight retain the real shadow factor. Local light keeps its physical RGB independently.
  vec3 sfLowRgb = reflectedLight.indirectDiffuse + sfDirectionalGeometricDiffuse;
  float sfLow = dot(sfLowRgb, vec3(0.2126, 0.7152, 0.0722)) / sfPaintLuma;
  float sfResidual = sfLight - sfLow;
  // Compress irradiance before shaping it: the sunlit roof receives >1.0 in the live
  // rig. Thresholding raw irradiance below 0.86 left almost the whole fleet in one band.
  // Rounded transitions describe pools of ink, with a broad lacquer light above them.
  // Keyed on sfLow so a scratch can never mint a spurious band edge.
  float sfExposure = sfLow / (0.85 + sfLow);
  float sfWidth = max(fwidth(sfExposure) * 1.25, 0.018);
  float sfPenumbra = smoothstep(0.28 - sfWidth, 0.39 + sfWidth, sfExposure);
  float sfBodyLight = smoothstep(0.47 - sfWidth, 0.56 + sfWidth, sfExposure);
  float sfSunlight = smoothstep(0.65 - sfWidth, 0.70 + sfWidth, sfExposure);
  float sfBands = 0.11 + 0.235 * sfPenumbra + 0.64 * sfBodyLight + 0.64 * sfSunlight;
  // The band share is a Look value (v9 shipped a fixed 0.55): the graphic pools keep the
  // broad read while the true low-frequency response and the full residual keep PBR material
  // response alive — highlights pool on polish, panel relief shades, flashes light.
  // How "finished" the surface is: 1 for smooth dielectric paint, toward 0 for rough stone and
  // for metal. It gates the clear coat below, and it scales the graphic treatment here: the
  // saturated shadow colour and hard light bands are a lacquer look, and on a rough faceted
  // rock they turn every facet into a harlequin patch. Stone keeps a softer, greyer version.
  float sfFinish = (1.0 - 0.85 * metalnessFactor) * (1.0 - smoothstep(0.50, 0.95, roughnessFactor));
  float sfStyle = 0.35 + 0.65 * sfFinish;
  float sfShaped = mix(sfLow, sfBands, sfLookBandMix * sfStyle) + sfResidual;
  vec3 sfHeatView = (viewMatrix * vec4(sfHeatCorePosition, 1.0)).xyz;
  float sfHeat = sfHeatCoreRadius > 0.0
    ? 1.0 - smoothstep(0.0, sfHeatCoreRadius, distance(-vViewPosition, sfHeatView)) : 0.0;
  vec3 sfWarmKey = mix(sfLookLightTint, vec3(1.0, 0.434, 0.117), sfHeat);
  vec3 sfInkTint = mix(sfLookShadowTint, sfWarmKey, sfBodyLight);
  sfInkTint = mix(vec3(dot(sfInkTint, vec3(0.2126, 0.7152, 0.0722))), sfInkTint, sfStyle);
  vec3 sfLightScale = sfInkTint * (sfShaped / max(sfLight, 0.025));
  reflectedLight.directDiffuse = max(reflectedLight.directDiffuse - sfLocalPhysicalDiffuse, vec3(0.0))
    * sfLightScale + sfLocalPhysicalDiffuse;
  reflectedLight.indirectDiffuse *= sfLightScale;
  // Geometric normals, not normal-map scratches: contours belong to the hull form.
  float sfFacing = abs(dot(nonPerturbedNormal, geometryViewDir));
  float sfContour = 1.0 - sfLookContour * (1.0 - smoothstep(0.09, 0.38, sfFacing));
  float sfGrazing = clamp(1.0 - sfFacing, 0.0, 1.0);
  // A rim is for edges. From behind a ship its whole flat deck is grazing, and a rim there veils the paint.
  float sfDeckUp = max(dot(nonPerturbedNormal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), 0.0);
  float sfSideOn = 1.0 - sfDeckUp * sfDeckUp;
  // Clear coat. Smooth dielectric paint carries a lacquer layer; rough stone, dry ceramic and
  // bare metal (which already mirrors through its base lobe) do not. The weight comes from
  // the material's own roughness/metalness, so the panel texture's roughness structure
  // breaks the gloss up per plate and no per-material state is needed.
  float sfCoatWeight = sfLookCoat * sfFinish;
  vec3 sfCoatLight = vec3(0.0);
  vec3 sfRimLight = vec3(0.0);
  if (sfCoatWeight > 0.004) {
    // Widen the lobe where the form curves faster than a pixel (bevels at chase zoom), the
    // same geometric anti-aliasing the base lobe uses, so glints do not crawl.
    vec3 sfNormalDelta = max(abs(dFdx(nonPerturbedNormal)), abs(dFdy(nonPerturbedNormal)));
    float sfCoatRough = clamp(sfLookCoatRoughness
      + max(max(sfNormalDelta.x, sfNormalDelta.y), sfNormalDelta.z), 0.06, 1.0);
    float sfCoatAlpha = sfCoatRough * sfCoatRough;
    float sfCoatAlpha2 = sfCoatAlpha * sfCoatAlpha;
    #if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
    for (int sfJ = 0; sfJ < NUM_DIR_LIGHTS; sfJ++) {
      vec3 sfToLight = directionalLights[sfJ].direction;
      float sfNoL = saturate(dot(nonPerturbedNormal, sfToLight));
      // The sun lobe is exactly zero for a back-facing light. Avoid the half-vector normalize,
      // lobe arithmetic and color multiply on that zero-contribution path; the positive path is
      // unchanged, so this is a shader-cost reduction rather than a look adjustment.
      if (sfNoL > 0.0) {
        vec3 sfHalf = normalize(sfToLight + geometryViewDir);
        float sfNoH = saturate(dot(nonPerturbedNormal, sfHalf));
        float sfVoH = saturate(dot(geometryViewDir, sfHalf));
        float sfSunFresnel = 0.04 + 0.96 * pow(1.0 - sfVoH, 5.0);
        float sfLobe = sfNoH * sfNoH * (sfCoatAlpha2 - 1.0) + 1.0;
        sfCoatLight += sfShadowedDirectional[sfJ] * sfLookCoatTint * (sfCoatWeight * sfSunFresnel)
          * (sfLookCoatSun * sfNoL * 0.25 * sfCoatAlpha2 / (PI * sfLobe * sfLobe));
      }
    }
    #endif
    #ifdef USE_ENVMAP
    float sfCoatFresnel = 0.05 + sfLookCoatEdge * pow(sfGrazing, 5.0);
    sfCoatLight += getIBLRadiance(geometryViewDir, nonPerturbedNormal, sfCoatRough)
      * sfLookCoatTint * (sfCoatWeight * sfCoatFresnel * sfLookCoatEnv);
    #endif
  }
  // The limb picks up the opposing stage light, strongest away from the key. Stone has
  // no lacquer, but its grazing facets still need to separate from black space.
  sfRimLight = sfLookRim * (sfLookRimStrength * (sfCoatWeight * sfSideOn + sfRockSurface * sfLookRockRim)
    * pow(sfGrazing, sfLookRimPower) * (1.0 - 0.55 * sfBodyLight));
  // Claimed rock shade regions keep zero gain outside their bounds; inside, derive flat facet
  // normals and step the key response into distinct LOOK-04 bands for cut wall readability.
  ${SHADE_REGION_GAIN_GLSL}
  float sfCutS2 = 0.0;
  float sfCutStepLevel = 1.0;
  vec3 sfCutStepTint = vec3(1.0);
  if (sfShadeRegionGain > 0.001 && sfRockSurface > 0.5) {
    float sfFacetKey = sfExposure;
    #if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
    vec3 sfKeyDir = normalize(directionalLights[0].direction);
    float sfHalfLambert = clamp(0.5 + 0.5 * dot(sfFacetNormal, sfKeyDir), 0.0, 1.0);
    float sfDirShadow = dot(sfDirectionalGeometricDiffuse, vec3(0.2126, 0.7152, 0.0722)) / sfPaintLuma;
    sfFacetKey = mix(sfHalfLambert * 0.48, sfHalfLambert * 0.65 + 0.35 * clamp(sfDirShadow, 0.0, 1.0),
      smoothstep(0.02, 0.25, sfDirShadow));
    #else
    sfFacetKey = clamp(sfExposure + dot(sfFacetNormal - nonPerturbedNormal, geometryViewDir) * 0.5, 0.0, 1.0);
    #endif
    float sfCutSignal = clamp(sfFacetKey + sfShadeFacetBias, 0.0, 1.0);
    float sfCutFw = clamp(max(fwidth(sfCutSignal) * 1.1, 0.015), 0.015, 0.045);
    float sfCutS1 = smoothstep(0.24 - sfCutFw, 0.24 + sfCutFw, sfCutSignal);
    sfCutS2 = smoothstep(0.46 - sfCutFw, 0.46 + sfCutFw, sfCutSignal);
    float sfCutS3 = smoothstep(0.68 - sfCutFw, 0.68 + sfCutFw, sfCutSignal);
    sfCutStepLevel = 0.20 + 0.38 * sfCutS1 + 0.60 * sfCutS2 + 0.77 * sfCutS3;
    sfCutStepTint = mix(sfLookShadowTint, sfLookLightTint, 0.15 * sfCutS1 + 0.45 * sfCutS2 + 0.40 * sfCutS3);
    vec3 sfCutRimTint = mix(sfLookRim, vec3(0.90, 0.87, 0.82), 0.80 * sfShadeRegionGain);
    float sfCutEdge = pow(sfGrazing, max(sfLookRimPower * 0.82, 1.4)) * (0.45 + 0.55 * (1.0 - sfCutS2 * 0.55));
    sfRimLight = max(sfRimLight, sfCutRimTint * (sfLookRimStrength * sfLookRockRim * sfCutEdge * 1.45 * sfShadeRegionGain));
  }
`;

const THREE_DEFAULT_PROGRAM_KEY_PARTS = new Set([
  '',
  'MeshStandardMaterial',
  'MeshPhysicalMaterial',
  'MeshBasicMaterial',
  'standard',
  'physical',
  'basic',
]);
const PACKED_ORM_FAMILY_TOKEN = 'spaceface-packed-orm-single-sample-v1';
const ROUGHNESS_BREAKUP_FAMILY_TOKEN = 'spaceface-surface-breakup-v4-file-scope';
const COMMON_ROCK_FAMILY_TOKEN = 'spaceface-common-rock-geology-pbr-v5';
const FAMILY_TOKEN_MAX_LENGTH = 96;

function isLeftoverProgramKeyNoise(token) {
  if (!token || THREE_DEFAULT_PROGRAM_KEY_PARTS.has(token)) return true;
  if (token.length > FAMILY_TOKEN_MAX_LENGTH) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) return true;
  // Packed-ORM compose concatenates onBeforeCompile.toString(), which embeds GLSL `|` and quotes.
  // Those fragments mint a program per clone if they survive as family tokens.
  return !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(token);
}

function receiptFamilyTokens(material) {
  const data = material && material.userData;
  if (!data) return [];
  const tokens = [];
  if (data.spacefacePackedOrmSingleSample === true) tokens.push(PACKED_ORM_FAMILY_TOKEN);
  if (data.spacefaceRoughnessBreakup === true) tokens.push(ROUGHNESS_BREAKUP_FAMILY_TOKEN);
  // Cloning preserves userData even when a legacy path drops the own-property cache-key
  // function. The geology hook is part of this material identity, so recover its family token
  // instead of splitting one shader into keyed and keyless spellings.
  if (data.spacefacePbrAttribute === 'sfGeologyPbr') tokens.push(COMMON_ROCK_FAMILY_TOKEN);
  if (data.spacefaceIllustratedSurface) tokens.push(String(data.spacefaceIllustratedSurface));
  if (data.spacefaceTriplanarRock) tokens.push('spaceface-rock-triplanar-v1');
  return tokens;
}

/**
 * Keep shader-family tokens (packed-ORM, breakup, illustration). Drop Three type names,
 * UUID uniqueness, and onBeforeCompile source so a new hull paint binds textures without
 * minting a program.
 */
export function canonicalizeSurfaceProgramFamilyKey(previousKey, extraToken) {
  const seen = new Set();
  const parts = [];
  const push = (value) => {
    const token = String(value || '').trim();
    if (isLeftoverProgramKeyNoise(token) || seen.has(token)) return;
    seen.add(token);
    parts.push(token);
  };
  for (const piece of String(previousKey || '').split('|')) push(piece);
  push(extraToken);
  // Family membership is a set, not a sequence. Compose order used to leak into the cache key
  // (packed-ORM before illustration on one clone, after it on another), minting a second program
  // for byte-identical shader features. Sort the surviving tokens so every installation order
  // settles on one spelling.
  parts.sort();
  return parts.join('|');
}

/**
 * PERF-HOT-04: the family key already installed on an unchanged material.
 *
 * This walk runs on every presentation bind, authored-upgrade settle and warm re-stamp, so a
 * subtree that is already canonical still paid the full split/regex canonicalize plus an
 * `onBeforeCompile.toString()` per material — four family passes each once packed-ORM, breakup and
 * illustration tokens are present (2.1–2.4 ms a frame over 700 live materials in Adventure,
 * INV-13).
 *
 * The canonical key is a pure function of the inputs this walk reads: the string the material's key
 * function returns, that function's identity, the compile hook's identity (only its source text is
 * read, and a function object's source text never changes), and the three family flags on userData.
 * Memoize that set per material. A WeakMap key dies with the material, and a memo only ever
 * describes a state this function already settled, so a hit can only answer "unchanged".
 *
 * `constant` marks a memo whose key function is the closure this function installed: that closure
 * ignores its receiver and returns the memoized string, so a matching identity settles the key
 * without calling it. Every other memo re-reads the string (the material's own key function may
 * answer differently over time), which is the only case that pays a call.
 */
const CANONICAL_SURFACE_PROGRAM_KEYS = new WeakMap();

function surfaceFamilyFlags(material) {
  const data = material.userData;
  return {
    packedOrm: !!data && data.spacefacePackedOrmSingleSample === true,
    breakup: !!data && data.spacefaceRoughnessBreakup === true,
    triplanar: !!data && !!data.spacefaceTriplanarRock,
    commonRock: !!data && data.spacefacePbrAttribute === 'sfGeologyPbr',
    // receiptFamilyTokens stringifies the version, so compare what it would push.
    illustrated: data && data.spacefaceIllustratedSurface ? String(data.spacefaceIllustratedSurface) : '',
  };
}

function memoDescribes(memo, material, keyFunction, compileHook) {
  if (memo.compileHook !== compileHook) return false;
  const flags = surfaceFamilyFlags(material);
  if (memo.packedOrm !== flags.packedOrm || memo.breakup !== flags.breakup
      || memo.triplanar !== flags.triplanar || memo.commonRock !== flags.commonRock
      || memo.illustrated !== flags.illustrated) return false;
  if (memo.keyFunction !== keyFunction) return false;
  // The installed closure is a constant: it answers `memo.current` for any receiver.
  if (memo.constant === true) return true;
  return memo.current === String(keyFunction.call(material) || '');
}

/**
 * Rewrite leftover unique keys on Standard/Physical materials after compose clones.
 * ShaderMaterial identities stay untouched. Does not force needsUpdate — first bind
 * happens before first compile so the family key is the one that compiles.
 */
export function canonicalizeInstalledSurfaceProgramKey(material) {
  if (!material || (!material.isMeshStandardMaterial && !material.isMeshPhysicalMaterial)) return false;
  const keyFunction = typeof material.customProgramCacheKey === 'function' ? material.customProgramCacheKey : null;
  const compileHook = material.onBeforeCompile;
  const memo = CANONICAL_SURFACE_PROGRAM_KEYS.get(material);
  if (memo && memoDescribes(memo, material, keyFunction, compileHook)) return false;
  const current = keyFunction ? String(keyFunction.call(material) || '') : '';
  const compileSource = typeof compileHook === 'function'
    ? String(compileHook.toString() || '')
    : '';
  const source = current && current === compileSource ? '' : current;
  let next = canonicalizeSurfaceProgramFamilyKey(source);
  const tokens = receiptFamilyTokens(material);
  for (const token of tokens) {
    next = canonicalizeSurfaceProgramFamilyKey(next, token);
  }
  const flags = surfaceFamilyFlags(material);
  if (keyFunction && next === current) {
    // The material already answers its own canonical key — nothing to install, but the settled
    // state is worth remembering so the next walk skips the derivation.
    CANONICAL_SURFACE_PROGRAM_KEYS.set(material, {
      keyFunction, compileHook, current, constant: false, ...flags,
    });
    return false;
  }
  material.customProgramCacheKey = () => next;
  // Record the settled state: the canonical key the installed closure returns plus every input
  // that decides it. A later call with the same key function, compile hook, returned string and
  // family flags answers false without re-deriving; any changed input — a re-wrapped hook, a new
  // key function, a new family flag, a different returned string — misses and canonicalizes anew.
  CANONICAL_SURFACE_PROGRAM_KEYS.set(material, {
    keyFunction: material.customProgramCacheKey,
    compileHook,
    current: next,
    constant: true,
    ...flags,
  });
  return true;
}

export function canonicalizeObjectSurfaceProgramKeys(root) {
  if (!root) return 0;
  let changed = 0;
  const visit = (material) => {
    if (canonicalizeInstalledSurfaceProgramKey(material)) changed += 1;
  };
  if (typeof root.traverse === 'function') {
    root.traverse((object) => {
      // One visit per drawable slot, without minting a wrapper array per node — this walk runs on
      // every bind and settle, and a scene is thousands of nodes.
      const material = object.material;
      if (!material) return;
      if (Array.isArray(material)) {
        for (let i = 0; i < material.length; i += 1) visit(material[i]);
        return;
      }
      visit(material);
    });
    return changed;
  }
  visit(root);
  return changed;
}

// Stepped twin: explicit-stack pre-order DFS identical to traverse, yielding per
// 512 nodes so the packaged-commit leg paces instead of landing as one span.
export function* canonicalizeObjectSurfaceProgramKeysSteps(root) {
  if (!root) return 0;
  const visitObject = (object) => {
    let changed = 0;
    const material = object.material;
    if (!material) return 0;
    if (Array.isArray(material)) {
      for (let i = 0; i < material.length; i += 1) {
        if (canonicalizeInstalledSurfaceProgramKey(material[i])) changed += 1;
      }
      return changed;
    }
    if (canonicalizeInstalledSurfaceProgramKey(material)) changed += 1;
    return changed;
  };
  if (typeof root.traverse !== 'function') return visitObject(root);
  let changed = 0;
  const stack = [root];
  let visited = 0;
  while (stack.length > 0) {
    const object = stack.pop();
    if ((++visited % 512) === 0) yield;
    changed += visitObject(object);
    const children = object && object.children;
    if (!Array.isArray(children)) continue;
    for (let i = children.length - 1; i >= 0; i -= 1) {
      if (children[i]) stack.push(children[i]);
    }
  }
  return changed;
}

// Advance the player hull's frost from the combat status published by the simulation.
export function updateCryoFrost(state, mesh, previous, dt) {
  const player = state?.entities?.get?.(state.playerId);
  const status = state?.combat?.entities?.[state.playerId]?.statuses?.status_cryo_lock;
  const inCryo = state?.run?.arenaId === 'cryo_drift' && player && player.alive !== false;
  const cold = inCryo && status && status.expiresTick > (state.tick || 0);
  const frost = Math.max(0, Math.min(1, (previous || 0) + Math.max(0, dt || 0) * (cold ? 0.25 : -0.5)));
  if (mesh) mesh.userData.cryoFrost = frost;
  return frost;
}

/** Chain existing packed-ORM/breakup hooks. One version key for every colour and hull. */
export function installIllustratedSurface(material) {
  if (!material || (!material.isMeshStandardMaterial && !material.isMeshPhysicalMaterial)
      || material.transparent || material.opacity < 1 || material.transmission > 0) return false;
  if (material.onBeforeCompile?.[TAG] === ILLUSTRATED_SURFACE_KEY) return true;
  const previousHook = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey?.() || '';
  const previousBeforeRender = material.onBeforeRender;
  const rimOnly = !Object.hasOwn(material, 'onBeforeRender')
    && previousBeforeRender === Material.prototype.onBeforeRender;
  const plowRimUniform = { value: 0 };
  const frostUniform = { value: 0 };
  function illustratedSurfaceShader(shader, renderer) {
    previousHook?.call(this, shader, renderer);
    if (!shader.fragmentShader.includes(LIGHT_NEEDLE) || !shader.fragmentShader.includes(OUTPUT_NEEDLE)) {
      throw new Error('[render] illustrated surface: physical lighting shader contract changed');
    }
    const pigment = this.userData?.spacefaceIllustratedPigment;
    shader.uniforms ??= {};
    // Shared objects, not copies: look.js writes one value and every hull program reads it.
    Object.assign(shader.uniforms, LOOK_SURFACE_UNIFORMS);
    shader.uniforms.sfPlowRim = plowRimUniform;
    shader.uniforms.sfFrost = frostUniform;
    shader.uniforms.sfPlowRimColor = PLOW_RIM_COLOR_UNIFORM;
    // Honour the authored/role env intensity under scene.environment (three only applies
    // material.envMapIntensity to an explicit material.envMap), scaled by the Look.
    const hullMaterial = this;
    shader.uniforms.sfAuthoredEnv = { get value() {
      return hullMaterial.envMap ? 1 : (Number.isFinite(hullMaterial.envMapIntensity) ? hullMaterial.envMapIntensity : 1);
    } };
    shader.uniforms.sfPaintPigment = { value: new Color(pigment?.color || '#ffffff') };
    shader.uniforms.sfPaintStrength = { value: pigment?.strength || 0 };
    const sharedRole = this.userData?.spacefaceSharedMaterialRole;
    const isRockRole = sharedRole === 'rock'
      || (!sharedRole && this.userData?.spacefaceMaterialRole === 'geology');
    shader.uniforms.sfRockSurface = { value: isRockRole ? 1 : 0 };
    const layout = this.userData?.spacefaceHullLayout;
    shader.uniforms.sfLayoutKind = { value: layout?.kind || 0 };
    shader.uniforms.sfLayoutStrength = { value: layout?.strength || 0 };
    shader.uniforms.sfLayoutAccent = { value: new Color(layout?.accent || '#ffffff') };
    shader.uniforms.sfHullCenter = { value: new Vector3().fromArray(layout?.center || [0, 0, 0]) };
    shader.uniforms.sfHullSize = { value: new Vector3().fromArray(layout?.size || [1, 1, 1]) };
    const stencils = this.userData?.spacefaceHullStencils;
    const hostileMaterial = this;
    const hostileRgb = new Color(HOSTILE_RIM_COLOR);
    const hostileRim = new Vector4(hostileRgb.r, hostileRgb.g, hostileRgb.b, 0);
    shader.uniforms.sfHostileRim = { get value() {
      hostileRim.w = hostileRimParams(hostileMaterial.userData).rim;
      return hostileRim;
    } };
    shader.uniforms.sfAlbedoFloor = { get value() { return hostileRimParams(hostileMaterial.userData).floor; } };
    shader.uniforms.sfStencilMap = { value: stencils?.texture || stencilFallbackTexture() };
    shader.uniforms.sfStencilStrength = { value: stencils?.strength || 0 };
    // Directed wear: raiders and the Hitch only. Civil hulls carry no payload, so strength 0 skips the fetch.
    const wear = this.userData?.spacefaceHullWear;
    shader.uniforms.sfWearMap = { value: wear?.texture || stencilFallbackTexture() };
    shader.uniforms.sfWearStrength = { value: wear?.strength || 0 };
    shader.uniforms.sfWearCenter = { value: new Vector3().fromArray(wear?.center || [0, 0, 0]) };
    shader.uniforms.sfWearSize = { value: new Vector3().fromArray(wear?.size || [1, 1, 1]) };
    shader.uniforms.sfStencilCenter = { value: new Vector3().fromArray(stencils?.center || [0, 0, 0]) };
    shader.uniforms.sfStencilSize = { value: new Vector3().fromArray(stencils?.size || [1, 1, 1]) };
    if (shader.vertexShader) shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 sfHullPosition;\nvarying vec3 vSfHullPosition;\nuniform float sfPlowRim;\nvarying float vPlowRim;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSfHullPosition = sfHullPosition;')
      .replace('#include <color_vertex>', `#include <color_vertex>
        vPlowRim = sfPlowRim;
        #ifdef USE_INSTANCING_COLOR
          // The instanced pickup stream reserves (1, -1, 1 + gain).
          // Restore vertex colour and use the negative half of the existing
          // effect scalar. Ordinary instance tints and raised plow rims pass through.
          if (instanceColor.r == 1.0 && instanceColor.g == -1.0 && instanceColor.b >= 1.0) {
            vPlowRim = -instanceColor.b;
            vColor.gb /= instanceColor.gb;
          } else if (instanceColor.r > 1.001) {
            vPlowRim = instanceColor.r - 1.0;
            vColor.r /= instanceColor.r;
          }
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <envmap_physical_pars_fragment>',
        ShaderChunk.envmap_physical_pars_fragment.replaceAll('* envMapIntensity', '* (envMapIntensity * sfAuthoredEnv * sfLookSceneEnv)'))
      .replace('#include <common>', `#include <common>
        uniform vec3 sfPlowRimColor;
        varying float vPlowRim;
        uniform float sfAuthoredEnv;
        uniform float sfLookSceneEnv;
        uniform float sfLookAlbedoGamma;
        uniform float sfLookAlbedoSaturation;
        uniform float sfLookBandMix;
        uniform float sfLookContour;
        uniform float sfLookCoat;
        uniform float sfLookCoatRoughness;
        uniform float sfLookCoatEnv;
        uniform float sfLookCoatSun;
        uniform float sfLookCoatEdge;
        uniform float sfLookPaintCeiling;
        uniform float sfLookSurfaceCeiling;
        uniform float sfLookRimStrength;
        uniform float sfLookRimPower;
        uniform float sfLookRockFill;
        uniform float sfLookRockFloor;
        uniform float sfLookRockRim;
        uniform float sfLookCryoRockGloss;
        uniform float sfRockSurface;
        uniform vec3 sfLookShadowTint;
        uniform vec3 sfLookLightTint;
        uniform vec3 sfHeatCorePosition;
        uniform float sfHeatCoreRadius;
        uniform vec3 sfLookCoatTint;
        uniform vec3 sfLookRim;
        uniform vec3 sfPaintPigment;
        uniform float sfPaintStrength;
        uniform float sfLayoutKind;
        uniform float sfLayoutStrength;
        uniform vec3 sfLayoutAccent;
        uniform vec3 sfHullCenter;
        uniform vec3 sfHullSize;
        uniform sampler2D sfStencilMap;
        uniform float sfStencilStrength;
        uniform vec3 sfStencilCenter;
        uniform vec3 sfStencilSize;
        uniform sampler2D sfWearMap;
        uniform float sfWearStrength;
        uniform float sfFrost;
        uniform vec3 sfWearCenter;
        uniform vec3 sfWearSize;
        uniform vec4 sfHostileRim;
        uniform float sfAlbedoFloor;
        varying vec3 vSfHullPosition;
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float sfSurfaceRelief = 0.0;
        float sfSurfaceRoughnessDelta = 0.0;
        float sfSurfaceMetalnessScale = 1.0;
        // Materials carrying neither pigment, layout nor a stencil sheet produce only identity
        // contributions here (mix(c, x, 0) == c), so the whole chain skips under one
        // uniform-coherent predicate — no new program key, no per-pixel branch. Layout still
        // reads sfAlbedoY/sfNeutralPaint, so the shared terms sit inside the disjunction.
        if (sfPaintStrength > 0.0 || sfLayoutStrength > 0.0 || sfStencilStrength > 0.0 || sfWearStrength > 0.0 || sfFrost > 0.0) {
          float sfAlbedoY = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          float sfChroma = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b))
            - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
          float sfNeutralPaint = 1.0 - smoothstep(0.70, 1.45, sfChroma / max(sfAlbedoY, 0.02));
          if (sfPaintStrength > 0.0) {
            // Pigment carries its own value. Normalizing it to the source's white roof value
            // clips the coloured channels into pastel under the sector key light.
            float sfDepthTone = 1.0 - 0.10 * smoothstep(0.12, 0.60, 1.0 - sfAlbedoY);
            vec3 sfUnderTone = sfPaintPigment * vec3(0.92, 0.95, 1.06);
            vec3 sfOverTone = sfPaintPigment * vec3(1.05, 1.02, 0.95);
            vec3 sfRichPigment = mix(sfUnderTone, sfOverTone, smoothstep(0.15, 0.80, sfAlbedoY));
            vec3 sfLacquer = sfRichPigment * ((1.65 * sfAlbedoY / (0.32 + sfAlbedoY)) * sfDepthTone);
            vec3 sfTexGrain = diffuseColor.rgb / max(sfAlbedoY, 0.04);
            sfLacquer *= mix(vec3(1.0), sfTexGrain, 0.28);
            diffuseColor.rgb = mix(diffuseColor.rgb, sfLacquer, sfNeutralPaint * sfPaintStrength);
          }
          if (sfLayoutStrength > 0.0) { ${HULL_LAYOUT_GLSL} }
          if (sfStencilStrength > 0.0) { ${STENCIL_GLSL} }
          if (sfWearStrength > 0.0) { ${WEAR_GLSL} }
          if (sfFrost > 0.0) {
            // Reuse the hull detail sheet and its hull-space projection for ice on panel edges.
            vec3 fp = (vSfHullPosition - sfWearCenter) / max(sfWearSize, vec3(0.001));
            vec2 uv = fp.xz + 0.5;
            vec4 detail = texture2D(sfWearMap, uv);
            float edge = smoothstep(0.18, 0.48, max(abs(fp.x), abs(fp.z)));
            float ice = clamp(sfFrost * (0.48 + 0.35 * edge + 0.65 * max(detail.a, detail.b)), 0.0, 0.9);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.68, 0.88, 0.98), ice);
            sfSurfaceRoughnessDelta += ice * 0.3;
            sfSurfaceMetalnessScale *= 1.0 - ice * 0.5;
          }
        }
      `)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        // Recessed paint-panel joints catch light through the existing material normal. Their
        // relief disappears before becoming subpixel; source normal-map manufacture remains.
        if (sfLayoutStrength > 0.0) {
          vec3 sfDx = dFdx(-vViewPosition), sfDy = dFdy(-vViewPosition);
          vec3 sfR1 = cross(sfDy, normal), sfR2 = cross(normal, sfDx);
          float sfDet = dot(sfDx, sfR1);
          vec3 sfGradient = sign(sfDet) * (dFdx(sfSurfaceRelief) * sfR1 + dFdy(sfSurfaceRelief) * sfR2);
          normal = normalize(max(abs(sfDet), 0.000001) * normal - sfGradient);
        }
      `)
      // Paint value and chroma are Look values: gamma 1 shows the authored albedo (the retired
      // pass lifted it by pow 0.80 into pastel), saturation deepens colour at constant luminance.
      // Illustrated metal retains a small diffuse response so its silhouette and paint read
      // against space even when the reflected environment is nearly black. Texture metal masks
      // still separate materials; the source assets and their calibrated values are untouched.
      .replace('#include <lights_physical_fragment>', `
        diffuseColor.rgb = pow(max(diffuseColor.rgb, vec3(0.0)), vec3(sfLookAlbedoGamma));
        diffuseColor.rgb = max(mix(vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))),
          diffuseColor.rgb, sfLookAlbedoSaturation), vec3(0.0));
        if (sfAlbedoFloor > 0.0) {
          float sfFloorY = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          if (sfFloorY < sfAlbedoFloor) diffuseColor.rgb *= min(sqrt(sfAlbedoFloor / max(sfFloorY, 0.02)), 3.0);
        }
        metalnessFactor = clamp(metalnessFactor * sfSurfaceMetalnessScale, 0.0, 1.0);
        metalnessFactor = mix(metalnessFactor, metalnessFactor * 0.80, 1.0 - metalnessFactor);
        roughnessFactor = clamp(roughnessFactor + sfSurfaceRoughnessDelta, 0.04, 0.98);
        roughnessFactor = mix(roughnessFactor, 0.25, sfRockSurface * sfLookCryoRockGloss);
        #include <lights_physical_fragment>`)
      .replace('#include <lights_fragment_begin>', NOCTURNE_PHYSICAL_LIGHT_CHUNK)
      .replace(LIGHT_NEEDLE, LIGHT_NEEDLE + '\n' + ILLUSTRATED_SURFACE_GLSL)
      // The contour belongs to paint. The coat and the rim sit outside it, so a polished edge
      // catches a bright accent over the dark contour instead of becoming dead black.
      // Paint never emits: lit pigment rolls off under the Look's ceiling, which sits below the
      // bloom threshold, so a sunlit ivory wall keeps its form instead of glowing. Coat, rim,
      // specular and lamps are light and stay free to bloom.
      .replace(OUTPUT_NEEDLE, `
        if (sfShadeRegionGain > 0.001) {
          vec3 sfBroadDiffuse = max(totalDiffuse - sfLocalPhysicalDiffuse, vec3(0.0));
          vec3 sfBroadSpecular = max(totalSpecular - sfLocalPhysicalSpecular, vec3(0.0));
          float sfPocketFloorMix = mix(1.0, sfShadeBroadFloor, sfShadeRegionGain);
          sfBroadSpecular *= sfPocketFloorMix;
          #ifdef USE_SHEEN
          sheenSpecularDirect = (sheenSpecularDirect - sfLocalPhysicalSheen) * sfPocketFloorMix + sfLocalPhysicalSheen;
          sheenSpecularIndirect *= sfPocketFloorMix;
          #endif
          #ifdef USE_CLEARCOAT
          clearcoatSpecularDirect = (clearcoatSpecularDirect - sfLocalPhysicalClearcoat) * sfPocketFloorMix + sfLocalPhysicalClearcoat;
          clearcoatSpecularIndirect *= sfPocketFloorMix;
          #endif
          if (sfRockSurface > 0.5) {
            float sfCutPigmentY = max(sfPaintPigmentY, 0.0001);
            vec3 sfCutFloorPigment = diffuseColor.rgb * (1.0 - metalnessFactor)
              * (max(sfCutPigmentY, sfLookRockFloor) / sfCutPigmentY);
            vec3 sfCutStepLight = sfCutStepTint * sfCutStepLevel * sfShadeBroadFloor;
            float sfCutPhysMix = mix(0.32, 0.85, clamp(sfCutS2, 0.0, 1.0));
            vec3 sfSteppedDiffuse = max(sfBroadDiffuse, sfCutFloorPigment * 0.08)
              * mix(vec3(1.0), sfCutStepLight * 0.72, sfCutPhysMix)
              + sfCutFloorPigment * sfCutStepLight * 0.58;
            float sfRockCutBlend = clamp(sfShadeRegionGain * max(sfShadeFacetContrast, 0.0), 0.0, 1.0);
            sfBroadDiffuse = mix(sfBroadDiffuse, sfSteppedDiffuse, sfRockCutBlend);
          } else {
            sfBroadDiffuse *= sfPocketFloorMix;
          }
          totalDiffuse = sfBroadDiffuse + sfLocalPhysicalDiffuse;
          totalSpecular = sfBroadSpecular + sfLocalPhysicalSpecular;
        }
        // Retain scanned pigment/strata under reflected terrain fill. Read the final
        // diffuse response here: aomap_fragment runs after lights_fragment_end and
        // can darken an apparently well-lit geological face. Pre-AO sfLight and the
        // geometric band are not measurements of the pigment reaching the screen.
        // Lit stone keeps its response; the pigment ceiling still bounds dark-face fill.
        float sfRockIllumination = dot(max(totalDiffuse, vec3(0.0)), vec3(0.2126, 0.7152, 0.0722)) / sfPaintLuma;
        vec3 sfRockPigment = diffuseColor.rgb * (1.0 - metalnessFactor);
        // sfPaintPigmentY is the un-clamped authored luminance. The separate 0.0001 guard keeps
        // nearly black source texels finite while allowing genuinely dark pigments to reach the
        // authored floor instead of being capped by sfPaintLuma's lighting denominator guard.
        float sfRockPigmentY = max(sfPaintPigmentY, 0.0001);
        float sfRockTargetY = max(sfRockPigmentY, sfLookRockFloor);
        vec3 sfRockFloorPigment = sfRockPigment * (sfRockTargetY / sfRockPigmentY);
        float sfRockShadowWeight = sfRockSurface * (1.0 - saturate(sfRockIllumination));
        vec3 sfRockFill = sfRockFloorPigment * sfLookShadowTint
          * (sfLookRockFill * sfRockShadowWeight);
        vec3 sfPaint = (totalDiffuse + sfRockFill) * sfContour;
        // Preserve real local RGB, geometric shading and occlusion above display white.
        // A scalar share of total paint would contaminate a red lamp with blue ambient fill.
        vec3 sfLocalIllumination = sfLocalPhysicalDiffuse * sfContour;
        vec3 sfBoundedPigment = max(sfPaint - sfLocalIllumination, vec3(0.0));
        float sfPaintY = dot(sfBoundedPigment, vec3(0.2126, 0.7152, 0.0722));
        // Keep sunlit ivory under bloom without suppressing actual searchlights or impacts.
        float sfHeadroom = 1.0 - 0.72 * smoothstep(sfLookPaintCeiling * 0.45, sfLookPaintCeiling, sfPaintY);
        float sfKnee = sfLookPaintCeiling * 0.6;
        if (sfPaintY > sfKnee) {
          float sfOver = sfPaintY - sfKnee;
          float sfRoom = sfLookPaintCeiling - sfKnee;
          sfBoundedPigment *= (sfKnee + sfOver * sfRoom / (sfOver + sfRoom)) / sfPaintY;
        }
        // LOOK-04 two energy bands: a lit surface never reaches the bloom bright-pass; only emission does.
        // Measured the way bloom measures (luminance, or 0.82 × the hottest channel), soft-kneed toward the
        // ceiling so highlights keep their gradient instead of clipping flat.
        vec3 sfSurfaceLight = sfBoundedPigment + sfLocalIllumination
          + sfRimLight * sfHeadroom + sfCoatLight + totalSpecular;
        float sfSurfaceY = max(dot(sfSurfaceLight, vec3(0.2126, 0.7152, 0.0722)),
          max(sfSurfaceLight.r, max(sfSurfaceLight.g, sfSurfaceLight.b)) * 0.82);
        float sfSurfaceKnee = sfLookSurfaceCeiling * 0.65;
        if (sfSurfaceY > sfSurfaceKnee) {
          float sfSurfaceOver = sfSurfaceY - sfSurfaceKnee;
          float sfSurfaceRoom = sfLookSurfaceCeiling - sfSurfaceKnee;
          sfSurfaceLight *= (sfSurfaceKnee + sfSurfaceOver * sfSurfaceRoom / (sfSurfaceOver + sfSurfaceRoom)) / sfSurfaceY;
        }
        if (vPlowRim < 0.0) {
          totalEmissiveRadiance *= -vPlowRim - 1.0;
        } else if (vPlowRim > 0.001) {
          totalEmissiveRadiance += sfPlowRimColor * (vPlowRim * ${PLOW_RIM_GAIN.toFixed(1)}) * pow(sfGrazing, ${PLOW_RIM_POWER.toFixed(2)});
        }
        if (sfHostileRim.w > 0.0) {
          // Warm limb light on the key side, so a dark hull keeps a lit edge in black space.
          float sfHostileKey = 0.4;
          #if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
          sfHostileKey = 0.25 + 0.75 * saturate(dot(nonPerturbedNormal, normalize(directionalLights[0].direction)) * 0.5 + 0.5);
          #endif
          totalEmissiveRadiance += sfHostileRim.rgb * (sfHostileRim.w * sfHostileKey * sfSideOn * pow(sfGrazing, 2.2));
        }
        vec3 outgoingLight = sfSurfaceLight + totalEmissiveRadiance;`);
    installNocturneProbeShader(shader);
    installShadeRegionShader(shader);
  }
  Object.assign(illustratedSurfaceShader, previousHook);
  const known = registerGeometryPreservingShaderHook(illustratedSurfaceShader, previousHook);
  illustratedSurfaceShader[TAG] = ILLUSTRATED_SURFACE_KEY;
  material.onBeforeCompile = illustratedSurfaceShader;
  material.onBeforeRender = function illustratedPlowRimBeforeRender(renderer, scene, camera, geometry, object, group) {
    previousBeforeRender?.call(this, renderer, scene, camera, geometry, object, group);
    // A rigid group's one draw stands in for its parts and wears their mark.
    let hull = object?.sfMarkedBy || object;
    plowRimUniform.value = Number(hull?.userData?.powerPlowRim) || 0;
    if (scene?.sfFrostActive === false) {
      frostUniform.value = 0;
      return;
    }
    while (hull && hull.userData?.cryoFrost === undefined) hull = hull.parent;
    frostUniform.value = Number(hull?.userData?.cryoFrost) || 0;
  };
  material.onBeforeRender.sfObjectUniforms = PER_SHIP_UNIFORMS;
  if (rimOnly) rimOnlyRenderHooks.add(material.onBeforeRender);
  // Pair the actual compile and draw hooks. A replacement or an unknown
  // predecessor keeps Three's full refresh, even if it copied userData.
  if (rimOnly && known) Object.defineProperties(illustratedSurfaceShader, {
    sfFlightBeforeRender: { value: material.onBeforeRender },
    sfPassUniforms: { value: PASS_UNIFORMS },
  });
  const familyKey = canonicalizeSurfaceProgramFamilyKey(previousKey, ILLUSTRATED_SURFACE_KEY);
  material.customProgramCacheKey = () => familyKey;
  material.userData.spacefaceIllustratedSurface = ILLUSTRATED_SURFACE_KEY;
  material.userData.powerPlowRimInstalled = true;
  material.needsUpdate = true;
  return true;
}
