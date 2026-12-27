// Pure Massline swing-trace state and geometry writes.
//
// While a tethered body is being swung, this module keeps a small ring buffer of where that body
// has just been (world XZ) and writes a fading luminous ribbon through those positions. It is the
// swing's TRAIL — the arc the flail head has already swept — which is a different object from the
// release annulus (the predictor's "if you cut now" ring) and from any projectile trail.
//
// The module deliberately owns no Three.js objects and reads no GameState directly. The VFX
// adapter supplies presented anchor positions each frame and binds the returned typed arrays to a
// BufferGeometry once at init. Simulation, physics, and tether ownership stay with their modules.

import { finite } from '../core/math.js';
import { HAUL } from '../data/haul.js';

const MAX_INDEXED_QUADS = 16383; // 4 vertices each, the Uint16 index ceiling.
/** Longest straight piece of the drawn arc, and the most it may turn in one. */
const CURVE_STEP_WU = 6;
const CURVE_STEP_RAD = 0.05;
const CURVE_STEPS_MAX = 16;

export const MASSLINE_SWING_TRACE_CAPACITY = 96;
/** Two quads (left and right of the spine) for each drawn piece of the arc. */
export const MASSLINE_SWING_TRACE_QUADS = 512;
export const MASSLINE_SWING_TRACE_LIFE_S = 1.35;   // how long a swept point stays luminous
export const MASSLINE_SWING_TRACE_MIN_STEP_WU = 0.9; // ignore micro-samples; the trail is a sweep
/** How far apart the kept places are. The newest one rides on the body until it is this far from the last. */
export const MASSLINE_SWING_TRACE_KEEP_STEP_WU = 4;
/** The trail is gone after half a turn, whatever its age. */
export const MASSLINE_SWING_TRACE_REACH_RAD = Math.PI;
// Speed around the pilot. Too slow to break a ship leaves nothing; a real swing leaves the whole trail,
// and the more there is aboard the less speed that takes, because a full haul is slower.
const SWING_FROM_WU_S = HAUL.breakSpeed;
const SWING_FULL_WU_S = 120;
const SWING_FULL_LADEN_WU_S = 68;
// How fast the trail follows a change, a second: the light in a tenth, the weight in a third.
const LIGHT_RATE = 20;
const WEIGHT_RATE = 6;

// PIC-29 — the fade after tether:releaseRated takes the grade the cadence law already named.
// The swing itself is the Line's cyan and heats to orange with the wrecks aboard. 'messy' is that
// law's bottom band; 'rough' is the same fade so a payload that says rough matches it.
// No particles, and the rating thresholds are not touched here.
export const SWING_TRACE_GRADE_COLOR = Object.freeze({
  razor: Object.freeze({ r: 0.522, g: 0.914, b: 0.792 }),
  clean: Object.freeze({ r: 0.663, g: 0.910, b: 0.816 }),
  good: Object.freeze({ r: 0.486, g: 0.894, b: 1 }),
  messy: Object.freeze({ r: 0.93, g: 0.42, b: 0.18 }),
  rough: Object.freeze({ r: 0.93, g: 0.42, b: 0.18 }),
});

// Linear light, so a pale value here is paler still on the screen. Half laden is violet: a straight mix of the
// Rope's blue and orange is tan.
const SWING_TRACE_NEUTRAL = Object.freeze({ r: 0.2, g: 0.72, b: 1 });
const SWING_TRACE_WARM = Object.freeze({ r: 0.75, g: 0.2, b: 1 });
const SWING_TRACE_HOT = Object.freeze({ r: 1, g: 0.24, b: 0.04 });

/** How hot the arc is: the Rope's own blue with nothing aboard, orange with a full haul. */
export function swingTraceHeat(aboard, cap = HAUL.cap) {
  return clamp01(finite(aboard) / cap);
}

/** Only motion across the line loads the sweep. A straight climb on a vertical line is a tow. */
export function swingOrbitSpeed(source, target) {
  const x = target.pos.x - source.pos.x, z = target.pos.z - source.pos.z;
  const y = finite(target.pos.y) - finite(source.pos.y);
  const vx = finite(target.vel.x) - finite(source.vel?.x);
  const vy = finite(target.vel.y) - finite(source.vel?.y);
  const vz = finite(target.vel.z) - finite(source.vel?.z);
  const span2 = x * x + y * y + z * z;
  if (span2 < 1e-12) return 0;
  const a = y * vz - z * vy, b = z * vx - x * vz, c = x * vy - y * vx;
  return Math.sqrt((a * a + b * b + c * c) / span2);
}

