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

const MAX_INDEXED_QUADS = 16383; // 4 vertices each, the Uint16 index ceiling.
/** Longest straight piece of the drawn arc. A body sampled 20 times a second still leaves a curve. */
const CURVE_STEP_WU = 5;
const CURVE_STEPS_MAX = 8;

export const MASSLINE_SWING_TRACE_CAPACITY = 96;
/** Two quads (left and right of the spine) for each drawn piece of the arc. */
export const MASSLINE_SWING_TRACE_QUADS = 512;
export const MASSLINE_SWING_TRACE_LIFE_S = 1.35;   // how long a swept point stays luminous
export const MASSLINE_SWING_TRACE_MIN_STEP_WU = 0.9; // ignore micro-samples; the trail is a sweep
// Below this tangential read the body is being towed, not swung — no arc to show.
export const MASSLINE_SWING_TRACE_MIN_TANGENTIAL = 12;

// PIC-29 — the fade after tether:releaseRated takes the grade the cadence law already named.
// The swing itself is the Line's cyan and heats to orange with the Line's load. 'messy' is that
// law's bottom band; 'rough' is the same fade so a payload that says rough matches it.
// No particles, and the rating thresholds are not touched here.
export const SWING_TRACE_GRADE_COLOR = Object.freeze({
  razor: Object.freeze({ r: 0.522, g: 0.914, b: 0.792 }),
  clean: Object.freeze({ r: 0.663, g: 0.910, b: 0.816 }),
  good: Object.freeze({ r: 0.486, g: 0.894, b: 1 }),
  messy: Object.freeze({ r: 0.93, g: 0.42, b: 0.18 }),
  rough: Object.freeze({ r: 0.93, g: 0.42, b: 0.18 }),
});

const SWING_TRACE_NEUTRAL = Object.freeze({ r: 0.49, g: 0.89, b: 1 });
const SWING_TRACE_HOT = Object.freeze({ r: 1, g: 0.4, b: 0.13 });

/** How hot the arc is for a Line load: the Line itself turns amber at 0.55. */
export function swingTraceHeat(load) {
  const t = clamp01((finite(load, 0) - 0.35) / 0.4);
  return t * t * (3 - 2 * t);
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
    // Ring buffer of world XZ samples, oldest → head.
    xs: new Float32Array(capacity),
    zs: new Float32Array(capacity),
    times: new Float32Array(capacity),
    heats: new Float32Array(capacity), // the Line's heat when that point was swept
    head: 0,        // next write slot (oldest sample once full)
    count: 0,
    targetId: null,
    releaseColor: null,
    fade: 0,        // 1 while sampling; decays after release so the arc dissolves, not pops
  };
}

/** Forget a previous tether's trail. Called on latch/release/break/sector change. */
export function resetMasslineSwingTrace(trace) {
  if (!trace) return trace;
  trace.head = 0;
  trace.count = 0;
  trace.targetId = null;
  trace.releaseColor = null;
  trace.fade = 0;
  return trace;
}

/**
 * Record the attached body's presented world position for this frame. Purely a ring-buffer
 * write; the caller decides when sampling is on (tether active + body swinging).
 */
