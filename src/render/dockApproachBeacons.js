// Docking approach beacons (inf-dock-approach-beacons).
//
// The docking cradle hologram owns the pad you land ON; the station itself never answered the
// two questions a pilot has from two rings out: WHERE is the mouth, and is it OPEN? The authored
// ring-gap pylons carry a pair of generic nav blinkers that blink the same rhythm as every other
// nav light on the hull and say nothing about dock state, so the approach only becomes readable
// inside the far-quiet band when the cradle's faint preview fades in.
//
// This layer dresses the approach itself, in the cradle's own holo-green language, for every
// station that publishes a docking proxy row:
//   gate pair      ONE vertical light card on each ring-gap post (the authored pylon bearings
//                  ±25°) — the dock's identity beacons, readable as a pair at range. The old
//                  crossed cards read as detached `+` marks; the lane dashes and threshold bar
//                  read as loose green bars over empty space (FRAME-QA-4), and are gone.
//
// The state read is the same truth the cradle consumes — `state.dockingCorridor` (the player's
// own corridor phase + stationId) — so the picture never disagrees with the hologram:
//   running   dock open, nobody's corridor here: calm green breathing
//   guide     the player's corridor is working this station (approach/corridor): a brighter,
//             faster breath on the pair
//   acquire   capture: the gate pair runs the fast anti-collision double-flash, white-green
//   berthed   the player is settled: the pair holds steady
//
// Contract mirrors dockingCradle.js exactly: no Three.js objects, no GameState reads, no rng and
// no wall time (deterministic off simTime + a per-station phase hash), typed-array quads written
// into caller-owned buffers, world-space XZ in / world-space out. The vfx adapter localizes and
// binds one additive mesh. Reduced motion stretches every period; it never silences the pair.

// Quad budget: per station 2 gate cards (one clean vertical marker per ring-gap post) = 2; four
// docking stations fit with margin. One mesh, one draw call, all stations.
export const DOCK_APPROACH_QUADS = 16;
export const DOCK_APPROACH_STATION_CAP = 4;
/** Readability cull: past this range the pair is a sub-pixel glint; skip the station. */
export const DOCK_APPROACH_MAX_RANGE_WU = 1400;

/** Bearings of the gate pair relative to the corridor bearing — the authored pylon offsets. */
export const DOCK_APPROACH_GATE_SPREAD_DEG = 25;
/** Gate card height, as a fraction of the station scale (reconstructed from the row). */
const GATE_HEIGHT_FRAC = 0.22;
/** Gate card half-width, world units at reference scale, scaled by station scale. */
const GATE_HALF_WIDTH_FRAC = 0.03;
// Card face orientation: 5° inward toe-in from the approach axis (normal = base ∓ 5°) so both
// posts hold matched screen width under oblique approach (balancing far-post perspective) without
// turning edge-on at ±65° or hitting exact zero broadside at 90°. Post positions stay at ±25°.
const GATE_FACE_TOE_IN_RAD = 5 * (Math.PI / 180);
const GATE_FACE_COS = Math.cos(GATE_FACE_TOE_IN_RAD);
const GATE_FACE_SIN = Math.sin(GATE_FACE_TOE_IN_RAD);
// Grounded pylon base half-width multiplier over layout.gateHalfW (0.03 × 0.82 = 0.0246 × scale).
const GATE_BASE_WIDTH_MUL = 0.82;
// State silhouette and vertical-ramp shapes (unchanged pulse periods, floors, and hex colors).
const GATE_STATE_STYLE = Object.freeze({
  running: Object.freeze({ heightMul: 1.08, widthMul: 1.00, taper: 0.86, baseBrightMul: 0.88, tipBrightRatio: 0.28 }),
  guide: Object.freeze({ heightMul: 1.24, widthMul: 1.06, taper: 0.88, baseBrightMul: 1.00, tipBrightRatio: 0.72 }),
  berthed: Object.freeze({ heightMul: 1.00, widthMul: 1.02, taper: 0.90, baseBrightMul: 0.90, tipBrightRatio: 0.80 }),
});

// Running: calm breathing, always lit. Guide: the lane walks inward. Acquire: anti-collision
// double-flash. Periods are seconds; reduced motion multiplies them, never zeroes a floor.
export const DOCK_APPROACH_RUNNING_PERIOD_S = 4.2;
export const DOCK_APPROACH_WALK_PERIOD_S = 2.6;
export const DOCK_APPROACH_ACQUIRE_PERIOD_S = 0.9;
export const DOCK_APPROACH_REDUCED_PERIOD_MUL = 3;
export const DOCK_APPROACH_FLOOR = 0.14;

