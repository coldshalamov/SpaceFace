import {
  ROLLED_STEEL_PERIOD_WU, freightSteelAlbedo, freightSteelVertex, steelSheetAlbedo, steelSheetFragmentPars, steelSheetVertex, steelSheetVertexPars,
} from './foundrySteelSheet.js';
import { underfloorFragmentPars, underfloorVertex, underfloorVertexPars } from './foundryUnderfloor.js';
import * as THREE from 'three';
import { hash32 } from '../../core/rng.js';
import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';
import { intactPlateFinish, rememberIntactPlate } from '../ships/hullBreach.js';
import { registerGeometryPreservingShaderHook, preserveIllustratedPass } from '../shaderPoseProvenance.js';
import { createFoundryEventLight, FOUNDRY_EVENT_TEXEL_WU } from './foundryEventLight.js';
import { BOW_VIEW_PROFILE, LOCAL_LIGHT_CHUNK } from '../localLightShader.js';
import { LOOK_HEADLIGHT } from '../../data/lookMoods.js';
import { FOUNDRY_FLOOR_TOP_Y, FOUNDRY_GATE_FACE_X, FOUNDRY_GATEHOUSE } from '../../data/foundryHall.js';
import { createFoundryOccupancy, FOUNDRY_CONTACT_RADIUS } from './foundryOccupancy.js';

/** The worn-steel albedo program: ONE map and ONE colour gain, shared by the Foundry walls and by every yard
 * or outlaw station kit (authoredMaterialProfiles' station owner surface imports these, never copies them). */
export const FOUNDRY_WORN_STEEL_TEXTURE = 'assets/background/foundry-cold-rolled-v3.webp';
export function wornSteelAlbedoGlsl(uvExpr, sampler = 'foundrySteel') {
  return `diffuseColor.rgb *= mix(vec3(0.66), vec3(1.22), texture2D(${sampler}, fract(${uvExpr})).rgb);`;
}

export const FOUNDRY_BODY_LIGHT_PROGRAM = 'spaceface-foundry-body-tint-v4';
const lightingOwnerKeys = new WeakMap();
const retainedHookOwners = new WeakMap();
const bodyLightHookOwners = new WeakMap();
let nextLightingOwnerKey = 1;

export function retainedFoundryBodyLightOwnerKey(hook) {
  return retainedHookOwners.get(hook);
}

// CX-181 §4.1/§4.7 — the three stored layers restore their colour through a two-stop ramp:
// A the house (furnace-orange floods, `#ff4d12` at the pool centre falling to a deep red-amber rim),
// B fire (white-orange `#ff7833` at the source falling to `#ff4d16`), C the gatehouse door.
export const FOUNDRY_LIGHT_RAMP = Object.freeze({
  house: Object.freeze({ low: Object.freeze([0.880, 0.180, 0.030]), high: Object.freeze([1.0, 0.300, 0.070]) }),
  fire: Object.freeze({ low: Object.freeze([1.0, 0.302, 0.086]), high: Object.freeze([1.0, 0.470, 0.200]) }),
  gate: Object.freeze({ low: Object.freeze([1.0, 0.23, 0.045]), high: Object.freeze([1.0, 0.53, 0.22]) }),
});

// The hall's irradiance model. Surfaces are lit PBR/Lambert materials; the stored pools, the live
// splat and a hemisphere fill are added as irradiance after the pooled lights (albedo x irradiance,
// the same scale the old unlit colour used). The fill keeps the unlit deck from going black.
export const FOUNDRY_DECK_FILL_RATIO = 0.18;
// The dials (foundrySet.js) swell the stored light to at most 1 + 0.08 flicker + 0.60 hearth swell.
const FOUNDRY_DIAL_CEILING = 1 + 0.08 + 0.60;
const luminance = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
export const FOUNDRY_POOL_PEAK_IRRADIANCE = luminance(FOUNDRY_LIGHT_RAMP.fire.high) * FOUNDRY_DIAL_CEILING;
// Above the 18 percent line: open plate has to read as steel in the dark, not as a hole.
export const FOUNDRY_HEMI_FILL = FOUNDRY_DECK_FILL_RATIO * FOUNDRY_POOL_PEAK_IRRADIANCE * 2.45;
// Measured on the still: irradiance x albedo lands about four times brighter on screen than the unlit
// colour it replaces (display exposure), so one gain brings the lit hall back to the authored scale.
export const FOUNDRY_IRRADIANCE_GAIN = 0.25;
const shadeTo = (hex, target) => {
  const c = new THREE.Color(hex);
  const l = luminance([c.r, c.g, c.b]);
  return Object.freeze([c.r / l * target, c.g / l * target, c.b / l * target]);
};
// Cold grey steel above, warm dark bounce below. The display's toe roughly cubes a colour ratio this far down: this
// near-grey lands on screen as the blue-black steel of the painting, and a bluer one as a navy floor.
export const FOUNDRY_HEMI_SKY = shadeTo(0x4e6272, FOUNDRY_HEMI_FILL);
export const FOUNDRY_HEMI_GROUND = shadeTo(0x6b4a38, FOUNDRY_HEMI_FILL * 0.35);

/** Night through the roof monitors: pale grey-blue, a third of a pool at its best. */
export const FOUNDRY_NIGHT_LIGHT = Object.freeze([0.28, 0.60, 0.82]);

const glslVec3 = stops => `vec3(${stops.map(channel => channel.toFixed(3).replace(/0+$/, '').replace(/\.$/, '.0')).join(', ')})`;
const liftOrigin = `vec2(${FOUNDRY_GATE_FACE_X.toFixed(1)}, ${FOUNDRY_GATEHOUSE.z.toFixed(1)})`;

