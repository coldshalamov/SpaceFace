import * as THREE from 'three';

// A sheared face steps across the aim point. The two thin forks and
// fractured grains fade into the host rock. The scan lights the same cut.
export function mineralSeamGeometry() {
  const geometry = new THREE.BufferGeometry();
  const coordinates = [], colours = [];
  for (const [x, z, intensity] of [
    [-2.31, 0.51, 0], [-1.32, -0.26, 0.44], [-1.22, -0.1, 0.21],
    [-0.31, 0.06, 1.52], [-0.19, 0.29, 0.76], [0.41, -0.39, 1.19], [0.48, -0.15, 0.52],
    [1.19, -0.12, 0.65], [1.12, -0.01, 0.21], [2.25, -0.65, 0],
    [-0.95, 0.93, 0], [0.57, -0.93, 0],
  ]) {
    coordinates.push(x, 0, z);
    colours.push(intensity, intensity, intensity);
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(coordinates, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.setIndex([
    0, 1, 2,  1, 2, 3,  2, 3, 4,  3, 4, 5,  4, 5, 6,
    5, 6, 7,  6, 7, 8,  7, 8, 9,  3, 4, 10,  5, 6, 11,
  ]);
  return geometry;
}

// Match the precision of instanceColor once. Scan and lock get the same
// steady lift, while the pulse lives entirely in the marker footprint.
export function mineralSeamTint(color, gain = 1) {
  return {
    r: Math.fround(color.r * gain),
    g: Math.fround(color.g * gain),
    b: Math.fround(color.b * gain),
  };
}

// Put the vein on the near skin of the rock along the ray through the
// simulation's flight-plane hit point. Parallel translation in Y would
// misdirect the drill in chase. Keep its projected footprint as it rises.
/** scale is the full size. turn keeps the solved x axis at that size, for pulseMineralSeam. */
export function writeMineralSeam(matrices, base, eye, point, dx, dz, radius, scale, pulse, turn, at) {
  let x = point.x, z = point.z, y = 0;
  const radial2 = dx * dx + dz * dz;
  if (eye && eye.y > 0) {
    const vx = eye.x - x, vz = eye.z - z;
    const length2 = vx * vx + eye.y * eye.y + vz * vz;
    const dot = vx * dx + vz * dz;
    const shell = radius * 1.04;
    const t = (Math.sqrt(dot * dot + length2 * Math.max(0, shell * shell - radial2)) - dot) / length2;
    if (t > 0 && t < 0.94) {
      x += vx * t;
      y = eye.y * t;
      z += vz * t;
      scale *= 1 - t;
    }
  }
  // Follow the rock through a spin, even when the body moves between
  // the authored and instanced lanes. No Euler or scratch objects.
  const k = radial2 > 1e-8 ? scale / Math.sqrt(radial2) : 0;
  const c = k ? dx * k : scale, s = dz * k;
  // InstancedMesh starts each slot at identity. This is the only writer,
  // so the Y axis and homogeneous row never need to be copied again.
  turn[at] = c;
  turn[at + 1] = s;
  pulseMineralSeam(matrices, base, c, s, pulse);
  matrices[base + 12] = x;
  matrices[base + 13] = y;
  matrices[base + 14] = z;
}

/** Resize a cut already in place. c and s are its solved turn at full size. */
export function pulseMineralSeam(matrices, base, c, s, pulse) {
  c *= pulse;
  s *= pulse;
  matrices[base] = c;
  matrices[base + 2] = s;
  matrices[base + 8] = -s;
  matrices[base + 10] = c;
}
