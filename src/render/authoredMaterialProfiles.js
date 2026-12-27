import * as THREE from 'three';
import { stationProgramForWearClass } from '../data/palettes.js';
import { FOUNDRY_WORN_STEEL_TEXTURE, wornSteelAlbedoGlsl } from './arenaSets/foundryStoredLightMaterial.js';
import { canonicalizeSurfaceProgramFamilyKey, installIllustratedSurface } from './illustratedSurface.js';
import { installTriplanarRock, rockTriplanarFamilyForAsset } from './rockTriplanar.js';
import { applyIllustratedMaterialResponse, finishIndustrialStock, industrialGrainUniform } from './industrialMaterialFamilies.js';
import { resolveLookEmissiveGain } from '../data/lookMoods.js';
import { illustratedPigmentForMaterial } from './illustratedLivery.js';
import { hullLayoutForAsset } from './illustratedHullLayout.js';
import { resolveLampChannel } from '../data/lampChannels.js';
import { installLampBus } from './lampBus.js';
import { applyMaterialRoleBand, MATERIAL_ROLE_ALIASES, substanceRoleOverride } from '../data/materialRoleBands.js';
import { seatFlightGlass } from './canopyMaterialPolicy.js';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from './sharedMaterialRoles.js';
import { registerGeometryPreservingShaderHook } from './shaderPoseProvenance.js';

function stampGeologySharedRole(material, role) {
  if (role === 'geology') stampSharedMaterialRole(material, SHARED_MATERIAL_ROLE.ROCK);
}

const ROLE_RULES = Object.freeze([
  ['glass', /canopy|cockpit.?glass|material_glass|window|viewport|visor/i],
  ['geology', /geolog|regolith|asteroid|rock|ore.?matrix/i],
  ['radiator', /radiator|thermal|heat.?sink|cooling.?fin|heat.?vent/i],
  ['docking', /dock|contact.?surface|landing.?pad|berth|airlock|coupling/i],
  ['ceramic', /ceramic|heat.?shield|refractory|engine.?liner/i],
  ['rubber', /rubber|gasket|hose|tire/i],
  ['repair', /field.?repair|repair.?paint|repair.?green|weld.?patch/i],
  ['service', /service|access|maintenance|utility|conduit|wiring/i],
  ['drive', /thruster|engine.?glow|drive.?core|drive.?aperture/i],
  // Delimited cyan/warm so FrontierCyan paint stays accent. Nav optics and signal lenses are lights.
  ['signal', /material_emissive|emission|nav.?light|nav.?optic|cockpit.?display|sensor.?slit|mining.?lens|signal|(?:^|[_-])cyan(?:[_-]|$)|(?:^|[_-])warm(?:[_-]|$)/i],
  ['warning', /warning|hazard|decal.?red/i],
  ['mechanical', /mechanical|machinery|hardware|exposed|brushed.?metal|fastener|pipe|stabilizer.?frame|identity.?plate|strut|truss|piston|hydraulic|bulkhead|chassis|bracket|girder/i],
  ['accent', /accent|trim|paint.?secondary/i],
  ['hull', /hull|armor|body.?primary|plating|body.?shell/i],
]);

export function authoredMaterialRole(name) {
  const token = String(name || '');
  for (const [role, pattern] of ROLE_RULES) if (pattern.test(token)) return role;
  return null;
}

// Broad, static UV roughness variation gives flat authored ORM maps gentle surface zones.
// Inject at lights_physical_fragment so packed ORM keeps its single texture sample.
// A shared shader key avoids one program per material; change it when the source changes.
export const ROUGHNESS_BREAKUP_KEY = 'spaceface-surface-breakup-v4-file-scope';
const ROUGHNESS_BREAKUP_HOOK_TAG = 'spacefaceRoughnessBreakupHook';
const ROUGHNESS_BREAKUP_ROLES = new Set(['hull', 'mechanical', 'accent', 'ceramic', 'radiator', 'service', 'docking']);