const storedLightUniforms = /* glsl */`
uniform sampler2D foundryLayers; // the stored pools, and under them the night through the roof
uniform vec4 foundryPicture; // width and rows of the pools, width and rows of the night
uniform vec4 foundryBounds;
uniform vec3 foundryDials;
uniform float foundryHousePulse;
uniform vec2 foundryWorks; // x: the works' clock in seconds, y: the night through the roof
// High over the camera a travelling crane works the hall. Its girders, lattice and crab pass across the floor as shadow.
float foundryCraneShade(vec2 at) {
  float z = mod(at.y + foundryWorks.x * 24.0 + 420.0, 1180.0) - 590.0;
  if (abs(z) > 84.0) return 1.0;
  float girder = 1.0 - smoothstep(5.0, 13.0, abs(abs(z) - 30.0));
  float lace = (1.0 - smoothstep(1.5, 7.0, abs(abs(fract(at.x / 88.0) - 0.5) * 88.0 - 14.0 - (z + 30.0) * 0.4))) * step(abs(z), 30.0);
  vec2 crab = vec2(mod(at.x - foundryWorks.x * 13.0, 900.0) - 450.0, z);
  vec2 box = abs(crab) - vec2(46.0, 58.0);
  float house = 1.0 - smoothstep(-6.0, 9.0, max(box.x, box.y));
  return 1.0 - 0.62 * max(max(girder, 0.7 * lace), house);
}
vec3 foundryRamp(vec3 light) {
  vec3 house = mix(${glslVec3(FOUNDRY_LIGHT_RAMP.house.low)}, ${glslVec3(FOUNDRY_LIGHT_RAMP.house.high)}, min(1.0, light.r));
  vec3 fire = mix(${glslVec3(FOUNDRY_LIGHT_RAMP.fire.low)}, ${glslVec3(FOUNDRY_LIGHT_RAMP.fire.high)}, min(1.0, light.g));
  vec3 gate = mix(${glslVec3(FOUNDRY_LIGHT_RAMP.gate.low)}, ${glslVec3(FOUNDRY_LIGHT_RAMP.gate.high)}, light.b);
  return light.r * house + light.g * fire + light.b * gate;
}
// Carry signed foot clearance in the existing layer lookup's alpha channel.
vec4 foundrySample(vec2 at, float crane) {
  vec2 uv = (at - foundryBounds.xy) * foundryBounds.zw;
  float sweep = smoothstep(-0.08, 0.08, foundryDials.r * 1.16 - 0.08 - (1.0 - clamp(uv.y, 0.0, 1.0)));
  vec4 span = foundryPicture;
  vec4 texel = clamp(uv.xyxy * span, vec4(0.5), span - 0.5);
  vec2 whole = vec2(span.x, span.y + span.w);
  vec4 layers = textureLod(foundryLayers, texel.xy / whole, 0.0);
  vec3 light = layers.rgb * vec3(sweep * foundryDials.r * foundryHousePulse, foundryDials.gb);
  vec3 warm = foundryRamp(light);
  // The panes of night: fire drowns them.
  float night = textureLod(foundryLayers, vec2(texel.z, texel.w + span.y) / whole, 0.0).r * foundryWorks.y * sweep * max(0.0, 1.0 - 1.6 * max(warm.r, warm.g));
  return vec4((warm + ${glslVec3(FOUNDRY_NIGHT_LIGHT)} * night) * crane, layers.a);
}
vec3 foundryLightAt(vec2 at) {
  return foundrySample(at, foundryCraneShade(at)).rgb;
}
`;

// The splat map is half float and linear HDR: no scale, no clip.
const eventAtGlsl = /* glsl */`
uniform sampler2D foundryEvent;
uniform vec4 foundryEventRect;
vec3 foundryEventAt(vec2 at) {
  vec2 uv = (at - foundryEventRect.xy) * foundryEventRect.zw;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec3(0.0);
  // The map has just one level. No implicit derivatives inside the
  // line-of-sight branches, so an unlit plate can skip all eight probes.
  return textureLod(foundryEvent, uv, 0.0).rgb;
}`;

const hemisphereGlsl = /* glsl */`
uniform vec3 foundryRim;
vec3 foundryHemisphere(vec3 n) {
  return mix(${glslVec3(FOUNDRY_HEMI_GROUND)}, ${glslVec3(FOUNDRY_HEMI_SKY)}, n.y * 0.5 + 0.5)
    + foundryRim * (0.15 + max(n.z, 0.0));
}`;

// The hall is a closed room with no sky: the scene's rig (ambient, hemisphere and the directional key) is
// not part of it. Only the pooled point lights of the hot sources reach the surface through the light loop;
// everything else is the stored pools, the splat and the hemisphere fill added below.
// Three resolves NUM_*_LIGHTS to literals before compile, so the rig cannot be switched off with a
// define: the chunk itself loses the directional, sun and hemisphere loops and the ambient term.
const hallLightsChunk = [
  ['#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0'],
  ['#if ( NUM_SUN_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0'],
  ['#if ( NUM_HEMI_LIGHTS > 0 )', '#if 0'],
  // Exclude the hero rake and NPC lamps from the floor. Only the pilot lamp
  // reaches the steel and uses a gentler exposure than it does on open space.
  ['#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0'],
  ['getAmbientLightIrradiance( ambientLightColor )', 'vec3( 0.0 )'],
].reduce((chunk, [from, to]) => chunk.replace(from, to), LOCAL_LIGHT_CHUNK);
export const FOUNDRY_HALL_LIGHTS_STRIPPED = !/NUM_DIR_LIGHTS > 0 \) && defined|NUM_SPOT_LIGHTS > 0 \) && defined|ambientLightColor/.test(hallLightsChunk);
const hallLightsOnly = '';
const ownLightsBegin = hallLightsChunk;

