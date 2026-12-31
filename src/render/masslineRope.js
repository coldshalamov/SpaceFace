// Every Rope in the game: a hair-thin cord with a coloured edge and a dark rim, the bite at the
// catch, and the strands that lift off it when it is about to part. The pilot's own also has loose
// filaments of the living pointer winding round it, once there is one, and the pointer itself winds
// round the catch in place of a bite (livingPointer.js). An enemy's is two hot wires with thorns down them,
// and a working ship's is banded like hazard tape, so whose line it is shows without its colour.
//
// One surface holds up to ROPE_LINES of them and draws them all at once. Everything is a strip of
// (aAlong, aSide) stations. aAlong names the line in steps of LINE_STRIDE and the part in whole
// numbers: 0..1 the cord, 2..3 a drifting grain, 4..5 a lifted strand, 6..7 the bite, 8..9 a thorn, 10..11 a filament.
// Consecutive strips are joined through zero-width stations, so the static strip index serves all.
//
// No clock and no game state in here. The owners (vfx.js::_updateTetherCable for the pilot's line,
// combat/npcCableFx.js for the rest) hand in the centreline, the load and an accessibility-gated time.
import * as THREE from 'three';
import { faceRibbonEye } from './ribbonFacing.js';
import {
  MASSLINE_CABLE_SEGMENT_CAPACITY, commitMasslineSurface, createMasslineRibbonSurface,
} from './masslineCableSurface.js';
import { MASSLINE_CABLE_BLUE } from './masslinePresentation.js';
import { ROPE_OF } from '../systems/scannerReadModel.js';

/** Lines one surface can hold, and the length of every per-line uniform. */
export const ROPE_LINES = 12;