const ACQUIRE_TROUGH_GLOW = DOCK_APPROACH_FLOOR + 0.2;
const ACQUIRE_GLOW_SPAN = 1 - ACQUIRE_TROUGH_GLOW;

// The cradle's holo green owns "dock". Acquire flashes white-green; berthed holds the green.
export const DOCK_APPROACH_COLORS = Object.freeze({
  running: 0x4dff85,
  guide: 0x4dff85,
  caution: 0xffaf52,
  acquire: 0xd8ffe9,
  berthed: 0x5fff9a,
});

function finite(v, fallback = 0) {
  return Number.isFinite(v) ? v : fallback;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Deterministic per-station phase in [0,1) — the beacon-lamp hash habit. */
export function dockApproachPhase(stationId) {
  let hash = 2166136261;
  const text = String(stationId);
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return ((hash >>> 0) / 4294967296 + 0.38196601125) % 1;
}

/** Brightness of one pulse window (u01 in [0,1)), a smooth sine lobe. */
function pulseEnvelope(u01, pulses) {
  let peak = 0;
  for (let p = 0; p < pulses.length; p++) {
    if (u01 >= pulses[p][0] && u01 <= pulses[p][1]) {
      const t = (u01 - pulses[p][0]) / (pulses[p][1] - pulses[p][0]);
      peak = Math.max(peak, Math.sin(t * Math.PI));
    }
  }
  return peak;
}

/**
 * One station's approach-beacon plan for this instant. Pure; writes on `out` (caller-owned).
 *
 * `row` is a state.physicsRuntime.collisionProxies entry (stationId, pos, rot, corridorBearingDeg,
 * berth, corridor) — the same frozen rows the cradle adapter already scans. `readout` is
 * state.dockingCorridor or null. `now` is the presented sim time.
 *
 * Plan: { live, mode, gateGlow01, colorHex }
 *   gateGlow01  both gate cards' brightness this instant (0..1, floored when live)
 */
export function resolveDockApproachPlan(row, readout, now, reduced = false, out = {}) {
  out.live = false;
  out.mode = 'running';
  out.headingRefused = false;
  out.gateGlow01 = 0;
  out.colorHex = DOCK_APPROACH_COLORS.running;
  if (!row || !row.corridor || !row.berth
    || !row.pos || !Number.isFinite(row.pos.x) || !Number.isFinite(row.pos.z)
    || !Number.isFinite(row.rot) || !Number.isFinite(row.corridorBearingDeg)) return out;
  const t = reduced ? 0 : finite(now);
  const phase = dockApproachPhase(row.stationId);
  const mul = reduced ? DOCK_APPROACH_REDUCED_PERIOD_MUL : 1;
  const mine = !!(readout && readout.stationId != null && readout.stationId === row.stationId);
  const corridorPhase = mine ? String(readout.phase || 'none') : 'none';

  out.live = true;
  if (corridorPhase === 'approach' && (readout.inCorridor || readout.inCapture)) {
    out.mode = 'caution';
    out.colorHex = DOCK_APPROACH_COLORS.caution;
    // A failed heading gate breaks the symmetry of the pair, even at rest.
    out.headingRefused = readout.headingOk === false;
    out.gateGlow01 = 0.84;
    return out;
  }
  if (corridorPhase === 'berthed') {
    // Settled: the pair holds steady — no motion to read, just "you are held here".
    out.mode = 'berthed';
    out.colorHex = DOCK_APPROACH_COLORS.berthed;
    out.gateGlow01 = 0.92;
    return out;
  }
  if (corridorPhase === 'capture') {
    // Reduced motion holds the gate lamps steady.
    const period = DOCK_APPROACH_ACQUIRE_PERIOD_S * mul;
    const u01 = (((t / period + phase) % 1) + 1) % 1;
    out.mode = 'acquire';
    out.colorHex = DOCK_APPROACH_COLORS.acquire;
    out.gateGlow01 = reduced ? 0.86 : Math.max(DOCK_APPROACH_FLOOR + 0.2,
      pulseEnvelope(u01, [[0.02, 0.18], [0.38, 0.54]]));
    return out;
  }
  // SHIFT-23: inside the actual berth mouth (distCenter measured from the station centre
  // against the row's mouthRadius) the inbound guide pattern breaks — the pair falls back
  // to the calm running breath below, so entry reads as crossing the mouth, no arrows.
  const atMouth = mine
    && Number.isFinite(readout && readout.distCenter)
    && Number.isFinite(row.corridor.mouthRadius) && row.corridor.mouthRadius > 0
    && readout.distCenter <= row.corridor.mouthRadius;
  if ((corridorPhase === 'approach' || corridorPhase === 'corridor') && !atMouth) {
    // Your corridor is working this dock: a brighter, faster breath on the pair.
    const breathe = 0.5 + 0.5 * Math.sin((((t / (DOCK_APPROACH_WALK_PERIOD_S * mul)) + phase) % 1) * Math.PI * 2);
    out.mode = 'guide';
    out.colorHex = DOCK_APPROACH_COLORS.guide;
    out.gateGlow01 = DOCK_APPROACH_FLOOR + 0.5 + 0.24 * breathe;
    return out;
  }
  // Running: the dock is open and calm. The pair breathes.
  const period = DOCK_APPROACH_RUNNING_PERIOD_S * mul;
  const c = (((t / period + phase) % 1) + 1) % 1;
  const breathe = 0.5 + 0.5 * Math.sin(c * Math.PI * 2);
  out.mode = 'running';
  out.colorHex = DOCK_APPROACH_COLORS.running;
  out.gateGlow01 = DOCK_APPROACH_FLOOR + 0.4 + 0.32 * breathe;
  return out;
}

/**
 * World-space anchors for one station's beacons, derived from the proxy row with the same
 * axis convention the docking cradle draws with (world angle = rot + corridorBearingDeg).
 * The station scale is reconstructed from the row (captureOuterRadius = 1.20 × scale in the
 * authored manifests), so the dressing needs no station-entity walk of its own.
 * Writes caller-owned `out`: { gateX:[2], gateZ:[2], gateY, gateHalfW, axisX, axisZ, live }.
 */
export function buildDockApproachLayout(row, out = {}) {
  out.live = false;
  if (!row || !row.corridor || !row.berth
    || !row.pos || !Number.isFinite(row.pos.x) || !Number.isFinite(row.pos.z)
    || !Number.isFinite(row.rot) || !Number.isFinite(row.corridorBearingDeg)) return out;
  const outer = Math.abs(finite(row.corridor.captureOuterRadius, 0));
  const halfWidth = Math.abs(finite(row.corridor.captureHalfWidth, 0));
  if (!(outer > 0.5) || !(halfWidth > 0.05)) return out;
  const scale = outer / 1.2; // authored manifests: capture outer = 1.20 × scale
  const px = finite(row.pos.x);
  const pz = finite(row.pos.z);
  const base = row.rot + row.corridorBearingDeg * (Math.PI / 180);
  const spread = DOCK_APPROACH_GATE_SPREAD_DEG * (Math.PI / 180);
  const gateR = outer * (0.8 / 1.2); // the ring gap sits at 0.8 × station scale
  for (let k = 0; k < 2; k++) {
    const a = base + (k === 0 ? -spread : spread);
    out.gateX = out.gateX || [0, 0];
    out.gateZ = out.gateZ || [0, 0];
    out.gateX[k] = px + Math.cos(a) * gateR;
    out.gateZ[k] = pz + Math.sin(a) * gateR;
  }
  out.gateY = GATE_HEIGHT_FRAC * scale;
  out.gateHalfW = Math.max(0.5, GATE_HALF_WIDTH_FRAC * scale);
  out.axisX = Math.cos(base);
  out.axisZ = Math.sin(base);
  out.live = true;
  return out;
}

/**
 * Write one station's beacons into the shared quad pool. Same buffer contract as
 * dockingCradle.js: positions/colors grown by the caller, fixed Uint16 indices, draw count moves.
 * `opts.base` is the quad count already in the pool from earlier stations this frame — emission
 * appends and `out.indexCount` reports the POOL total. One vertical card per ring-gap post; no
 * lane or threshold geometry remains.
 */
export function writeDockApproachGeometry(out, layout, plan, opts = {}) {
  if (!out) return out;
  const base = Math.max(0, Math.trunc(finite(opts.base, 0)));
  if (base === 0) out.indexCount = 0;
  if (!out.quadCapacity || !layout || !plan || !layout.live || !plan.live) return out;
  const gain = clamp01(opts.gain != null ? opts.gain : 1);
  if (!(gain > 0)) return out;
  const mode = DOCK_APPROACH_COLORS[plan.mode] ? plan.mode : 'running';
  const color = DOCK_APPROACH_COLORS[mode];
  const cr = ((color >> 16) & 255) / 255;
  const cg = ((color >> 8) & 255) / 255;
  const cb = (color & 255) / 255;
  let emitted = base;

  // Vertex layout matches createDockApproachGeometry indices (0,1,2) and (1,3,2):
  // v0, v1 sit on the grounded base (y = 0); v2, v3 sit on the top edge (y = gh).
  // Equal RGB on (v0, v1) and equal RGB on (v2, v3) keeps the ramp strictly vertical with no seam.
  const emitQuad = (x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3, baseBright, tipBright) => {
    if (emitted >= out.quadCapacity) return;
    const o = emitted * 12;
    const p = out.positions, c = out.colors;
    p[o] = x0; p[o + 1] = y0; p[o + 2] = z0;
    p[o + 3] = x1; p[o + 4] = y1; p[o + 5] = z1;
    p[o + 6] = x2; p[o + 7] = y2; p[o + 8] = z2;
    p[o + 9] = x3; p[o + 10] = y3; p[o + 11] = z3;
    const br = cr * baseBright, bg = cg * baseBright, bb = cb * baseBright;
    const tr = cr * tipBright, tg = cg * tipBright, tb = cb * tipBright;
    c[o] = br; c[o + 1] = bg; c[o + 2] = bb;
    c[o + 3] = br; c[o + 4] = bg; c[o + 5] = bb;
    c[o + 6] = tr; c[o + 7] = tg; c[o + 8] = tb;
    c[o + 9] = tr; c[o + 10] = tg; c[o + 11] = tb;
    emitted += 1;
  };

  // --- Gate pair: one tapered vertical pylon per ring-gap post, oriented near-perpendicular to
  // the approach axis with 5° inward toe-in (normal = base ∓ 5°) so opposing posts stay matched
  // and readable under oblique approach without vanishing at 90°. --------------------------------
  const rawGlow = clamp01(plan.gateGlow01);
  const glow = rawGlow * gain;
  if (glow > 0.01) {
    let heightMul, widthMul, taper, baseBrightMul, tipBrightRatio;
    if (mode === 'acquire') {
      const flare = clamp01((rawGlow - ACQUIRE_TROUGH_GLOW) / ACQUIRE_GLOW_SPAN);
      heightMul = 1.12 + 0.26 * flare;
      widthMul = 0.96 + 0.14 * flare;
      taper = 0.86 + 0.04 * flare;
      baseBrightMul = 1.00;
      tipBrightRatio = 0.36 + 0.56 * flare;
    } else {
      const style = GATE_STATE_STYLE[mode] || GATE_STATE_STYLE.running;
      heightMul = style.heightMul;
      widthMul = style.widthMul;
      taper = style.taper;
      baseBrightMul = style.baseBrightMul;
      tipBrightRatio = style.tipBrightRatio;
    }
    const gh = layout.gateY * heightMul;
    const bw = layout.gateHalfW * GATE_BASE_WIDTH_MUL * widthMul;
    const tw = bw * taper;
    const baseBright = glow * baseBrightMul;
    const tipBright = baseBright * tipBrightRatio;
    const axisLen = Math.hypot(layout.axisX, layout.axisZ);
    const ax = axisLen > 1e-6 ? layout.axisX / axisLen : 1;
    const az = axisLen > 1e-6 ? layout.axisZ / axisLen : 0;
    for (let k = 0; k < 2; k++) {
      const height = mode === 'caution' && plan.headingRefused && k === 1 ? gh * 0.56 : gh;
      const gx = layout.gateX[k], gz = layout.gateZ[k];
      const s = k === 0 ? -1 : 1;
      // Normal at base - s * 5° points slightly inward toward the corridor axis;
      // tangent is (-sin(base - s * 5°), cos(base - s * 5°)).
      const tx = -(az * GATE_FACE_COS - s * ax * GATE_FACE_SIN);
      const tz = ax * GATE_FACE_COS + s * az * GATE_FACE_SIN;
      // +tx/-tx ordering keeps outward CCW winding (+normal) with (0,1,2)/(1,3,2) indices.
      emitQuad(
        gx + tx * bw, 0, gz + tz * bw,
        gx - tx * bw, 0, gz - tz * bw,
        gx + tx * tw, height, gz + tz * tw,
        gx - tx * tw, height, gz - tz * tw,
        baseBright,
        tipBright,
      );
    }
  }

  out.indexCount = emitted * 6;
  return out;
}

/** Allocate one shared quad pool. Indices are fixed; the draw count moves. */
export function createDockApproachGeometry(quadCapacity = DOCK_APPROACH_QUADS) {
  const capacity = Math.max(16, Math.trunc(finite(quadCapacity, DOCK_APPROACH_QUADS)));
  const positions = new Float32Array(capacity * 4 * 3);
  const colors = new Float32Array(capacity * 4 * 3);
  const indices = new Uint16Array(capacity * 6);
  for (let quad = 0; quad < capacity; quad += 1) {
    const v = quad * 4, o = quad * 6;
    indices[o] = v; indices[o + 1] = v + 1; indices[o + 2] = v + 2;
    indices[o + 3] = v + 1; indices[o + 4] = v + 3; indices[o + 5] = v + 2;
  }
  return { quadCapacity: capacity, positions, colors, indices, indexCount: 0 };
}
