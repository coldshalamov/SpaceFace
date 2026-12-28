import { ShaderChunk } from 'three';
import { LOOK_HEADLIGHT } from '../data/lookMoods.js';

// Keep Three's struct types, helpers, probes and shadow path. Move only the
// four numeric declarations, after the struct definitions. The regular
// light-count substitution specializes both the arrays and their readers.
const lightInclude = '#include <lights_pars_begin>';
const lightPars = ShaderChunk.lights_pars_begin
  .replace('uniform vec3 ambientLightColor;', '')
  .replace('uniform DirectionalLight directionalLights[ NUM_DIR_LIGHTS ];', '')
  .replace('uniform PointLight pointLights[ NUM_POINT_LIGHTS ];', '')
  .replace('uniform SpotLight spotLights[ NUM_SPOT_LIGHTS ];', '') + `
layout(std140) uniform SfFlightLights {
  vec3 ambientLightColor;
  #if NUM_DIR_LIGHTS > 0
    DirectionalLight directionalLights[ NUM_DIR_LIGHTS ];
  #endif
  #if NUM_POINT_LIGHTS > 0
    PointLight pointLights[ NUM_POINT_LIGHTS ];
  #endif
  #if NUM_SPOT_LIGHTS > 0
    SpotLight spotLights[ NUM_SPOT_LIGHTS ];
  #endif
};`;

export function usesFlightLights(p) {
  return (p.shaderID === 'physical' || p.shaderID === 'lambert' || p.shaderID === 'phong')
    && p.fragmentShader.includes(lightInclude);
}

export function withFlightLights(fragment) {
  return fragment.replace(lightInclude, lightPars);
}

// std140 aligns each vec3 and struct array element to a vec4. The first
// scalar after color shares its fourth lane, then decay starts a new row.
export function lightFloats(p) {
  return 4 + 8 * p.numDirLights + 12 * p.numPointLights + 16 * p.numSpotLights;
}

export function writeLightBlock(block, lights) {
  const { data } = block;
  data.set(lights.ambient);
  let offset = 4;
  for (let i = 0; i < lights.directional.length; ++i, offset += 8) {
    const light = lights.directional[i];
    light.direction.toArray(data, offset);
    light.color.toArray(data, offset + 4);
  }
  for (let i = 0; i < lights.point.length; ++i, offset += 12) {
    const light = lights.point[i];
    light.position.toArray(data, offset);
    light.color.toArray(data, offset + 4);
    data[offset + 7] = light.distance;
    data[offset + 8] = light.decay;
  }
  for (let i = 0; i < lights.spot.length; ++i, offset += 16) {
    const light = lights.spot[i];
    light.position.toArray(data, offset);
    light.direction.toArray(data, offset + 4);
    light.color.toArray(data, offset + 8);
    data[offset + 11] = light.distance;
    data[offset + 12] = light.decay;
    data[offset + 13] = light.coneCos;
    data[offset + 14] = light.penumbraCos;
  }
}

export const DIRECT_LIGHT_CALL = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';

const source = ShaderChunk.lights_fragment_begin;

// Staggered reflectors behind a dipped rectangular shutter. The broad
// low beam reads the deck. The two high beams have a tighter vertical
// spread, a little separation and the seam of the reflector. Use the
// same angular response for material light and in-scattered dust.
export const REFLECTOR_PROFILE = /* glsl */`
  vec2 sfWing = vec2(abs(sfOptic.x) - 0.143, sfOptic.y + 0.012);
  sfWing.y += sfWing.x * 0.095;
  vec2 sfTight = sfWing * vec2(7.12, 6.23);
  float sfLensR2 = dot(sfTight, sfTight);
  float sfProjector = 1.0 / (1.0 + sfLensR2 * (1.66 + 0.51 * sfLensR2));
  vec2 sfFlood = (sfOptic + vec2(0.0, 0.113)) * vec2(2.53, 3.68);
  float sfLobe = 1.0 - smoothstep(0.08, 1.13, dot(sfFlood,sfFlood));
  float sfShutter = 1.0 - smoothstep(0.049, 0.104, sfWing.y + 0.21 * max(0.0, sfWing.x));
  float sfSeam = smoothstep(0.008, 0.034, abs(sfWing.y + 0.069 - sfWing.x*0.11));
  float sfLens = sfProjector * (0.22 + 1.42 * sfShutter) * (0.77 + 0.23 * sfSeam)
    + sfLobe * (0.24 + 0.14 * sfShutter);
`;