// The deck has no environment light. In chase, the same reflector projection
// used by hulls picks out steel in front of the pilot. Keep overhead quiet.
const hallBowLamp = /* glsl */`
  #if ( NUM_SPOT_LIGHTS > 0 ) && ( NUM_SPOT_LIGHT_SHADOWS > 0 )
    float sfLampView = smoothstep(0.55, 0.92, viewMatrix[1][1]);
    vec3 sfLensRay = spotLights[0].position - geometryPosition;
    vec3 sfLensAxis = spotLights[0].direction;
    float sfLensDepth = dot(sfLensRay, sfLensAxis);
    // The reach and facing factors below are exactly zero outside these
    // limits. Keep the full reflector profile, including its off-axis tails.
    if (sfLampView > 0.0 && spotLights[0].color != vec3(0.0)
        && sfLensDepth > 0.0 && sfLensDepth < spotLights[0].distance
        && dot(geometryNormal, sfLensRay) > 0.0) {
      ${BOW_VIEW_PROFILE}
      float sfReach = smoothstep(0.0, 26.0, sfLensDepth)
        * (1.0 - smoothstep(55.0, spotLights[0].distance, sfLensDepth));
      float sfFace = max(0.0, dot(geometryNormal, sfLensRay)) / max(1.0, sfLensDepth);
      foundryIrradiance += spotLights[0].color * (${(5 / LOOK_HEADLIGHT.intensity).toFixed(7)}
        * sfLampView * sfReach * sfLens * sfFace);
    }
  #endif
`;

// Wall and machine footprints (R) and the deck's soft contact shadow beside them (G), over the stored-light bounds.
export const FOUNDRY_CONTACT_SHADOW = 0.5;
const occupancyGlsl = /* glsl */`
uniform sampler2D foundryOccupancy;
vec2 foundryOcc(vec2 at) {
  vec2 uv = (at - foundryBounds.xy) * foundryBounds.zw;
  return textureLod(foundryOccupancy, clamp(uv, 0.0, 1.0), 0.0).rg;
}`;

// Line of sight for the splat. The CPU write already refuses a texel whose segment to its source crosses a solid
// (foundryOccupancy.segmentBlocked); the half-float map is then sampled with a bilinear filter, which smears the
// near side of a thin wall onto the far side. Here the shader marches the occupancy grid from the shaded point
// toward the pool (up the splat's own gradient, which points at the source) and drops the light if a solid is
// crossed: a blast on one side of a wall never lights the plate on the other.
export const FOUNDRY_EVENT_LOS_STEPS = 4;
export const FOUNDRY_EVENT_LOS_STEP_WU = 3;
const eventLosGlsl = /* glsl */`
vec3 foundryEventLit(vec2 at, vec2 occupancy) {
  if (occupancy.r >= 1.0) return vec3(0.0);
  vec3 here = foundryEventAt(at);
  if (here == vec3(0.0)) return here;
  // The contact mask includes every solid within its blur radius. The nearest
  // centre is at most half a cell away and bilinear samples reach one cell.
  // Travel < R - 0.5 therefore stays within R integer cells of that centre.
  // Preserve the full march for finer grids and anywhere near a wall.
  vec2 marchCells = vec2(textureSize(foundryOccupancy, 0)) * foundryBounds.zw
    * ${(FOUNDRY_EVENT_LOS_STEPS * FOUNDRY_EVENT_LOS_STEP_WU).toFixed(1)};
  if (occupancy == vec2(0.0) && max(marchCells.x, marchCells.y) < ${(FOUNDRY_CONTACT_RADIUS - 0.5).toFixed(1)}) return here;
  const float tx = ${FOUNDRY_EVENT_TEXEL_WU.toFixed(1)};
  vec3 one = vec3(1.0);
  vec2 grad = vec2(dot(foundryEventAt(at + vec2(tx, 0.0)) - foundryEventAt(at - vec2(tx, 0.0)), one),
                   dot(foundryEventAt(at + vec2(0.0, tx)) - foundryEventAt(at - vec2(0.0, tx)), one));
  float glen = length(grad);
  vec2 dir = grad / max(glen, 1e-4);
  float wall = 0.0;
  for (int i = 1; i <= ${FOUNDRY_EVENT_LOS_STEPS}; i++) wall = max(wall, foundryOcc(at + dir * (float(i) * ${FOUNDRY_EVENT_LOS_STEP_WU.toFixed(1)})).r);
  return here * (1.0 - wall * step(0.001, glen));
}`;

const lightUniforms = `${storedLightUniforms}
${eventAtGlsl}
${hemisphereGlsl}
${occupancyGlsl}
${eventLosGlsl}`;


const vertexPosition = /* glsl */`
#include <project_vertex>
vec4 foundryPosition = vec4(transformed, 1.0);
#ifdef USE_BATCHING
  foundryPosition = batchingMatrix * foundryPosition;
#endif
#ifdef USE_INSTANCING
  foundryPosition = instanceMatrix * foundryPosition;
#endif
foundryPosition = modelMatrix * foundryPosition;
vec3 foundryHallPosition = (foundryWorldToHall * foundryPosition).xyz;
vec2 foundryHallXZ = foundryHallPosition.xz;
`;

const smoothstep = THREE.MathUtils.smoothstep;
const NIGHT_TEXEL_WU = 8;
const GRAIN_PERIOD = 71;
/**
 * The roof monitors: long panes of cold night lying aslant the plates, cut by their mullions. They never move, so they
 * are laid once into a small map; worked out per pixel they cost the floor as much again as its pools.
 */
export function foundryNightAt(x, z) {
  const across = -0.438 * x + 0.899 * z;
  const row = Math.floor(across / 290);
  const qz = Math.abs(across - (row + 0.5) * 290);
  if (qz > 67) return 0;
  const run = 0.899 * x + 0.438 * z + row * 287;
  const pane = Math.floor(run / 640);
  const h = (hash32('foundry-night', pane, row) % 4096) / 4096;
  if (h < 0.12) return 0;
  const qx = run - (pane + 0.5) * 640;
  const reach = 1 - smoothstep(Math.abs(qx) - 190 - 90 * h, -26, 26);
  if (reach <= 0) return 0;
  const bar = qx / 92 - Math.floor(qx / 92);
  const mullion = smoothstep(Math.abs(bar - 0.5) * 92, 3, 9) * smoothstep(qz, 1.5, 7);
  return reach * (1 - smoothstep(qz, 49, 67)) * (0.35 + 0.65 * mullion) * (0.75 + 0.25 * h);
}