/** How much of the trail a body leaves at this speed around the pilot: 0 on a tow, 1 in a swing. */
export function swingTraceStrength(speed, heat = 0) {
  const full = SWING_FULL_WU_S + (SWING_FULL_LADEN_WU_S - SWING_FULL_WU_S) * clamp01(heat);
  const t = clamp01((finite(speed, 0) - SWING_FROM_WU_S) / (full - SWING_FROM_WU_S));
  return t * t * (3 - 2 * t);
}

/** How wide it is at the body: half of a bare one, and wider with every wreck on it. */
export function swingTraceWidth(radius, heat) {
  return clamp(finite(radius) * 0.45, 5, 10) + 9 * clamp01(heat);
}

/**
 * Seconds a swept point stays lit. A full haul swings at a third of a bare rock's speed and still leaves a longer
 * trail, but one stopped by a hit does not leave it hanging there: the time runs out with the swing.
 */
export function swingTraceLife(heat, strength = 1) {
  return 0.5 + 1.7 * clamp01(heat) * clamp01(strength);
}

/**
 * Which body on the pilot's Rope carries how many wrecks, as the page has heard it. The body's own weight cannot
 * tell: the haul only makes a light one heavier (haulFeltMass), so a rock of 30 still weighs 30 with eight aboard.
 */
export function createSwingHaul() {
  return { coreId: null, count: 0 };
}

export function clearSwingHaul(haul) {
  haul.coreId = null;
  haul.count = 0;
}

const heldNow = (haul, p) => { haul.coreId = p.coreId; haul.count = p.count; };
const endedNow = (haul, p) => { if (p.coreId === haul.coreId) clearSwingHaul(haul); };

/** Keeps that note up to date from the haul's own events. */
export const SWING_HAUL_EVENTS = Object.freeze({
  'haul:grew': heldNow,
  'haul:caught': heldNow,
  // Says how many came off, and only the haul on the Rope sheds.
  'haul:shed': (haul, p) => { haul.count = Math.max(0, haul.count - p.count); },
  'haul:burst': endedNow,
  'haul:dropped': endedNow,
  // The ship that carried it broke, and the Rope kept hold of its wreck.
  'tether:rebound': (haul, p, pilotId) => {
    if (p.ownerId === pilotId && haul.coreId != null && p.previousTargetId === haul.coreId) haul.coreId = p.targetId;
  },
});

/** One picture of the swing: ease the trail's weight and light toward what the body on the Rope is now. */
export function followSwing(trace, dt, haul, targetId, speed) {
  const heat = swingTraceHeat(haul.coreId === targetId ? haul.count : 0);
  trace.heat += (heat - trace.heat) * (1 - Math.exp(-WEIGHT_RATE * dt));
  // A hit can stop the swing dead: the trail thins out into it and is not cut off.
  trace.strength += (swingTraceStrength(speed, trace.heat) - trace.strength) * (1 - Math.exp(-LIGHT_RATE * dt));
}

export function swingTraceGradeColor(classification) {
  if (classification === 'razor' || classification === 'clean' || classification === 'good') {
    return SWING_TRACE_GRADE_COLOR[classification];
  }
  if (classification === 'messy' || classification === 'rough') return SWING_TRACE_GRADE_COLOR.rough;
  return null;
}

/** Allocate once at VFX init. Never call from the frame update. */
export function createMasslineSwingTrace(sampleCapacity = MASSLINE_SWING_TRACE_CAPACITY) {
  const capacity = clampInteger(sampleCapacity, 8, 512);
  return {
    capacity,
    // Ring buffer of world XYZ samples, oldest → head.
    xs: new Float32Array(capacity),
    ys: new Float32Array(capacity),
    zs: new Float32Array(capacity),
    times: new Float32Array(capacity),
    heats: new Float32Array(capacity), // how laden it was when that point was swept (swingTraceHeat)
    strengths: new Float32Array(capacity), // how much of a swing it was there (swingTraceStrength)
    dirX: new Float32Array(capacity), // unit heading of the body there, 0,0 when it had none
    dirY: new Float32Array(capacity),
    dirZ: new Float32Array(capacity),
    head: 0,        // next write slot (oldest sample once full)
    count: 0,
    targetId: null, generation: null,
    releaseColor: null,
    fade: 0,        // 1 while sampling; decays after release so the arc dissolves, not pops
    heat: 0,        // how laden and how lit it is now, eased (followSwing)
    strength: 0,
  };
}

