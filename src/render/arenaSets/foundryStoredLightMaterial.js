import {
  ROLLED_STEEL_PERIOD_WU, rolledSteelAlbedo, steelSheetAlbedo, steelSheetFragmentPars, steelSheetVertex, steelSheetVertexPars,
} from './foundrySteelSheet.js';
import * as THREE from 'three';
import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';
import { registerGeometryPreservingShaderHook } from '../shaderPoseProvenance.js';
import { createFoundryEventLight, FOUNDRY_EVENT_TEXEL_WU } from './foundryEventLight.js';
import { LOCAL_LIGHT_CHUNK } from '../localLightShader.js';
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
// A the house (sodium floods, `#ff662b` at the pool centre falling to a deep amber rim),
// B fire (white-orange `#ff7833` at the source falling to `#ff4d16`), C the gatehouse door.
export const FOUNDRY_LIGHT_RAMP = Object.freeze({
  house: Object.freeze({ low: Object.freeze([0.800, 0.240, 0.070]), high: Object.freeze([1.0, 0.400, 0.170]) }),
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
export const FOUNDRY_HEMI_SKY = shadeTo(0x605f63, FOUNDRY_HEMI_FILL);
export const FOUNDRY_HEMI_GROUND = shadeTo(0x6b4a38, FOUNDRY_HEMI_FILL * 0.35);

const glslVec3 = stops => `vec3(${stops.map(channel => channel.toFixed(3).replace(/0+$/, '').replace(/\.$/, '.0')).join(', ')})`;

const storedLightUniforms = /* glsl */`
uniform sampler2D foundryLayers;
uniform vec4 foundryBounds;
uniform vec3 foundryDials;
uniform float foundryHousePulse;
vec3 foundryRamp(vec3 light) {
  vec3 house = mix(${glslVec3(FOUNDRY_LIGHT_RAMP.house.low)}, ${glslVec3(FOUNDRY_LIGHT_RAMP.house.high)}, min(1.0, light.r));
  vec3 fire = mix(${glslVec3(FOUNDRY_LIGHT_RAMP.fire.low)}, ${glslVec3(FOUNDRY_LIGHT_RAMP.fire.high)}, min(1.0, light.g));
  vec3 gate = mix(${glslVec3(FOUNDRY_LIGHT_RAMP.gate.low)}, ${glslVec3(FOUNDRY_LIGHT_RAMP.gate.high)}, light.b);
  return light.r * house + light.g * fire + light.b * gate;
}
// Carry signed foot clearance in the existing layer lookup's alpha channel.
vec4 foundrySample(vec2 at) {
  vec2 uv = (at - foundryBounds.xy) * foundryBounds.zw;
  float sweep = smoothstep(-0.08, 0.08, foundryDials.r * 1.16 - 0.08 - (1.0 - clamp(uv.y, 0.0, 1.0)));
  vec4 layers = texture2D(foundryLayers, clamp(uv, 0.0, 1.0));
  vec3 light = layers.rgb * vec3(sweep * foundryDials.r * foundryHousePulse, foundryDials.gb);
  return vec4(foundryRamp(light), layers.a);
}
vec3 foundryLightAt(vec2 at) {
  return foundrySample(at).rgb;
}
`;

// The splat map is half float and linear HDR: no scale, no clip.
const eventAtGlsl = /* glsl */`
uniform sampler2D foundryEvent;
uniform vec4 foundryEventRect;
vec3 foundryEventAt(vec2 at) {
  vec2 uv = (at - foundryEventRect.xy) * foundryEventRect.zw;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec3(0.0);
  return texture2D(foundryEvent, uv).rgb;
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
  // Ship headlamps and the hero rake are spot lights: on the deck they bleached a cream disc that followed
  // every hull and hid the yellow Wasps. The hall is lit by the furnace and work-lights (stored pools and
  // the pooled points); hulls still take the lamps through their own materials.
  ['#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0'],
  ['getAmbientLightIrradiance( ambientLightColor )', 'vec3( 0.0 )'],
].reduce((chunk, [from, to]) => chunk.replace(from, to), LOCAL_LIGHT_CHUNK);
export const FOUNDRY_HALL_LIGHTS_STRIPPED = !/NUM_DIR_LIGHTS > 0 \) && defined|NUM_SPOT_LIGHTS > 0 \) && defined|ambientLightColor/.test(hallLightsChunk);
const hallLightsOnly = '';
const ownLightsBegin = hallLightsChunk;

// Wall and machine footprints (R) and the deck's soft contact shadow beside them (G), over the stored-light bounds.
export const FOUNDRY_CONTACT_SHADOW = 0.5;
const occupancyGlsl = /* glsl */`
uniform sampler2D foundryOccupancy;
vec2 foundryOcc(vec2 at) {
  vec2 uv = (at - foundryBounds.xy) * foundryBounds.zw;
  return texture2D(foundryOccupancy, clamp(uv, 0.0, 1.0)).rg;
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

function makeTexture(bytes, width, height) {
  const texture = new THREE.DataTexture(bytes, width, height);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function createFoundryStoredLight(bake, own, rim = new THREE.Color(0), renderer = null) {
  const layers = own(makeTexture(bake.layers, bake.width, bake.height));
  const eventLight = own(createFoundryEventLight(renderer));
  const occupancy = createFoundryOccupancy(bake);
  own(occupancy.texture);
  eventLight.setOccupancy(occupancy);
  const worldToHall = new THREE.Matrix4();
  const dials = new THREE.Vector3(0, 1, 0);
  const housePulse = { value: 1 };
  // Every direct and retained shader shares these uniform cells. Their values can animate,
  // but the owner cannot replace a cell and leave previously linked siblings on the old one.
  const uniforms = Object.freeze({
    foundryLayers: { value: layers },
    foundryBounds: { value: new THREE.Vector4(bake.minX, bake.minZ,
      1 / (bake.maxX - bake.minX), 1 / (bake.maxZ - bake.minZ)) },
    foundryWorldToHall: { value: worldToHall },
    foundryDials: { value: dials },
    foundryHousePulse: housePulse,
    foundryRim: { value: rim },
    foundryEvent: { value: eventLight.texture },
    foundryEventRect: { value: eventLight.rect },
    foundryOccupancy: { value: occupancy.texture },
  });
  const lighting = Object.freeze({ worldToHall, dials, housePulse, uniforms, eventLight, occupancy });
  lightingOwnerKeys.set(lighting, nextLightingOwnerKey++);
  return lighting;
}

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
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, lighting.uniforms);
    const transformUniform = 'uniform mat4 foundryWorldToHall;';
    if (floor) {
      shader.uniforms.foundryFloorLightResponse = { value: floorLightResponse };
      shader.vertexShader = `${transformUniform}
varying vec2 foundryDeckXZ;
${shader.vertexShader}`
        .replace('#include <project_vertex>', `${vertexPosition}
foundryDeckXZ = foundryHallXZ;`);
      shader.fragmentShader = `${hallLightsOnly}${lightUniforms}
${transformUniform}
uniform float foundryFloorLightResponse;
varying vec2 foundryDeckXZ;
float foundryGrain(vec2 at) {
  vec2 cell = floor(at), f = fract(at);
  f *= f * (3.0 - 2.0 * f);
  vec4 h = fract(sin(vec4(0.0, 1.0, 57.0, 58.0) + dot(cell, vec2(1.0, 57.0))) * 43758.5453);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
}
${shader.fragmentShader}`
        .replace('#include <lights_fragment_begin>', ownLightsBegin)
        // No environment: the scene's IBL (deep-space map) is not part of a closed hall.
        .replace('#include <lights_fragment_maps>', '')
        .replace('#include <lights_fragment_end>', /* glsl */`
          #include <lights_fragment_end>
          {
            vec2 toEye = (foundryWorldToHall * vec4(cameraPosition, 1.0)).xz - foundryDeckXZ;
            vec2 sheenOffset = 40.0 * toEye * inversesqrt(max(dot(toEye, toEye), 1.0));
            vec2 foundryOccHere = foundryOcc(foundryDeckXZ);
            vec4 deckLight = foundrySample(foundryDeckXZ);
            float wear = 1.0;
            if (foundryFloorLightResponse > 1.0) {
              // The plate (the one floor that answers above 1): rubbed steel takes the light and soot refuses it. The heat
              // gathers at its source and its hottest part glints along the brushing, so a pool is lit steel, not a stain.
              wear = mix(0.45, 1.9, smoothstep(0.045, 0.105, dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))));
              if (deckLight.r > 0.01) {
                float brush = 0.6 * foundryGrain(foundryDeckXZ * vec2(1.7, 0.1)) + 0.4 * foundryGrain(foundryDeckXZ * vec2(0.45, 0.05) + 37.0);
                wear *= mix(0.8, 1.2, brush) * (0.6 + 0.8 * deckLight.r) + 2.0 * deckLight.r * smoothstep(0.5, 0.85, brush);
              }
            } else if (foundryFloorLightResponse < 0.5) {
              // Floor paint: boots and hulls have chipped it back to the plate.
              float chip = 0.55 * foundryGrain(foundryDeckXZ * vec2(1.3, 0.7)) + 0.45 * foundryGrain(foundryDeckXZ * vec2(0.16, 0.07) + 11.0);
              if (chip > 0.5) discard;
            }
            vec3 foundryIrradiance = (foundryHemisphere(vec3(0.0, 1.0, 0.0))
              + deckLight.rgb * foundryFloorLightResponse * wear
              + foundryEventLit(foundryDeckXZ, foundryOccHere) * (1.0 - foundryOccHere.r))
              * (1.0 - ${FOUNDRY_CONTACT_SHADOW.toFixed(2)} * foundryOccHere.g);
            // Contact shadow under each column, a thin grey lip just outside it.
            float toolEdge = max(0.0, 1.0 - 7.0 * abs(deckLight.a - 0.64));
            foundryIrradiance *= mix(0.42, 1.0, smoothstep(0.40, 0.86, deckLight.a));
            foundryIrradiance += vec3(0.11, 0.10, 0.09) * toolEdge * foundryFloorLightResponse;
            reflectedLight.indirectDiffuse += ${FOUNDRY_IRRADIANCE_GAIN.toFixed(3)} * foundryIrradiance * diffuseColor.rgb;
            #ifdef STANDARD
              float smoothness = smoothstep(0.05, 0.42, dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)));
              reflectedLight.indirectSpecular += foundryLightAt(foundryDeckXZ + sheenOffset)
                * smoothness * 0.012 * foundryFloorLightResponse;
            #endif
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
          float height = 1.0 - smoothstep(-24.0, 140.0, foundryHallPosition.y);
          foundryHeight = height;
          foundrySurfaceLight = 0.34 * foundryLightAt(foundryHallXZ) * mix(0.72, 1.0, faceUp) * height;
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
            #endif` : ''}
        `);
      shader.uniforms.foundrySteel = { value: wornSteel };
      // Every structure material declares the cell, so the hall's architecture and its props share
      // one program; only the architecture asks for any.
      shader.uniforms.foundryStructureFill = { value: fill };
      shader.fragmentShader = `${hallLightsOnly}uniform float foundryStructureFill;
uniform vec4 foundryBounds;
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
        .replace('#include <color_fragment>', `${instanceTint ? 'diffuseColor.rgb *= foundryInstanceTint;' : '#include <color_fragment>'}
          ${!wornSteel ? '' : instanceTint ? steelSheetAlbedo : rolledSteelAlbedo}
          ${rolledEdge}
          // Cold steel is grey here. The display's toe multiplies what blue a dark colour has, so slate drew as navy.
          float slate = smoothstep(0.0, 0.35, 1.0 - diffuseColor.r / max(diffuseColor.b, 0.0001));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), 0.8 * slate);
        `)
        .replace('#include <lights_fragment_begin>', ownLightsBegin)
        // No environment: the scene's IBL (deep-space map) is not part of a closed hall.
        .replace('#include <lights_fragment_maps>', '')
        .replace('#include <lights_fragment_end>', /* glsl */`
          #include <lights_fragment_end>
          {
            vec3 foundryIrradiance = foundryHemisphere(normalize(foundryFaceN)) * mix(0.6, 1.0, foundryHeight) * 1.6
              + foundrySurfaceLight;
            // Shop fill for standing steel: a face takes about a third of the pools the floor takes.
            // Even on every face; the sky above already makes the tops the brighter ones.
            foundryIrradiance += foundryStructureFill;
            // A face is lit by a source on its own side of a wall: sample the splat one cell out along the
            // face normal and take it only where that point is open floor.
            vec2 foundryOut = foundryEventXZ + foundryFaceN.xz * 10.0;
            vec2 faceOcc = foundryOcc(foundryOut);
            foundryIrradiance += 0.6 * foundryEventLit(foundryOut, faceOcc) * (1.0 - faceOcc.r);
            reflectedLight.indirectDiffuse += ${FOUNDRY_IRRADIANCE_GAIN.toFixed(3)} * foundryIrradiance * diffuseColor.rgb;
          }
        `);
    }
  };
  material.customProgramCacheKey = () => floor ? 'foundry-stored-floor-lit/brushed'
    : `foundry-stored-structure-lit/${!!wornSteel}${instanceTint ? '/instance-tint-sheet' : ''}/grey-slate`;
  return material;
}

export function makeFoundryBodyLightMaterial(source, lighting) {
  const material = cloneMaterialPreservingShaderHooks(source);
  const ownerKey = lightingOwnerKeys.get(lighting);
  // Hit-flash and retained-batch clones can arrive already carrying this hall's hook. Cloning
  // preserves that hook; wrapping it again would inject the uniforms and GLSL twice and the
  // program would fail to link. The hook is keyed by the lighting object itself: a hall without a
  // registered owner key must still be recognised, and an unknown hook must never match it.
  if (bodyLightHookOwners.get(source.onBeforeCompile) === lighting) return material;
  const compileSurface = material.onBeforeCompile;
  material.onBeforeCompile = function foundryBodyLightShader(shader, renderer) {
    compileSurface.call(this, shader, renderer);
    Object.assign(shader.uniforms, lighting.uniforms);
    shader.vertexShader = `${storedLightUniforms}
      ${eventAtGlsl}
      uniform mat4 foundryWorldToHall;
      varying vec3 foundryBodyLight;
      varying vec3 foundryBodyFlare;
      ${shader.vertexShader}`
      .replace('#include <project_vertex>', /* glsl */`
        #include <project_vertex>
        vec4 seat = vec4(0.0, 0.0, 0.0, 1.0);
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
      `);
    shader.fragmentShader = `varying vec3 foundryBodyLight;\nvarying vec3 foundryBodyFlare;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= mix(vec3(0.82), vec3(1.0), foundryBodyLight);
        diffuseColor.rgb *= vec3(1.0) + 0.9 * foundryBodyFlare;
      `);
  };
  // Keep a real program-family token through the ordinary and retained material clone paths.
  material.customProgramCacheKey = () => `${source.customProgramCacheKey()}|${FOUNDRY_BODY_LIGHT_PROGRAM}`;
  bodyLightHookOwners.set(material.onBeforeCompile, lighting);
  if (registerGeometryPreservingShaderHook(material.onBeforeCompile, compileSurface)
      && ownerKey !== undefined) {
    retainedHookOwners.set(material.onBeforeCompile, ownerKey);
  }
  return material;
}
