import * as THREE from 'three';
import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';
import { registerGeometryPreservingShaderHook } from '../shaderPoseProvenance.js';
import { FOUNDRY_EVENT_SHADER_SCALE, createFoundryEventLight } from './foundryEventLight.js';

export const FOUNDRY_BODY_LIGHT_PROGRAM = 'spaceface-foundry-body-tint-v2';
const lightingOwnerKeys = new WeakMap();
const retainedHookOwners = new WeakMap();
const bodyLightHookOwners = new WeakMap();
let nextLightingOwnerKey = 1;

export function retainedFoundryBodyLightOwnerKey(hook) {
  return retainedHookOwners.get(hook);
}

// CX-181 §4.1/§4.7 — the three stored layers restore their colour through a two-stop ramp:
// A the house (sodium floods, `#ffb061` at the pool centre falling to a deep amber rim),
// B fire (white-orange `#ffd9a0` at the source falling to `#ff7a2a`), C the gatehouse door.
export const FOUNDRY_LIGHT_RAMP = Object.freeze({
  house: Object.freeze({ low: Object.freeze([0.706, 0.396, 0.165]), high: Object.freeze([1.0, 0.690, 0.380]) }),
  fire: Object.freeze({ low: Object.freeze([1.0, 0.478, 0.165]), high: Object.freeze([1.0, 0.851, 0.627]) }),
  gate: Object.freeze({ low: Object.freeze([1.0, 0.23, 0.045]), high: Object.freeze([1.0, 0.53, 0.22]) }),
});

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
  return vec3(0.02) + light.r * house + light.g * fire + light.b * gate;
}
vec3 foundryLightAt(vec2 at) {
  vec2 uv = (at - foundryBounds.xy) * foundryBounds.zw;
  float sweep = smoothstep(-0.08, 0.08, foundryDials.r * 1.16 - 0.08 - (1.0 - clamp(uv.y, 0.0, 1.0)));
  vec3 light = texture2D(foundryLayers, clamp(uv, 0.0, 1.0)).rgb
    * vec3(sweep * foundryDials.r * foundryHousePulse, foundryDials.gb);
  return foundryRamp(light);
}
`;

const lightUniforms = `${storedLightUniforms}
uniform sampler2D foundryEvent;
uniform vec4 foundryEventRect;
vec3 foundryEventAt(vec2 at) {
  vec2 uv = (at - foundryEventRect.xy) * foundryEventRect.zw;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec3(0.0);
  return texture2D(foundryEvent, uv).rgb * ${FOUNDRY_EVENT_SHADER_SCALE.toFixed(1)};
}`;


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

export function createFoundryStoredLight(bake, own) {
  const layers = own(makeTexture(bake.layers, bake.width, bake.height));
  const eventLight = createFoundryEventLight();
  own(eventLight.texture);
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
    foundryEvent: { value: eventLight.texture },
    foundryEventRect: { value: eventLight.rect },
  });
  const lighting = Object.freeze({ worldToHall, dials, housePulse, uniforms, eventLight });
  lightingOwnerKeys.set(lighting, nextLightingOwnerKey++);
  return lighting;
}

export function makeFoundryStoredLightMaterial(source, lighting, { floor = false, wornSteel = null, floorLightResponse = 1, instanceTint = false } = {}) {
  const material = new THREE.MeshBasicMaterial({
    color: source.color, map: source.map, vertexColors: source.vertexColors,
    side: source.side, fog: source.fog, name: source.name, toneMapped: source.toneMapped,
  });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, lighting.uniforms);
    const transformUniform = 'uniform mat4 foundryWorldToHall;';
    if (floor) {
      shader.uniforms.foundryFloorLightResponse = { value: floorLightResponse };
      shader.vertexShader = `${transformUniform}\nvarying vec2 foundryDeckXZ;\n${shader.vertexShader}`
        .replace('#include <project_vertex>', `${vertexPosition}\nfoundryDeckXZ = foundryHallXZ;`);
      shader.fragmentShader = `${lightUniforms}\n${transformUniform}\nuniform float foundryFloorLightResponse;\nvarying vec2 foundryDeckXZ;\n${shader.fragmentShader}`
        .replace('#include <color_fragment>', /* glsl */`
          #include <color_fragment>
          vec2 toEye = (foundryWorldToHall * vec4(cameraPosition, 1.0)).xz - foundryDeckXZ;
          vec2 sheenOffset = 40.0 * toEye * inversesqrt(max(dot(toEye, toEye), 1.0));
          float smoothness = smoothstep(0.05, 0.42, dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)));
          vec3 ambient = vec3(0.02);
          vec3 gloss = max(vec3(0.0), foundryLightAt(foundryDeckXZ + sheenOffset) - ambient);
          vec3 floorLight = mix(ambient, foundryLightAt(foundryDeckXZ), foundryFloorLightResponse)
            + foundryEventAt(foundryDeckXZ);
          diffuseColor.rgb = diffuseColor.rgb * floorLight + gloss * smoothness * 0.036 * foundryFloorLightResponse;
        `);
    } else {
      // The shape fallback can omit Three.js fragment color for instanced meshes.
      const tintVarying = instanceTint ? 'varying vec3 foundryInstanceTint;\n' : '';
      shader.vertexShader = `${storedLightUniforms}\n${transformUniform}\nvarying vec3 foundrySurfaceLight;\n
        varying vec2 foundrySteelUv;\nvarying vec2 foundryEventXZ;\n${tintVarying}${shader.vertexShader}`
        .replace('#include <project_vertex>', /* glsl */`${vertexPosition}
          vec3 face = normal;
          #ifdef USE_INSTANCING
            face = normalize(mat3(instanceMatrix) * face);
          #endif
          float faceUp = max(0.0, face.y);
          float height = 1.0 - smoothstep(-24.0, 140.0, foundryHallPosition.y);
          foundrySurfaceLight = (vec3(0.095) + 0.34 * foundryLightAt(foundryHallXZ))
            * mix(0.72, 1.0, faceUp) * height;
          foundrySteelUv = (abs(face.y) > 0.5 ? foundryHallXZ
            : vec2(abs(face.x) > 0.5 ? foundryHallXZ.y : foundryHallXZ.x, foundryHallPosition.y)) / 130.0;
          foundryEventXZ = foundryHallXZ;${instanceTint ? /* glsl */`
            #ifdef USE_INSTANCING_COLOR
              foundryInstanceTint = instanceColor;
            #else
              foundryInstanceTint = vec3(1.0);
            #endif` : ''}
        `);
      shader.uniforms.foundrySteel = { value: wornSteel };
      shader.fragmentShader = `uniform sampler2D foundryEvent; uniform vec4 foundryEventRect;
        varying vec3 foundrySurfaceLight; varying vec2 foundrySteelUv; varying vec2 foundryEventXZ;
        vec3 foundryEventAt(vec2 at) {
          vec2 uv = (at - foundryEventRect.xy) * foundryEventRect.zw;
          if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec3(0.0);
          return texture2D(foundryEvent, uv).rgb * ${FOUNDRY_EVENT_SHADER_SCALE.toFixed(1)};
        }\n
        ${tintVarying}${wornSteel ? 'uniform sampler2D foundrySteel;' : ''}\n${shader.fragmentShader}`
        .replace('#include <color_fragment>', `#include <color_fragment>${instanceTint ? /* glsl */`
            #if !defined(USE_COLOR) && !defined(USE_COLOR_ALPHA)
              diffuseColor.rgb *= foundryInstanceTint;
            #endif` : ''}
          diffuseColor.rgb *= foundrySurfaceLight + 0.6 * foundryEventAt(foundryEventXZ);
          ${wornSteel ? 'diffuseColor.rgb *= mix(vec3(0.66), vec3(1.22), texture2D(foundrySteel, fract(foundrySteelUv)).rgb);' : ''}
        `);
    }
  };
  material.customProgramCacheKey = () => floor ? 'foundry-stored-floor'
    : `foundry-stored-structure/${!!wornSteel}${instanceTint ? '/instance-tint' : ''}`;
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
      uniform mat4 foundryWorldToHall;
      varying vec3 foundryBodyLight;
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
      `);
    shader.fragmentShader = `varying vec3 foundryBodyLight;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= mix(vec3(0.58), vec3(1.0), foundryBodyLight);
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