export function pushMasslineSwingSample(trace, x, z, timeS, heat = 0) {
  if (!trace || !Number.isFinite(x) || !Number.isFinite(z)) return trace;
  const n = trace.count;
  if (n > 0) {
    const last = (trace.head + trace.capacity - 1) % trace.capacity;
    const dx = x - trace.xs[last];
    const dz = z - trace.zs[last];
    if (dx * dx + dz * dz < MASSLINE_SWING_TRACE_MIN_STEP_WU * MASSLINE_SWING_TRACE_MIN_STEP_WU) {
      // Body barely moved — refresh the newest sample's age instead of spending a slot, so a
      // nearly-stationary hold does not stack the whole buffer on one dot.
      trace.times[last] = finite(timeS, 0);
      return trace;
    }
  }
  trace.xs[trace.head] = x;
  trace.zs[trace.head] = z;
  trace.times[trace.head] = finite(timeS, 0);
  trace.heats[trace.head] = clamp01(heat);
  trace.head = (trace.head + 1) % trace.capacity;
  if (trace.count < trace.capacity) trace.count += 1;
  return trace;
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

const _p = [{}, {}, {}, {}];
const _near = { x: 0, z: 0, nx: 0, nz: 0, half: 0, r: 0, g: 0, b: 0 };
const _far = { x: 0, z: 0, nx: 0, nz: 0, half: 0, r: 0, g: 0, b: 0 };

function readSample(trace, k, out) {
  const i = (trace.head - 1 - k + trace.capacity * 2) % trace.capacity;
  out.x = trace.xs[i]; out.z = trace.zs[i];
  out.time = trace.times[i]; out.heat = trace.heats[i];
  return out;
}

/**
 * Write the fading sweep as ONE ribbon: a curve through the samples, joined edge to edge, bright
 * along its spine, dark at both edges, and narrowing to nothing as it ages. World-space XZ writes;
 * the caller shifts them into the render frame.
 */
export function writeMasslineSwingTraceGeometry(out, trace, opts) {
  if (!out) return out;
  out.indexCount = 0;
  if (!out.segmentCapacity || !trace || trace.count < 2) return out;
  const nowS = finite(opts && opts.nowS, 0);
  const lifeS = Math.max(0.05, finite(opts && opts.lifeS, MASSLINE_SWING_TRACE_LIFE_S));
  const fade = clamp01(opts && opts.fade);
  if (!(fade > 0)) return out;
  const y = finite(opts && opts.y, 1.35);
  const width = Math.max(0.2, finite(opts && opts.width, 2.6));
  const gain = clamp01(opts && opts.brightness != null ? opts.brightness : 0.4);
  const released = trace.releaseColor;

  // One station on the curve through p0..p3 (newest first), t from p1 to p2.
  const station = (t, to) => {
    const [p0, p1, p2, p3] = _p;
    const t2 = t * t, t3 = t2 * t;
    const m1x = (p2.x - p0.x) * 0.5, m1z = (p2.z - p0.z) * 0.5;
    const m2x = (p3.x - p1.x) * 0.5, m2z = (p3.z - p1.z) * 0.5;
    const h1 = 2 * t3 - 3 * t2 + 1, h2 = t3 - 2 * t2 + t, h3 = 3 * t2 - 2 * t3, h4 = t3 - t2;
    to.x = h1 * p1.x + h2 * m1x + h3 * p2.x + h4 * m2x;
    to.z = h1 * p1.z + h2 * m1z + h3 * p2.z + h4 * m2z;
    const d1 = 6 * t2 - 6 * t, d2 = 3 * t2 - 4 * t + 1, d4 = 3 * t2 - 2 * t;
    let dx = d1 * (p1.x - p2.x) + d2 * m1x + d4 * m2x;
    let dz = d1 * (p1.z - p2.z) + d2 * m1z + d4 * m2z;
    let len = Math.hypot(dx, dz);
    if (len < 1e-5) { dx = p2.x - p1.x; dz = p2.z - p1.z; len = Math.hypot(dx, dz) || 1; }
    to.nx = -dz / len; to.nz = dx / len;
    const a = clamp01(1 - (nowS - (p1.time + (p2.time - p1.time) * t)) / lifeS);
    to.half = width * 0.5 * Math.sqrt(a);
    const heat = released ? 0 : p1.heat + (p2.heat - p1.heat) * t;
    const cool = released || SWING_TRACE_NEUTRAL;
    const g = a * a * fade * gain * (1 + heat);
    to.r = (cool.r + (SWING_TRACE_HOT.r - cool.r) * heat) * g;
    to.g = (cool.g + (SWING_TRACE_HOT.g - cool.g) * heat) * g;
    to.b = (cool.b + (SWING_TRACE_HOT.b - cool.b) * heat) * g;
    return a;
  };

  // Newest to oldest, so a full buffer keeps the freshest arc when capacity clips.
  let quads = 0;
  for (let k = 0; k < trace.count - 1; k += 1) {
    readSample(trace, Math.max(0, k - 1), _p[0]);
    readSample(trace, k, _p[1]);
    readSample(trace, k + 1, _p[2]);
    readSample(trace, Math.min(trace.count - 1, k + 2), _p[3]);
    const chord = Math.hypot(_p[2].x - _p[1].x, _p[2].z - _p[1].z);
    if (chord < 1e-4) continue;
    const steps = Math.max(1, Math.min(CURVE_STEPS_MAX, Math.ceil(chord / CURVE_STEP_WU)));
    let alive = station(0, _near);
    for (let step = 1; step <= steps && alive > 0; step += 1) {
      if (quads + 2 > out.segmentCapacity) break;
      alive = station(step / steps, _far);
      writeHalf(out, quads, _near, _far, y, 1);
      writeHalf(out, quads + 1, _near, _far, y, -1);
      quads += 2;
      Object.assign(_near, _far);
    }
    if (!(alive > 0) || quads + 2 > out.segmentCapacity) break;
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
    positions[o] = s.x + s.nx * s.half * side; positions[o + 1] = y; positions[o + 2] = s.z + s.nz * s.half * side;
    colors[o] = 0; colors[o + 1] = 0; colors[o + 2] = 0;
    positions[o + 3] = s.x; positions[o + 4] = y; positions[o + 5] = s.z;
    colors[o + 3] = s.r; colors[o + 4] = s.g; colors[o + 5] = s.b;
    o += 6;
  }
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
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
