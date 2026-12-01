// Magnetic docking cradle (feature 14) — pure state and geometry writes.
//
// The sim-side dockingCorridor system already owns the capture assist and publishes a readout on
// state.dockingCorridor (phase, berth point, lane flags). This module is ONLY the hologram: a
// green geometric pad projected onto the bay floor at the berth — lane chevrons, a square settle
// mark, and no ring. Rings were owner-banned: the berth reads as a lit lane, not a target circle.
//
// Same contract as masslineSwingTrace.js: no Three.js objects, no GameState reads, typed-array
// geometry written into caller-owned buffers. The VFX adapter binds them to one additive mesh.

const MAX_INDEXED_QUADS = 16383; // 4 vertices each, the Uint16 index ceiling.

export const DOCKING_CRADLE_QUADS = 96;      // chevrons + square settle mark (budget retained)
export const DOCKING_CRADLE_FADE_S = 0.28;   // ease in/out so the cradle never pops
// inf-corridor-speed-read — the pad's answer to your own motion:
export const DOCKING_CRADLE_HOT_FADE_S = 0.22;      // caution read eases in/out quickly
export const DOCKING_CRADLE_SPEED_SMOOTH_S = 0.35;  // sweep-rate follows a smoothed speed
export const DOCKING_CRADLE_SWEEP_BASE_RATE = 0.5;  // rad/s at rest — the old fixed rate
export const DOCKING_CRADLE_SWEEP_SPEED_GAIN = 0.9; // + this at speed01 1.0 (the capture gate)
export const DOCKING_CRADLE_SWEEP_CALM_RATE = 0.22; // berthed: the sweep settles
/** Hot lane shifts the holo green toward dock-caution amber by this share — never a full swap. */
export const DOCKING_CRADLE_HOT_TINT = 0.55;
/** Chevron march: brightness walks inbound; its phase rides the same speed-aware sweep clock. */
export const DOCKING_CRADLE_CHEVRON_MARCH = 1.6;
const RING_SEGMENTS = 44;
const BRACKET_COUNT = 4;
const CHEVRON_COUNT = 3;

/** Allocate once at VFX init. Never call from the frame update. */
export function createDockingCradle() {
  return {
    visible01: 0,        // eased envelope — target comes from the corridor phase
    phase: 'none',
    berthX: 0, berthZ: 0,
    axisX: 1, axisZ: 0,  // outbound corridor axis; chevrons sit out along it pointing inbound
    radius: 14,          // pad radius in wu (from the capture lane half-width)
    pulseT: 0,
    release01: 0,        // FB-073: undock release beat envelope — runs 1 → 0 over the same fade
    hot01: 0,            // in the lane but the gates refuse (too fast / wrong heading) — eased 0..1
    sweepT: 0,           // acquisition bracket phase; its RATE is the ship's own closing speed
    speed01: 0,          // smoothed speed / capture-gate read the sweep rate and chevron march use
  };
}

/** Forget the current engagement (sector change, dock, station lost). */
export function resetDockingCradle(cradle) {
  if (!cradle) return cradle;
  cradle.visible01 = 0;
  cradle.phase = 'none';
  cradle.pulseT = 0;
  cradle.release01 = 0;
  cradle.hot01 = 0;
  cradle.sweepT = 0;
  cradle.speed01 = 0;
  return cradle;
}

/**
 * FB-073 — `dock:undocked` kicks the cradle backwards instead of adding a second effect. The
 * berth's last-measured geometry is kept (the corridor readout is already quiet by then) and the
 * envelope runs the same 0.28 s fade while the writer draws brackets letting go and chevrons
 * pointing outbound. Safe to call on a quiet cradle — the beat simply reads once and latches off.
 */
export function releaseDockingCradle(cradle) {
  if (!cradle) return cradle;
  cradle.release01 = Math.max(cradle.visible01, 0.55);
  cradle.visible01 = cradle.release01;
  cradle.phase = 'release';
  return cradle;
}

/**
 * Track the published corridor readout. `readout` is state.dockingCorridor; `proxy` is the
 * matching physicsRuntime.collisionProxies entry (for berth/axis/lane width), or null.
 */