// Every hull, rock and plate in the hall reads both pictures at the same place, so they are one picture: a ship's
// shader already holds nearly all a graphics chip can bind (test/flight-program-table.test.mjs counts them).
function makeLightPicture({ layers, width, height, minX, minZ, maxX, maxZ }) {
  const nightWidth = Math.min(width, Math.max(1, Math.round((maxX - minX) / NIGHT_TEXEL_WU)));
  const nightRows = Math.max(1, Math.round((maxZ - minZ) / NIGHT_TEXEL_WU));
  const bytes = new Uint8Array(4 * width * (height + nightRows));
  bytes.set(layers);
  for (let j = 0; j < nightRows; j++) for (let i = 0; i < nightWidth; i++) {
    bytes[4 * ((height + j) * width + i)] = Math.round(255 * foundryNightAt(
      minX + (i + 0.5) * (maxX - minX) / nightWidth, minZ + (j + 0.5) * (maxZ - minZ) / nightRows));
  }
  // The roof uses red alone. Store the original periodic steel noise in
  // green next to it, including the first row/column again for wrapping.
  // Match the shader's two single-precision products before quantisation.
  const scale = Math.fround(0.0010513748);
  for (let z = 0; z <= GRAIN_PERIOD && z < nightRows; z++) {
    const b = (z % GRAIN_PERIOD + 161) ** 2;
    for (let x = 0; x <= GRAIN_PERIOD && x < width; x++) {
      const a = (x % GRAIN_PERIOD + 26) ** 2;
      const n = Math.fround(Math.fround(a * b) * scale);
      bytes[4 * ((height + z) * width + x) + 1] = Math.round(255 * (n - Math.floor(n)));
    }
  }
  const texture = new THREE.DataTexture(bytes, width, height + nightRows);
  texture.name = 'Foundry stored light';
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return { texture, picture: new THREE.Vector4(width, height, nightWidth, nightRows) };
}

export function createFoundryStoredLight(bake, own, rim = new THREE.Color(0), renderer = null, sinter = null) {
  const { texture, picture } = makeLightPicture(bake);
  const eventLight = own(createFoundryEventLight(renderer));
  const occupancy = createFoundryOccupancy(bake);
  own(occupancy.texture);
  eventLight.setOccupancy(occupancy);
  const worldToHall = new THREE.Matrix4();
  const dials = new THREE.Vector3(0, 1, 0);
  const housePulse = { value: 1 };
  const works = new THREE.Vector2(0, 1);
  // Every direct and retained shader shares these uniform cells. Their values can animate,
  // but the owner cannot replace a cell and leave previously linked siblings on the old one.
  const uniforms = Object.freeze({
    foundryLayers: { value: own(texture) },
    foundryPicture: { value: picture },
    foundryBounds: { value: new THREE.Vector4(bake.minX, bake.minZ,
      1 / (bake.maxX - bake.minX), 1 / (bake.maxZ - bake.minZ)) },
    foundryWorldToHall: { value: worldToHall },
    foundryDials: { value: dials },
    foundryHousePulse: housePulse,
    foundryWorks: { value: works },
    foundryRim: { value: rim },
    foundryEvent: { value: eventLight.texture },
    foundryEventRect: { value: eventLight.rect },
    foundryOccupancy: { value: occupancy.texture },
  });
  const lighting = Object.freeze({ worldToHall, dials, housePulse, works, uniforms, eventLight, occupancy, sinter });
  lightingOwnerKeys.set(lighting, nextLightingOwnerKey++);
  return lighting;
}