/** Forget a previous tether's trail. Called on latch/release/break/sector change. */
export function resetMasslineSwingTrace(trace) {
  if (!trace) return trace;
  trace.head = 0;
  trace.count = 0;
  trace.targetId = null;
  trace.generation = null;
  trace.releaseColor = null;
  trace.fade = 0;
  trace.heat = 0;
  trace.strength = 0;
  return trace;
}

/**
 * Record the attached body's presented world position for this picture, and which way it was going
 * (`vx`, `vy`, `vz`), so the arc between two pictures can be laid along its real path. The newest record
 * stays on the body and is only kept once it is a step away from the one before it, so a fast
 * screen does not fill the ring with a shorter trail than a slow one.
 */
export function pushMasslineSwingSample(trace, x, z, timeS, heat = 0, strength = 1, vx = 0, vz = 0, y = 0, vy = 0) {
  if (!trace || !Number.isFinite(x) || !Number.isFinite(z)) return trace;
  const { capacity } = trace;
  let slot = trace.head;
  y = finite(y);
  if (trace.count > 0) {
    const last = (trace.head + capacity - 1) % capacity;
    if (trace.count > 1) {
      const kept = (last + capacity - 1) % capacity;
      if (squareDistance(trace, kept, trace.xs[last], trace.zs[last], trace.ys[last])
        < MASSLINE_SWING_TRACE_KEEP_STEP_WU * MASSLINE_SWING_TRACE_KEEP_STEP_WU) slot = last;
    } else if (squareDistance(trace, last, x, z, y) < MASSLINE_SWING_TRACE_MIN_STEP_WU * MASSLINE_SWING_TRACE_MIN_STEP_WU) {
      trace.times[last] = finite(timeS, 0); // it has not left the first place yet
      return trace;
    }
  }
  const speed = Math.hypot(finite(vx), finite(vz), finite(vy));
  trace.xs[slot] = x;
  trace.ys[slot] = y;
  trace.zs[slot] = z;
  trace.times[slot] = finite(timeS, 0);
  trace.heats[slot] = clamp01(heat);
  trace.strengths[slot] = clamp01(strength);
  trace.dirX[slot] = speed > 1 ? finite(vx) / speed : 0;
  trace.dirY[slot] = speed > 1 ? finite(vy) / speed : 0;
  trace.dirZ[slot] = speed > 1 ? finite(vz) / speed : 0;
  if (slot === trace.head) {
    trace.head = (trace.head + 1) % capacity;
    if (trace.count < capacity) trace.count += 1;
  }
  return trace;
}

function squareDistance(trace, slot, x, z, y) {
  const dx = x - trace.xs[slot], dz = z - trace.zs[slot];
  const dy = y - trace.ys[slot];
  return dx * dx + dy * dy + dz * dz;
}

/** Allocate the indexed quad pool. Indices are fixed; only positions/colors/draw count move. */
export function createMasslineSwingTraceGeometry(segmentCapacity = MASSLINE_SWING_TRACE_QUADS) {
  const capacity = clampInteger(segmentCapacity, 8, MAX_INDEXED_QUADS);
  const positions = new Float32Array(capacity * 4 * 3);
  const colors = new Float32Array(capacity * 4 * 3);
  const indices = new Uint16Array(capacity * 6);
  for (let segment = 0; segment < capacity; segment += 1) {
    const vertex = segment * 4;
    const offset = segment * 6;
    indices[offset] = vertex;
    indices[offset + 1] = vertex + 1;
    indices[offset + 2] = vertex + 2;
    indices[offset + 3] = vertex + 1;
    indices[offset + 4] = vertex + 3;
    indices[offset + 5] = vertex + 2;
  }
  return { segmentCapacity: capacity, positions, colors, indices, indexCount: 0 };
}

const place = () => ({ x: 0, y: 0, z: 0, time: 0, heat: 0, strength: 0, dirX: 0, dirY: 0, dirZ: 0 });
const _new = place(), _old = place();
const station = () => ({ x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, half: 0, r: 0, g: 0, b: 0 });
let _near = station(), _far = station();
// The piece being drawn: its two ends' Hermite tangents, newest end first, and the look it is drawn with.
const _curve = { m1x: 0, m1y: 0, m1z: 0, m2x: 0, m2y: 0, m2z: 0, turn: 0 };
const _edge = { x: 0, y: 0, z: 0, ex: 0, ey: 1, ez: 0 };
const _look = { nowS: 0, lifeS: 1, reach: 1, width: 1, gain: 0, grade: null, hot: 1 };

