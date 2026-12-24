import * as THREE from 'three';

// The round's bank plate: a slab of riveted hall plate that shots and wrecks come back off.
// Unit half-extents: the factory scales this one shared mesh to the physics datum, so nothing here
// leaves the ±1 box, which is exactly the authored collision slab (96 × 4.16 × 33.8 WU).
//
// One vertex-coloured mesh, because the rigid-opaque batch keeps a single specimen: a raised rim, three
// sunk panels with a pressed cross-brace, rivets down every edge, and worn stripes along both long
// edges, which are the faces things bounce off. Everything is steel under the hall's own light.
export function createFoundryBankSurface() {
  const positions = [], normals = [], colors = [];
  const tint = (hex) => new THREE.Color(hex);
  const C = {
    rim: tint(0x454a4e), rimLit: tint(0x5d6265), seam: tint(0x14171a), stripe: tint(0x7a4a1e), worn: tint(0x2a2c2e),
    panels: [tint(0x3a3f43), tint(0x34393d), tint(0x3d4144)], brace: tint(0x4a4f53),
    rivet: tint(0x767b7d), rivetPit: tint(0x1c1f22),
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
    // Worn stripes on the two faces that send things back, broken where they have been hit most.
    for (let i = 0; i < 17; i++) {
      if (i === 5 || i === 11 || i === 12) continue;
      const x = -0.9 + i * 0.106, z0 = s < 0 ? -0.90 : 0.71, z1 = s < 0 ? -0.71 : 0.90;
      flat(x, x + 0.045, z0, z1, 0.97, i % 4 === 3 ? C.worn : C.stripe, 0.035);
    }
  }
  const inX = RIM_X - 0.015, inZ = RIM_Z - 0.05;
  sloped([[-RIM_X, 0.94, -RIM_Z], [-inX, DECK, -inZ], [inX, DECK, -inZ], [RIM_X, 0.94, -RIM_Z]], C.seam);
  sloped([[RIM_X, 0.94, RIM_Z], [inX, DECK, inZ], [-inX, DECK, inZ], [-RIM_X, 0.94, RIM_Z]], C.rimLit);
  sloped([[-RIM_X, 0.94, RIM_Z], [-inX, DECK, inZ], [-inX, DECK, -inZ], [-RIM_X, 0.94, -RIM_Z]], C.seam);
  sloped([[RIM_X, 0.94, -RIM_Z], [inX, DECK, -inZ], [inX, DECK, inZ], [RIM_X, 0.94, RIM_Z]], C.seam);

  // Three panels in the sunk deck, each with its pressed cross-brace and its rivets.
  flat(-inX, inX, -inZ, inZ, DECK, C.seam);
  const rivet = (x, z, y) => {
    flat(x - 1.1 * WU_X, x + 1.1 * WU_X, z - 1.1 * WU_Z, z + 1.1 * WU_Z, y, C.rivetPit);
    flat(x - 0.7 * WU_X, x + 0.7 * WU_X, z - 0.8 * WU_Z, z + 0.6 * WU_Z, y + 0.03, C.rivet);
  };
  const span = inX * 2 / 3;
  C.panels.forEach((color, i) => {
    const x0 = -inX + i * span + 0.012, x1 = x0 + span - 0.024, z0 = -inZ + 0.03, z1 = inZ - 0.03, y = DECK + 0.05;
    flat(x0, x1, z0, z1, y, color);
    const w = 0.03, across = x1 - x0 - w - 0.12;
    flat(x0 + 0.06, x0 + 0.06 + w, z0 + 0.10, z1 - 0.10, y + 0.03, C.brace, across);
    flat(x1 - 0.06 - w, x1 - 0.06, z0 + 0.10, z1 - 0.10, y + 0.05, C.brace, -across);
    for (const x of [x0 + 0.035, x1 - 0.035]) for (const z of [z0 + 0.09, 0, z1 - 0.09]) rivet(x, z, y + 0.03);
  });
  for (const s of [-1, 1]) for (const z of [-0.8, -0.4, 0, 0.4, 0.8]) rivet(s * 0.955, z, 0.97);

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