export function installRoughnessBreakup(material, { amount = 0.16, scale = 3.5 } = {}) {
  if (!material || (!material.isMeshStandardMaterial && !material.isMeshPhysicalMaterial)) return false;
  // Property names survive minify: true; function names do not (scripts/build-bundle.mjs:85),
  // so a .name comparison is dead in the packaged build.
  const hookInstalled = Object.hasOwn(material, 'onBeforeCompile')
    && material.onBeforeCompile[ROUGHNESS_BREAKUP_HOOK_TAG] === ROUGHNESS_BREAKUP_KEY
    && typeof material.customProgramCacheKey === 'function'
    && String(material.customProgramCacheKey()).includes(ROUGHNESS_BREAKUP_KEY);
  if (hookInstalled) return true;

  const originalOnBeforeCompile = material.onBeforeCompile;
  const originalProgramCacheKey = typeof material.customProgramCacheKey === 'function'
    ? material.customProgramCacheKey()
    : '';

  function roughnessBreakupShader(shader, renderer) {
    if (typeof originalOnBeforeCompile === 'function') {
      originalOnBeforeCompile.call(this, shader, renderer);
    }
    shader.uniforms ??= {};
    shader.uniforms.sfBreakGrain = industrialGrainUniform(this, scale, amount);
    const commonNeedle = '#include <common>';
    if (!shader.fragmentShader.includes(commonNeedle)) {
      // Fail loud rather than silently shipping a no-op: a three.js upgrade that renames this
      // include would otherwise turn the whole effect off with no signal.
      throw new Error('[render] roughness-breakup shader contract changed: missing common');
    }
    shader.fragmentShader = shader.fragmentShader.replace(commonNeedle, [
      commonNeedle,
      // Smooth value noise over the material UV. Two cheap octaves: broad zones plus a softer
      // second band so the result does not read as a single repeating blob.
      'uniform vec3 sfBreakGrain;',
      'float sfBreakNoise( vec2 p ) {',
      '\tvec2 i = floor( p ); vec2 f = fract( p );',
      '\tf = f * f * ( 3.0 - 2.0 * f );',
      '\tfloat a = fract( sin( dot( i + vec2( 0.0, 0.0 ), vec2( 127.1, 311.7 ) ) ) * 43758.5453 );',
      '\tfloat b = fract( sin( dot( i + vec2( 1.0, 0.0 ), vec2( 127.1, 311.7 ) ) ) * 43758.5453 );',
      '\tfloat c = fract( sin( dot( i + vec2( 0.0, 1.0 ), vec2( 127.1, 311.7 ) ) ) * 43758.5453 );',
      '\tfloat d = fract( sin( dot( i + vec2( 1.0, 1.0 ), vec2( 127.1, 311.7 ) ) ) * 43758.5453 );',
      '\treturn mix( mix( a, b, f.x ), mix( c, d, f.x ), f.y );',
      '}',
    ].join('\n'));

    const needle = '#include <lights_physical_fragment>';
    if (!shader.fragmentShader.includes(needle)) {
      // Fail loud rather than silently shipping a no-op: a three.js upgrade that renames this
      // include would otherwise turn the whole effect off with no signal.
      throw new Error('[render] roughness-breakup shader contract changed: missing lights_physical_fragment');
    }
    shader.fragmentShader = shader.fragmentShader.replace(needle, [
      // vMapUv is declared under USE_MAP, not USE_UV.
      '#ifdef USE_MAP',
      `\tfloat sfBreak = sfBreakNoise( vMapUv * sfBreakGrain.xy ) * 0.7`,
      `\t\t+ sfBreakNoise( vMapUv * sfBreakGrain.xy * 2.7 ) * 0.3;`,
      `\troughnessFactor = clamp( roughnessFactor + ( sfBreak - 0.5 ) * sfBreakGrain.z, 0.04, 1.0 );`,
      '#endif',
      needle,
    ].join('\n'));
  }
  roughnessBreakupShader[ROUGHNESS_BREAKUP_HOOK_TAG] = ROUGHNESS_BREAKUP_KEY;
  registerGeometryPreservingShaderHook(roughnessBreakupShader, originalOnBeforeCompile);
  material.onBeforeCompile = roughnessBreakupShader;
  const familyKey = canonicalizeSurfaceProgramFamilyKey(originalProgramCacheKey, ROUGHNESS_BREAKUP_KEY);
  material.customProgramCacheKey = () => familyKey;
  material.userData = { ...(material.userData || {}), spacefaceRoughnessBreakup: true };
  material.needsUpdate = true;
  return true;
}

// Wreck burnt plate: the material language of a killed hull. A wreck draws deadened clones of the
// victim's own authored materials (visualFactory.js deadenPackagedHulkSteps). This hook is installed
// only on those per-wreck clones — never on the shared live blueprint, which a flying ship draws — so
// the live body is untouched. Two things happen to the diffuse/albedo:
//   * the plate is tinted WRECK_BURNT_MIX of the way toward the warm burnt brown WRECK_BURNT_TINT, so
//     the hull reads scorched while the 70% of source left still says which ship it was;
//   * procedural thresholded 3D value noise cuts a few thin ember seams; totalEmissiveRadiance is
//     one seam-masked ember term, so only the seams glow — not the whole hull as a lava field.
// The glow colour and age-cooled intensity stay on the material (emissive + emissiveIntensity), so the
// existing per-wreck ember clock drives the seams with no per-wreck uniform and no sim state.
export const WRECK_BURNT_PLATE_KEY = 'spaceface-wreck-burnt-plate-v1';
const WRECK_BURNT_PLATE_HOOK_TAG = 'spacefaceWreckBurntPlateHook';
export const WRECK_BURNT_TINT = 0x4a3a30;
export const WRECK_BURNT_MIX = 0.30;
// The ember hue the seams glow at, inside the hot-vein family (asteroidMotionPresentation VEIN_EMBER).
export const WRECK_SEAM_EMISSIVE = 0xff6a2a;

