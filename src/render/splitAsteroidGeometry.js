import * as THREE from 'three';
import {
  COMMON_ROCK_MATERIAL_ROLES, COMMON_ROCK_UV_TRANSFORMS, COMMON_ROCK_VARIANTS,
  commonRockRelief, responseForSample,
} from './objectSpaceGeology.js';

// Sections along the strike. The two independent outlines leave a missing corner,
// a slab, a wedge, a stepped ledge and a sheared block. Widths in body radii.
const CUTS = [
  { left: [.24, .56, .68, .74, .71, .65, .54, .23], right: [.32, .43, .38, .58, .69, .62, .44, .36], slip: .14, bed: [.38, .48, .55] },
  { left: [.27, .34, .69, .77, .60, .63, .38, .21], right: [.18, .57, .72, .78, .53, .55, .58, .39], slip: -.21, bed: [1.17, .53, .29] },
  { left: [.14, .47, .56, .58, .69, .71, .72, .42], right: [.34, .48, .76, .73, .78, .59, .36, .28], slip: -.10, bed: [.66, .56, .43] },
  { left: [.36, .48, .53, .73, .65, .42, .45, .19], right: [.16, .48, .64, .62, .71, .68, .52, .24], slip: .22, bed: [1.48, 1.36, 1.09] },
  { left: [.22, .54, .74, .72, .55, .77, .53, .28], right: [.29, .57, .57, .79, .82, .71, .48, .14], slip: .10, bed: [.42, .62, .82] },
];
const STATIONS = [-.88, -.69, -.38, -.075, .06, .39, .66, .89];
const IRON = [.18, .78, .33, 1, .84, .58, .13, .29];
const { ferrite, fracture } = COMMON_ROCK_MATERIAL_ROLES;
const face = { color: [1.15, 1.14, 1.11], ao: 1, roughness: .68, metalness: .025, normalStrength: .92 };
const spar = { color: [1.59, 1.50, 1.31], ao: .99, roughness: .50, metalness: .06, normalStrength: .58 };
const bed = { color: face.color, ao: .92, roughness: .74, metalness: .06, normalStrength: 1.09 };
const surfaces = [
  // first, last, exposed mineral (null = weathered skin), texture V projection
  [0, 1, face, 1], [1, 3, bed, 1], [3, 4, fracture, 1], [4, 5, ferrite, 1], [5, 6, spar, 1],
  [6, 7, face, 1], [7, 8, face, -2], [8, 9, null, -2], [9, 11, null, -2], [11, 14, null, -1],
  [14, 16, null, 2], [16, 17, null, 2], [17, 18, face, 2],
];

