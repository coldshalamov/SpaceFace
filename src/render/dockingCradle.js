// Magnetic docking cradle (feature 14) — pure state and geometry writes.
//
// The sim-side dockingCorridor system already owns the capture assist and publishes a readout on
// state.dockingCorridor (phase, berth point, lane flags). This module is ONLY the hologram: one
// settle diamond at the berth — the pad itself. The lane rails, marching acquisition ticks and
// inbound chevrons were a cloud of green bars/crosses floating off the station (FRAME-QA-4); the
// undock beat keeps three outgoing arrows that fade. No ring. Rings were owner-banned: the berth
// reads as a lit landing mark, not a target circle.
//
// Same contract as masslineSwingTrace.js: no Three.js objects, no GameState reads, typed-array
// geometry written into caller-owned buffers. The VFX adapter binds them to one additive mesh.

import { finite } from '../core/math.js';

const MAX_INDEXED_QUADS = 16383; // 4 vertices each, the Uint16 index ceiling.

export const DOCKING_CRADLE_QUADS = 16;      // settle diamond + release arrows (budget retained)
export const DOCKING_CRADLE_FADE_S = 0.28;   // ease in/out so the cradle never pops
// inf-corridor-speed-read — the pad's answer to your own motion:
export const DOCKING_CRADLE_HOT_FADE_S = 0.22;      // caution read eases in/out quickly
export const DOCKING_CRADLE_SPEED_SMOOTH_S = 0.35;  // sweep-rate follows a smoothed speed
export const DOCKING_CRADLE_SWEEP_BASE_RATE = 0.5;  // rad/s at rest — the old fixed rate
export const DOCKING_CRADLE_SWEEP_SPEED_GAIN = 0.9; // + this at speed01 1.0 (the capture gate)
export const DOCKING_CRADLE_SWEEP_CALM_RATE = 0.22; // berthed: the sweep settles
/** Hot lane shifts the holo green toward dock-caution amber by this share — never a full swap. */
export const DOCKING_CRADLE_HOT_TINT = 0.55;
/** Chevron march is retired with the inbound lane; release arrows fade statically. */
const CHEVRON_COUNT = 3;

// Worker flight mirrors a bounded view. The cradle and the real berth
// floods must agree on the same living station. A cleared projection is
// authoritative, even if a previous local corridor still exists.
export function liveDockingReadout(state, owner) {
  if (owner) owner.proxy = null;
  if (!state) return null;
  const mirrored = Object.prototype.hasOwnProperty.call(state, 'dockingPresentation');
  const view = mirrored ? state.dockingPresentation : null;
  if (mirrored && (!view || (view.sectorId != null && view.sectorId !== state.world?.currentSectorId))) return null;
  const readout = mirrored ? view.readout : state.dockingCorridor;
  const rows = mirrored ? view.rows : state.physicsRuntime?.collisionProxies;
  if (!readout || !Array.isArray(rows)) return null;
  for (const row of rows) {
    if (!row || (readout.stationId != null ? row.stationId !== readout.stationId : row.proxyId !== readout.proxyId)) continue;
    if (row.entityId != null) {
      const station = state.entities?.get?.(row.entityId);
      if (!station || station.alive === false
          || (row.generation != null && station.occupantGeneration !== row.generation)) continue;
    }
    if (owner) owner.proxy = row;
    return readout;
  }
  return null;
}

