// The metal of the Helios market and the wheel is mapped in the same asset
// coordinates before orientation and fitting. The two upper bytes of each
// texel store solar depth. The other two are 64 horizontal slices of the
// ambient field, with separate occlusion and amber light from windows.
import { DataTexture, LinearFilter, Vector3 } from 'three';
import { runtimeAssetUrl } from '../../core/runtimeAssetUrl.js';

export const HARBOUR_PATH = 'assets/ships/release/surfaces/breakwater/harbour.bin';
export const SIDE = 1024;
// A separate CPU-only height field covers the full wheel, including the SCN
// spurs beyond the extent of the light volume. One texel per authored metre.
export const ROOF_SIDE = 208;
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
  const payload = new Uint8Array(await new Response(stream).arrayBuffer());
  const end = 4 * SIDE * SIDE;
  // A cached, pre-height-field stamp still supplies its complete lighting.
  if (payload.length !== end && payload.length !== end + ROOF_SIDE * ROOF_SIDE) {
    throw new Error('Invalid Helios illumination field');
  }
  const data = payload.subarray(0, end);
  let depth = 0;
  for (let i=0; i<data.length; i+=4) {
    depth = (depth + (data[i] << 8) + data[i+1]) & 65535;
    data[i] = depth >> 8;
    data[i+1] = depth;
  }
  const texture = new DataTexture(data, SIDE, SIDE);
  texture.name = 'Helios_shadow';
  if (payload.length > end) texture.userData.harbourRoof = payload.slice(end);
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// The marker can be assembled on a staging boundary before the real swap.
// Publish with its actual parent, and never leave a sampler on the stand-in.
// Read the undelayed pose, not matrixWorld from the last submitted frame.
export function bindHarbourRoof(root, scale, field) {
  if (field?.length !== ROOF_SIDE * ROOF_SIDE || !(scale > 0)) return;
  let boundary;
  const c = Math.cos(root.rotation.y), s = Math.sin(root.rotation.y);
  const inv = 1/scale;
  function sample(x, z) {
    const p = boundary.position;
    const yaw = boundary.rotation.y;
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const dx = x - p.x, dz = z - p.z;
    const lx = (cos*dx - sin*dz)/boundary.scale.x - root.position.x;
    const lz = (sin*dx + cos*dz)/boundary.scale.z - root.position.z;
    const u = (c*lx - s*lz)*inv + ROOF_SIDE/2 - .5;
    const v = (s*lx + c*lz)*inv + ROOF_SIDE/2 - .5;
    if (u<0 || v<0 || u>=ROOF_SIDE-1 || v>=ROOF_SIDE-1) return -Infinity;
    const a = Math.floor(u), b = Math.floor(v), i = b*ROOF_SIDE + a;
    const f = u - a, g = v - b;
    const near = field[i] + f * (field[i+1] - field[i]);
    const far = field[i+ROOF_SIDE] + f * (field[i+ROOF_SIDE+1] - field[i+ROOF_SIDE]);
    const h = near + g*(far - near);
    return h <= 0 ? -Infinity : p.y + (root.position.y + (h*.25 - 8)*scale)*boundary.scale.y;
  }
  function attach() {
    boundary = root.parent;
    boundary.userData.cameraRoof = sample;
  }
  root.addEventListener('added', attach);
  root.addEventListener('removed', () => {
    if (boundary?.userData.cameraRoof === sample) delete boundary.userData.cameraRoof;
    boundary = null;
  });
  if (root.parent) attach();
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
