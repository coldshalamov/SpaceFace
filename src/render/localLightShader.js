import { ShaderChunk } from 'three';

export const DIRECT_LIGHT_CALL = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';

const source = ShaderChunk.lights_fragment_begin;

function lightSlot(light) {
  const assign = `${light} = ${light}s[ i ];`;
  const start = source.indexOf(assign);
  const shade = source.indexOf(DIRECT_LIGHT_CALL, start + assign.length);
  if (start < 0 || shade < 0 || source.slice(start, shade).includes('#pragma unroll_loop_end')) {
    throw new Error(`[render] local light ${light} shader contract changed`);
  }
  const stock = source.slice(start, shade + DIRECT_LIGHT_CALL.length);
  const evaluate = source.slice(start + assign.length, shade)
    + `if ( directLight.visible ) { ${DIRECT_LIGHT_CALL} }`;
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
  // The program baker strips indentation. Match only complete, known slot
  // bodies so a material-specific light hook keeps its own evaluation.
  const forms = [stock, authored, stock.replace(/^\s+/gm, ''), authored.replace(/^\s+/gm, '')];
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