// sfLensAxis points back to the lamp. A raw cross with world up scales
// both axes by cos(pitch), turning the two beams into a flood in a dive.
// Pick the same alternate meridian at the pole in both coordinate spaces.
function lensBasis(up, pole) {
  return /* glsl */`
  vec3 sfLensAcross = cross(${up}, sfLensAxis);
  sfLensAcross = normalize(dot(sfLensAcross, sfLensAcross) < 0.000001
    ? cross(${pole}, sfLensAxis) : sfLensAcross);
  vec2 sfOptic = vec2(dot(sfLensRay, sfLensAcross),
    -dot(sfLensRay, cross(sfLensAxis, sfLensAcross))) / max(0.001, sfLensDepth);
  ${REFLECTOR_PROFILE}
`;
}

export const BOW_WORLD_PROFILE = lensBasis('vec3(0.,1.,0.)', 'vec3(1.,0.,0.)');
export const BOW_VIEW_PROFILE = lensBasis('viewMatrix[1].xyz', 'viewMatrix[0].xyz');
export const BOW_LENS_FALLOFF = /* glsl */`
  float sfLensDepth = dot(sfLensRay, sfLensAxis);
  ${BOW_VIEW_PROFILE}
`;

export const BOW_REFLECTORS = /* glsl */`
  vec3 sfLensRay = spotLights[0].position - geometryPosition;
  vec3 sfLensAxis = spotLights[0].direction;
${BOW_LENS_FALLOFF}`;

function lightSlot(light) {
  const assign = `${light} = ${light}s[ i ];`;
  const start = source.indexOf(assign);
  const shade = source.indexOf(DIRECT_LIGHT_CALL, start + assign.length);
  if (start < 0 || shade < 0 || source.slice(start, shade).includes('#pragma unroll_loop_end')) {
    throw new Error(`[render] local light ${light} shader contract changed`);
  }
  const stock = source.slice(start, shade + DIRECT_LIGHT_CALL.length);
  const reflectors = light === 'spotLight' ? /* glsl */`
    #if ( UNROLLED_LOOP_INDEX == 0 ) && ( NUM_SPOT_LIGHT_SHADOWS > 0 )
      if (spotLight.distance == ${LOOK_HEADLIGHT.range.toFixed(1)}) {
        ${BOW_REFLECTORS}
        directLight.color *= 0.065 + 0.98 * sfLens;
      }
    #endif
  ` : '';
  const evaluate = source.slice(start + assign.length, shade)
    + `if ( directLight.visible ) { ${reflectors}${DIRECT_LIGHT_CALL} }`;
  const authored = `${assign}\n\t\tif ( ${light}.color != vec3(0.0) ) {${evaluate}\n\t\t}`;
  // Three sorts shadows first, then mapped spots. Keep those texture lookups
  // outside any new per-fragment branch so their derivatives stay defined.
  const plainSlot = light === 'pointLight'
    ? 'UNROLLED_LOOP_INDEX >= NUM_POINT_LIGHT_SHADOWS'
    : 'UNROLLED_LOOP_INDEX >= NUM_SPOT_LIGHT_SHADOWS + NUM_SPOT_LIGHT_MAPS - NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS';
  // A positive cutoff gives exactly zero past its radius. Reject before
  // normalize, length, cone and pow. Zero means infinite range in Three.
  const ranged = `${assign}
    if ( ${light}.color != vec3(0.0) ) {
      #if ( ${plainSlot} )
        vec3 sfToLight = ${light}.position - geometryPosition;
        if ( ${light}.distance <= 0.0 || dot( sfToLight, sfToLight ) <= ${light}.distance * ${light}.distance ) {
      #endif
      ${evaluate}
      #if ( ${plainSlot} )
        }
      #endif
    }`;
  // Match both source and the baker's compact form. The reflector hook
  // leaves a space before its newline, which the baker strips too.
  // A material-specific hook must still match the entire slot to qualify.
  const compact = text => text.replace(/^[ \t]+|[ \t]+$/gm, '').replace(/\n{2,}/g, '\n').trim();
  const forms = [stock, authored, compact(stock), compact(authored)];
  return { assign, stock, authored, ranged, forms };
}

const slots = [lightSlot('pointLight'), lightSlot('spotLight')];
// Material hooks are source-keyed by the program table. Preserve their exact
// text, then specialize the matched recipe equally for prewarming and drawing.
export const LOCAL_LIGHT_CHUNK = slots.reduce((s, slot) => s.replace(slot.stock, slot.authored), source);
const rangedChunk = slots.reduce((s, slot) => s.replace(slot.stock, slot.ranged), source);

export function specializeFlightLights(fragment) {
  const include = '#include <lights_fragment_begin>';
  if (fragment.includes(include)) return fragment.replace(include, rangedChunk);
  for (const slot of slots) {
    const start = fragment.indexOf(slot.assign);
    if (start < 0) continue;
    for (const form of slot.forms) {
      if (!fragment.startsWith(form, start)) continue;
      fragment = fragment.slice(0, start) + slot.ranged + fragment.slice(start + form.length);
      break;
    }
  }
  return fragment;
}
