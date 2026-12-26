// Each station is a cross-section along the gun, from the breech (0) to
// the firing plane (1). Keep the large cuts readable at flight scale. The
// collars, inset apertures and hot contacts resolve as the pilot zooms in.
import * as THREE from 'three';

const BLACK = 0x0a111a, CARBON = 0x17222e, STEEL = 0x364b5a, EDGE = 0x879eab;
const TITANIUM = 0xc3d2d3, CERAMIC = 0xf0e3c4, BRASS = 0xce772e, OXIDE = 0x8c3a25;
const ICE = 0x41dcff, WHITE = 0xdeffff, FIRE = 0xff7c22, GOLD = 0xffcb55, ARC = 0xb191ff;
const CHAMFER = [[-0.66, -1], [0.66, -1], [1, -0.66], [1, 0.66],
  [0.66, 1], [-0.66, 1], [-1, 0.66], [-1, -0.66]];
const OCTAGON = Array.from({ length: 8 }, (_, i) => {
  const a = (i + 0.5) * Math.PI / 4;
  return [Math.cos(a), Math.sin(a)];
});
const SIDES = [-1, 1];

// Build directly into two indexed buffers for the complete loadout. Each
// panel has private normals for a hard machined edge. No mesh per part.
class Surface {
  positions = [];
  colors = [];
  indices = [];
  paint = new THREE.Color();
  face(points, color) {
    const start = this.positions.length / 3;
    const c = this.paint.setHex(color);
    for (const p of points) {
      this.positions.push(p[0], p[1], p[2]);
      this.colors.push(c.r, c.g, c.b);
    }
    for (let i = 2; i < points.length; i++) this.indices.push(start, start + i - 1, start + i);
  }
  geometry(lit) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geo.setIndex(this.indices);
    if (lit) geo.computeVertexNormals();
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    return geo;
  }
}

function station(mount, body, lamps) {
  const { tip, length, width, lift, forward, inset } = mount;
  const [dx, dz] = forward;
  function point(x, y, z) {
    const along = (x - 1) * length;
    const lateral = z * width + (1 - x) * inset;
    return [tip[0] + along * dx - lateral * dz, tip[1] + y * width + (1 - x) * lift,
      tip[2] + along * dz + lateral * dx];
  }
  // Sections are [x, half height, half beam, y, z]. An octagonal turning
  // can share a centre line with a milled flat-sided housing.
  function loft(sections, color, round = false, hot = false) {
    const out = hot ? lamps : body;
    const shape = round ? OCTAGON : CHAMFER;
    let prev = null;
    for (const [x, h, w, y = 0, z = 0] of sections) {
      const ring = shape.map(([a, b]) => point(x, y + h * a, z + w * b));
      if (!prev) out.face(ring.slice().reverse(), color);
      else for (let i = 0; i < ring.length; i++) {
        const next = (i + 1) % ring.length;
        out.face([prev[i], prev[next], ring[next], ring[i]], color);
      }
      prev = ring;
    }
    out.face(prev, color);
  }
  function box(a, b, y, z, h, w, color, hot = false) {
    loft([[a, h, w, y, z], [b, h, w, y, z]], color, false, hot);
  }
  function barrel(a, b, radius, color, y = 0, z = 0, hot = false) {
    loft([[a, radius, radius, y, z], [b, radius, radius, y, z]], color, true, hot);
  }
  return { loft, box, barrel };
}

function breech({ box, loft }, lamp, turret) {
  // A broad foot beds the jacket into the deck. Backlit vents on the
  // rear face keep the gun identifiable even in the low chase camera.
  loft([[0.05, 0.074, 0.124, -0.115], [0.17, 0.103, 0.156, -0.112],
    [0.43, 0.063, 0.115, -0.086]], CARBON);
  if (turret) {
    loft([[0, 0.055, 0.09, -0.103], [0.18, 0.055, 0.22, -0.103],
      [0.39, 0.055, 0.084, -0.103]], EDGE, true);
  }
  loft([[0.016, 0.086, 0.092], [0.08, 0.137, 0.145],
    [0.28, 0.137, 0.145], [0.46, 0.083, 0.101]], STEEL);
  box(0.01, 0.063, 0.025, 0, 0.062, 0.107, BLACK);
  box(0.006, 0.016, 0.05, 0, 0.014, 0.079, lamp, true);
  box(0.104, 0.263, 0.136, 0, 0.018, 0.056, BLACK);
  box(0.12, 0.237, 0.154, 0, 0.007, 0.022, lamp, true);
}