export function updateDockingCradle(cradle, dt, readout, proxy) {
  if (!cradle) return cradle;
  const phase = readout && readout.phase || 'none';
  const engaged = phase !== 'none' && phase !== 'approach' && !!(readout && readout.berth);
  // Approach is still outside the mouth — keep a faint preview so the pad is discoverable,
  // but the envelope stays low until the corridor actually gates the ship in.
  const preview = phase === 'approach' && !!(readout && readout.berth);
  // FB-073 release beat: `dock:undocked` armed it while the corridor went quiet — run the fade
  // out on the retained berth geometry. Once armed it always plays: a same-frame stale 'berthed'
  // readout must not swallow the beat, and a sub-280 ms re-dock simply crossfades back in.
  if (cradle.release01 > 0) {
    const releaseStep = dt > 0 ? dt / DOCKING_CRADLE_FADE_S : 1;
    cradle.release01 = Math.max(0, cradle.release01 - releaseStep);
    cradle.visible01 = cradle.release01;
    cradle.phase = cradle.release01 > 0 ? 'release' : 'none';
    cradle.pulseT += Math.max(0, dt);
    return cradle;
  }
  cradle.release01 = 0;
  // inf-corridor-speed-read: flying the lane HOT (physically inside the corridor or capture
  // lane while the speed/heading gates still refuse — the phase falls back to 'approach')
  // must not read as a lost whisper. The pad holds clearly visible and shifts to its caution
  // read until the gates pass. Outside the lane, approach stays the faint discoverable preview.
  const inLane = !!(readout && (readout.inCorridor || readout.inCapture));
  const hot = preview && inLane;
  const hotStep = dt > 0 ? dt / DOCKING_CRADLE_HOT_FADE_S : 1;
  cradle.hot01 = clamp(cradle.hot01 + clamp((hot ? 1 : 0) - cradle.hot01, -hotStep, hotStep), 0, 1);
  // The bracket sweep's RATE is the ship's own closing speed: 1.0 of speed01 (the capture gate)
  // doubles the acquisition rhythm, a settled berth calms it to a slow sweep. Smoothed so a
  // stuttering throttle does not stutter the read.
  const speed01 = clamp01(readout && Number.isFinite(readout.speed01) ? readout.speed01 : 0);
  const speedStep = dt > 0 ? dt / DOCKING_CRADLE_SPEED_SMOOTH_S : 1;
  cradle.speed01 += (speed01 - cradle.speed01) * Math.min(1, speedStep);
  const sweepRate = engaged
    ? (phase === 'berthed' ? DOCKING_CRADLE_SWEEP_CALM_RATE : DOCKING_CRADLE_SWEEP_BASE_RATE
      + DOCKING_CRADLE_SWEEP_SPEED_GAIN * cradle.speed01)
    : DOCKING_CRADLE_SWEEP_BASE_RATE;
  cradle.sweepT += Math.max(0, dt) * sweepRate;
  // POLISH-2: a bare approach preview is a pad marker, not the whole lane. It also only belongs
  // on screen once the berth is close: the lane furniture 100+ wu out sat in open space beside the
  // hull and read as loose crosses. Full at the capture gate, gone at 1.6× it.
  const berthRange = readout && Number.isFinite(readout.distToBerth) ? readout.distToBerth : null;
  const gateRange = proxy && proxy.corridor && Number.isFinite(proxy.corridor.captureOuterRadius)
    ? proxy.corridor.captureOuterRadius : null;
  const approachRange01 = berthRange != null && gateRange != null && gateRange > 0
    ? clamp01((gateRange * 1.6 - berthRange) / (gateRange * 0.6)) : 1;
  const target = engaged ? 1 : preview ? (hot ? 0.72 : 0.38) * approachRange01 : 0;
  const step = dt > 0 ? dt / DOCKING_CRADLE_FADE_S : 1;
  cradle.visible01 += clamp(target - cradle.visible01, -step, step);
  cradle.phase = phase;
  if (readout && readout.berth) {
    cradle.berthX = finite(readout.berth.x);
    cradle.berthZ = finite(readout.berth.z);
  }
  if (proxy) {
    const bearing = Number.isFinite(proxy.corridorBearingDeg) ? proxy.corridorBearingDeg * (Math.PI / 180) : null;
    const rot = finite(proxy.rot);
    if (bearing != null) {
      const a = rot + bearing;
      cradle.axisX = Math.cos(a);
      cradle.axisZ = Math.sin(a);
    }
    const lane = proxy.corridor && Number.isFinite(proxy.corridor.captureHalfWidth)
      ? proxy.corridor.captureHalfWidth : null;
    if (lane != null) cradle.radius = clamp(lane * 1.7, 6, 40);
  }
  cradle.pulseT += Math.max(0, dt);
  return cradle;
}

