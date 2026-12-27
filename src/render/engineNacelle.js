import * as THREE from 'three';

// Native mount units. The front is +X, the exhaust looks down -X.
// All stationary rings share the same clocking so their sockets meet exactly.
const SIDES = 12;
const TAU = Math.PI * 2;
const polar = (x, r, a) => [x, r * Math.cos(a), r * Math.sin(a)];

function casting() {
  const positions = [], normals = [], uv = [], indices = [];
  const origin = new THREE.Vector3(), ab = new THREE.Vector3(), ac = new THREE.Vector3();

  // Follow the cut section from the front seat, over the outside and
  // back into the bore. Split normals at machined edges and UVs underneath.
  function band(ax, ar, bx, br, v0 = 0, v1 = 1, n = SIDES) {
    const length = Math.hypot(bx - ax, br - ar);
    const nx = (br - ar) / length, nr = (ax - bx) / length;
    for (let i = 0; i <= n; i++) {
      const angle = Math.PI + (i % n) * TAU / n;
      const y = Math.cos(angle), z = Math.sin(angle);
      const j = positions.length / 3;
      positions.push(ax, ar * y, ar * z, bx, br * y, br * z);
      normals.push(nx, nr * y, nr * z, nx, nr * y, nr * z);
      uv.push(i / n, v0, i / n, v1);
      if (i < n) indices.push(j, j + 1, j + 2, j + 2, j + 1, j + 3);
    }
  }

  function disc(x, r, sign, n = SIDES) {
    const hub = positions.length / 3;
    positions.push(x, 0, 0);
    normals.push(sign, 0, 0);
    uv.push(0.5, 0.5);
    for (let i = 0; i < n; i++) {
      const angle = Math.PI + i * TAU / n;
      const y = Math.cos(angle), z = Math.sin(angle);
      positions.push(x, r * y, r * z);
      normals.push(sign, 0, 0);
      uv.push(0.5 + sign * 0.5 * y, 0.5 + 0.5 * z);
      const a = hub + 1 + i, b = hub + 1 + (i + 1) % n;
      if (sign > 0) indices.push(hub, a, b);
      else indices.push(hub, b, a);
    }
  }

  function quad(a, b, c, d) {
    const i = positions.length / 3;
    origin.fromArray(a);
    ab.fromArray(b).sub(origin).cross(ac.fromArray(c).sub(origin)).normalize();
    positions.push(...a, ...b, ...c, ...d);
    for (let j = 0; j < 4; j++) normals.push(ab.x, ab.y, ab.z);
    uv.push(0, 0, 1, 0, 0, 1, 1, 1);
    indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
  }

  function finish() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    return geometry;
  }
  return { band, disc, quad, finish };
}

export function nacelleShellGeometry() {
  const { band, finish } = casting();
  // Rolled intake and long painted pressure jacket. Carry one panel map
  // along the sleeve, leaving the exposed heat exchanger between the flares.
  band(0.31, 0.206, 0.4, 0.266, 0, 0.09);
  band(0.4, 0.266, 0.35, 0.322, 0.09, 0.15);
  band(0.35, 0.322, -0.202, 0.307, 0.15, 0.64);
  band(-0.202, 0.307, -0.30, 0.346, 0.64, 0.73);
  band(-0.505, 0.29, -0.56, 0.345, 0.86, 0.92);
  band(-0.56, 0.345, -0.645, 0.337, 0.92, 1);
  return finish();
}

export function nacelleHardwareGeometry() {
  const { band, disc, quad, finish } = casting();
  disc(0.31, 0.206, 1);
  band(-0.30, 0.346, -0.352, 0.298);
  band(-0.352, 0.298, -0.505, 0.29);
  // Six bridge clamps straddle the hot vent. Their feet sink into the
  // jacket shoulders so even a grazing view never sees a floating fin.
  for (let i = 0; i < 6; i++) {
    const mid = (i + 0.25) * TAU / 6;
    const edge = a => [polar(-0.307, 0.271, a), polar(-0.366, 0.35, a),
      polar(-0.475, 0.35, a), polar(-0.55, 0.271, a)];
    const a = edge(mid - 0.17), b = edge(mid + 0.17);
    for (let j = 0; j < 3; j++) quad(a[j], a[j + 1], b[j], b[j + 1]);
    quad(a[0], a[3], a[1], a[2]);
    quad(b[0], b[1], b[3], b[2]);
  }
  // Bevel, recessed annulus seat and flared bore. The seat and deep
  // backplate remain solid in inspections that switch the emitter off.
  band(-0.645, 0.337, -0.694, 0.307);
  band(-0.694, 0.307, -0.659, 0.231);
  band(-0.659, 0.231, -0.50, 0.201);
  disc(-0.50, 0.201, -1);
  return finish();
}

export function nacelleGlowGeometry() {
  const { band, disc, finish } = casting();
  band(-0.402, 0.298, -0.477, 0.294); // glimpsed between the bridge clamps
  band(-0.688, 0.286, -0.672, 0.251);
  disc(-0.521, 0.207, -1); // behind the rotor, just overlapping the bore wall
  return finish();
}

export function nacelleFanGeometry() {
  const { band, disc, quad, finish } = casting();
  band(-0.548, 0.068, -0.657, 0.05, 0, 1, 8);
  disc(-0.657, 0.05, -1, 8);
  // Seven pitched vanes sweep out of the hub. A folded leading edge
  // catches side light as the rotor crosses each of the six fixed vents.
  for (let i = 0; i < 7; i++) {
    const a = i * TAU / 7;
    const root = polar(-0.627, 0.044, a - 0.18), heel = polar(-0.606, 0.044, a + 0.18);
    const knee = polar(-0.636, 0.127, a - 0.115), waist = polar(-0.608, 0.127, a + 0.28);
    const tip = polar(-0.621, 0.204, a + 0.34), corner = polar(-0.596, 0.204, a + 0.59);
    quad(root, heel, knee, waist);
    quad(knee, waist, tip, corner);
    const fold = p => [p[0] + 0.018, p[1], p[2]];
    quad(root, knee, fold(root), fold(knee));
    quad(knee, tip, fold(knee), fold(tip));
  }
  return finish();
}