function pulse({ loft, box, barrel }, beam) {
  // Twin white ceramic cheeks carry a blue plasma channel. The cutting
  // beam instead terminates in a large collimator and a focusing iris.
  barrel(0.27, beam ? 0.93 : 0.83, 0.078, CARBON);
  for (const side of SIDES) {
    const z = side * 0.124;
    loft([[0.08, 0.065, 0.038, 0, z], [0.29, 0.121, 0.067, 0.014, z],
      [0.62, 0.082, 0.052, 0.018, z], [beam ? 0.79 : 1, 0.039, 0.025, 0, z * 0.74]],
    beam ? EDGE : TITANIUM);
    box(0.27, 0.35, 0.056, z, 0.086, 0.066, CARBON);
    box(0.27, 0.34, 0.142, z, 0.008, 0.038, ICE, true);
    loft([[0.41, 0.013, 0.016, 0.113, z], [0.84, 0.009, 0.012, 0.065, z * 0.82]], ICE, false, true);
  }
  if (beam) {
    for (let i = 0; i < 3; i++) barrel(0.46 + i * 0.11, 0.51 + i * 0.11, 0.116, BRASS);
    barrel(0.78, 0.96, 0.127, BLACK);
    barrel(0.89, 0.918, 0.135, ICE, 0, 0, true);
    barrel(0.96, 0.988, 0.116, EDGE);
  } else {
    box(0.39, 0.927, 0.068, 0, 0.023, 0.035, ICE, true);
    barrel(0.806, 0.953, 0.063, STEEL);
  }
  barrel(0.948, 1, beam ? 0.082 : 0.043, WHITE, 0, 0, true);
}

function rotary({ loft, box, barrel }, flak) {
  // Jacketed drum, perimeter tubes and a side-fed brass ammunition cassette.
  loft([[0.13, 0.104, 0.145], [0.24, 0.158, 0.158], [0.46, 0.158, 0.158],
    [0.53, 0.117, 0.117]], CARBON, true);
  barrel(0.28, 0.354, 0.166, flak ? OXIDE : BRASS);
  barrel(0.394, 0.43, 0.163, EDGE);
  box(0.12, 0.392, 0.008, -0.161, 0.098, 0.063, STEEL);
  for (let i = 0; i < 3; i++) box(0.16 + 0.07 * i, 0.2 + 0.07 * i, 0.098, -0.161, 0.014, 0.046, BRASS);
  const count = flak ? 2 : 5;
  for (let i = 0; i < count; i++) {
    const angle = i * 2 * Math.PI / count;
    const y = 0.081 * Math.sin(angle), z = 0.081 * Math.cos(angle);
    const r = flak ? 0.064 : 0.035;
    barrel(0.48, 0.994, r, EDGE, y, z);
    barrel(0.94, 0.999, r * 1.13, STEEL, y, z);
    barrel(0.998, 1, r * 0.78, BLACK, y, z);
  }
  barrel(0.559, 0.603, 0.138, BLACK);
  barrel(0.801, 0.892, 0.147, CARBON);
  barrel(0.818, 0.84, 0.15, BRASS);
  box(0.19, 0.251, 0.156, 0, 0.012, 0.033, GOLD, true);
}

function concussion({ loft, box, barrel }, flame) {
  // Long recoil pistons and a visibly stepped, open, octagonal blast bell.
  barrel(0.23, 0.72, 0.138, CARBON);
  for (const side of SIDES) {
    const z = 0.155 * side;
    barrel(0.12, 0.72, 0.047, EDGE, 0, z);
    barrel(0.147, 0.455, 0.072, flame ? OXIDE : BRASS, 0, z);
    barrel(0.405, 0.448, 0.078, BLACK, 0, z);
    box(0.206, 0.333, 0.061, z, 0.013, 0.026, CERAMIC);
  }
  for (let i = 0; i < (flame ? 5 : 2); i++) {
    const x = 0.305 + i * (flame ? 0.069 : 0.135);
    barrel(x, x + 0.043, 0.155, flame ? STEEL : TITANIUM);
  }
  loft([[0.607, 0.13, 0.13], [0.68, 0.182, 0.182], [0.865, 0.182, 0.182],
    [0.955, 0.148, 0.148]], flame ? OXIDE : STEEL, true);
  barrel(0.702, 0.777, 0.189, BLACK);
  barrel(0.73, 0.751, 0.191, FIRE, 0, 0, true);
  barrel(0.94, 0.994, 0.16, EDGE);
  barrel(0.99, 0.998, 0.133, BLACK);
  barrel(0.997, 0.999, 0.089, FIRE, 0, 0, true);
  barrel(0.998, 1, 0.067, BLACK);
}