// A plate of any size wears the one plate tile: its rusted rim and corner bolts keep their size, the sheet between
// them stretches, and each row's own colour is chipped paint over that steel.
const PLATE_TILE_WU = 129;
const PLATE_RIM_WU = 12;
// All of the floor (plates, joints, channels, paint, stencils) is ONE program, so the room links no more than it did:
// the plate is the floor that answers the light above 1, and a channel is a corner carrying `foundryWork`, which every
// other floor mesh leaves unset (zero).
const floorVertexPars = /* glsl */`varying vec4 foundryPlate; varying vec4 foundryPaint;
${underfloorVertexPars}`;
const floorVertex = /* glsl */`
#ifdef USE_INSTANCING
  foundryPlate = vec4(position.xz, length(instanceMatrix[0].xyz), length(instanceMatrix[2].xyz));
#else
  foundryPlate = vec4(position.xz, vec2(${PLATE_TILE_WU.toFixed(1)}));
#endif
foundryPlate.xy *= foundryPlate.zw;
// vColor carries a row's colour only on a mesh that also has vertex colours (the floor paint). The plates have none, so
// their own colour comes across here; without this lane every plate is one colour.
#ifdef USE_INSTANCING_COLOR
  foundryPaint.rgb = instanceColor;
#else
  foundryPaint.rgb = vec3(1.0);
#endif
// Finish and cut are constant across the entire plate. A negative mask
// marks bare steel and bypasses the three chipped-paint scales.
float peak = max(foundryPaint.r, max(foundryPaint.g, foundryPaint.b));
float low = min(foundryPaint.r, min(foundryPaint.g, foundryPaint.b));
foundryPaint.a = low > 0.7 * max(peak, 1e-4) ? -1.0
  : fract(foundryPlate.z * 0.317 + foundryPlate.w * 0.731);
${underfloorVertex}`;
const floorFragmentPars = /* glsl */`varying vec4 foundryPlate; varying vec4 foundryPaint;
float foundryPlateAxis(float at, float size) {
  float rim = min(${PLATE_RIM_WU.toFixed(1)}, size * 0.3);
  float fromEdge = size * 0.5 - abs(at);
  float inner = (size * 0.5 - rim) / ${(PLATE_TILE_WU / 2 - PLATE_RIM_WU).toFixed(1)};
  float tile = fromEdge < rim ? fromEdge : rim + (fromEdge - rim) / inner;
  return 0.5 + sign(at) * (0.5 - tile / ${PLATE_TILE_WU.toFixed(1)});
}
vec3 foundryPlatePaint(vec3 paint, vec2 footprint) {
  float job = foundryPaint.a;
  if (job < 0.0) return paint;
  // Shop paint: laid on in one big shape with a bare margin, then dragged, dropped on and scraped back to the plate.
  vec2 fromRim = foundryPlate.zw * 0.5 - abs(foundryPlate.xy);
  float margin = min(fromRim.x, fromRim.y) - 13.0;
  float shape = job < 0.4 ? margin : job < 0.75 ? min(margin, foundryPlate.x * 0.8 + foundryPlate.y - 12.0)
    : min(margin, 26.0 - margin);
  vec3 bare = max(vec3(dot(paint, vec3(0.2126, 0.7152, 0.0722))), vec3(0.46)) * vec3(1.0, 0.99, 0.98);
  if (shape <= 0.0) return bare;
  vec2 middle = footprint * vec2(0.55, 0.16);
  float grit = 0.5 * foundryGrain(foundryDeckXZ * vec2(0.055, 0.032))
    + 0.3 * foundryFinish(foundryDeckXZ * vec2(0.55, 0.16), max(middle.x, middle.y))
    + 0.2 * foundryFinish(foundryDeckXZ * 1.4, 1.4 * max(footprint.x, footprint.y));
  float coat = smoothstep(0.0, 1.2, shape) * (1.0 - smoothstep(0.54, 0.60, grit));
  return mix(bare, paint * (0.75 + 0.5 * grit), coat);
}
${underfloorFragmentPars}`;
const floorMap = /* glsl */`
#ifdef USE_MAP
  if (foundryFloorLightResponse > 1.0) {
    // The sheet's scuffs lie differently on each plate; the rim and its bolts are the same on every side.
    vec2 plateUv = vec2(foundryPlateAxis(foundryPlate.x, foundryPlate.z), foundryPlateAxis(foundryPlate.y, foundryPlate.w));
    if (fract(foundryPlate.z * 7.13 + foundryPlate.w * 3.77) > 0.5) plateUv = plateUv.yx;
    diffuseColor *= texture2D(map, plateUv);
  } else {
    #include <map_fragment>
  }
#endif
`;
// Floor paint alone cuts holes. A program holding a cut gives up the chip's early depth test, so only the paint's
// program has one, and it cuts before any light is worked out. The footprint is taken first: derivatives need it.
const paintChipCut = /* glsl */`
  // Boots and hulls have chipped the paint back to the plate.
  if (0.55 * foundryGrain(foundryDeckXZ * vec2(1.3, 0.7)) + 0.45 * foundryGrain(foundryDeckXZ * vec2(0.16, 0.07) + 11.0) > 0.5) discard;`;
const floorColor = chipped => /* glsl */`
  float foundryOpen = 1.0;
  vec3 foundryFire = vec3(0.0);
  vec2 foundryPixel = fwidth(foundryDeckXZ);${chipped ? paintChipCut : ''}
  #include <color_fragment>
  if (foundryFloorLightResponse > 1.0) diffuseColor.rgb *= foundryPlatePaint(foundryPaint.rgb, foundryPixel);
  if (vFoundryWork.x > 0.5) {
    foundryUnderfloor((foundryWorldToHall * vec4(cameraPosition, 1.0)).xyz, 0.75 * max(foundryPixel.x, foundryPixel.y) + 0.05,
      diffuseColor.rgb, foundryOpen, foundryFire);
  }
`;

