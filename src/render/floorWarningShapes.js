// The floor marks and lobbed gob enemy attacks are drawn with, shared by the Brood and the light swarm so a
// warning looks the same whichever body gives it. Unit sized: the caller scales them to what will really be hit.
import * as THREE from 'three';

const TAU = Math.PI * 2;

// Triangles gathered with a colour (and alpha) per corner. Non-indexed, so every face keeps its own normal.
export function shapeBuilder(alpha) {
  const positions = [], colors = [];
  const n = alpha ? 4 : 3;
  function tri(...corners) {
    if (alpha) {
      // Floor marks are seen from above only: wind every face up, so one pass draws them.
      const [[ax, , az], [bx, , bz], [cx, , cz]] = corners;
      if ((bz - az) * (cx - ax) - (bx - ax) * (cz - az) < 0) corners.reverse();
    }
    for (const c of corners) {
      positions.push(c[0], c[1], c[2]);
      for (let i = 0; i < n; i++) colors.push(c[3 + Math.min(i, c.length - 4)]);
    }
  }
  function build() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, n));
    geometry.computeVertexNormals();
    return geometry;
  }
  return { tri, quad: (a, b, c, d) => { tri(a, b, c); tri(a, c, d); }, build };
}

/** Four jaws of teeth standing on the unit circle and biting inward, over the shadow of what is coming. */
export function buildJawGeometry() {
  const { tri, build } = shapeBuilder(true);
  const at = (r, a, gain, alpha) => [r * Math.cos(a), 0, r * Math.sin(a), gain, gain, gain, alpha];
  for (let i = 0; i < 24; i++) {
    const a = i * TAU / 24;
    tri([0, 0, 0, 0, 0, 0, 0.62], at(0.8, a, 0, 0), at(0.8, a + TAU / 24, 0, 0));
  }
  for (let jaw = 0; jaw < 4; jaw++) {
    [0.12, 0.26, 0.42, 0.26, 0.12].forEach((bite, i) => {
      const a = (jaw + 0.5) * TAU / 4 + (i - 2) * 0.17;
      const root = [at(1, a - 0.07, 1.2, 1), at(1, a + 0.07, 0.5, 0.95)];
      const tip = at(1 - bite, a, 0.22, 0.5);
      const spine = at(1 - bite * 0.3, a, 1.7, 1);
      tri(root[0], spine, tip); tri(root[1], spine, tip); tri(root[0], root[1], spine);
    });
  }
  return build();
}

/** A unit strip along +X: hazard teeth raked forward down both edges, chevrons down the middle, dying out ahead. */
export function buildLaneGeometry() {
  const { tri, quad, build } = shapeBuilder(true);
  const fade = x => 1 - 0.68 * (x + 0.5);
  const at = (x, z, gain, alpha) => [x, 0, z, gain, gain, gain, alpha * fade(x)];
  quad(at(-0.5, -0.5, 0.12, 0.6), at(0.5, -0.5, 0.05, 0.3), at(0.5, 0.5, 0.05, 0.3), at(-0.5, 0.5, 0.12, 0.6));
  for (let i = 0; i < 16; i++) {
    const x = -0.5 + i / 16;
    for (const side of [-0.5, 0.5]) {
      tri(at(x, side, 0.5, 0.95), at(x + 0.036, side, 1.1, 1), at(x + 0.052, side * 0.66, 0.3, 0.7));
    }
  }
  for (let i = 0; i < 8; i++) {
    const x = -0.44 + i / 8.4;
    for (const side of [-0.24, 0.24]) {
      quad(at(x + 0.03, 0, 1.35, 1), at(x + 0.055, 0, 0.45, 0.9), at(x + 0.025, side, 0.12, 0.6), at(x, side, 0.6, 0.8));
    }
  }
  return build();
}

/** A unit strip along +X with a hot core and cooler shoulders, knotted along its length like a chain. */
export function buildBladeGeometry() {
  const { quad, build } = shapeBuilder(true);
  const across = [[-0.5, 0.3], [-0.16, 0.7], [0, 1.6], [0.16, 0.7], [0.5, 0.3]];
  const at = (i, j) => {
    const knot = i % 2 ? 1 : 0.5;
    return [i / 24 - 0.5, 0, across[j][0], across[j][1] * knot, across[j][1] * knot, across[j][1] * knot, 1];
  };
  for (let i = 0; i < 24; i++) for (let j = 1; j < across.length; j++) {
    quad(at(i, j - 1), at(i + 1, j - 1), at(i + 1, j), at(i, j));
  }
  return build();
}

/** A flung gob of acid: ribbed like the sac it came out of, bright on top. */
export function buildLobGeometry() {
  const geometry = new THREE.IcosahedronGeometry(1.9, 1);
  const p = geometry.attributes.position, colors = [];
  for (let i = 0; i < p.count; i++) {
    const rib = Math.abs(Math.sin(Math.atan2(p.getZ(i), p.getX(i)) * 2.5));
    p.setXYZ(i, p.getX(i) * (0.7 + 0.5 * rib), p.getY(i), p.getZ(i) * (0.7 + 0.5 * rib));
    const shade = 0.25 + 1.1 * (1 - rib);
    colors.push(shade, shade, shade);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}