function rail({ loft, box, barrel }) {
  for (const side of SIDES) {
    const z = side * 0.077;
    loft([[0.105, 0.09, 0.068, 0, z], [0.36, 0.098, 0.067, 0, z],
      [0.92, 0.042, 0.034, 0, z], [1, 0.027, 0.03, 0, z]], EDGE);
    box(0.37, 0.95, 0.009, z * 0.63, 0.017, 0.01, ICE, true);
  }
  for (let i = 0; i < 5; i++) {
    const x = 0.21 + i * 0.093;
    box(x, x + 0.052, 0, 0, 0.136 - i * 0.011, 0.166 - i * 0.009, i % 2 ? STEEL : BRASS);
  }
  barrel(0.29, 0.98, 0.027, CARBON);
  box(0.34, 0.97, 0.041, 0, 0.01, 0.022, ICE, true);
  box(0.91, 0.961, 0, 0, 0.061, 0.13, BLACK);
}

function launcher({ loft, box, barrel }, torpedo) {
  // The cells end inside a chamfered launch box. Recessed dark bores leave
  // the hot seeker heads distinct even edge-on.
  loft([[0.043, 0.095, 0.136], [0.164, 0.158, 0.215], [0.788, 0.158, 0.215],
    [0.923, 0.139, 0.196]], STEEL);
  box(0.16, 0.853, 0.158, 0, 0.019, 0.158, CARBON);
  for (const side of SIDES) {
    box(0.23, 0.74, 0.177, side * 0.091, 0.012, 0.043, CERAMIC);
    box(0.163, 0.792, 0, side * 0.217, 0.087, 0.019, BRASS);
  }
  box(0.63, 0.687, 0, 0, 0.192, 0.231, BLACK);
  box(0.15, 0.199, 0.181, 0, 0.008, 0.062, FIRE, true);
  box(0.921, 0.946, 0, 0, 0.133, 0.19, BLACK);
  const n = torpedo ? 2 : 6;
  for (let i = 0; i < n; i++) {
    const y = torpedo ? 0 : (i < 3 ? -0.059 : 0.059);
    const z = torpedo ? 0.092 * (i ? 1 : -1) : 0.114 * (i % 3 - 1);
    const r = torpedo ? 0.087 : 0.05;
    barrel(0.945, 0.992, r, EDGE, y, z);
    barrel(0.99, 0.997, r * 0.8, BLACK, y, z);
    barrel(0.996, 1, r * 0.37, FIRE, y, z, true);
  }
}

function projector({ barrel, loft, box }, plasma) {
  const color = plasma ? FIRE : ARC;
  barrel(0.22, 0.712, 0.119, CARBON);
  for (let i = 0; i < 3; i++) {
    const x = 0.318 + 0.106 * i;
    barrel(x, x + 0.056, 0.149, plasma ? BRASS : STEEL);
    barrel(x + 0.057, x + 0.088, 0.134, color, 0, 0, true);
  }
  for (const side of SIDES) {
    const z = side * 0.147;
    loft([[0.19, 0.076, 0.052, 0, z * 0.76], [0.43, 0.087, 0.043, 0, z],
      [0.68, 0.071, 0.04, 0, z * 1.26], [1, 0.018, 0.012, 0, z * 0.64]], TITANIUM);
    box(0.5, 0.687, 0.061, z * 1.13, 0.017, 0.022, color, true);
  }
  barrel(0.67, 0.794, 0.137, BLACK);
  barrel(0.733, 0.773, 0.141, color, 0, 0, true);
  barrel(0.792, 0.863, 0.069, color, 0, 0, true);
}

export function buildGunModels(mounts) {
  const body = new Surface(), lamps = new Surface();
  for (const mount of mounts) {
    const g = station(mount, body, lamps);
    const f = mount.family;
    const lamp = f === 'projector' ? ARC : ['pulse', 'beam', 'rail'].includes(f) ? ICE : f === 'rotary' ? GOLD : FIRE;
    breech(g, lamp, mount.turret);
    switch (f) {
      case 'pulse': case 'beam': pulse(g, f === 'beam'); break;
      case 'rotary': case 'flak': rotary(g, f === 'flak'); break;
      case 'concussion': case 'flame': concussion(g, f === 'flame'); break;
      case 'rail': rail(g); break;
      case 'launcher': case 'torpedo': launcher(g, f === 'torpedo'); break;
      default: projector(g, f === 'plasma');
    }
  }
  return [body.geometry(true), lamps.geometry(false)];
}