const LINE_STRIDE = 16;
const GRAINS = 4;
const FILAMENT_STEPS = 23;
const STRANDS = 6;
const STRAND_SPANS = 5;
const THORNS = 14;
const THORN_GAP_WU = 14;
// Each loose piece costs its own spans plus the ones that carry the strip over to it unseen.
const SPANS = MASSLINE_CABLE_SEGMENT_CAPACITY + 1 + GRAINS * 4 + 2 * (FILAMENT_STEPS + 1) + STRANDS * (STRAND_SPANS + 3);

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
  // One of each per line.
  uniform vec2 uRopeHeat;                 // -1 ordinary, 0 inside burn, otherwise cool share. y = cracked
  uniform vec2 uRopeFlow;                 // pilot only: phase and strength of the stored throw
  uniform vec3 uRopeColor[${ROPE_LINES}];      // the edge: the pilot's is blue, warming to amber with the rated load
  uniform vec3 uRopeCore[${ROPE_LINES}];   // the pale heart
  uniform float uRopeLight[${ROPE_LINES}];
  uniform float uRopeCover[${ROPE_LINES}];
  uniform float uRopePull[${ROPE_LINES}];   // 0..1, how hard the lay is pulled together
  uniform float uRopeSpan[${ROPE_LINES}];  // drawn length in world units
  uniform float uRopeNick[${ROPE_LINES}];  // where the nick of light is, 0 hull .. 1 catch; below 0 there is none
  uniform float uRopeOf[${ROPE_LINES}];    // whose line it is, a ROPE_OF number

  void main() {
    float row = floor((vAlong + 4.0) / ${LINE_STRIDE}.0);
    int line = int(row);
    float along = vAlong - row * ${LINE_STRIDE}.0;
    vec3 edgeColor = uRopeColor[line];
    vec3 heart = uRopeCore[line];
    float intensity = uRopeLight[line];
    float nickAt = uRopeNick[line];
    float owner = uRopeOf[line];
    float side = abs(vSide);
    float pixel = max(fwidth(vSide), 0.0001);
    vec3 light;
    float cover;
    if (along < 1.5 && owner > 2.5) {
      // An enemy's: two hot wires with a dark channel between them. No lay, no pale heart.
      float edge = 1.0 - smoothstep(0.82 - pixel * 0.5, 0.82 + pixel * 0.5, side);
      float channel = 1.0 - smoothstep(0.34 - pixel * 0.5, 0.34 + pixel * 0.5, side);
      float rim = 1.0 - smoothstep(max(0.86, 1.0 - pixel), 1.0, side);
      light = edgeColor * intensity * edge * (1.0 - channel * 0.92)
        + vec3(0.006, 0.019, 0.028) * rim * 0.62 * (1.0 - edge);
      cover = mix(rim * 0.62, 1.0, edge);
    } else if (along < 1.5) {
      // Pale core inside MASSLINE_CABLE_CORE_SCREEN_FRACTION of the strip, blue either side, then a
      // dark rim that keeps the cord readable over bright plate. Each edge is one pixel soft.
      float core = 1.0 - smoothstep(0.40 - pixel * 0.5, 0.40 + pixel * 0.5, side);
      float edge = 1.0 - smoothstep(0.54 - pixel * 0.5, 0.54 + pixel * 0.5, side);
      float rim = 1.0 - smoothstep(max(0.72, 1.0 - pixel), 1.0, side);
      // The lay: pale strand, blue groove, slanting round the cord. It is what makes this a rope and
      // not a beam. Too fine for the pixels it averages out instead of crawling.
      float span = along * uRopeSpan[line];
      float turn = span / 2.2 + vSide * 0.55;
      float groove = mix(smoothstep(0.1, 0.9, abs(fract(turn) - 0.5) * 2.0), 0.5,
        smoothstep(0.5, 0.9, fwidth(turn))) * mix(0.9, 0.75, uRopePull[line]);
      float away = (along - nickAt) / 0.022;
      float nick = nickAt < 0.0 ? 0.0 : exp(-away * away);
      // A working ship's line is banded, light and dark by turns.
      float bands = abs(fract(span / 12.0) - 0.5) * 4.0 - 1.0;
      float taped = owner < 1.5 ? 1.0
        : mix(0.3, 1.0, smoothstep(-1.0, 1.0, bands / max(fwidth(span) * 0.45, 0.05)));
      light = mix(edgeColor * edge, mix(heart, edgeColor, groove), core)
        * intensity * (1.0 - groove * 0.55) * taped
        + vec3(1.0) * nick * edge * 2.6;
      cover = mix(rim * 0.62, 1.0, edge);
      // Hot copper runs up the tow as the gap closes. A double ferrule
      // separates cold cable from hot. When the burn reaches the winch the
      // entire line takes warning stripes, even with motion and bloom off.
      if (line == 0 && uRopeHeat.x >= 0.0) {
        float cut = uRopeHeat.x;
        float d = (along - cut) * uRopeSpan[0];
        float aa = clamp(fwidth(span), 0.35, 1.5);
        float hot = cut == 0.0 ? 1.0 : smoothstep(-aa, aa, d);
        float ridge = abs(fract(span / 8.5 + vSide * 0.22) - 0.5);
        float hatch = 1.0 - smoothstep(0.10, 0.22, ridge);
        float alarm = cut == 0.0 ? 1.0 : 0.0;
        vec3 jacket = mix(vec3(1.0, 0.32, 0.035), vec3(1.0, 0.054, 0.012), alarm);
        float stripe = mix(1.0, 0.13, hatch * max(alarm, uRopeHeat.y * 0.65));
        vec3 copper = (jacket * edge + vec3(0.52, 0.26, 0.07) * core * (1.0 - groove))
                    * stripe * intensity * (1.12 + uRopeHeat.y * 0.42);
        float stop = cut > 0.0 ? 1.0 - smoothstep(0.52, 0.52 + aa, abs(abs(d) - 1.7)) : 0.0;
        light = mix(light, copper, hot) + vec3(1.0, 0.93, 0.64) * stop * edge * intensity * 1.8;
      }
      // The rim itself: near-black navy, never pure black.
      light += vec3(0.006, 0.019, 0.028) * rim * 0.62 * (1.0 - edge);
    } else if (along < 3.5) {
      vec2 at = vec2((along - 2.5) * 2.0, vSide);
      float body = max(0.0, 1.0 - dot(at, at));
      light = mix(edgeColor, heart, body * 0.45) * intensity * body * 0.8;
      cover = body * 0.35;
    } else if (along < 5.5) {
      float body = (1.0 - side) * (5.0 - along);
      light = mix(edgeColor, heart, 0.25) * intensity * body;
      cover = body * 0.5;
    } else if (along < 7.5) {
      vec2 at = vec2((along - 6.5) * 2.0, vSide);
      float body = max(0.0, 1.0 - dot(at, at));
      float bite = nickAt < 0.0 ? 0.0 : smoothstep(0.86, 1.0, nickAt);
      light = mix(edgeColor * body, heart, body * body) * intensity * body * (0.9 + bite * 1.4);
      cover = body * 0.7;
    } else if (along < 9.5) {
      // A thorn: solid to its point, with the cord's dark rim.
      float body = 1.0 - smoothstep(0.62 - pixel * 0.5, 0.62 + pixel * 0.5, side);
      light = edgeColor * intensity * body;
      cover = mix((1.0 - side) * 0.8, 1.0, body);
    } else {
      // A train of short wavefronts runs from the keel to the grasp.
      // The first nick announces a rising load; the continuing current
      // follows the actual energy stored and the release solution.
      float u = along - 10.0;
      float body = max(0.0, 1.0 - side * side);
      float fade = min(1.0, 6.0 * min(u, 1.0 - u));
      float arrival = abs(fract(u - uRopeFlow.x + 0.5) - 0.5);
      float crest = (1.0 - smoothstep(0.0, 0.108, arrival)) * uRopeFlow.y;
      float nick = nickAt < 0.0 ? 0.0 : 1.0 - smoothstep(0.0, 0.057, abs(u - nickAt));
      float surge = max(crest, nick);
      float thread = body * fade;
      light = mix(edgeColor, heart, 0.19 * body + 0.66 * surge)
        * intensity * thread * (0.84 + 0.81 * uRopePull[line] + 1.54 * surge);
      cover = thread * (0.48 + 0.28 * surge);
    }
    if (cover < 0.004) discard;
    // Premultiplied: the light adds, the cover darkens what is behind it.
    gl_FragColor = vec4(light, cover) * uRopeCover[line];
  }
