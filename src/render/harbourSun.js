// One solar depth image for both the static freight line and all trains.
// The sun and the yard's bearing are fixed relative to the station. Project
// only the three lit faces of each oriented cuboid when the sector opens.
import { DataTexture, LinearFilter, RedFormat } from 'three';

const W = 1536, H = 192;
const pitch = 1.125;
const step = 1 / pitch;
const sea = 80;
const sx = .587, sz = .047; // Helios key in the rotated rail frame, per metre of rise

export const yardSolarPars = /* glsl */`
uniform sampler2D sfYardSun;
float yardOcclusion(vec2 rail, float h) {
  vec2 uv = .5 + (rail - h * vec2(${sx}, ${sz})) / vec2(${(W*pitch).toFixed(1)}, ${(H*pitch).toFixed(1)});
  float cover = texture2D(sfYardSun,uv).r * 255. - ${sea}. - h;
  return smoothstep(1.45, 4.1, cover);
}
`;

function stamp(data, ox, oy, oz, u, v) {
  const x0 = Math.max(0, Math.ceil(ox-Math.abs(u.x)-Math.abs(v.x)));
  const z0 = Math.max(0, Math.ceil(oz-Math.abs(u.z)-Math.abs(v.z)));
  const x1 = Math.min(W-1, Math.floor(ox+Math.abs(u.x)+Math.abs(v.x)));
  const z1 = Math.min(H-1, Math.floor(oz+Math.abs(u.z)+Math.abs(v.z)));
  const det = u.x*v.z-u.z*v.x;
  if (Math.abs(det)<1e-6) return;
  const a = v.z/det, b = -v.x/det, c = -u.z/det, d = u.x/det;
  for (let z=z0; z<=z1; ++z) {
    let i = a*(x0-ox)+b*(z-oz), j = c*(x0-ox)+d*(z-oz);
    let at = z*W+x0;
    for (let x=x0; x<=x1; ++x, ++at, i+=a, j+=c) {
      if (Math.abs(i)>1 || Math.abs(j)>1) continue;
      const y = Math.round(oy + i*u.y + j*v.y);
      if (y>data[at]) data[at]=y;
    }
  }
}

export function railSun(pieces) {
  const data = new Uint8Array(W*H);
  const span = Array.from({length:3}, () => ({ x:0, y:0, z:0, side:1 }));
  for (const piece of pieces) {
    const m = piece.local.elements;
    for (let i=0; i<3; i++) {
      const j = i*4, axis = span[i];
      axis.y = m[j+1]*.5;
      axis.x = (m[j]*.5 - sx*axis.y)*step;
      axis.z = (m[j+2]*.5 - sz*axis.y)*step;
      axis.side = m[j]*sx + m[j+1] + m[j+2]*sz > 0 ? 1 : -1;
    }
    const ox = (W-1)*.5 + (m[12]-sx*m[13])*step;
    const oy = m[13]+sea;
    const oz = (H-1)*.5 + (m[14]-sz*m[13])*step;
    for (let i=0; i<3; i++) {
      const axis = span[i], s = axis.side;
      stamp(data,ox+s*axis.x,oy+s*axis.y,oz+s*axis.z,span[(i+1)%3],span[(i+2)%3]);
    }
  }
  const field = new DataTexture(data,W,H,RedFormat);
  field.name='Helios_Rail_Sun';
  field.magFilter = field.minFilter = LinearFilter;
  field.needsUpdate = true;
  return field;
}
