import * as THREE from 'three';
import { ROCK_SURFACE_TEXTURE_REPEAT } from './rockSurfaceLibrary.js';

// Six pieces of a rotating mill. The chipped crowns keep their original
// bedding. Only the nip, abraded by the neighbouring stone, has worn true.
// Local +X faces away from the hub. Slots five and zero flank the open cut.
const order = [0, 1, 2, 1, 2, 3];
export function millstoneFor(data) {
  return data?.millId === 'ceres_the_mill' && Number.isInteger(data.millHalf)
    ? order[data.millHalf] ?? -1 : -1;
}

// Linear scan multipliers followed by the rock shader's packed vertex
// channels (occlusion, roughness, metalness, normal strength).
const graphite = [.43,.51,.62, .84,.85,.04,1.17];
const silt = [.86,.67,.51, .94,.96,.02,.85];
const basalt = [.67,.72,.79, .96,.87,.02,1.12];
const chalk = [1.47,1.38,1.18, 1,.84,.01,.74];
const cut = [.22,.19,.17, .52,.97,.03,1.36];
const iron = [1.36,1.17,.99, .99,.41,.55,.38];
const polish = [1.74,1.76,1.81, 1,.32,.44,.26];
const ochre = [1.48,.62,.23, .92,.66,.26,.71];
const witness = [2.35,2.21,1.68, 1,.72,.03,.52];
const crowns = [
  // Height, fall along X/Z, buried ledge, exposed matrix.
  [.84, .29, -.09, graphite, chalk],
  [.48, -.08, .13, silt, graphite],
  [.93, -.24, -.18, basalt, silt],
  [.62, .03, .25, chalk, basalt],
];

// Radius, height, exposed surface running UP to this course. The ground
// lips are the two one-radius courses. Keep the ash below the bright edge.
const courses = [
  [.26,-.63], [.58,-.53,graphite], [.82,-.37,basalt], [.92,-.21,0],
  [.91,-.134,cut], [.975,-.104,ochre], [1,-.068,iron], [1,-.045,polish],
  [.974,-.025,cut], [.976,.036,graphite], [1,.055,iron], [1,.091,polish],
  [.952,.116,ochre], [.91,.173,cut], [.88,.33,0], [.73,.41,1],
  [.68,.49,0], [.42,.588,1], [.17,.64,1],
];
const N = 18;

export function buildMillstone(shape) {
  const [height, fallX, fallZ, lower, upper] = crowns[shape];
  const side = shape === 0 ? -1 : shape === 3 ? 1 : 0;
  const positions = [], uv = [], colors = [], pbr = [], indices = [];
  // Displace the cap as a single split slab, preserving a continuous rim at
  // the equator. One deep shear runs across the top and out through the flank.
  function point(i, ring) {
    const [r, y] = courses[ring];
    const t = i * Math.PI * 2 / N;
    const x = Math.cos(t), z = Math.sin(t), phase = shape * 1.67;
    const distance = Math.abs((x * Math.cos(phase) + z * Math.sin(phase)) * r + .14);
    const breakage = Math.max(0, 1 - distance * 4.8);
    const crag = .083 * Math.sin(3*t + phase) + .064 * Math.sin(7*t + phase * 3);
    const natural = Math.min(1, Math.max(0, (Math.abs(y) - .115) * 5));
    const radius = Math.min(1, r * (1 + natural * (crag - .22 * breakage)));
    const slope = y > 0 ? height - .64 + r * (fallX*x + fallZ*z) : .07 * z;
    const h = y + natural * Math.abs(y) / .64 * (slope + crag - .19 * breakage * Math.sign(y));
    return { x: radius*x, z: radius*z, h, shade: 1 + natural * (crag - .72*breakage) };
  }
  function corner(p, u, v, coat) {
    positions.push(p.x, p.h, p.z);
    uv.push(u, v);
    colors.push(coat[0]*p.shade, coat[1]*p.shade, coat[2]*p.shade);
    pbr.push(coat[3], coat[4], coat[5], coat[6]);
  }
  const rings = courses.map((_, j) => Array.from({length:N}, (_, i) => point(i, j)));
  // Duplicate only the lips between courses. Unroll each belt once with
  // five full repeats so the two ends meet on the same scan texel.
  let v = 0;
  for (let j = 1; j < rings.length; j++) {
    const offset = positions.length / 3;
    const [r, y, stock] = courses[j];
    const [lastR, lastY] = courses[j-1];
    const nextV = v + .64 * Math.hypot(r - lastR, y - lastY);
    for (let i = 0; i <= N; i++) {
      const a = rings[j-1][i%N], b = rings[j][i%N];
      const u = 5 * i / (N * ROCK_SURFACE_TEXTURE_REPEAT);
      // The safe cheeks were lime-washed across the upper shelf. Leave a
      // broken ochre witness under the pale fleck, absent on grinding faces.
      const entry = side * b.z > .33 && b.x < 0 && j >= 14 && j <= 16;
      const coat = entry ? j === 14 ? ochre : witness : stock === 0 ? lower : stock === 1 ? upper : stock;
      corner(a, u, v, coat);
      corner(b, u, nextV, coat);
      if (i < N) {
        const k = offset + i * 2;
        indices.push(k,k+1,k+2, k+2,k+1,k+3);
      }
    }
    v = nextV;
  }
  for (const top of [false, true]) {
    const ring = top ? rings.at(-1) : rings[0];
    const first = positions.length / 3;
    const coat = top ? upper : graphite;
    corner({x:0, h:top ? height - .09 : -.61, z:0, shade:.58}, .5,.5,coat);
    for (let i = 0; i < N; i++) {
      const p = ring[i];
      corner(p, .5 + p.x*.65, .5 + p.z*.65, coat);
      const a = first + 1 + i, b = first + 1 + (i+1)%N;
      indices.push(first, top ? b : a, top ? a : b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.name = 'Ceres_Millstone_' + shape;
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv,2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors,3));
  geometry.setAttribute('sfGeologyPbr', new THREE.Float32BufferAttribute(pbr,4));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}