// A complete split body in one indexed draw. The iron bed is recessed along
// one wall, with a thin broken spar lip on the other. Both run out through
// the rim. Only the uncut heel retains the original regolith and relief.
export function buildSplitAsteroidGeometry(variantIndex) {
  const variant = COMMON_ROCK_VARIANTS[variantIndex];
  const { left, right, slip, bed: pigment } = CUTS[variantIndex];
  const normal = new THREE.Vector3(...variant.jointA);
  normal.y += .56;
  normal.normalize();
  const along = new THREE.Vector3(...variant.mineralAxis).cross(normal).normalize();
  const across = normal.clone().cross(along);
  const transform = COMMON_ROCK_UV_TRANSFORMS[variantIndex];
  const cos = .52 * Math.cos(transform.rotation), sin = .52 * Math.sin(transform.rotation);
  const positions = [], colors = [], pbr = [], uvs = [], indices = [];
  const sections = STATIONS.map((s, i) => {
    const a = left[i], b = right[i];
    const shift = (i < 4 ? -.5 : .5) * slip;
    const lens = IRON[(i + variantIndex * 3) % IRON.length];
    const width = Math.min(.145, (a + b) * .16) * lens;
    const fault = THREE.MathUtils.clamp((b - a) * .31 + shift + .05 * (lens - .5),
      -.71 * a + width, .67 * b - width);
    const h = .068 + (.10 + .21 * (a + b)) * variant.axisScale[1];
    const bite = i === 0 || i === STATIONS.length - 1 ? 0 : 1;
    const lip = h + bite * (shift * .29 - .035 * lens);
    const x = s * (.79 + .19 * variant.axisScale[0]);
    const heel = .36 + .22 * (a + b);
    // Clockwise looking along the bed. Keep the exposed terraces mostly
    // planar while allowing the older shell to break back under the lip.
    const wall = fault - width, bank = -a * .78;
    const profile = [
      [bank, h], [bank + (wall - bank) * (.69 - .49 * lens), h + .04 * bite],
      [bank + (wall - bank) * (.80 - .23 * lens), h - .025 * bite],
      [wall, h - .02 * bite], [fault - width * .54, lip - .063 * bite],
      [fault + width * .52, lip - .014 * bite], [fault + width * .82, lip + .018 * bite],
      [b * .74, lip + .014], [b, lip - .13], [b * 1.12, .01],
      [b * 1.04, -heel * .48], [b * .68, -heel * .87], [b * .27, -heel],
      [-a * .36, -heel * .94], [-a * .75, -heel * .72], [-a * 1.12, -heel * .38],
      [-a * 1.16, -.04], [-a, h - .12],
    ];
    const at = (v, w) => along.clone().multiplyScalar(x + v * (.14 - .2 * s) + w * .06)
      .addScaledVector(across, v).addScaledVector(normal, w);
    // The two flanks and floor are separate weathered planes. Sample each
    // once per section, even where several sharp edges divide the same plane.
    function sampleHeel(index) {
      const d = at(...profile[index]).normalize();
      const relief = commonRockRelief(d.x, d.y, d.z, variantIndex);
      return { relief, skin: responseForSample(relief.sample) };
    }
    const high = sampleHeel(9), floor = sampleHeel(12), low = sampleHeel(16);
    return profile.map(([v, w], j) => {
      const p = at(v, w);
      if (j < 8) {
        // The coloured bedding pinches out where the iron lens narrows.
        const depth = j === 1 ? .21 : j === 2 ? 1 : .83;
        return { p, v, w, exposure: depth * (.56 + .46 * lens) };
      }
      const { relief, skin } = j <= 10 ? high : j <= 14 ? floor : low;
      const scale = 1 + .34 * (relief.radius - p.length()) + .8 * relief.displacement;
      // Preserve the strike coordinate so adjacent slices cannot trade places.
      p.addScaledVector(across, v * (scale - 1)).addScaledVector(normal, w * (scale - 1));
      // A thin remnant of the same bed under the overhang.
      return { p, v: v * scale, w: w * scale, skin, exposure: j === 9 ? .65 * lens : 0 };
    });
  });
  function vertex(point, material, U, V) {
    const { p, skin } = point;
    const role = material || skin;
    positions.push(p.x, p.y, p.z);
    const color = role.color || role.baseColor;
    const exposure = material === bed || !material ? point.exposure : 0;
    for (let k = 0; k < 3; k++) colors.push(color[k] + (pigment[k] - color[k]) * exposure);
    pbr.push(role.ao, role.roughness, role.metalness, role.normalStrength);
    uvs.push(.5 + transform.offset[0] + (U * cos - V * sin) * transform.scale[0],
      .5 + transform.offset[1] + (V * cos + U * sin) * transform.scale[1]);
  }
  for (const [start, end, material, axis] of surfaces) {
    const stride = end - start + 1;
    for (let i = 0; i < sections.length; i++) {
      const section = sections[i];
      for (let j = start; j <= end; j++) {
        const pt = section[j % section.length];
        const a = positions.length / 3;
        vertex(pt, material, STATIONS[i], Math.sign(axis) * (Math.abs(axis) === 1 ? pt.v : pt.w));
        if (i && j > start) indices.push(a - stride - 1, a - 1, a, a - stride - 1, a, a - stride);
      }
    }
  }
  for (const side of [-1, 1]) {
    const section = sections[side < 0 ? 0 : sections.length - 1];
    const hub = positions.length / 3;
    const p = along.clone().multiplyScalar(side * .99).addScaledVector(normal, -.11);
    vertex({ p }, face, 0, -.11);
    for (let j = 0; j < section.length; j++) {
      const pt = section[j];
      vertex(pt, j < 8 ? face : null, side * pt.v, pt.w);
      const a = hub + j + 1, b = hub + (j + 1) % section.length + 1;
      if (side < 0) indices.push(hub, a, b);
      else indices.push(hub, b, a);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('sfGeologyPbr', new THREE.Float32BufferAttribute(pbr, 4));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  geo.userData.spacefaceGeology = {
    variantIndex, variantName: variant.name, uvTransform: transform, pbrAttribute: 'sfGeologyPbr',
    surfaceRevision: 'split-ferrite-v1', deterministic: true,
  };
  return geo;
}