/** Allocate once at VFX init. Never call from the frame update. */
export function createDockingCradle() {
  return {
    visible01: 0,        // eased envelope — target comes from the corridor phase
    phase: 'none', stationId: null, engaged: false, headingOk: null,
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
  cradle.stationId = cradle.headingOk = null;
  cradle.engaged = false;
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
  cradle.engaged = false;
  cradle.hot01 = 0;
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
  if (cradle.stationId != null && readout?.stationId != null && cradle.stationId !== readout.stationId)
    resetDockingCradle(cradle);
  const engaged = (phase === 'capture' || phase === 'berthed') && !!readout?.berth;
  // Approach is still outside the mouth — keep a faint preview so the pad is discoverable,
  // but the envelope stays low until the corridor actually gates the ship in.
  const preview = (phase === 'approach' || phase === 'corridor') && !!(readout && readout.berth);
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
  const hot = phase === 'approach' && inLane;
  cradle.stationId = readout?.stationId ?? null;
  cradle.headingOk = readout?.headingOk ?? null;
  cradle.engaged = engaged;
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
  const target = engaged ? 1 : hot ? 0.72 : phase === 'corridor' ? 0.55 : preview ? 0.38 * approachRange01 : 0;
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
  return writeStrip(out, emitted, x0, z0, x1, z1, px, pz, px, pz, y, r, g, b);
}

// Independent end offsets let adjacent strokes share a clean mitre. Overlapping
// two additive quads at a corner would light it twice.
function writeStrip(out, emitted, x0, z0, x1, z1, px, pz, qx, qz, y, r, g, b) {
  const o = emitted * 12;
  const positions = out.positions, colors = out.colors;
  positions[o] = x0 - px; positions[o + 1] = y; positions[o + 2] = z0 - pz;
  positions[o + 3] = x0 + px; positions[o + 4] = y; positions[o + 5] = z0 + pz;
  positions[o + 6] = x1 - qx; positions[o + 7] = y; positions[o + 8] = z1 - qz;
  positions[o + 9] = x1 + qx; positions[o + 10] = y; positions[o + 11] = z1 + qz;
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
  const vis = cradle.visible01;
  const phase = cradle.phase;
  const bx = cradle.berthX, bz = cradle.berthZ;
  const R = cradle.radius;
  const ax = cradle.axisX, az = cradle.axisZ;

  const releasing = phase === 'release';
  // Phase brightness: capture pulses with the lock, berthed holds solid, release reads at
  // nearly-berthed level so the reversed beat is unmistakable as it fades.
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
  // One pad, one mark. FRAME-QA-4: the lane rails plus the marching acquisition ticks read as two
  // rows of detached green crosses hanging in open space beside the berth, and the inbound
  // chevrons as stray arrows. The berth now speaks through a single settle diamond at the exact
  // capture point; only the undock beat keeps its outgoing arrows, and they fade away.
  if (releasing) {
    const dir = 1;
    const drift = reducedMotion ? 0 : (1 - vis) * (R * 0.5 + 3);
    for (let k = 0; k < CHEVRON_COUNT; k++) {
      const d = R + 4 + drift + k * (R * 0.42 + 3);
      const cx = bx + ax * d, cz = bz + az * d;
      const size = Math.max(1.4, R * 0.16) * (1 - k * 0.16);
      const fade = master * (1 - k * 0.24);
      // Apex points OUTBOUND (+axis) on release.
      const tipX = cx + ax * size * 0.5 * dir, tipZ = cz + az * size * 0.5 * dir;
      const backX = cx - ax * size * 0.5 * dir, backZ = cz - az * size * 0.5 * dir;
      const sx = -az, sz = ax; // lateral
      emitted = emitQuad(out, emitted, tipX, tipZ, backX + sx * size, backZ + sz * size,
        0.45, y, cr * fade, cg * fade, cb * fade);
      emitted = emitQuad(out, emitted, tipX, tipZ, backX - sx * size, backZ - sz * size,
        0.45, y, cr * fade, cg * fade, cb * fade);
    }
  }
  // One open-centre landing diamond. Its tips follow the corridor axis
  // with the same centreline radius as the original corners.
  // The two halves stay physically apart until the capture gate admits the ship.
  const opening = releasing ? (reducedMotion ? 1 : 1 - vis) : cradle.engaged ? 0 : 1;
  const tip = Math.max(1.6, R * 0.14) * Math.SQRT2;
  const mitre = 0.42 * Math.SQRT2;
  const light = master * 1.3;
  let dx = ax, dz = az;
  for (let side = 0; side < 4; side++) {
    const nx = -dz, nz = dx;
    const offset = (side < 2 ? 1 : -1) * tip * opening * 0.45;
    const x = bx - az * offset, z = bz + ax * offset;
    emitted = writeStrip(out, emitted,
      x + dx * tip, z + dz * tip, x + nx * tip, z + nz * tip,
      -dx * mitre, -dz * mitre, -nx * mitre, -nz * mitre,
      y + 0.03, cr * light, cg * light, cb * light);
    dx = nx;
    dz = nz;
  }
  out.indexCount = emitted * 6;
  return out;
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