/** Allocate the indexed quad pool once. Indices are fixed; draw count moves. */
export function createDockingCradleGeometry(quadCapacity = DOCKING_CRADLE_QUADS) {
  const capacity = clampInteger(quadCapacity, 16, MAX_INDEXED_QUADS);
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

function emitQuad(out, emitted, x0, z0, x1, z1, halfW, y, r, g, b) {
  const dx = x1 - x0, dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  if (len < 1e-5 || emitted >= out.quadCapacity) return emitted;
  const px = (-dz / len) * halfW, pz = (dx / len) * halfW;
  const o = emitted * 12;
  const positions = out.positions, colors = out.colors;
  positions[o] = x0 - px; positions[o + 1] = y; positions[o + 2] = z0 - pz;
  positions[o + 3] = x0 + px; positions[o + 4] = y; positions[o + 5] = z0 + pz;
  positions[o + 6] = x1 - px; positions[o + 7] = y; positions[o + 8] = z1 - pz;
  positions[o + 9] = x1 + px; positions[o + 10] = y; positions[o + 11] = z1 + pz;
  for (let v = 0; v < 4; v++) {
    colors[o + v * 3] = r; colors[o + v * 3 + 1] = g; colors[o + v * 3 + 2] = b;
  }
  return emitted + 1;
}

/**
 * Write the cradle hologram. World-space XZ at deck height `y`; the caller's mesh is frame-local
 * with frustumCulled=false — same contract as the swing trace and release arc.
 * opts: { y, reducedMotion, gain } — gain is the accessibility-scaled master brightness.
 */
export function writeDockingCradleGeometry(out, cradle, opts) {
  if (!out) return out;
  out.indexCount = 0;
  if (!out.quadCapacity || !cradle || !(cradle.visible01 > 0.004)) return out;
  const y = finite(opts && opts.y, 0.35);
  const reducedMotion = !!(opts && opts.reducedMotion);
  const gain = clamp01(opts && opts.gain != null ? opts.gain : 1);
  // A berthed ship is not flying the lane. The approach rails, acquisition ticks and chevrons sit
  // out in open space; left on while the camera is parked at the station they read as markers that
  // have come unstuck from the pad. Only the settle mark stays.
  const docked = !!(opts && opts.docked === true);
  const vis = cradle.visible01;
  const phase = cradle.phase;
  const bx = cradle.berthX, bz = cradle.berthZ;
  const R = cradle.radius;
  const ax = cradle.axisX, az = cradle.axisZ;

  const releasing = phase === 'release';
  // The corridor is working: engaged phases plus the hot-lane hold (update eases hot01 toward 1
  // whenever the pad previews a lane the sim is currently refusing).
  const working = phase === 'corridor' || phase === 'capture' || phase === 'berthed'
    || cradle.hot01 > 0.05;
  // Phase brightness: corridor is a soft guide, capture pulses with the lock, berthed holds solid,
  // release reads at nearly-berthed level so the reversed beat is unmistakable as it fades.
  let level = phase === 'capture' ? 0.62 : phase === 'berthed' ? 0.95 : releasing ? 0.85 : 0.42;
  // A hot lane (in the corridor, gates refusing) holds the pad clearly visible — the pilot most
  // needs the lane when the sim is refusing it, so the caution read never dims to the preview.
  level = Math.max(level, 0.62 * cradle.hot01);
  let pulse = 1;
  if ((phase === 'capture' || cradle.hot01 > 0.05) && !reducedMotion) {
    // Hot cadence is the urgency read: the pad's pulse quickens as the lane stays refused.
    pulse = 0.82 + 0.18 * Math.sin(cradle.pulseT * (7.2 + 5.5 * cradle.hot01));
  }
  const master = level * vis * gain * pulse;
  // Holo green — reads as station tech, deliberately not the cyan of the player's own tools.
  // A hot lane shifts toward dock-caution amber (a partial shift: the pad still says "dock").
  const hot = cradle.hot01 * DOCKING_CRADLE_HOT_TINT;
  const cr = 0.30 + (0.98 - 0.30) * hot, cg = 1.0 + (0.66 - 1.0) * hot, cb = 0.52 + (0.26 - 0.52) * hot;

  let emitted = 0;
  // POLISH-2: an unengaged approach draws the pad itself — a bracket hugging the berth — instead
  // of the full approach lane. The rails, marching ticks and chevrons are lane signage: out in
  // open space, before the corridor gates you in, they read as crosses floating off the station.
  const preview = phase === 'approach' && cradle.hot01 <= 0.05;
  // --- Lane edge bars: two straight rails beside the mouth. The owner banned ring arcs; the
  // cradle reads as a berth lane instead. Rails sit outside the capture half-width and stop at
  // the settle mark, so they guide without circling the ship. --------------------------------
  const laneNear = R * 0.18;
  const laneFar = R * 1.05;
  const laneSpan = laneFar - laneNear;
  const laneSide = R * 0.72;
  const nx = -az, nz = ax;
  if (!docked) {
    // A preview's rails bracket the pad: they sit beside the settle mark and stop at it, so the
    // whole read is one object at the berth. The bracket is wider and a little longer than the
    // hull that parks in it (≈0.9R by 1.2R), never the capture lane's half-width.
    const railNear = preview ? -R * 0.60 : laneNear;
    const railFar = preview ? R * 0.60 : laneFar;
    const railSide = preview ? R * 0.45 : laneSide;
    for (const side of [-1, 1]) {
      const cx = bx + nx * railSide * side, cz = bz + nz * railSide * side;
      emitted = emitQuad(out, emitted,
        cx + ax * railNear, cz + az * railNear,
        cx + ax * railFar, cz + az * railFar,
        Math.max(0.55, R * 0.045), y, cr * master, cg * master, cb * master);
    }
  }
  // --- Acquisition ticks: four short perpendicular markers walking the lane edges. Their sweep
  // rate is the ship's own closing speed; reduced motion holds the calm sweep. ----------------
  const sweep = reducedMotion ? 0 : (cradle.sweepT % 1);
  for (let k = 0; k < (docked || preview ? 0 : BRACKET_COUNT); k++) {
    const u = (k / BRACKET_COUNT + sweep) % 1;
    const d = laneNear + u * laneSpan;
    for (const side of [-1, 1]) {
      const cx = bx + nx * laneSide * side + ax * d;
      const cz = bz + nz * laneSide * side + az * d;
      emitted = emitQuad(out, emitted,
        cx - nx * R * 0.12 * side, cz - nz * R * 0.12 * side,
        cx + nx * R * 0.12 * side, cz + nz * R * 0.12 * side,
        Math.max(0.5, R * 0.04), y + 0.02, cr * master * 1.2, cg * master * 1.2, cb * master * 1.2);
    }
  }
  // --- Chevrons: three arrows along the corridor axis. Inbound while docking; on release they
  // flip apex-out and slide away along the axis — the pad itself is showing the way out. While
  // the lane works, a brightness march walks INBOUND along them (outermost first, toward the
  // pad) at the speed-aware sweep rate: the faster you close, the faster the way in lights up.
  // Reduced motion keeps the static inward fade, never the march. -------------------------
  const dir = releasing ? 1 : -1;
  const drift = releasing ? (1 - vis) * (R * 0.5 + 3) : 0;
  const march = !reducedMotion && working
    ? Math.sin(cradle.sweepT * DOCKING_CRADLE_CHEVRON_MARCH) : 0;
  for (let k = 0; k < (docked || preview ? 0 : CHEVRON_COUNT); k++) {
    const d = R + 4 + drift + k * (R * 0.42 + 3);
    const cx = bx + ax * d, cz = bz + az * d;
    const size = Math.max(1.4, R * 0.16) * (1 - k * 0.16);
    // March phase: outermost chevron (k = CHEVRON_COUNT-1) lights first, the walk runs inward.
    const marchGain = march !== 0
      ? 0.18 + 0.22 * Math.sin(march + k * 1.9) : 0;
    const fade = master * ((1 - k * 0.24) + marchGain);
    // Apex points INBOUND (-axis) while docking, OUTBOUND (+axis) on release.
    const tipX = cx + ax * size * 0.5 * dir, tipZ = cz + az * size * 0.5 * dir;
    const backX = cx - ax * size * 0.5 * dir, backZ = cz - az * size * 0.5 * dir;
    const sx = -az, sz = ax; // lateral
    emitted = emitQuad(out, emitted, tipX, tipZ, backX + sx * size, backZ + sz * size,
      0.45, y, cr * fade, cg * fade, cb * fade);
    emitted = emitQuad(out, emitted, tipX, tipZ, backX - sx * size, backZ - sz * size,
      0.45, y, cr * fade, cg * fade, cb * fade);
  }
  // --- Settle mark: a small square diamond at the exact capture point. -----------------------
  const pipR = Math.max(1.6, R * 0.14);
  emitted = emitQuad(out, emitted,
    bx - ax * pipR - nx * pipR, bz - az * pipR - nz * pipR,
    bx + ax * pipR - nx * pipR, bz + az * pipR - nz * pipR,
    0.42, y + 0.03, cr * master * 1.3, cg * master * 1.3, cb * master * 1.3);
  emitted = emitQuad(out, emitted,
    bx - ax * pipR + nx * pipR, bz - az * pipR + nz * pipR,
    bx + ax * pipR + nx * pipR, bz + az * pipR + nz * pipR,
    0.42, y + 0.03, cr * master * 1.3, cg * master * 1.3, cb * master * 1.3);
  out.indexCount = emitted * 6;
  return out;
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