export function makeFoundryStoredLightMaterial(source, lighting, {
  floor = false, wornSteel = null, floorLightResponse = 1, instanceTint = false, lambert = false, fill = 0,
} = {}) {
  // A lit surface: the pooled lights (hot sources, the director's points) reach it through the
  // ordinary light loop, and the stored pools, the splat and the hemisphere fill join as irradiance.
  const parameters = {
    color: source.color, map: source.map, vertexColors: source.vertexColors,
    side: source.side, fog: source.fog, name: source.name,
  };
  const material = lambert
    ? new THREE.MeshLambertMaterial(parameters)
    : new THREE.MeshStandardMaterial({ ...parameters, roughness: 0.82, metalness: 0.12, envMapIntensity: 0 });
  // Fixed for the material's life, so the two floor programs can be chosen here.
  const chipped = floor && floorLightResponse < 0.5;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, lighting.uniforms);
    const transformUniform = 'uniform mat4 foundryWorldToHall;';
    if (floor) {
      shader.uniforms.foundryFloorLightResponse = { value: floorLightResponse };
      Object.assign(shader.uniforms, lighting.sinter || {
        foundrySinter: { value: null }, foundryHeatClock: { value: new THREE.Vector2() },
      });
      shader.vertexShader = `${transformUniform}
varying vec2 foundryDeckXZ;
${floorVertexPars}${shader.vertexShader}`
        .replace('#include <project_vertex>', `${vertexPosition}
foundryDeckXZ = foundryHallXZ;
${floorVertex}`);
      shader.fragmentShader = `${hallLightsOnly}${lightUniforms}
${transformUniform}
uniform float foundryFloorLightResponse;
varying vec2 foundryDeckXZ;
float foundryGrain(vec2 at) {
  vec2 cell = floor(at), f = fract(at);
  f *= f * (3.0 - 2.0 * f);
  vec2 texel = mod(cell, ${GRAIN_PERIOD.toFixed(1)}) + f + vec2(0.5, foundryPicture.y + 0.5);
  return textureLod(foundryLayers, texel / vec2(textureSize(foundryLayers, 0)), 0.0).g;
}
// Only suppress a scale once it falls between pixels in the low camera.
// Keep the big paint shapes, bolt heads and gasket edges at every distance.
float foundryFinish(vec2 at, float footprint) {
  if (footprint >= 1.75) return 0.5;
  return mix(foundryGrain(at), 0.5, smoothstep(0.65, 1.75, footprint));
}
${floorFragmentPars}${shader.fragmentShader}`
        .replace('#include <map_fragment>', floorMap)
        .replace('#include <color_fragment>', floorColor(chipped))
        // The shared flight program gives every lit surface a switched-off alpha test, and its `discard` costs the
        // early depth test even so. No floor material sets an alpha test: take the chunk out before the fold.
        .replace('#include <alphatest_fragment>', '')
        .replace('#include <lights_fragment_begin>', ownLightsBegin)
        // No environment: the scene's IBL (deep-space map) is not part of a closed hall.
        .replace('#include <lights_fragment_maps>', '')
        .replace('#include <lights_fragment_end>', /* glsl */`
          #include <lights_fragment_end>
          {
            vec2 foundryOccHere = foundryOcc(foundryDeckXZ);
            float crane = foundryCraneShade(foundryDeckXZ);
            vec4 deckLight = foundrySample(foundryDeckXZ, crane);
            deckLight.rgb *= foundryOpen;
            totalEmissiveRadiance += foundryFire * foundryDials.g;
            vec3 flash = foundryEventLit(foundryDeckXZ, foundryOccHere) * (1.0 - foundryOccHere.r);
            float wear = 1.0;
            if (foundryFloorLightResponse > 1.0) {
              // Look along the plate toward the *reflected* roof, not back toward the
              // camera. Keep the projection finite at the chase horizon. The existing
              // light atlas supplies the windows and the hot pools, even on Lambert.
              vec3 eye = (foundryWorldToHall * vec4(cameraPosition, 1.0)).xyz;
              vec2 away = foundryDeckXZ - eye.xz;
              float above = max(.1, eye.y - (${FOUNDRY_FLOOR_TOP_Y.toFixed(1)}));
              float invRange = inversesqrt(max(1.0, dot(away, away) + above * above));
              float grazing = 1.0 - min(1.0, above * invRange);
              float brush = foundryFinish(foundryDeckXZ * vec2(0.051, 0.30),
                max(foundryPixel.x * 0.051, foundryPixel.y * 0.30));
              float polish = smoothstep(0.052, 0.21, dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)));
              wear = mix(0.58, 1.52, polish) * (0.78 + 0.44 * brush);
              vec2 reflection = foundryDeckXZ + away * invRange * (92.0 + 12.0 * (brush - 0.5));
              vec3 sheen = foundryLightAt(reflection) * (0.012 + 0.095 * grazing * grazing);
              // The two cage lights reflect at the actual glancing angle.
              // A rough brushed strip breaks the reflected image up. Only
              // the apron in front of the sliding leaves sees these lamps.
              vec2 gate = foundryDeckXZ - ${liftOrigin};
              if (gate.x > 8.0 && gate.x < 198.0 && abs(gate.y) < 158.0) {
                vec3 toLamp = vec3(10.5 - gate.x, sign(gate.y) * 78.4 - gate.y, 36.0);
                float dist2 = dot(toLamp, toLamp);
                vec3 L = toLamp * inversesqrt(dist2);
                vec3 ref = vec3(away, above) * invRange;
                float rough = 0.016 + .035 * (1.0 - polish) + .018 * brush;
                float lobe = rough / (rough + max(0.0, 1.0 - dot(ref, L)));
                float beam = smoothstep(8.0, 22.0, gate.x) * (1.0 - smoothstep(4800.0, 32600.0, dist2));
                vec3 lamp = vec3(.48, .81, 1.0) * beam * (foundryWorks.y * .38 + foundryDials.b * .62);
                sheen += lamp * lobe * lobe * (.17 + .34 * grazing);
                deckLight.rgb += lamp * L.z * L.z * .96;
              }
              // Event light arrives at the same time as the blast. Broken highlights
              // stay on clean, exposed metal and never span the seams or machinery.
              totalEmissiveRadiance += (sheen + flash * (0.022 + 0.045 * grazing))
                * polish * (0.5 + brush) * foundryOpen * (1.0 - foundryOccHere.g);
            }
            vec3 foundryIrradiance = (foundryHemisphere(vec3(0.0, 1.0, 0.0)) * (foundryFloorLightResponse > 1.0 ? 2.0 : 1.0) * mix(0.55, 1.0, crane) * foundryOpen
              + deckLight.rgb * foundryFloorLightResponse * wear
              + flash)
              * (1.0 - ${FOUNDRY_CONTACT_SHADOW.toFixed(2)} * foundryOccHere.g);
            ${hallBowLamp}
            // Contact shadow under each column, a thin grey lip just outside it.
            float toolEdge = max(0.0, 1.0 - 7.0 * abs(deckLight.a - 0.64));
            foundryIrradiance *= mix(0.42, 1.0, smoothstep(0.40, 0.86, deckLight.a));
            foundryIrradiance += vec3(0.11, 0.10, 0.09) * toolEdge * foundryFloorLightResponse;
            reflectedLight.indirectDiffuse += ${FOUNDRY_IRRADIANCE_GAIN.toFixed(3)} * foundryIrradiance * diffuseColor.rgb;
          }
        `);
    } else {
      // The shape fallback can omit Three.js fragment color for instanced meshes.
      const tintVarying = instanceTint ? `varying vec3 foundryInstanceTint; varying vec2 foundryFaceCoord;\n` : '';
      // A rubbed lip and a recessed seam for the plain rolled boxes, at pixel scale even on a narrow strap.
      // Box-local coordinates follow a loose piece as it tumbles. The sheet's own islands carry their wear painted in.
      const rolledEdge = instanceTint ? /* glsl */`
        vec2 span = 1.0 / max(fwidth(foundryFaceCoord), vec2(0.0001));
        vec2 toRim = (0.5 - abs(foundryFaceCoord)) * span;
        float inset = min(toRim.x, toRim.y);
        float resolve = smoothstep(2.0, 9.0, min(span.x, span.y)) * (1.0 - foundryTrim.x);
        float lip = 1.0 - smoothstep(0.3, 1.7, inset);
        float groove = 1.0 - smoothstep(0.0, 1.15, abs(inset - 2.1));
        diffuseColor.rgb *= 1.0 + resolve * (0.38 * lip - 0.40 * groove);
      ` : '';
      shader.vertexShader = `${storedLightUniforms}
${transformUniform}
varying vec3 foundrySurfaceLight;

        varying vec2 foundrySteelUv;
varying vec2 foundryEventXZ;
varying vec3 foundryFaceN;
varying float foundryHeight;
${tintVarying}${instanceTint ? steelSheetVertexPars : ''}${shader.vertexShader}`
        .replace('#include <project_vertex>', /* glsl */`${vertexPosition}
          vec3 face = normal;
          #ifdef USE_INSTANCING
            face = normalize(mat3(instanceMatrix) * face);
          #endif
          foundryFaceN = normalize(mat3(foundryWorldToHall) * (mat3(modelMatrix) * face));
          float faceUp = max(0.0, face.y);
          foundryHeight = foundryHallPosition.y;
          foundrySurfaceLight = 0.34 * foundryLightAt(foundryHallXZ) * mix(0.72, 1.0, faceUp);
          foundrySteelUv = (abs(face.y) > 0.5 ? foundryHallXZ
            : vec2(abs(face.x) > 0.5 ? foundryHallXZ.y : foundryHallXZ.x, foundryHallPosition.y)) / ${ROLLED_STEEL_PERIOD_WU.toFixed(1)};
          foundryEventXZ = foundryHallXZ;${instanceTint ? /* glsl */`
            ${steelSheetVertex}
            foundryFaceCoord = abs(normal.y) > 0.5 ? position.xz
              : (abs(normal.x) > 0.5 ? position.zy : position.xy);
            #ifdef USE_INSTANCING_COLOR
              foundryInstanceTint = instanceColor;
            #else
              foundryInstanceTint = vec3(1.0);
            #endif` : wornSteel ? freightSteelVertex : ''}
        `);
      shader.uniforms.foundrySteel = { value: wornSteel };
      // Structure and freight share the fill uniform at different strengths.
      shader.uniforms.foundryStructureFill = { value: fill };
      shader.fragmentShader = `${hallLightsOnly}${transformUniform}
uniform float foundryStructureFill;
uniform vec4 foundryBounds;
uniform vec3 foundryDials;
uniform vec2 foundryWorks;
${eventAtGlsl}
${hemisphereGlsl}
${occupancyGlsl}
${eventLosGlsl}
        varying vec3 foundrySurfaceLight; varying vec2 foundrySteelUv; varying vec2 foundryEventXZ;
        varying vec3 foundryFaceN; varying float foundryHeight;
        ${tintVarying}${instanceTint ? steelSheetFragmentPars : ''}${wornSteel ? 'uniform sampler2D foundrySteel;' : ''}
${shader.fragmentShader}`
        // Three defines USE_COLOR for any InstancedMesh with instanceColor and its own color_fragment multiplies
        // vColor, so a tint lane gated on !USE_COLOR compiled out. An instance-tint structure takes over that
        // chunk: the instance colour (vColor carries only it here) multiplies the diffuse exactly once.
        .replace('#include <color_fragment>', instanceTint ? `diffuseColor.rgb *= foundryInstanceTint;
          ${wornSteel ? steelSheetAlbedo : ''}
          ${rolledEdge}
          // Cold steel is grey here. The display's toe multiplies what blue a dark colour has, so slate drew as navy.
          float slate = smoothstep(0.0, 0.35, 1.0 - diffuseColor.r / max(diffuseColor.b, 0.0001));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), 0.8 * slate);
        ` : `#include <color_fragment>
          // Freight carries blue and teal paint. Keep its colour, splitting off
          // the packed lenses before applying the rolled surface to the metal.
          #ifdef USE_COLOR
            totalEmissiveRadiance += max(-diffuseColor.rgb, vec3(0.0));
            diffuseColor.rgb = max(diffuseColor.rgb, vec3(0.0));
          #endif
          ${wornSteel ? freightSteelAlbedo : ''}
        `)
        .replace('#include <lights_fragment_begin>', ownLightsBegin)
        // No environment: the scene's IBL (deep-space map) is not part of a closed hall.
        .replace('#include <lights_fragment_maps>', '')
        .replace('#include <lights_fragment_end>', /* glsl */`
          #include <lights_fragment_end>
          {
            // Interpolate the height, then apply its curve. Vertical faces need no midpoint ring.
            float falloff = 1.0 - smoothstep(-24.0, 140.0, foundryHeight);
            vec3 foundryIrradiance = foundryHemisphere(normalize(foundryFaceN)) * mix(0.6, 1.0, falloff) * 1.6
              + foundrySurfaceLight * falloff;
            // Shop fill for standing steel: a face takes about a third of the pools the floor takes.
            // Even on every face; the sky above already makes the tops the brighter ones.
            foundryIrradiance += foundryStructureFill;
            // A face is lit by a source on its own side of a wall: sample the splat one cell out along the
            // face normal and take it only where that point is open floor.
            vec2 foundryOut = foundryEventXZ + foundryFaceN.xz * 10.0;
            vec2 faceOcc = foundryOcc(foundryOut);
            foundryIrradiance += 0.6 * foundryEventLit(foundryOut, faceOcc) * (1.0 - faceOcc.r);
            // Cool light caught between the exposed brake shoes. The same
            // lamp falls off across the moving leaf and dies at the jamb.
            vec2 gate = foundryEventXZ - ${liftOrigin};
            if (abs(gate.x - 8.0) < 34.0 && abs(abs(gate.y) - 78.4) < 39.0) {
              vec3 lamp = vec3(13.6 - gate.x, clamp(foundryHeight, 1.0, 22.0) - foundryHeight,
                sign(gate.y) * 78.4 - gate.y);
              float d = dot(lamp, lamp) + 7.0;
              float facing = max(0.0, dot(foundryFaceN, lamp) * inversesqrt(d));
              float falloff = (1.0 - smoothstep(65.0, 1080.0, d)) / (1.0 + .016 * d);
              foundryIrradiance += vec3(.64, 1.59, 2.2) * falloff * (.16 + facing)
                * (foundryWorks.y * .38 + foundryDials.b * .62);
            }
            ${hallBowLamp}
            reflectedLight.indirectDiffuse += ${FOUNDRY_IRRADIANCE_GAIN.toFixed(3)} * foundryIrradiance * diffuseColor.rgb;
            // Cold worklight on the exposed shoulders, furnace bounce under the lip.
            float highEdge = smoothstep(2.0, 32.0, foundryHeight);
            float rake = max(0.0, dot(foundryFaceN, vec3(0.74, 0.38, -0.55)));
            reflectedLight.indirectDiffuse += diffuseColor.rgb * rake * highEdge * vec3(0.065, 0.16, 0.22);
            // A little particulate extinction separates distant gantries in the
            // low camera. Keep the near wall and the overhead view crisp.
            float haze = smoothstep(0.55, 0.92, viewMatrix[1][1]) * smoothstep(180.0, 1240.0, -geometryPosition.z);
            // Let a lit shoulder catch more of the blue air than a recess.
            // A constant lift across the distant works erased the tanks'
            // dark iron, turning every face into the same cyan silhouette.
            totalEmissiveRadiance += vec3(0.006, 0.020, 0.031) * haze
              * (0.25 + 0.46 * rake + 0.19 * highEdge);
          }
        `);
    }
  };
  material.customProgramCacheKey = () => floor ? `foundry-stored-floor-lit/night${chipped ? '/chipped' : ''}`
    : `foundry-stored-structure-lit/${!!wornSteel}${instanceTint ? '/instance-tint-sheet' : ''}/grey-slate/night`;
  return material;
}

export function makeFoundryBodyLightMaterial(source, lighting) {
  const material = cloneMaterialPreservingShaderHooks(source);
  // Hit-flash and retained-batch clones can arrive already carrying this hall's hook. Cloning
  // preserves that hook; wrapping it again would inject the uniforms and GLSL twice and the
  // program would fail to link. The hook is keyed by the lighting object itself: a hall without a
  // registered owner key must still be recognised, and an unknown hook must never match it.
  if (bodyLightHookOwners.get(source.onBeforeCompile) === lighting) return material;
  bindBodyLight(material, source, lighting);
  const plate = intactPlateFinish(source);
  if (plate) {
    // The shared finish must sample this very hall, just like the scarred plate.
    const intact = Object.create(plate.source);
    bindBodyLight(intact, plate.source, lighting);
    rememberIntactPlate(material, intact, plate.tier);
  }
  return material;
}

function bindBodyLight(material, source, lighting) {
  const ownerKey = lightingOwnerKeys.get(lighting);
  const compileSurface = material.onBeforeCompile;
  material.onBeforeCompile = function foundryBodyLightShader(shader, renderer) {
    compileSurface.call(this, shader, renderer);
    Object.assign(shader.uniforms, lighting.uniforms);
    // A stone can join a shared draw before or after it enters the hall.
    // Put the seat lookup before projection (the carrier writes after it)
    // and the varyings at common so either order produces identical GLSL.
    shader.vertexShader = `${storedLightUniforms}
      ${eventAtGlsl}
      uniform mat4 foundryWorldToHall;
      varying vec3 foundryBodyLight;
      varying vec3 foundryBodyFlare;
      ${shader.vertexShader}`
      .replace('#include <project_vertex>', /* glsl */`
        // Sample the actual steel and stone. A bow entering a pool, or a
        // shot beside one cheek of a crate, must not light its far end too.
        vec4 seat = vec4(transformed, 1.0);
        #ifdef USE_BATCHING
          seat = batchingMatrix * seat;
        #endif
        #ifdef USE_INSTANCING
          seat = instanceMatrix * seat;
        #endif
        vec2 hallSeat = (foundryWorldToHall * modelMatrix * seat).xz;
        foundryBodyLight = clamp(foundryLightAt(hallSeat), 0.0, 1.0);
        // Blasts, slag and fire light the hulls beside them the way they light the deck.
        foundryBodyFlare = foundryEventAt(hallSeat);
        #include <project_vertex>`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', 'varying vec3 foundryBodyLight;\nvarying vec3 foundryBodyFlare;\n#include <common>')
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= mix(vec3(0.74), vec3(1.2), foundryBodyLight);
        diffuseColor.rgb *= vec3(1.0) + 0.9 * foundryBodyFlare;
      `);
  };
  // Keep a real program-family token through the ordinary and retained material clone paths.
  material.customProgramCacheKey = () => `${source.customProgramCacheKey()}|${FOUNDRY_BODY_LIGHT_PROGRAM}`;
  bodyLightHookOwners.set(material.onBeforeCompile, lighting);
  preserveIllustratedPass(material, compileSurface);
  if (registerGeometryPreservingShaderHook(material.onBeforeCompile, compileSurface)
      && ownerKey !== undefined) {
    retainedHookOwners.set(material.onBeforeCompile, ownerKey);
  }
}
