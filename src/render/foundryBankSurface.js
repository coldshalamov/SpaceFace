import * as THREE from 'three';

// The round's bank plate: a slab of riveted hall plate that shots and wrecks come back off.
// Unit half-extents: the factory scales this one shared mesh to the physics datum, so nothing here
// leaves the ±1 box, which is exactly the authored collision slab (96 × 4.16 × 33.8 WU).
//
// The hoist sockets, hot-shoe marks and stencil are part of the one vertex-coloured casting.
// The hall's blue key catches the chamfer all the way around the live bank face.
export function createFoundryBankSurface() {
  const positions = [], normals = [], colors = [];
  const tint = (hex) => new THREE.Color(hex);
  const C = {
    rim: tint(0x31363b), rimLit: tint(0x69747d), seam: tint(0x101318), stripe: tint(0xa26621), worn: tint(0x6b482b),
    cast: tint(0x444a4f), patch: tint(0x534237), soot: tint(0x171a1c), oxide: tint(0x281d18),
    pin: tint(0x878480), foot: tint(0x5e5548), stencil: tint(0xb69c76), rivet: tint(0x77797c),
    side: tint(0x343a41), end: tint(0x3d444c), skirt: tint(0x1e2328), bottom: tint(0x14181d),
  };
  function quad(points, normal, color) {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      positions.push(...points[i]);
      normals.push(...normal);
      colors.push(color.r, color.g, color.b);
    }
  }
  function sloped(points, color) {
    const a = new THREE.Vector3(...points[0]);
    const n = new THREE.Vector3(...points[1]).sub(a).cross(new THREE.Vector3(...points[2]).sub(a)).normalize();
    quad(points, n.toArray(), color);
  }
  /** A flat piece of the deck: x0..x1 at the near edge, slid `skew` along x at the far edge. */
  const flat = (x0, x1, z0, z1, y, color, skew = 0) =>
    quad([[x0, y, z0], [x0 + skew, y, z1], [x1 + skew, y, z1], [x1, y, z0]], [0, 1, 0], color);

  // The inset chamfer cuts into the top, leaving the vertical collision perimeter intact through the
  // flight plane. Unit Y 0.7 is 0.624 WU below the top.
  const shoulder = 0.7, X = 0.98, Z = 0.94, RIM_X = 0.93, RIM_Z = 0.66, DECK = 0.55;
  // One WU is 1/48 across and 1/17 deep, so a square is drawn 48:17.
  const WU_X = 1 / 48, WU_Z = 1 / 17;

  // The rim, and the slope down from it to the sunk deck.
  for (const s of [-1, 1]) {
    flat(-X, X, s < 0 ? -Z : RIM_Z, s < 0 ? -RIM_Z : Z, 0.94, C.rim);
    flat(s < 0 ? -X : RIM_X, s < 0 ? -RIM_X : X, -RIM_Z, RIM_Z, 0.94, C.rimLit);
    // Load-bearing points line up with the ochre shoes on the foundation.
    const z0 = s * 0.8 - 0.12, z1 = z0 + 0.24;
    for (const x of [-0.62, 0.62]) {
      flat(x - 0.14, x + 0.10, z0, z1, 0.97, C.stripe, 0.04);
      flat(x - 0.09, x - 0.063, z0, z1, 1, C.worn, 0.04);
      flat(x + 0.05, x + 0.065, z0, z1, 1, C.rim, 0.04);
    }
    flat(-0.305, 0.305, z0 + 0.05, z1 - 0.05, 0.97, C.seam);
    flat(-0.285, 0.285, z0 + 0.08, z0 + 0.12, 1, C.foot);
  }
  const inX = RIM_X - 0.015, inZ = RIM_Z - 0.05;
  sloped([[-RIM_X, 0.94, -RIM_Z], [-inX, DECK, -inZ], [inX, DECK, -inZ], [RIM_X, 0.94, -RIM_Z]], C.seam);
  sloped([[RIM_X, 0.94, RIM_Z], [inX, DECK, inZ], [-inX, DECK, inZ], [-RIM_X, 0.94, RIM_Z]], C.rimLit);
  sloped([[-RIM_X, 0.94, RIM_Z], [-inX, DECK, inZ], [-inX, DECK, -inZ], [-RIM_X, 0.94, -RIM_Z]], C.seam);
  sloped([[RIM_X, 0.94, -RIM_Z], [inX, DECK, -inZ], [inX, DECK, inZ], [RIM_X, 0.94, RIM_Z]], C.seam);

  // Lift bars bridge chamfered wells in two mismatched castings. The slope
  // into each well and the ridged bar catch light from opposite directions.
  flat(-inX, inX, -inZ, inZ, DECK, C.seam);
  for (const x of [-0.61, 0.61]) {
    const metal = x < 0 ? C.cast : C.patch;
    const left = x - 0.18, right = x + 0.18;
    const y = 0.83, bottom = 0.59;
    flat(x - 0.285, left, -0.58, 0.58, y, metal);
    flat(right, x + 0.285, -0.58, 0.58, y, metal);
    flat(left, right, -0.58, -0.27, y, metal);
    flat(left, right, 0.27, 0.58, y, metal);
    flat(left, right, -0.20, 0.20, bottom, x < 0 ? C.soot : C.oxide);
    sloped([[left, y, -0.27], [left, bottom, -0.2], [right, bottom, -0.2], [right, y, -0.27]], C.seam);
    sloped([[left, bottom, 0.2], [left, y, 0.27], [right, y, 0.27], [right, bottom, 0.2]], C.rimLit);
    sloped([[left, bottom, -0.2], [left, y, -0.27], [left, y, 0.27], [left, bottom, 0.2]], C.seam);
    sloped([[right, bottom, 0.2], [right, y, 0.27], [right, y, -0.27], [right, bottom, -0.2]], C.seam);
    flat(left, right, -0.05, 0.05, 0.97, C.pin);
    sloped([[left, y, -0.09], [left, 0.97, -0.05], [right, 0.97, -0.05], [right, y, -0.09]], C.rimLit);
    sloped([[left, 0.97, 0.05], [left, y, 0.09], [right, y, 0.09], [right, 0.97, 0.05]], C.foot);
    for (const end of [-1, 1]) {
      const stop = x + end * 0.195;
      flat(stop - 0.03, stop + 0.03, -0.15, 0.15, 1, C.foot);
      for (const z of [-0.43, 0.43]) {
        const bolt = x + end * 0.23;
        flat(bolt - 0.026, bolt + 0.026, z - 0.072, z + 0.072, 0.87, C.seam);
        flat(bolt - 0.016, bolt + 0.016, z - 0.04, z + 0.04, 0.93, C.rivet);
      }
    }
  }

  // The crew's entire ricochet safety manual. +X reads left, +Z reads up.
  flat(-0.3, 0.3, -0.58, 0.58, 0.8, C.rim);
  flat(-0.27, 0.27, -0.36, 0.36, 0.85, C.skirt);
  const stroke = (u, v, w, h, lean = 0) =>
    flat((11.5 - u - w) * WU_X, (11.5 - u) * WU_X, (4 - v - h) * WU_Z, (4 - v) * WU_Z, 0.9, C.stencil, -lean * WU_X);
  // DUCK
  stroke(0, 0, 1.3, 8); stroke(1.3, 0, 2.9, 1.3); stroke(1.3, 6.7, 2.9, 1.3); stroke(3.7, 1.3, 1.3, 5.4);
  stroke(6, 0, 1.3, 6.7); stroke(9.7, 0, 1.3, 6.7); stroke(6.4, 6.7, 4.2, 1.3);
  stroke(12, 0, 1.3, 8); stroke(13.3, 0, 3.6, 1.3); stroke(13.3, 6.7, 3.6, 1.3);
  stroke(18, 0, 1.3, 8); stroke(19.3, 0, 1.6, 4, 2.1); stroke(21.4, 4, 1.6, 4, -2.1);

  sloped([[-1, shoulder, 1], [1, shoulder, 1], [X, 0.94, Z], [-X, 0.94, Z]], C.rimLit);
  sloped([[1, shoulder, -1], [-1, shoulder, -1], [-X, 0.94, -Z], [X, 0.94, -Z]], C.rimLit);
  sloped([[1, shoulder, 1], [1, shoulder, -1], [X, 0.94, -Z], [X, 0.94, Z]], C.rim);
  sloped([[-1, shoulder, -1], [-1, shoulder, 1], [-X, 0.94, Z], [-X, 0.94, -Z]], C.rim);
  // Side walls split once: a near-black foundation skirt, and the steel the key light catches above it.
  const skirtY = -0.45;
  quad([[-1, -1, 1], [1, -1, 1], [1, skirtY, 1], [-1, skirtY, 1]], [0, 0, 1], C.skirt);
  quad([[-1, skirtY, 1], [1, skirtY, 1], [1, shoulder, 1], [-1, shoulder, 1]], [0, 0, 1], C.side);
  quad([[1, -1, -1], [-1, -1, -1], [-1, skirtY, -1], [1, skirtY, -1]], [0, 0, -1], C.skirt);
  quad([[1, skirtY, -1], [-1, skirtY, -1], [-1, shoulder, -1], [1, shoulder, -1]], [0, 0, -1], C.side);
  quad([[1, -1, 1], [1, -1, -1], [1, skirtY, -1], [1, skirtY, 1]], [1, 0, 0], C.skirt);
  quad([[1, skirtY, 1], [1, skirtY, -1], [1, shoulder, -1], [1, shoulder, 1]], [1, 0, 0], C.end);
  quad([[-1, -1, -1], [-1, -1, 1], [-1, skirtY, 1], [-1, skirtY, -1]], [-1, 0, 0], C.skirt);
  quad([[-1, skirtY, -1], [-1, skirtY, 1], [-1, shoulder, 1], [-1, shoulder, -1]], [-1, 0, 0], C.end);
  quad([[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]], [0, -1, 0], C.bottom);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
