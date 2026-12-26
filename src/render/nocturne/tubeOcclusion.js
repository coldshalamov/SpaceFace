// A ceiling tube shines through the lane. Project the moving hull onto
// the deck and into the suspended dust using the same emitter position.
// Coordinates are relative to the centre of the baked volume.
import { Vector4 } from 'three';

export function tubeUniforms() {
  return {
    sfTube: { value: new Vector4(0,0,0,0) },
    sfHull: { value: new Vector4(0,0,0,0) },
    sfKeel: { value: new Vector4(1,0,0,1) },
  };
}

export function copyTube(target, source) {
  target.sfTube.value.copy(source.sfTube.value);
  target.sfHull.value.copy(source.sfHull.value);
  target.sfKeel.value.copy(source.sfKeel.value);
}

// Use the interpolated render transform whenever possible. The capsule
// widths are expressed as fractions of the actual contact radius.
export function seatTube(u, spec, center, pilot, root) {
  const hull = u.sfHull.value;
  hull.w = 0;
  if (!root?.parent || !root.visible || pilot?.alive === false || !(pilot?.radius > 0)) return;
  const x = root.position.x-center.x, y = root.position.y-center.y, z = root.position.z-center.z;
  if (Math.abs(x) > spec.half[0] || Math.abs(z) > spec.half[2]) return;
  hull.set(x,y,z,0);
  const radius = pilot.radius, bulb = u.sfTube.value;
  for (const [source,aim,width,length] of spec.lamps) {
    const sy = source[1]-spec.center[1];
    if (sy-y < 7) continue;
    const t = (sy-y)/(source[1]-aim[1]);
    if (t > 1.12) continue;
    const sx = source[0]-spec.center[0], sz = source[2]-spec.center[2];
    const dx = (x-sx-(aim[0]-source[0])*t)/(10.6+width*t+radius);
    const dz = (z-sz-(aim[2]-source[2])*t)/(4.2+length*t+radius);
    const weight = Math.min(1,1.76-dx*dx-dz*dz);
    if (weight <= 0) continue;
    const visibility = weight*weight*(3-2*weight);
    if (visibility <= hull.w) continue;
    hull.w = visibility;
    bulb.set(sx,sy,sz,1/(y-sy));
  }
  if (hull.w <= 0) return;
  const q = root.quaternion;
  const ax = 1-2*(q.y*q.y+q.z*q.z), az = 2*(q.x*q.z-q.y*q.w);
  const inv = 1/(radius*Math.max(.28,Math.hypot(ax,az)));
  const beam = pilot.data?.defId === 'ship_saucer' ? .99 : .68;
  u.sfKeel.value.set(ax*inv,az*inv,-az*inv/beam,ax*inv/beam);
}

export const TUBE_SHADOW = /* glsl */`
  uniform vec4 sfTube, sfHull, sfKeel;
  float tubeShadow(vec3 p) {
    float t = (p.y-sfTube.y)*sfTube.w;
    vec2 diff = p.xz-mix(sfTube.xz,sfHull.xz,t);
    vec2 q = vec2(dot(diff,sfKeel.xy),dot(diff,sfKeel.zw));
    float d2 = dot(q,q)/max(1.,t*t);
    // A long tube wraps the far side of the ship. Light leaks around
    // the edges of the obstruction as the penumbra spreads below it.
    float mask = 1.-smoothstep(.32,1.24+.42*max(0.,t-1.),d2);
    return sfHull.w*smoothstep(.94,1.12,t)*mask;
  }
`;
