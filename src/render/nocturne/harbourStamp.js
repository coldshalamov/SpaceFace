// The metal of the Helios market and the wheel is mapped in the same asset
// coordinates before orientation and fitting. The two upper bytes of each
// texel store solar depth. The other two are 64 horizontal slices of the
// ambient field, with separate occlusion and amber light from windows.
import { DataTexture, LinearFilter, Vector3 } from 'three';
import { runtimeAssetUrl } from '../../core/runtimeAssetUrl.js';

export const HARBOUR_PATH = 'assets/ships/release/surfaces/breakwater/harbour.bin';
export const SIDE = 1024;
export const DEPTH_SPAN = 180;
export const CELL = 1.0625;
export const ORIGIN = [0, 24, 0];
// The Helios key, in the harbour's authored frame. The port never rotates
// with the camera. Its depth and shadow therefore move together.
export const APPROACH_YAW = -62.5 * Math.PI / 180;
export const SUN = new Vector3(-.496092, .861780, .105961)
  .applyAxisAngle(new Vector3(0, 1, 0), -APPROACH_YAW).normalize();
export const RIGHT = new Vector3(1, 0, 0).cross(SUN).normalize();
export const UP = new Vector3().crossVectors(SUN, RIGHT);

export async function readHarbourStamp(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const data = new Uint8Array(await new Response(stream).arrayBuffer());
  if (data.length !== 4 * SIDE * SIDE) throw new Error('Invalid Helios illumination field');
  let depth = 0;
  for (let i=0; i<data.length; i+=4) {
    depth = (depth + (data[i] << 8) + data[i+1]) & 65535;
    data[i] = depth >> 8;
    data[i+1] = depth;
  }
  const texture = new DataTexture(data, SIDE, SIDE);
  texture.name = 'Helios_shadow';
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export async function loadHarbourStamp() {
  if (typeof document === 'undefined' || typeof DecompressionStream !== 'function') return null;
  try {
    const res = await fetch(runtimeAssetUrl(HARBOUR_PATH, import.meta.url));
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await readHarbourStamp(await res.arrayBuffer());
  } catch (error) {
    console.warn('[Helios] Baked shadows unavailable', error);
    return null;
  }
}

const xyz = v => 'vec3(' + v.toArray().map(x => x.toFixed(8)).join(', ') + ')';

// A negative strength denotes a depth stencil in the existing material
// binding. This uniform branch only runs on the port's structural paint.
// The other finish families retain their normal paint, wear and frost.
export const HARBOUR_LIGHT = /* glsl */`
        if (sfStencilStrength < 0.0) {
          vec3 p = vSfHullPosition - sfStencilCenter;
          vec3 crossN = cross(dFdx(p), dFdy(p));
          vec3 n = crossN * inversesqrt(max(dot(crossN,crossN), 1.0e-14));
          vec3 sun = ${xyz(SUN)};
          vec3 q = p + n * .24;
          vec2 uv = vec2(dot(q, ${xyz(RIGHT)}), dot(q, ${xyz(UP)})) / ${DEPTH_SPAN.toFixed(1)} + .5;
          // Compare before interpolating. A gap between two gantries must
          // stay open at grazing angles. RG8 holds one unsigned depth.
          vec2 tap = clamp(uv * ${SIDE}.0 - .5, vec2(0.0), vec2(${SIDE - 2}.0));
          ivec2 cell = ivec2(tap);
          vec2 frac = fract(tap);
          vec2 unpackZ = vec2(256.,1.) * (${DEPTH_SPAN.toFixed(1)} / 257.);
          vec4 d = vec4(
            dot(texelFetch(sfStencilMap,cell,0).rg, unpackZ),
            dot(texelFetch(sfStencilMap,cell+ivec2(1,0),0).rg, unpackZ),
            dot(texelFetch(sfStencilMap,cell+ivec2(0,1),0).rg, unpackZ),
            dot(texelFetch(sfStencilMap,cell+ivec2(1,1),0).rg, unpackZ));
          float height = dot(q,sun) + ${(DEPTH_SPAN/2).toFixed(1)};
          vec4 blocked = smoothstep(vec4(.09),vec4(.44),d - height);
          vec2 line = mix(blocked.xz,blocked.yw,frac.x);
          float shade = mix(line.x,line.y,frac.y);
          // B and A encode the openness of the surrounding space and
          // amber light spilling from occupied windows. Address just two
          // neighbouring slices and stay inside their half-texel borders.
          vec3 at = (p + 1.18*n) / ${CELL.toFixed(5)} + vec3(63.5,31.5,63.5);
          at = clamp(at,vec3(0.),vec3(127.,62.999,127.));
          vec2 y = floor(at.y) + vec2(0.,1.);
          vec2 box = mod(y,8.)*128. + at.x + .5;
          vec2 row = floor(y*.125)*128. + at.z + .5;
          vec2 feel = mix(textureLod(sfStencilMap,vec2(box.x,row.x)/1024.,0.).ba,
                          textureLod(sfStencilMap,vec2(box.y,row.y)/1024.,0.).ba,fract(at.y));
          float cavity = 1. - .67*smoothstep(.32,.88,feel.x);
          vec3 sky = mix(vec3(1.),vec3(.19,.265,.36),shade);
          vec3 local = sfLocalIllumination + sfLocalPhysicalSpecular;
          sfSurfaceLight = max(sfSurfaceLight - local, vec3(0.)) * (cavity * sky) + local;
          sfSurfaceLight += vec3(1.,.478,.193) * (diffuseColor.rgb*2.58 + .017) * feel.y;
        }
`;