function readSample(trace, k, out) {
  const i = (trace.head - 1 - k + trace.capacity * 2) % trace.capacity;
  out.x = trace.xs[i]; out.y = trace.ys[i]; out.z = trace.zs[i];
  out.time = trace.times[i]; out.heat = trace.heats[i]; out.strength = trace.strengths[i];
  out.dirX = trace.dirX[i]; out.dirY = trace.dirY[i]; out.dirZ = trace.dirZ[i];
  return out;
}

/** The unit way back along the path at a place, or along the straight line where the body's own heading says nothing. */
function backTangent(at, backX, backY, backZ, out, first) {
  // A heading that points away from the next place is a hit or a jump: that corner is real, so draw it.
  const along = -(at.dirX * backX + at.dirY * backY + at.dirZ * backZ);
  const x = along > 0.2 ? -at.dirX : backX, z = along > 0.2 ? -at.dirZ : backZ;
  const y = along > 0.2 ? -at.dirY : backY;
  if (first) { out.m1x = x; out.m1y = y; out.m1z = z; }
  else { out.m2x = x; out.m2y = y; out.m2z = z; }
}

/**
 * Lay the path between two places on the body's real motion: it leaves one and reaches the other along the way it
 * was going, and the tangents are as long as those of the circle that turns by that much, so a steady swing is exact
 * however few pictures a second it was seen in.
 */
function layCurve(a, b, chord) {
  const backX = (b.x - a.x) / chord, backY = (b.y - a.y) / chord, backZ = (b.z - a.z) / chord;
  backTangent(a, backX, backY, backZ, _curve, true);
  backTangent(b, backX, backY, backZ, _curve, false);
  const dot = Math.max(-1, Math.min(1, _curve.m1x * _curve.m2x + _curve.m1y * _curve.m2y + _curve.m1z * _curve.m2z));
  _curve.turn = Math.acos(dot);
  const length = chord * 2 / (1 + Math.sqrt((1 + dot) / 2));
  _curve.m1x *= length; _curve.m1y *= length; _curve.m1z *= length;
  _curve.m2x *= length; _curve.m2y *= length; _curve.m2z *= length;
}

/** One station on that curve, `t` from its newer end to its older one. Returns how much of the trail is left there. */
function writeStation(a, b, t, swept, to) {
  const { m1x, m1y, m1z, m2x, m2y, m2z, turn } = _curve;
  const t2 = t * t, t3 = t2 * t;
  const h1 = 2 * t3 - 3 * t2 + 1, h2 = t3 - 2 * t2 + t, h3 = 3 * t2 - 2 * t3, h4 = t3 - t2;
  to.x = h1 * a.x + h2 * m1x + h3 * b.x + h4 * m2x;
  to.y = h1 * a.y + h2 * m1y + h3 * b.y + h4 * m2y;
  to.z = h1 * a.z + h2 * m1z + h3 * b.z + h4 * m2z;
  const d1 = 6 * t2 - 6 * t, d2 = 3 * t2 - 4 * t + 1, d4 = 3 * t2 - 2 * t;
  const dx = d1 * (a.x - b.x) + d2 * m1x + d4 * m2x;
  const dy = d1 * (a.y - b.y) + d2 * m1y + d4 * m2y;
  const dz = d1 * (a.z - b.z) + d2 * m1z + d4 * m2z;
  // Give both cameras the same readable spine. A pass directly down the eye
  // line borrows the last edge, without flipping the strip as it passes.
  const e = _edge;
  let x = dy * e.ez - dz * e.ey, y = dz * e.ex - dx * e.ez, z = dx * e.ey - dy * e.ex;
  const length2 = x * x + y * y + z * z;
  if (length2 > 1e-8) {
    const scale = (x * e.x + y * e.y + z * e.z < 0 ? -1 : 1) / Math.sqrt(length2);
    x *= scale; y *= scale; z *= scale;
  } else if (e.x || e.y || e.z) {
    x = e.x; y = e.y; z = e.z;
  } else {
    const len = Math.hypot(e.ex, e.ey);
    x = len ? e.ey / len : 1; y = len ? -e.ex / len : 0; z = 0;
  }
  e.x = to.nx = x; e.y = to.ny = y; e.z = to.nz = z;
  const age = (_look.nowS - (a.time + (b.time - a.time) * t)) / _look.lifeS;
  const left = clamp01(1 - Math.max(age, (swept + turn * t) / _look.reach));
  to.half = _look.width * 0.5 * Math.sqrt(left);
  const heat = a.heat + (b.heat - a.heat) * t;
  const g = left * left * _look.gain * (a.strength + (b.strength - a.strength) * t) * (1 + 0.8 * heat);
  const from = heat < 0.5 ? SWING_TRACE_NEUTRAL : SWING_TRACE_WARM, into = heat < 0.5 ? SWING_TRACE_WARM : SWING_TRACE_HOT;
  const u = heat < 0.5 ? heat * 2 : heat * 2 - 1;
  to.r = from.r + (into.r - from.r) * u;
  to.g = from.g + (into.g - from.g) * u;
  to.b = from.b + (into.b - from.b) * u;
  const { grade } = _look;
  if (grade) {
    const keep = heat * _look.hot;
    to.r = grade.r + (to.r - grade.r) * keep;
    to.g = grade.g + (to.g - grade.g) * keep;
    to.b = grade.b + (to.b - grade.b) * keep;
  }
  to.r *= g; to.g *= g; to.b *= g;
  return left;
}

