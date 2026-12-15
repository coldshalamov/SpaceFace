import { ShaderChunk } from 'three';

export const DIRECT_LIGHT_CALL = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';

// The hull and room both use the same pooled lights. Specialize the shared
// loop once, before each material supplies its directional and ambient model.
function gateLightSlots(local) {
  const call = DIRECT_LIGHT_CALL;
  // Fixed light slots stay linked through combat. Empty slots skip all local work.
  // For lit slots, Three's own attenuation and shadow/map code remain authoritative.
  const gateLocalLight = (source, light) => {
    const assign = `${light} = ${light}s[ i ];`;
    const start = source.indexOf(assign);
    const shade = source.indexOf(call, start + assign.length);
    if (start < 0 || shade < 0 || source.slice(start, shade).includes('#pragma unroll_loop_end')) {
      throw new Error(`[render] local light ${light} shader contract changed`);
    }
    const evalLight = source.slice(start + assign.length, shade);
    return source.slice(0, start) + `${assign}\n\t\tif ( ${light}.color != vec3(0.0) ) {${evalLight}`
      + `if ( directLight.visible ) { ${call} }\n\t\t}` + source.slice(shade + call.length);
  };
  return gateLocalLight(gateLocalLight(local, 'pointLight'), 'spotLight');
}

export const LOCAL_LIGHT_CHUNK = gateLightSlots(ShaderChunk.lights_fragment_begin);