`;

const each = (make) => ({ value: Array.from({ length: ROPE_LINES }, make) });

export function createMasslineRopeMaterial() {
  return new THREE.ShaderMaterial({
    name: 'sf-tether-core',
    uniforms: {
      uRopeColor: each(() => new THREE.Color(MASSLINE_CABLE_BLUE)),
      uRopeCore: each(() => new THREE.Color('#e6fdff')),
      uRopeLight: each(() => 1),
      uRopeCover: each(() => 1),
      uRopePull: each(() => 0),
      uRopeHeat: { value: new THREE.Vector2(-1, 0) },
      uRopeFlow: { value: new THREE.Vector2(0, 0) },
      uRopeSpan: each(() => 1),
      uRopeNick: each(() => -1),
      uRopeOf: each(() => ROPE_OF.PILOT),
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

/** Room for the pilot's own line. */
export function createMasslineRopeSurface() {
  return createMasslineRibbonSurface(SPANS);
}

/** Room for ROPE_LINES of everyone else's. */
export function createRopeFleetSurface() {
  return createMasslineRibbonSurface(ROPE_LINES * (SPANS + 2 + THORNS * 4));
}

// Scratch for the point on the cord a loose piece hangs from.
const at = { x: 0, y: 0, z: 0, tx: 1, tz: 0, nx: 0, ny: 0, nz: 1 };
let positions, alongs, vertex, eye, row, span, runRatio, riseRatio;

function pointOnLine(line, u, first = 1) {
  const last = line.segments;
  let i = first;
  while (i < last && line.along[i] < u) i++;
  const a = line.along[i - 1];
  const t = Math.max(0, Math.min(1, (u - a) / Math.max(1e-6, line.along[i] - a)));
  const dx = line.x[i] - line.x[i - 1], dz = line.z[i] - line.z[i - 1];
  const length = Math.hypot(dx, dz);
  at.x = line.x[i - 1] + dx * t; at.z = line.z[i - 1] + dz * t;
  at.y = line.ay + line.dy * u;
  at.tx = length ? dx / length : 1; at.tz = length ? dz / length : 0;
  faceEye(at.x, at.y, at.z, at.tx * runRatio, riseRatio, at.tz * runRatio);
  return i;
}

// Across the strip: perpendicular to its run and to the view ray, so it keeps its width in Chase.
function faceEye(x, y, z, tx, ty, tz) {
  if (!eye) {
    const run = Math.hypot(tx, tz);
    at.nx = run ? -tz / run : 1; at.ny = 0; at.nz = run ? tx / run : 0;
    return;
  }
  faceRibbonEye(at, tx, ty, tz, eye[12] - x, eye[13] - y, eye[14] - z);
}

function stationAt(index, x, y, z, half, along) {
  const p = index * 3;
  positions[p] = x + at.nx * half; positions[p + 1] = y + at.ny * half; positions[p + 2] = z + at.nz * half;
  positions[p + 3] = x - at.nx * half; positions[p + 4] = y - at.ny * half; positions[p + 5] = z - at.nz * half;
  alongs[index] = alongs[index + 1] = row + along;
}

function station(x, y, z, half, along) {
  stationAt(vertex, x, y, z, half, along);
  vertex += 2;
}

/** A round grain of the rope's own stuff, `out` world units off the cord. */
function grain(line, u, out, half, kind) {
  pointOnLine(line, u);
  const x = at.x - at.tz * out, z = at.z + at.tx * out;
  const run = half * runRatio, rise = half * riseRatio;
  const x0 = x - at.tx * run, z0 = z - at.tz * run;
  const x1 = x + at.tx * run, z1 = z + at.tz * run;
  station(x0, at.y - rise, z0, 0, kind);
  station(x0, at.y - rise, z0, half, kind);
  station(x1, at.y + rise, z1, half, kind + 1);
  station(x1, at.y + rise, z1, 0, kind + 1);
}

// Walk the cable once. Store the opposite helix one strip farther on so
// both can share the sampled tangent and phase. Only the alien moves;
// the cord, first hook and last hook stay on the physical line.
function windings(line, frame) {
  const { halfWidth, load, travel, reelRank = 0, crane } = frame;
  // More turns of thicker stock as the reel grows. Even at rank three the
  // tightest lay has six samples per turn. Leave room to see between the runs.
  const turns = Math.min(2.6, 1.05 + span / 135) + 0.4 * reelRank;
  // Under tension the helices bed into the cable. The load end stays
  // legible as a short splayed fitting even with the midpoint pulled flat.
  const slack = (1 - load) ** 2;
  const radius = halfWidth * (1.23 + 2.23 * slack + .33 * reelRank);
  const returnAt = frame.returnAt ?? -1;
  const gauge = 1 + 0.32 * reelRank;
  const other = (FILAMENT_STEPS + 1) * 2;
  let step = 1;
  for (let i = 0; i <= FILAMENT_STEPS; i++) {
    const u = i / FILAMENT_STEPS;
    step = pointOnLine(line, u, step);
    const phase = (u * turns - travel * 4 + .21 * slack * (u - u * u)) * Math.PI * 2;
    const envelope = Math.min(1, Math.min(u, 1 - u) * 6);
    // N is the screen-wide normal. N cross T is the near side of the
    // circular section, including on the rising run out from the winch.
    const near = Math.cos(phase);
    // Crane builds a stout eye at the load end. It takes up more bots as
    // the weight comes on, then closes all the way down to the real hook.
    const eyelet = crane ? Math.max(0, 1 - Math.abs(u - 0.79) * 5) * (0.65 + load) : 0;
    const claw = Math.max(0, 1 - Math.abs(u - .894) * 9) * (.37 + load * .64);
    const wave = Math.max(0, 1 - Math.abs(u - returnAt) * 6);
    const r = Math.min(span * .065, radius + halfWidth * (eyelet + claw + 1.42 * wave * wave)) * envelope;
    const across = Math.sin(phase) * r;
    const depth = near * r;
    const { x, y, z, tx, tz, nx, ny, nz } = at;
    const dx = nx * across + (ny * tz * runRatio - nz * riseRatio) * depth;
    const dy = ny * across + (nz * tx - nx * tz) * runRatio * depth;
    const dz = nz * across + (nx * riseRatio - ny * tx * runRatio) * depth;
    const width = halfWidth * envelope * (gauge * (.75 + .25 * slack) + 1.6 * eyelet + .36 * claw + .45 * wave);
    // A slimmer back half lets the pale central cord occlude the return
    // even though all three spans are in the same transparent draw.
    stationAt(vertex + other, x + dx, y + dy, z + dz, width * (0.25 + 0.15 * near), 10 + u);
    station(x - dx, y - dy, z - dz, width * (0.25 - 0.15 * near), 10 + u);
  }
  vertex += other;
}

// Four loose grains assemble into two pairs of swept wings. They swim back
// towards the winch against the outgoing lay. Cheese Wire opens the flanks
// into blades when the rope is working. Same four stations per grain, with
// the filament's light, so the charge can run straight through them.
function returnWings(line, frame, midReach) {
  const { halfWidth, drift, travel, cutting } = frame;
  for (let i = 0; i < GRAINS / 2; i++) {
    const u = 1 - ((0.25 + i * 0.5 + drift * 0.17 + travel * 1.6) % 1);
    pointOnLine(line, u);
    const { x, y, z, tx, tz, nx, ny, nz } = at;
    const reach = eye ? Math.hypot(eye[12] - x, eye[13] - y, eye[14] - z) : 1;
    const scale = Math.max(0.3, Math.min(3, (reach / Math.max(1e-6, midReach)) ** 0.8));
    const w = Math.min(halfWidth * scale, span * 0.025) * Math.min(1, Math.min(u, 1 - u) * 7);
    const step = runRatio * w, dx = tx * step, dy = riseRatio * w, dz = tz * step;
    const along = 10 + u;
    for (let side = -1; side <= 1; side += 2) {
      const wing = side * w * (cutting ? 3.3 : 1.95);
      const tip = cutting ? wing * 1.27 : 0;
      station(x - dx * 2, y - dy * 2, z - dz * 2, 0, along);
      station(x - dx + nx * wing * 0.66, y - dy + ny * wing * 0.66, z - dz + nz * wing * 0.66, w, along);
      station(x + dx + nx * wing, y + dy + ny * wing, z + dz + nz * wing, w * 0.76, along);
      station(x + dx * 3 + nx * tip, y + dy * 3 + ny * tip, z + dz * 3 + nz * tip, 0, along);
    }
  }
}

/** Thorns down both sides, swept back from the catch. They keep their places as the line pays out. */
function thorns(line, halfWidth) {
  const length = halfWidth * 5.5;
  for (let i = 0; i < THORNS; i++) {
    const from = THORN_GAP_WU * (i + 0.6);
    // The last one grows out of the hull as the line runs out, never popping.
    const grown = Math.min(1, (span - from) / THORN_GAP_WU);
    if (grown <= 0) return;
    pointOnLine(line, 1 - from / span);
    const { x, y, z, tx, tz } = at;
    const sideways = i % 2 ? -1 : 1;
    const run = -runRatio * 0.64, dy = -riseRatio * 0.64;
    const dx = tx * run - tz * 0.77 * sideways, dz = tz * run + tx * 0.77 * sideways;
    faceEye(x, y, z, dx, dy, dz);
    const tipY = y + dy * length * grown;
    const tipX = x + dx * length * grown, tipZ = z + dz * length * grown;
    station(x, y, z, 0, 8);
    station(x, y, z, halfWidth * 1.15 * grown, 8);
    station(tipX, tipY, tipZ, halfWidth * 0.12, 9);
    station(tipX, tipY, tipZ, 0, 9);
  }
}

/** The fixed scatter of piece `i`, lane `k`: 0..1, the same every run. */
const scatter = (i, k) => {
  const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/** Write the pilot's line, the only one on its surface. `frame` is as for addRope. */
export function writeMasslineRope(surface, line, frame, cameraWorld = null) {
  beginRopes(surface, cameraWorld);
  addRope(line, frame);
  endRopes(surface);
  return surface;
}

export function beginRopes(surface, cameraWorld = null) {
  ({ positions, along: alongs } = surface);
  vertex = 0;
  eye = cameraWorld;
}

/**
 * Lay one more rope on the open surface, as line `index`.
 *
 * `frame`: halfWidth of the cord strip, load 0..1, fray 0..1, the `drift` clock and the `travel` the
 * grains have made along the cord. With motion reduced both stand still and the grains just hang.
 * `of` is whose it is: only the pilot's has grains and only an enemy's has thorns. `plain` is the pilot's
 * before the living pointer is found: the bare cord.
 */
export function addRope(line, frame, index = 0) {
  const segments = Math.min(line.segments, MASSLINE_CABLE_SEGMENT_CAPACITY);
  // The horizontal arc is sampled at constant slope. All loose ends,
  // windings and barbs use the same true distance as the cord.
  span = line.dy ? Math.hypot(line.length, line.dy) : line.length;
  runRatio = span ? line.length / span : 1;
  riseRatio = span ? line.dy / span : 0;
  row = index * LINE_STRIDE;
  const { halfWidth, load, fray, drift, travel, of = ROPE_OF.PILOT, plain = false } = frame;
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
    // Carry the strip over from the line before it unseen.
    if (i === 0 && vertex > 0) station(x, y, z, 0, 0);
    station(x, y, z, half, line.along[i]);
  }
  station(line.x[segments], line.ay + line.dy, line.z[segments], 0, 1);

  // Loose stuff wanders wide of a slack rope. Load draws it in against the cord and along to the catch.
  const bonded = of === ROPE_OF.PILOT && !plain;
  if (bonded) windings(line, frame);
  const paired = bonded && (frame.reelRank || frame.hummingbird || frame.wire);
  if (paired) returnWings(line, frame, midReach);
  const wide = 5.2 - 4.4 * Math.min(1, load * 1.6);
  for (let i = 0; bonded && !paired && i < GRAINS; i++) {
    const a = scatter(i, 1), b = scatter(i, 2);
    const u = (a + travel * (0.6 + b * 0.8)) % 1;
    const sway = Math.sin(drift * (0.5 + b) + a * 40);
    const out = (b < 0.5 ? -1 : 1) * wide * (0.25 + scatter(i, 3) * 0.75) + sway * wide * 0.16;
    // Born at one end and spent at the other, never popping.
    const life = Math.min(1, Math.min(u, 1 - u) * 9);
    const collect = u + load * .72 * u * (1 - u);
    grain(line, collect, out, halfWidth * (0.34 + 0.4 * scatter(i, 4)) * life, 2);
  }
  // The bite: where the cord takes hold of the body.
  if (of !== ROPE_OF.PILOT) grain(line, 1, 0, half * (2 + load * 0.9), 6);
  if (of === ROPE_OF.ENEMY) thorns(line, halfWidth);

  if (fray > 0) {
    const open = fray * STRANDS;
    for (let i = 0; i < open; i++) {
      const grown = Math.min(1, open - i);
      const root = 0.14 + 0.72 * ((i * 0.382 + 0.31) % 1);
      const sideways = i % 2 ? -1 : 1;
      const length = Math.min(span * 0.13, 7 + scatter(i, 5) * 6) * grown;
      const quiver = Math.sin(drift * 23 + i * 2.1) * 0.12;
      pointOnLine(line, root);
      const { x, y, z, tx, tz } = at;
      station(x, y, z, 0, 4);
      for (let k = 0; k <= STRAND_SPANS; k++) {
        const u = k / STRAND_SPANS;
        const lift = sideways * length * (0.52 + quiver) * u * u;
        const forward = length * (u - 0.3 * u * u);
        const along = forward * runRatio;
        station(x + tx * along - tz * lift, y + riseRatio * forward, z + tz * along + tx * lift,
          halfWidth * 0.5 * (1 - 0.7 * u), 4 + u);
      }
      const v = vertex * 3 - 6;
      station((positions[v] + positions[v + 3]) / 2, (positions[v + 1] + positions[v + 4]) / 2, (positions[v + 2] + positions[v + 5]) / 2, 0, 5);
    }
  }

}

export function endRopes(surface) {
  surface.vertexCount = vertex;
  surface.indexCount = Math.max(0, vertex / 2 - 1) * 6;
  surface.geometry.setDrawRange(0, surface.indexCount);
  commitMasslineSurface(surface);
}