/**
 * Write the fading sweep as ONE ribbon: the body's own path, joined edge to edge, widest and
 * brightest at the body, dark at both edges, and narrowing to nothing with age or half a turn
 * behind it, whichever comes first. World-space XYZ writes; the caller shifts them into the render frame.
 */
export function writeMasslineSwingTraceGeometry(out, trace, opts) {
  if (!out) return out;
  out.indexCount = 0;
  if (!out.segmentCapacity || !trace || trace.count < 2) return out;
  const fade = clamp01(opts && opts.fade);
  if (!(fade > 0)) return out;
  const y = finite(opts.y, 1.35);
  const eye = opts.eye;
  _edge.ex = finite(eye?.[8]); _edge.ey = finite(eye?.[9], 1); _edge.ez = finite(eye?.[10]);
  _edge.x = _edge.y = _edge.z = 0;
  const released = trace.releaseColor;
  _look.nowS = finite(opts.nowS, 0);
  _look.lifeS = Math.max(0.05, finite(opts.lifeS, MASSLINE_SWING_TRACE_LIFE_S));
  _look.reach = Math.max(0.1, finite(opts.reachRad, MASSLINE_SWING_TRACE_REACH_RAD));
  _look.width = Math.max(0.2, finite(opts.width, 2.6));
  _look.gain = fade * clamp01(opts.brightness != null ? opts.brightness : 0.4);
  // Let go, and the heat runs out of it into the colour of the grade.
  _look.grade = released;
  _look.hot = fade;

  // Newest to oldest, so a full buffer keeps the freshest arc when capacity clips.
  let quads = 0, swept = 0;
  for (let k = 0; k < trace.count - 1; k += 1) {
    const a = readSample(trace, k, _new), b = readSample(trace, k + 1, _old);
    const chord = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (chord < 1e-4) continue;
    layCurve(a, b, chord);
    const { turn } = _curve;
    // A tow leaves nothing; what was swung before it still fades on behind.
    if (a.strength > 0 || b.strength > 0) {
      const steps = Math.max(1, Math.min(CURVE_STEPS_MAX, Math.ceil(Math.max(chord / CURVE_STEP_WU, turn / CURVE_STEP_RAD))));
      let left = writeStation(a, b, 0, swept, _near);
      for (let step = 1; step <= steps && left > 0; step += 1) {
        if (quads + 2 > out.segmentCapacity) break;
        left = writeStation(a, b, step / steps, swept, _far);
        writeHalf(out, quads, _near, _far, y, 1);
        writeHalf(out, quads + 1, _near, _far, y, -1);
        quads += 2;
        const next = _near; _near = _far; _far = next;
      }
      if (!(left > 0) || quads + 2 > out.segmentCapacity) break;
    }
    swept += turn;
  }
  out.indexCount = quads * 6;
  return out;
}

/** One side of one piece: a dark outer edge and a lit spine at both ends. */
function writeHalf(out, quad, near, far, y, side) {
  const { positions, colors } = out;
  let o = quad * 12;
  for (let end = 0; end < 2; end += 1) {
    const s = end === 0 ? near : far;
    positions[o] = s.x + s.nx * s.half * side; positions[o + 1] = y + s.y + s.ny * s.half * side; positions[o + 2] = s.z + s.nz * s.half * side;
    colors[o] = 0; colors[o + 1] = 0; colors[o + 2] = 0;
    positions[o + 3] = s.x; positions[o + 4] = y + s.y; positions[o + 5] = s.z;
    colors[o + 3] = s.r; colors[o + 4] = s.g; colors[o + 5] = s.b;
    o += 6;
  }
}

function clamp01(value) {
  return clamp(value, 0, 1);
}
function clamp(value, min, max) {
  return Math.max(min, Math.min(max, finite(value, min)));
}
function clampInteger(value, min, max) {
  return Math.max(min, Math.min(max, Math.trunc(finite(value, min))));
}
