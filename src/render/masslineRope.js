// The player's Line, drawn once: a hair-thin pale cord with a blue edge and a dark rim, the loose
// particles of the same stuff drifting round it, the bite at the catch, and the strands that lift
// off it when it is about to part. One buffer, one material, one draw.
//
// Everything is a strip of (aAlong, aSide) stations on the ribbon surface, and whole numbers of
// aAlong name the part: 0..1 the cord, 2..3 a drifting grain, 4..5 a lifted strand, 6..7 the bite.
// Consecutive strips are joined through zero-width stations, so the static strip index serves all.
//
// No clock and no game state in here. The cable owner (vfx.js::_updateTetherCable) hands in the
// centreline, the load and an accessibility-gated time.
import * as THREE from 'three';
import {
  MASSLINE_CABLE_SEGMENT_CAPACITY, commitMasslineSurface, createMasslineRibbonSurface,
} from './masslineCableSurface.js';
import { MASSLINE_CABLE_BLUE } from './masslinePresentation.js';

const GRAINS = 16;
const STRANDS = 6;
const STRAND_SPANS = 5;
// Each loose piece costs its own spans plus the three that carry the strip over to it unseen.
const SPANS = MASSLINE_CABLE_SEGMENT_CAPACITY + 1 + (GRAINS + 1) * 4 + STRANDS * (STRAND_SPANS + 3);

const VERTEX = /* glsl */`
  attribute float aAlong;
  attribute float aSide;
  varying float vAlong;
  varying float vSide;
  void main() {
    vAlong = aAlong;
    vSide = aSide;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  }
`;

const FRAGMENT = /* glsl */`
  precision highp float;
  varying float vAlong;
  varying float vSide;
  uniform vec3 uColor;      // the edge: blue, warming to red with the rated load
  uniform vec3 uRopeCore;   // the pale heart
  uniform float uIntensity;
  uniform float uOpacity;
  uniform float uTension;   // 0..1, how hard the lay is pulled together
  uniform float uRopeSpan;  // drawn length in world units
  uniform float uRopeNick;  // where the nick of light is, 0 hull .. 1 catch; below 0 there is none

  float ropeHash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  float ropeGrain(float x) {
    float i = floor(x), f = fract(x);
    // Finer than a pixel it averages out instead of crawling.
    return mix(mix(ropeHash(i), ropeHash(i + 1.0), f * f * (3.0 - 2.0 * f)), 0.5,
      smoothstep(0.35, 0.9, fwidth(x)));
  }

  void main() {
    float side = abs(vSide);
    float pixel = max(fwidth(vSide), 0.0001);
    vec3 light;
    float cover;
    if (vAlong < 1.5) {
      // Pale core inside MASSLINE_CABLE_CORE_SCREEN_FRACTION of the strip, blue either side, then a
      // dark rim that keeps the cord readable over bright plate. Each edge is one pixel soft.
      float core = 1.0 - smoothstep(0.40 - pixel * 0.5, 0.40 + pixel * 0.5, side);
      float edge = 1.0 - smoothstep(0.64 - pixel * 0.5, 0.64 + pixel * 0.5, side);
      float rim = 1.0 - smoothstep(max(0.72, 1.0 - pixel), 1.0, side);
      float lay = 1.0 + (ropeGrain(vAlong * uRopeSpan * 1.1 + vSide * 0.8) - 0.5)
        * mix(0.4, 0.2, uTension);
      float away = (vAlong - uRopeNick) / 0.022;
      float nick = uRopeNick < 0.0 ? 0.0 : exp(-away * away);
      light = mix(uColor * edge, uRopeCore, core) * uIntensity * lay
        + uRopeCore * nick * edge * 0.9;
      cover = mix(rim * 0.62, 1.0, edge);
      // The rim itself: near-black navy, never pure black.
      light += vec3(0.006, 0.019, 0.028) * rim * 0.62 * (1.0 - edge);
    } else if (vAlong < 3.5) {
      vec2 at = vec2((vAlong - 2.5) * 2.0, vSide);
      float body = max(0.0, 1.0 - dot(at, at));
      light = mix(uColor, uRopeCore, body * 0.45) * uIntensity * body * 0.8;
      cover = body * 0.35;
    } else if (vAlong < 5.5) {
      float body = (1.0 - side) * (5.0 - vAlong);
      light = mix(uColor, uRopeCore, 0.25) * uIntensity * body;
      cover = body * 0.5;
    } else {
      vec2 at = vec2((vAlong - 6.5) * 2.0, vSide);
      float body = max(0.0, 1.0 - dot(at, at));
      float bite = uRopeNick < 0.0 ? 0.0 : smoothstep(0.86, 1.0, uRopeNick);
      light = mix(uColor * body, uRopeCore, body * body) * uIntensity * body * (0.9 + bite * 1.4);
      cover = body * 0.7;
    }
    if (cover < 0.004) discard;
    // Premultiplied: the light adds, the cover darkens what is behind it.
    gl_FragColor = vec4(light, cover) * uOpacity;
  }
`;