export function installWreckBurntPlate(material, { mix = WRECK_BURNT_MIX } = {}) {
  if (!material || (!material.isMeshStandardMaterial && !material.isMeshPhysicalMaterial)) return false;
  const installed = Object.hasOwn(material, 'onBeforeCompile')
    && material.onBeforeCompile[WRECK_BURNT_PLATE_HOOK_TAG] === WRECK_BURNT_PLATE_KEY
    && typeof material.customProgramCacheKey === 'function'
    && String(material.customProgramCacheKey()).includes(WRECK_BURNT_PLATE_KEY);
  if (installed) return true;

  const originalOnBeforeCompile = material.onBeforeCompile;
  const originalKey = typeof material.customProgramCacheKey === 'function'
    ? material.customProgramCacheKey()
    : '';
  // Linear working-space components of the burnt tint (Color converts the sRGB hex once here, so the
  // shader never has to know the colour space).
  const tint = new THREE.Color(WRECK_BURNT_TINT);
  const mixGlsl = Math.max(0, Math.min(1, Number(mix))).toFixed(4);

  function wreckBurntPlateShader(shader, renderer) {
    if (typeof originalOnBeforeCompile === 'function') {
      originalOnBeforeCompile.call(this, shader, renderer);
    }
    const commonNeedle = '#include <common>';
    if (!shader.fragmentShader.includes(commonNeedle)
      || !shader.vertexShader.includes(commonNeedle)) {
      throw new Error('[render] wreck burnt plate shader contract changed: missing common');
    }
    shader.vertexShader = shader.vertexShader
      .replace(commonNeedle, `${commonNeedle}\nvarying vec3 sfWreckPos;`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nsfWreckPos = position;');
    shader.fragmentShader = shader.fragmentShader.replace(commonNeedle, [
      commonNeedle,
      'varying vec3 sfWreckPos;',
      // Cheap 3D value noise over object space: independent of the authored UVs, so the seam pattern
      // lands on every wrecks' parts (whole-ship hulls and generic aftermath pieces alike).
      'float sfWreckHash( vec3 p ) {',
      '\tp = fract( p * 0.3183099 + 0.1 );',
      '\tp *= 17.0;',
      '\treturn fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );',
      '}',
      'float sfWreckNoise( vec3 x ) {',
      '\tvec3 i = floor( x ); vec3 f = fract( x );',
      '\tf = f * f * ( 3.0 - 2.0 * f );',
      '\treturn mix(',
      '\t\tmix( mix( sfWreckHash( i + vec3( 0.0, 0.0, 0.0 ) ), sfWreckHash( i + vec3( 1.0, 0.0, 0.0 ) ), f.x ),',
      '\t\t\t mix( sfWreckHash( i + vec3( 0.0, 1.0, 0.0 ) ), sfWreckHash( i + vec3( 1.0, 1.0, 0.0 ) ), f.x ), f.y ),',
      '\t\tmix( mix( sfWreckHash( i + vec3( 0.0, 0.0, 1.0 ) ), sfWreckHash( i + vec3( 1.0, 0.0, 1.0 ) ), f.x ),',
      '\t\t\t mix( sfWreckHash( i + vec3( 0.0, 1.0, 1.0 ) ), sfWreckHash( i + vec3( 1.0, 1.0, 1.0 ) ), f.x ), f.y ), f.z );',
      '}',
      // The breach and its two scorched lips share the coordinate frame
      // cut into the Ashline plates. On intact salvage the same field
      // reads as a puncture. Narrow surface cracks die out into the soot.
      'float sfWreckThroat( vec3 p ) {',
      '\treturn abs( abs( p.x + 0.17*p.z - 0.13*p.y ) - 0.34*max(0.0,p.z) ) + max(-p.z,0.0)*0.72;',
      '}',
      'float sfWreckSeam( vec3 p ) {',
      '\tfloat n = sfWreckNoise( p * 56.0 );',
      '\tfloat warp = sfWreckNoise( p * 13.8 + 13.0 ) - 0.5;',
      '\tfloat d = sfWreckThroat(p);',
      // Measure the unwrapped pitch before noise displaces the ridges.
      // Their integrated width is .004 + .043. Keep that much ember
      // light when a pixel spans a ridge or even several repeats.
      '\tfloat phase = ( p.x + p.y * 0.42 + p.z * 0.48 ) * 3.67;',
      '\tfloat ridgePx = fwidth(phase);',
      '\tfloat band = abs( fract( phase + warp * 0.78 + n * 0.26 ) - 0.5 );',
      '\tfloat ridgeGain = 0.047 / clamp(ridgePx, 0.047, 0.5);',
      '\tfloat ridge = (1.0 - smoothstep(0.004, 0.043, band * ridgeGain)) * ridgeGain;',
      '\tridge = mix(ridge, 0.047, smoothstep(0.30, 0.50, ridgePx));',
      '\tfloat fissure = (1.0 - smoothstep(0.000, 0.028, abs(d + warp * 0.062 - 0.018))) * (0.58 + n);',
      '\tfloat edges = 0.09 + 0.91 * smoothstep(0.32, 0.69, n - 0.39 * warp);',
      '\treturn edges * (1.45 * fissure + 0.61 * ridge * (1.0 - smoothstep(0.05, 0.40, d)) + 0.16 * (1.0 - smoothstep(0.0,0.087,d)));',
      '}',
    ].join('\n'));

    const colorNeedle = '#include <color_fragment>';
    if (!shader.fragmentShader.includes(colorNeedle)) {
      throw new Error('[render] wreck burnt plate shader contract changed: missing color_fragment');
    }
    shader.fragmentShader = shader.fragmentShader.replace(colorNeedle, [
      colorNeedle,
      `diffuseColor.rgb = mix( diffuseColor.rgb, vec3( ${tint.r.toFixed(5)}, ${tint.g.toFixed(5)}, ${tint.b.toFixed(5)} ), ${mixGlsl} );`,
      'float sfScorch = 1.0 - smoothstep(0.015, 0.28, sfWreckThroat(sfWreckPos));',
      'diffuseColor.rgb *= mix(vec3(1.0), vec3(0.115,0.066,0.055),sfScorch);',
    ].join('\n'));

    const emissiveNeedle = '#include <emissivemap_fragment>';
    if (!shader.fragmentShader.includes(emissiveNeedle)) {
      throw new Error('[render] wreck burnt plate shader contract changed: missing emissivemap_fragment');
    }
    // `emissive` already carries the wreck's own ember, so the seams cool to nothing with it. ONE term:
    // the seam mask gates the ember, so every plate of the wreck burns at the same heat.
    shader.fragmentShader = shader.fragmentShader.replace(emissiveNeedle, [
      emissiveNeedle,
      'totalEmissiveRadiance = sfWreckSeam( sfWreckPos ) * emissive * 1.05;',
    ].join('\n'));
  }
  wreckBurntPlateShader[WRECK_BURNT_PLATE_HOOK_TAG] = WRECK_BURNT_PLATE_KEY;
  registerGeometryPreservingShaderHook(wreckBurntPlateShader, originalOnBeforeCompile);
  material.onBeforeCompile = wreckBurntPlateShader;
  const familyKey = canonicalizeSurfaceProgramFamilyKey(originalKey, WRECK_BURNT_PLATE_KEY);
  material.customProgramCacheKey = () => familyKey;
  material.userData = { ...(material.userData || {}), spacefaceWreckBurntPlate: true };
  material.needsUpdate = true;
  return true;
}

// Station owner surface: who runs a station shows in its plate. Civil ports keep clean painted plate (a
// brightness floor, a smooth coat, the authored livery band); yard and outlaw stations wear the Foundry's worn
// dark steel: the SAME map and colour gain the Foundry walls draw (foundryStoredLightMaterial's
// wornSteelAlbedoGlsl and texture), projected on the kit's own bounds, then capped to the class albedo. The
// class numbers live in palettes.js STATION_SURFACE_PROGRAM; wear strength is the one WEAR_BY_CLASS number.
export const STATION_SURFACE_KEY = 'spaceface-station-owner-surface-v1';
const STATION_SURFACE_HOOK_TAG = 'spacefaceStationSurfaceHook';
const STATION_SURFACE_ROLES = new Set(['hull', 'mechanical', 'service', 'docking', 'ceramic', 'radiator']);
// The program token is per class (the albedo number is baked into the GLSL) and must stay [A-Za-z0-9._-] to survive
// canonicalizeSurfaceProgramFamilyKey; a token that is dropped silently shares one compiled program across classes.
// One shared uniform cell for the steel map: every station material reads it, the load swaps it once.
const stationSteel = { value: null };
function stationSteelCell() {
  if (stationSteel.value) return stationSteel;
  // Mid grey (gain ~0.94) until the Foundry's own worn-steel image arrives, so no kit draws black or pale meanwhile.
  const grey = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
  grey.needsUpdate = true;
  stationSteel.value = grey;
  if (typeof document !== 'undefined' && typeof Image !== 'undefined') {
    new THREE.TextureLoader().loadAsync(FOUNDRY_WORN_STEEL_TEXTURE).then((texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      stationSteel.value = texture;
    }, () => {});
  }
  return stationSteel;
}

/** Paint a station kit's structural plate for its owner: `wearClass` is palette.wearClass (palettes.js
 * WEAR_BY_CLASS); `wear` is palette.wear. Returns true when the material was touched. Non-station classes: false. */
export function applyStationOwnerSurface(material, wearClass, wear) {
  const program = stationProgramForWearClass(wearClass);
  if (!program || !material || !(material.isMeshStandardMaterial || material.isMeshPhysicalMaterial)) return false;
  const role = String(material.userData?.spacefaceMaterialRole || '').trim().toLowerCase();
  if (!STATION_SURFACE_ROLES.has(role)) return false;
  const worn = !program.livery;
  // A civil kit's authored paint (Helios's ivory plate and its livery band) is the owner's own: untouched.
  if (!worn && material.userData?.spacefaceFinish === 'forge-v1') return false;
  if (Object.hasOwn(material, 'onBeforeCompile')
    && material.onBeforeCompile[STATION_SURFACE_HOOK_TAG] === STATION_SURFACE_KEY) return true;
  material.roughness = program.roughness;
  const steel = worn ? stationSteelCell() : null;
  const bounds = material.userData?.spacefaceHullBounds?.size;
  const tile = Math.max(1, Array.isArray(bounds) ? Math.max(...bounds.map(Number).filter(Number.isFinite), 1) / 3 : 1);
  const strength = worn ? clampFinite(wear, 0, 1, 0) : 0;
  const originalOnBeforeCompile = material.onBeforeCompile;
  const originalKey = typeof material.customProgramCacheKey === 'function' ? material.customProgramCacheKey() : '';
  function stationSurfaceShader(shader, renderer) {
    if (typeof originalOnBeforeCompile === 'function') originalOnBeforeCompile.call(this, shader, renderer);
    if (worn) {
      shader.uniforms.sfSteelMap = steel;
      shader.uniforms.sfSteelTile = { value: tile };
      shader.uniforms.sfSteelWear = { value: strength };
      shader.vertexShader = `varying vec3 sfSteelP;
varying vec3 sfSteelN;
${shader.vertexShader}`
        .replace('#include <begin_vertex>', `#include <begin_vertex>
sfSteelP = position; sfSteelN = normal;`);
    }
    const needle = '#include <color_fragment>';
    if (!shader.fragmentShader.includes(needle)) {
      throw new Error('[render] station owner surface shader contract changed: missing color_fragment');
    }
    const albedo = worn
      ? `float sfLum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
         diffuseColor.rgb *= min(1.0, ${program.albedo.toFixed(3)} / max(sfLum, 0.001));`
      : `float sfLum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
         diffuseColor.rgb *= clamp(${program.albedoFloor.toFixed(3)} / max(sfLum, 0.001), 1.0, 2.5);`;
    const steelLayer = worn ? `
         vec3 sfAbs = abs(sfSteelN);
         vec2 sfSteelUv = (sfAbs.y >= max(sfAbs.x, sfAbs.z) ? sfSteelP.xz : (sfAbs.x >= sfAbs.z ? sfSteelP.zy : sfSteelP.xy)) / sfSteelTile;
         vec3 sfBeforeSteel = diffuseColor.rgb;
         ${wornSteelAlbedoGlsl('sfSteelUv', 'sfSteelMap')}
         diffuseColor.rgb = mix(sfBeforeSteel, diffuseColor.rgb, sfSteelWear);` : '';
    shader.fragmentShader = (worn
      ? `uniform sampler2D sfSteelMap;
uniform float sfSteelTile;
uniform float sfSteelWear;
varying vec3 sfSteelP;
varying vec3 sfSteelN;
`
      : '') + shader.fragmentShader.replace(needle, `${needle}${steelLayer}
         ${albedo}`);
  }
  stationSurfaceShader[STATION_SURFACE_HOOK_TAG] = STATION_SURFACE_KEY;
  registerGeometryPreservingShaderHook(stationSurfaceShader, originalOnBeforeCompile);
  material.onBeforeCompile = stationSurfaceShader;
  const familyKey = canonicalizeSurfaceProgramFamilyKey(originalKey, `${STATION_SURFACE_KEY}.${wearClass}`);
  material.customProgramCacheKey = () => familyKey;
  material.userData = { ...(material.userData || {}), spacefaceStationSurface: worn ? wearClass : 'civil_station' };
  material.needsUpdate = true;
  return true;
}

// Solid roles that should catch the sector's environment. `glass` is excluded because it already has
// its own authored value below, and emissive-only roles have nothing to reflect with.
const SOLID_ENV_ROLES = new Set(['hull', 'mechanical', 'accent', 'ceramic', 'radiator', 'service', 'docking', 'drive']);
const SOLID_ENV_INTENSITY = 2.1;
const SOLID_ENV_INTENSITY_METAL = 2.8;

// Forge hulls (tools/blender/forge) author their final surface: calibrated paint/metal factors over
// the fleet's shared panel textures, at one world-locked texel density. The runtime restyling layers
// below (roughness noise, family multipliers, occupational pigment, synthetic panel wells) exist to
// rescue older exports; stacked on a finished surface they are what read as leather and scraped tin.
export const FORGE_FINISH = 'forge-v1';
const FORGE_ENV_INTENSITY = Object.freeze({
  hull: 1.15, accent: 1.1, mechanical: 1.6, warning: 1.0, ceramic: 0.7, drive: 0.6, signal: 0.4,
});

// LOOK-05A: the stone faces of the UV-less `place_rock_*` and `place_asteroid_*` bodies sample a
// generated set in object space (rockTriplanar.js). Must run BEFORE installIllustratedSurface so
// the Look's governor wraps it. Keep authored mineral vein accents (`Material_Stone_vein`) intact.
function installRockStoneSurface(material, assetId) {
  const matName = String(material?.name || '');
  if (!material || !/^material_stone/i.test(matName) || /^material_stone_vein/i.test(matName)) return false;
  if (material.map || material.normalMap) return false;
  const family = rockTriplanarFamilyForAsset(assetId);
  return family ? installTriplanarRock(material, family) : false;
}

export function isForgeMaterial(material) {
  return !!material && material.userData && material.userData.spacefaceFinish === FORGE_FINISH;
}

function applyForgeFinish(material, role, options = {}) {
  const coverage = inspectAuthoredPbrCoverage(material);
  // Glass and light sources may intentionally be factor-only; an opaque Forge surface with
  // missing maps still needs source remaster even though the Forge finish bypasses fallback.
  const factorOnlyAllowed = role === 'glass' || role === 'drive' || role === 'signal';
  material.userData = {
    ...(material.userData || {}), spacefaceMaterialRole: role,
    spacefaceAuthoredMaterialName: material.userData?.spacefaceAuthoredMaterialName || material.name,
    spacefaceRemasterGeometry: true,
    spacefacePbrCoverage: coverage,
    spacefacePbrRemasterRequired: !coverage.complete && !factorOnlyAllowed,
  };
  delete material.userData.spacefaceHullLayout;
  stampGeologySharedRole(material, role);
  // Hull-space anchor for the runtime stencil decals (src/render/illustratedStencils.js). Forge
  // hulls skip the paint-layout restyle, but their painted-on marks are authored at runtime.
  if (options.bounds && Array.isArray(options.bounds.center) && Array.isArray(options.bounds.size)) {
    material.userData.spacefaceHullBounds = {
      center: options.bounds.center.slice(0, 3), size: options.bounds.size.slice(0, 3),
    };
  }
  material.dithering = true;
  if ('envMapIntensity' in material && FORGE_ENV_INTENSITY[role] != null) {
    material.envMapIntensity = FORGE_ENV_INTENSITY[role];
  }
  // Lamps glow (the Look). Scaled from the authored value kept on first admission, so a
  // re-applied profile never compounds.
  const emissiveGain = resolveLookEmissiveGain(role, material.userData.forgeFinish);
  if (emissiveGain !== 1 && material.emissive && material.emissive.getHex() !== 0
    && Number.isFinite(material.emissiveIntensity)) {
    if (!Number.isFinite(material.userData.spacefaceAuthoredEmissiveIntensity)) {
      material.userData.spacefaceAuthoredEmissiveIntensity = material.emissiveIntensity;
    }
    material.emissiveIntensity = material.userData.spacefaceAuthoredEmissiveIntensity * emissiveGain;
  }
  if (role === 'geology') installRockStoneSurface(material, options.assetId);
  if (role !== 'glass' && role !== 'drive' && role !== 'signal'
    && globalThis.__SF_FORGE_ILLUSTRATED__ !== false) installIllustratedSurface(material);
  // The Lamp Bus (src/render/lampBus.js): a lamp that belongs to a channel blinks. Which lamps those are is
  // decided in data (resolveLampChannel), by exact material name and package slot — never by base finish.
  if (role === 'signal') {
    const channel = resolveLampChannel(material.userData.spacefaceAuthoredMaterialName || material.name,
      { slot: options.slot });
    if (channel) installLampBus(material, channel);
  }
  applyMaterialRoleBand(material, role);
  finishIndustrialStock(material);
  if (role === 'glass') seatFlightGlass(material);
  material.needsUpdate = true;
  return true;
}

export function applyAuthoredMaterialProfile(material, explicitRole = null, options = {}) {
  if (!material || (!material.isMeshStandardMaterial && !material.isMeshPhysicalMaterial)) return false;
  let role = explicitRole || authoredMaterialRole(material.name);
  // Solid rock, never glass: a hero rock asset's canopy/ceramic chunk is stone. helios-rock-b
  // ships a whole rock facet as a glossy dark-blue "Material_Canopy" (LOD*_CANOPY nodes), which
  // the name-based canopy classification built as transparent glass — a see-through icy chunk
  // in the middle of the rock. On a triplanar rock asset those chunks take the geology role:
  // opaque, depth-writing, the family's triplanar diffuse, and the Look's rock rim on top.
  // Signal lamps embedded in a rock keep their role (they are not glass/ceramic).
  const rockFamily = rockTriplanarFamilyForAsset(options.assetId);
  if (rockFamily && (role === 'glass' || role === 'ceramic')
    && !(material.emissive && material.emissive.getHex() !== 0)) {
    role = 'geology';
    material.transparent = false;
    material.opacity = 1;
    material.depthWrite = true;
    if ('transmission' in material) material.transmission = 0;
    material.userData = { ...(material.userData || {}), spacefaceMaterialRole: 'geology' };
    delete material.userData.spacefaceCanopy;
    delete material.userData.spacefaceCanopyOptics;
    installTriplanarRock(material, rockFamily);
  }
  if (isForgeMaterial(material)) {
    const authored = String(material.userData.spacefaceMaterialRole || '').trim().toLowerCase();
    let forgeRole = authored || role || 'hull';
    forgeRole = MATERIAL_ROLE_ALIASES[forgeRole] || forgeRole;
    return applyForgeFinish(material, substanceRoleOverride(material.name, forgeRole) || forgeRole, options);
  }
  // The liner's release table predates these descriptive material names. Ceramic *paint* is a
  // coating, not a heat shield; its safety glazing and forged frame are separate substances.
  if (/massline_express_liner/i.test(options.assetId || '')) {
    if (/CeramicPaint/i.test(material.name)) role = 'hull';
    else if (/Glazing/i.test(material.name)) role = 'glass';
    else if (/Frame_|Keel_|Throat_/i.test(material.name)) role = 'mechanical';
    else if (/Wayfinding/i.test(material.name)) role = 'signal';
  }
  if (/^wrk_/i.test(material.name)) {
    // Aftermath packages declared every surface mechanical, including intact paint and soot.
    if (/paint/i.test(material.name)) role = 'hull';
    else if (/scorch/i.test(material.name)) role = 'rubber';
    else if (/glass|glaz/i.test(material.name)) role = 'glass';
  }
  if (role && MATERIAL_ROLE_ALIASES[role]) role = MATERIAL_ROLE_ALIASES[role];
  // Several shipped kits have only the old place-wide hull label. This
  // matters at fitting as well as here: civilian hulls receive a coat of
  // paint, but their metal gratings, insulation and fittings should not.
  if (/^esk_(bare_steel|struct_alloy|pipe_steel|truss_galv|deck_grate|armor_plate)$/.test(material.name)) role = 'mechanical';
  else if (material.name === 'esk_tank_insulation') role = 'rubber';
  else if (material.name === 'esk_patch_plate') role = 'repair';
  else if (material.name === 'esk_ore_raw') role = 'geology';
  role = (role && substanceRoleOverride(material.name, role)) || role;
  if (!role) return false;
  material.userData = {
    ...(material.userData || {}), spacefaceMaterialRole: role,
    spacefaceAuthoredMaterialName: material.userData?.spacefaceAuthoredMaterialName || material.name,
  };
  const layout = hullLayoutForAsset(options.assetId);
  const authoredConstruction = material.userData.spacefaceRemasterGeometry === true;
  const layoutSurface = (role === 'hull' || role === 'accent' || role === 'service' || role === 'docking')
    && !/decal|stencil|marking|cyan|(?:^|_)warm(?:_|$)|glow|emissive/i.test(material.userData.spacefaceAuthoredMaterialName);
  if (authoredConstruction) delete material.userData.spacefaceHullLayout;
  if (layout && layoutSurface && options.bounds && !authoredConstruction) {
    material.userData.spacefaceHullLayout = { ...layout, center: [...options.bounds.center], size: [...options.bounds.size] };
  }
  // Hull-space anchor for runtime stencil decals, on the structural roles a deck mark can cross.
  const stencilSurface = role === 'hull' || role === 'accent' || role === 'service'
    || role === 'mechanical' || role === 'docking' || role === 'repair';
  if (stencilSurface && options.bounds && Array.isArray(options.bounds.center) && Array.isArray(options.bounds.size)) {
    material.userData.spacefaceHullBounds = {
      center: options.bounds.center.slice(0, 3), size: options.bounds.size.slice(0, 3),
    };
  } else if (!stencilSurface) {
    delete material.userData.spacefaceHullBounds;
  }
  material.dithering = true;
  const coverage = inspectAuthoredPbrCoverage(material);
  material.userData.spacefacePbrCoverage = coverage;
  material.userData.spacefacePbrRemasterRequired = !coverage.complete;
  const authoredSurface = coverage.complete;

  // Initial role response; the shared substance family below refines coating versus machinery.
  if (SOLID_ENV_ROLES.has(role) && 'envMapIntensity' in material) {
    material.envMapIntensity = role === 'mechanical' || role === 'drive'
      ? SOLID_ENV_INTENSITY_METAL
      : SOLID_ENV_INTENSITY;
  }

  if (role === 'hull') {
    if (!authoredSurface) {
      material.roughness = clampFinite(material.roughness, 0.62, 0.9, 0.76);
      material.metalness = clampFinite(material.metalness, 0.08, 0.42, 0.2);
    }
  } else if (role === 'mechanical') {
    if (!authoredSurface) {
      material.roughness = clampFinite(material.roughness, 0.45, 0.72, 0.56);
      material.metalness = clampFinite(material.metalness, 0.55, 0.82, 0.66);
    }
  } else if (role === 'accent') {
    if (!authoredSurface) {
      material.roughness = clampFinite(material.roughness, 0.52, 0.82, 0.66);
      material.metalness = clampFinite(material.metalness, 0.08, 0.45, 0.2);
    }
  } else if (role === 'glass') {
    material.roughness = clampFinite(material.roughness, 0.04, 0.28, 0.12);
    if ('envMapIntensity' in material && !Number.isFinite(Number(material.envMapIntensity))) {
      material.envMapIntensity = 0.65;
    }
  } else if (role === 'drive') {
    if (material.emissive && material.emissive.getHex() !== 0) {
      material.emissiveIntensity = clampFinite(material.emissiveIntensity, 1.4, 3.2, 1.8);
    }
  } else if (role === 'signal') {
    // Authored signal colors communicate function (cyan navigation/display, orange mining/hazard).
    // Preserve both hue and calibrated intensity instead of repainting every emissive as faction accent.
    if (material.emissive && material.emissive.getHex() !== 0) {
      material.emissiveIntensity = clampFinite(material.emissiveIntensity, 0.45, 2.2, 1.0);
    }
  } else if (role === 'warning') {
    material.roughness = clampFinite(material.roughness, 0.42, 0.82, 0.62);
    if (material.emissive && material.emissive.getHex() !== 0) {
      material.emissiveIntensity = clampFinite(material.emissiveIntensity, 0.65, 1.8, 1.0);
    }
  } else if (role === 'geology') {
    if (!authoredSurface) {
      material.roughness = clampFinite(material.roughness, 0.64, 0.96, 0.82);
      material.metalness = clampFinite(material.metalness, 0.0, 0.24, 0.06);
    }
  } else if (role === 'radiator') {
    if (!authoredSurface) {
      material.roughness = clampFinite(material.roughness, 0.48, 0.82, 0.64);
      material.metalness = clampFinite(material.metalness, 0.35, 0.78, 0.58);
    }
  } else if (role === 'docking') {
    if (!authoredSurface) {
      material.roughness = clampFinite(material.roughness, 0.46, 0.82, 0.66);
      material.metalness = clampFinite(material.metalness, 0.48, 0.88, 0.68);
    }
  } else if (role === 'ceramic') {
    if (!authoredSurface) {
      material.roughness = clampFinite(material.roughness, 0.58, 0.92, 0.76);
      material.metalness = clampFinite(material.metalness, 0.0, 0.12, 0.02);
    }
  } else if (role === 'service') {
    if (!authoredSurface) {
      material.roughness = clampFinite(material.roughness, 0.48, 0.84, 0.68);
      material.metalness = clampFinite(material.metalness, 0.18, 0.68, 0.42);
    }
  } else if (role === 'rubber') {
    if (!authoredSurface) {
      material.roughness = clampFinite(material.roughness, 0.72, 0.98, 0.86);
      material.metalness = 0;
    }
  } else if (role === 'repair') {
    if (!authoredSurface) {
      material.roughness = clampFinite(material.roughness, 0.52, 0.88, 0.66);
      material.metalness = clampFinite(material.metalness, 0.0, 0.24, 0.05);
    }
  }
  // Classify UV-less stone before generic UV fallback can mask it with synthetic maps.
  if (role === 'geology') installRockStoneSurface(material, options.assetId);
  if (!authoredSurface && !material.userData.spacefaceTriplanarRock) {
    applyProceduralPbrFallback(material, role, {
      assetId: options.assetId || null,
      allowTextures: options.allowTextures !== false,
    });
    material.userData.spacefacePbrCoverageAfterFallback = inspectAuthoredPbrCoverage(material);
  }
  // Broad roughness breakup for the structural roles. See installRoughnessBreakup: twenty shipped
  // assets — every modular hull and every engine — carry a roughness map whose variance is exactly
  // zero, so their specular response is uniform no matter how correct the material split is. Applied
  // to structural surfaces only: glass, emissive/signal and drive apertures are meant to be smooth,
  // and geology already runs its own authored rock surface path.
  if (options.roughnessBreakup !== false && ROUGHNESS_BREAKUP_ROLES.has(role)) {
    installRoughnessBreakup(material);
  }
  applyIllustratedMaterialResponse(material, role);
  material.userData.spacefaceIllustratedPigment = illustratedPigmentForMaterial(
    options.assetId, role, material.userData.spacefaceAuthoredMaterialName,
  );
  stampGeologySharedRole(material, role);
  if (role !== 'glass' && role !== 'drive' && role !== 'signal') installIllustratedSurface(material);
  applyMaterialRoleBand(material, role);
  finishIndustrialStock(material);
  material.needsUpdate = true;
  return true;
}

export function inspectAuthoredPbrCoverage(material) {
  const coverage = {
    baseColor: !!material?.map,
    normalDetail: !!(material?.normalMap || material?.bumpMap),
    roughnessVariation: !!material?.roughnessMap,
    metallicVariation: !!material?.metalnessMap,
    ambientOcclusion: !!material?.aoMap,
  };
  coverage.complete = coverage.baseColor
    && coverage.normalDetail
    && coverage.roughnessVariation
    && coverage.metallicVariation;
  return Object.freeze(coverage);
}

/**
 * `record` is an optional observer, called `(material, role, allowTextures)` for each material this
 * pass configures. It exists so the offline render-package compiler can capture the resolved roles
 * and ship them as data, letting the shipping loader apply profiles by declaration instead of
 * re-running the two scene traversals and the name-based role inference below.
 */
export function configureAuthoredMaterialProfiles(root, {
  assetId = null, bounds = null, record = null, slot = null,
} = {}) {
  const configured = new Set();
  const uvMaterials = new Set();
  const roles = {};
  if (!root || typeof root.traverse !== 'function') return { materials: 0, roles };
  root.traverse((object) => {
    if (!object?.geometry?.getAttribute?.('uv')) return;
    const materials = Array.isArray(object.material) ? object.material : (object.material ? [object.material] : []);
    for (const material of materials) if (material) uvMaterials.add(material);
  });
  root.traverse((object) => {
    const materials = Array.isArray(object && object.material)
      ? object.material
      : (object && object.material ? [object.material] : []);
    for (const material of materials) {
      if (!material || configured.has(material)) continue;
      const correctionRole = applyAssetSpecificCorrection(material, assetId, uvMaterials.has(material));
      if (correctionRole) {
        if (correctionRole !== 'glass' && correctionRole !== 'drive' && correctionRole !== 'signal') {
          installIllustratedSurface(material);
        }
        configured.add(material);
        roles[correctionRole] = (roles[correctionRole] || 0) + 1;
        if (record) record(material, correctionRole, uvMaterials.has(material));
        continue;
      }
      // GLTFLoader exposes glTF material extras through userData. Preserve a Blender-authored
      // semantic role verbatim; name and asset inference are compatibility fallbacks only.
      const role = exportedMaterialRole(material)
        || authoredMaterialRole(material.name)
        || inferredAssetMaterialRole(material, assetId);
      if (!role || !applyAuthoredMaterialProfile(material, role, {
        assetId,
        bounds,
        slot,
        allowTextures: uvMaterials.has(material),
      })) continue;
      configured.add(material);
      const effectiveRole = material.userData.spacefaceMaterialRole || role;
      roles[effectiveRole] = (roles[effectiveRole] || 0) + 1;
      if (record) record(material, effectiveRole, uvMaterials.has(material));
    }
  });
  return { materials: configured.size, roles };
}

function exportedMaterialRole(material) {
  const raw = material && material.userData && material.userData.spacefaceMaterialRole;
  if (typeof raw !== 'string') return null;
  const role = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  return role || null;
}

function inferredAssetMaterialRole(material, assetId) {
  if (material?.emissiveMap || (material?.emissive && material.emissive.getHex() !== 0)) return 'signal';
  const token = String(assetId || '').toLowerCase();
  // The ore freighter's panels are still manufactured. "authored_down"
  // also contains "ore", but describes the wreck's detail tier.
  if (/asteroid|(?:^|[_-])rock(?:[_-]|$)/.test(token)) return 'geology';
  if (/aftermath|wreck|debris/.test(token)) {
    return /insulation/i.test(material.name) ? 'rubber' : 'mechanical';
  }
  if (/(?:^|[_-])ore(?:[_-]|$)/.test(token) && !/ore_(?:barge|freighter)/.test(token)) return 'geology';
  if (/engine|weapon|turret|equipment|module|greeble|skid/.test(token)) return 'mechanical';
  if (/station|place_|hull|ship|kestrel|wasp|pelican|armor|cockpit|fin|pod/.test(token)) return 'hull';
  return null;
}

function applyAssetSpecificCorrection(material, assetId, allowTextures) {
  if (
    String(assetId || '').toLowerCase() !== 'place_asteroid_rock_a'
    || String(material?.name || '').toLowerCase() !== 'material_warm'
    || material.emissiveMap
    || !material.emissive
    || material.emissive.getHex() === 0
  ) return null;

  material.userData = {
    ...(material.userData || {}),
    spacefaceMaterialRole: 'geology',
    spacefaceEmissionCorrection: 'unmasked-rock-emission-suppressed',
    authoredEmissiveHex: material.emissive.getHex(),
    authoredEmissiveIntensity: Number(material.emissiveIntensity) || 0,
  };
  const coverage = inspectAuthoredPbrCoverage(material);
  material.userData.spacefacePbrCoverage = coverage;
  material.userData.spacefacePbrRemasterRequired = !coverage.complete;
  if (!coverage.complete) {
    material.roughness = clampFinite(material.roughness, 0.64, 0.96, 0.82);
    material.metalness = clampFinite(material.metalness, 0.0, 0.24, 0.06);
    applyProceduralPbrFallback(material, 'geology', { assetId, allowTextures });
    material.userData.spacefacePbrCoverageAfterFallback = inspectAuthoredPbrCoverage(material);
  }
  material.emissive.setHex(0x000000);
  material.emissiveIntensity = 0;
  stampGeologySharedRole(material, 'geology');
  applyMaterialRoleBand(material, 'geology');
  material.dithering = true;
  material.needsUpdate = true;
  return 'geology';
}

function clampFinite(value, min, max, fallback) {
  const number = Number(value);
  return Math.max(min, Math.min(max, Number.isFinite(number) ? number : fallback));
}
import { applyProceduralPbrFallback } from './proceduralPbrFallback.js';