export function createMasslineRopeMaterial() {
  return new THREE.ShaderMaterial({
    name: 'sf-tether-core',
    uniforms: {
      uColor: { value: new THREE.Color(MASSLINE_CABLE_BLUE) },
      uRopeCore: { value: new THREE.Color('#e6fdff') },
      uIntensity: { value: 1 },
      uOpacity: { value: 1 },
      uTension: { value: 0 },
      uRopeSpan: { value: 1 },
      uRopeNick: { value: -1 },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    toneMapped: false,
  });
}

export function createMasslineRopeSurface() {
  return createMasslineRibbonSurface(SPANS);
}

// Scratch for the point on the cord a loose piece hangs from.
const at = { x: 0, y: 0, z: 0, tx: 1, tz: 0, nx: 0, ny: 0, nz: 1 };
let positions, alongs, vertex, eye;

function pointOnLine(line, u) {
  const last = line.segments;
  let i = 1;
  while (i < last && line.along[i] < u) i++;
  const a = line.along[i - 1];
  const t = Math.max(0, Math.min(1, (u - a) / Math.max(1e-6, line.along[i] - a)));
  const dx = line.x[i] - line.x[i - 1], dz = line.z[i] - line.z[i - 1];
  const length = Math.hypot(dx, dz) || 1;
  at.x = line.x[i - 1] + dx * t; at.z = line.z[i - 1] + dz * t;
  at.y = line.ay + line.dy * u;
  at.tx = dx / length; at.tz = dz / length;
  faceEye(at.x, at.y, at.z, at.tx, line.dy / Math.max(1e-6, line.length), at.tz);
}

// Across the strip: perpendicular to its run and to the view ray, so it keeps its width in Chase.
function faceEye(x, y, z, tx, ty, tz) {
  at.nx = -tz; at.ny = 0; at.nz = tx;
  if (!eye) return;
  const vx = eye[12] - x, vy = eye[13] - y, vz = eye[14] - z;
  const cx = ty * vz - tz * vy, cy = tz * vx - tx * vz, cz = tx * vy - ty * vx;
  const size = Math.hypot(cx, cy, cz);
  if (size > 1e-6) { at.nx = cx / size; at.ny = cy / size; at.nz = cz / size; }
}

function station(x, y, z, half, along) {
  const p = vertex * 3;
  positions[p] = x + at.nx * half; positions[p + 1] = y + at.ny * half; positions[p + 2] = z + at.nz * half;
  positions[p + 3] = x - at.nx * half; positions[p + 4] = y - at.ny * half; positions[p + 5] = z - at.nz * half;
  alongs[vertex] = alongs[vertex + 1] = along;
  vertex += 2;
}

/** A round grain of the rope's own stuff, `out` world units off the cord. */
function grain(line, u, out, half, kind) {
  pointOnLine(line, u);
  const x = at.x - at.tz * out, z = at.z + at.tx * out;
  const x0 = x - at.tx * half, z0 = z - at.tz * half;
  const x1 = x + at.tx * half, z1 = z + at.tz * half;
  station(x0, at.y, z0, 0, kind);
  station(x0, at.y, z0, half, kind);
  station(x1, at.y, z1, half, kind + 1);
  station(x1, at.y, z1, 0, kind + 1);
}

/** The fixed scatter of piece `i`, lane `k`: 0..1, the same every run. */
const scatter = (i, k) => {
  const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * Write the whole rope.
 *
 * `frame`: halfWidth of the cord strip, load 0..1, fray 0..1, the `drift` clock and the `travel` the
 * grains have made along the cord. With motion reduced both stand still and the grains just hang.
 */
export function writeMasslineRope(surface, line, frame, cameraWorld = null) {
  const segments = Math.min(line.segments, MASSLINE_CABLE_SEGMENT_CAPACITY);
  ({ positions, along: alongs } = surface);
  vertex = 0;
  eye = cameraWorld;
  const { halfWidth, load, fray, drift, travel } = frame;
  // In Chase the near end can be a tenth as far as the far one. Hold the width on screen most of
  // the way, leaving the near end a little stouter.
  const middle = segments >> 1;
  const reach = (x, y, z) => eye ? Math.hypot(eye[12] - x, eye[13] - y, eye[14] - z) : 1;
  const midReach = reach(line.x[middle], line.ay + line.dy * line.along[middle], line.z[middle]);
  let half = halfWidth;
  for (let i = 0; i <= segments; i++) {
    const a = i > 0 ? i - 1 : 0, b = i < segments ? i + 1 : segments;
    const tx = line.x[b] - line.x[a], tz = line.z[b] - line.z[a];
    const run = Math.hypot(tx, tz) || 1;
    const x = line.x[i], y = line.ay + line.along[i] * line.dy, z = line.z[i];
    faceEye(x, y, z, tx / run, (line.along[b] - line.along[a]) * line.dy / run, tz / run);
    half = halfWidth * Math.max(0.3, Math.min(3, (reach(x, y, z) / Math.max(1e-6, midReach)) ** 0.8));
    station(x, y, z, half, line.along[i]);
  }
  station(line.x[segments], line.ay + line.dy, line.z[segments], 0, 1);

  // Loose stuff wanders wide of a slack rope. Load draws it in against the cord and along to the catch.
  const wide = 5.2 - 4.4 * Math.min(1, load * 1.6);
  for (let i = 0; i < GRAINS; i++) {
    const a = scatter(i, 1), b = scatter(i, 2);
    const u = (a + travel * (0.6 + b * 0.8)) % 1;
    const sway = Math.sin(drift * (0.5 + b) + a * 40);
    const out = (b < 0.5 ? -1 : 1) * wide * (0.25 + scatter(i, 3) * 0.75) + sway * wide * 0.16;
    // Born at one end and spent at the other, never popping.
    const life = Math.min(1, Math.min(u, 1 - u) * 9);
    grain(line, u, out, halfWidth * (0.34 + 0.4 * scatter(i, 4)) * life, 2);
  }
  // The bite: where the cord takes hold of the body.
  grain(line, 1, 0, half * (2 + load * 0.9), 6);

  if (fray > 0) {
    const open = fray * STRANDS;
    for (let i = 0; i < open; i++) {
      const grown = Math.min(1, open - i);
      const root = 0.14 + 0.72 * ((i * 0.382 + 0.31) % 1);
      const sideways = i % 2 ? -1 : 1;
      const length = Math.min(line.length * 0.13, 7 + scatter(i, 5) * 6) * grown;
      const quiver = Math.sin(drift * 23 + i * 2.1) * 0.12;
      pointOnLine(line, root);
      const { x, y, z, tx, tz } = at;
      station(x, y, z, 0, 4);
      for (let k = 0; k <= STRAND_SPANS; k++) {
        const u = k / STRAND_SPANS;
        const lift = sideways * length * (0.52 + quiver) * u * u;
        const forward = length * (u - 0.3 * u * u);
        station(x + tx * forward - tz * lift, y, z + tz * forward + tx * lift,
          halfWidth * 0.5 * (1 - 0.7 * u), 4 + u);
      }
      const v = vertex * 3 - 6;
      station((positions[v] + positions[v + 3]) / 2, y, (positions[v + 2] + positions[v + 5]) / 2, 0, 5);
    }
  }

  surface.segments = segments;
  surface.vertexCount = vertex;
  surface.indexCount = (vertex / 2 - 1) * 6;
  surface.geometry.setDrawRange(0, surface.indexCount);
  commitMasslineSurface(surface);
  return surface;
}
