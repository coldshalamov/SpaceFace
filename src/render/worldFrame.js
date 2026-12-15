// ONE RENDERED-FRAME CLOCK FOR WORLD-SPACE LAYERS. One immutable WorldFrame per rendered frame;
// every world-space layer advances by the same game-time delta for that frame. The player's ship is
// a world-space body like any other: it is drawn at the same presented moment (main's DisplayClock
// keeps that moment up to one tick behind the newest sim pack on a clean stream, so the ship still
// answers the stick at once). The worker's FixedStepClock owns the ticks; this frame only reads the
// presented result.
//
// Which clock each lane uses:
//   world `dt` (slows in bullet time / the level-up pick, 0 while the world holds or Photo pauses)
//     - every drawn body (player included), bolts, combat cues, particles, trails, plumes, smoke
//       cadence, shader time, set pieces, backdrop, ship tilt and micro-motion, lighting
//     - the fence's correction-blend healing
//     - camera: impact shake and kick, the impact hold beat, the tether latch spring
//     - feel: hit/kill beats and cooldowns, FOV punch, speed lines, redline shake, combat pace cue
//   wall `wallDt` (unscaled present step)
//     - camera framing the player steers: follow spring, aim and velocity lead, zoom (manual,
//       speed, boost), boost framing, composition — while the world advances; it stops when the
//       world holds, so a held world is one still picture
//     - Photo mode's free camera (the world is paused; only the camera moves)
//     - feel's screen overlays: damage vignette and hard-blow edge pulse
//     - HUD and every other UI surface
//
//   frame   rendered-frame counter (throttles key on this, never on the mirror tick)
//   t       presented sim seconds: the moment the fence drew the world at this frame
//   dt      seconds the drawn world advanced this frame (>= 0; 0 while the world is held)
//   leadT   the moment the player's own ship and bolts are drawn at: equal to t (one clock)
//   leadDt  seconds that moment advanced this frame: equal to dt
//   phase   running sum of dt: a phase clock for pure animation. It keeps running where the sim
//           clock is held on purpose (docked, menus), so decor there still moves
//   wallDt  unscaled wall seconds since the last present (UI and the lanes listed above)
//   jumped  the presented moment re-seated this frame (new run, sector, re-entered tab). t leaps;
//           dt does not: nothing integrates the leap
//
// The renderer builds the frame once, right after it samples the snapshot fence. Paths that draw
// without sampling the fence (docked stage, menus, loading) begin a free-running frame that advances
// with the wall. Render only: the simulation never reads this.

import { tableVfxDrawWuFromState } from './tabletopPolicy.js';
import { easedPacingScale } from '../core/timeEffects.js';

export const WORLD_DT_MAX_S = 0.25; // the fence clamps one presented step to the same bound
const FREE_SAME_STREAM_S = 10;

const EMPTY = Object.freeze({
  frame: 0, t: 0, dt: 0, leadT: 0, leadDt: 0, phase: 0, wallDt: 0, jumped: false, free: true,
});

let current = EMPTY;
let frameNo = 0;
let lastPresentedS = NaN;
let lastLeadS = NaN;
let phaseS = 0;

function finiteOr(value, fallback) { return Number.isFinite(value) ? value : fallback; }

/**
 * Build this rendered frame's WorldFrame.
 *  - presentedS / leadS: the fence's presented and player-lead moments after this frame's sample.
 *  - free: no fence sample this frame (docked, menu, loading, opening hold): advance with the wall.
 *  - jumped: the fence re-seated this frame.
 *  - fallbackS: the sim clock to report as `t` when there is no presented moment.
 */
export function beginWorldFrame({
  wallDt = 0, presentedS = NaN, leadS = NaN, fallbackS = NaN, free = false, jumped = false,
} = {}) {
  finishWorldFrameSpread();
  const wall = Math.max(0, finiteOr(wallDt, 0));
  const wallStep = Math.min(wall, WORLD_DT_MAX_S);
  let t; let dt; let leadT; let leadDt; let leap = false; let freeRun = false;
  if (!free && Number.isFinite(presentedS)) {
    const delta = presentedS - lastPresentedS;
    if (jumped || !Number.isFinite(delta) || delta < 0 || delta > WORLD_DT_MAX_S) {
      // First frame of a stream or a re-seat: the moment leaps, the world integrates one wall step.
      leap = Number.isFinite(lastPresentedS);
      dt = wallStep;
    } else if (current.free) {
      // Back from a pause, a held frame or a menu: whatever the stream gained meanwhile is not
      // integrated in one frame either.
      dt = Math.min(delta, wallStep);
    } else {
      dt = delta;
    }
    t = presentedS;
    leadT = Number.isFinite(leadS) && leadS >= presentedS ? leadS : presentedS;
    const leadDelta = leadT - lastLeadS;
    leadDt = (leap || !Number.isFinite(leadDelta) || leadDelta < 0 || leadDelta > WORLD_DT_MAX_S) ? dt : leadDelta;
    lastPresentedS = presentedS;
    lastLeadS = leadT;
  } else {
    freeRun = true;
    dt = wallStep;
    leadDt = dt;
    // t never steps backwards inside a live stream. The state mirror normally sits tens of ms
    // AHEAD of the presented moment, so reporting it on a pause or a held frame and the presented
    // moment on the next flight frame would run the clock backwards, and effects that treat a
    // backwards clock as a new session would clear themselves on every unpause. While a stream
    // exists a free frame keeps its last presented moment; only `phase` free-runs. A sim clock
    // far away is a different session (new run, load, the dock's pinned clock): then t follows it.
    const sameStream = Number.isFinite(lastPresentedS)
      && (!Number.isFinite(fallbackS) || Math.abs(fallbackS - lastPresentedS) < FREE_SAME_STREAM_S);
    if (sameStream) {
      t = lastPresentedS;
      leadT = Number.isFinite(lastLeadS) ? lastLeadS : t;
    } else {
      t = Number.isFinite(fallbackS) ? fallbackS : current.t;
      leadT = t;
      lastPresentedS = NaN;
      lastLeadS = NaN;
    }
  }
  phaseS += dt;
  frameNo += 1;
  current = Object.freeze({
    frame: frameNo, t, dt, leadT, leadDt, phase: phaseS, wallDt: wall, jumped: leap, free: freeRun,
  });
  return current;
}

/**
 * The FrameClock: the three steps every presenter needs, built once per rendered frame.
 *   wallDt   unscaled wall seconds (clamped to 0.1): UI pieces — the pointer, the telekinesis overlay,
 *            HUD marks — animate on this, so they stay live while the world is held or in slow time
 *   wallT    running sum of wallDt: the one wall-time phase for UI animation (no private clocks)
 *   worldDt  seconds the drawn world advanced (0 while held): world VFX
 *   rate     the eased pacing scale (1 normal, 0.03 in telekinesis aim), read once per frame
 * Same object until the next beginWorldFrame; callers never write it.
 */
const clockRecord = { frame: -1, wallDt: 0, wallT: 0, worldDt: 0, rate: 1 };
let wallTSum = 0;
export function frameClock(state) {
  if (clockRecord.frame !== current.frame) {
    clockRecord.frame = current.frame;
    const wall = Math.min(current.wallDt, 0.1);
    wallTSum += wall;
    clockRecord.wallDt = wall;
    clockRecord.wallT = wallTSum;
    clockRecord.worldDt = current.dt;
    const rate = state ? easedPacingScale(state) : 1;
    clockRecord.rate = Number.isFinite(rate) ? rate : 1;
  }
  return clockRecord;
}

/** This rendered frame's clock. Stable (same object) until the next beginWorldFrame. */
export function getWorldFrame() { return current; }
export function worldTime() { return current.t; }
export function worldDt() { return current.dt; }
export function worldPhase() { return current.phase; }
export function worldFrameNumber() { return current.frame; }

/**
 * For a module that keeps its own running clock and may not be called every frame: returns the
 * world seconds that passed since its previous call (0 on the first), so it never needs wall time.
 */
export function createWorldStepper() {
  let last = NaN;
  return function worldStep() {
    const now = current.phase;
    const step = Number.isFinite(last) && now >= last ? now - last : 0;
    last = now;
    return step;
  };
}

// --- Proof instrument -------------------------------------------------------------------------
// Each migrated layer reports the seconds it ACTUALLY integrated this frame (after its own clamps
// and cadences). The spread is max − min across the layers that reported; one clock means 0.
// Frames where the presented moment leapt are counted apart: absolute-time readers leap with it.
const layerNames = [];
const layerAdvance = [];
let layerCount = 0;
const spread = {
  lastMs: 0, maxMs: 0, layers: 0, frames: 0, offFrames: 0, jumps: 0, worstLayer: '', lastLeadDriftMs: 0, maxLeadDriftMs: 0,
};
let publishTarget = null;
const SPREAD_EPS_MS = 0.01;

export function noteWorldLayer(name, advancedS) {
  if (!Number.isFinite(advancedS)) return;
  if (layerCount < 64) {
    layerNames[layerCount] = name;
    layerAdvance[layerCount] = advancedS;
    layerCount += 1;
  }
}

/** Where the spread is published each frame (state.render). */
export function setWorldClockPublishTarget(target) { publishTarget = target || null; }

function finishWorldFrameSpread() {
  const count = layerCount;
  layerCount = 0;
  if (current === EMPTY || current.free) return;
  if (current.jumped) { spread.jumps += 1; publishSpread(); return; }
  if (count < 1) return;
  let min = current.dt; let max = current.dt; let worst = ''; let worstOff = 0;
  for (let i = 0; i < count; i++) {
    const v = layerAdvance[i];
    if (v < min) min = v;
    if (v > max) max = v;
    const off = Math.abs(v - current.dt);
    if (off > worstOff) { worstOff = off; worst = layerNames[i]; }
  }
  const ms = (max - min) * 1000;
  spread.lastMs = ms;
  spread.layers = count;
  spread.frames += 1;
  if (ms > SPREAD_EPS_MS) spread.offFrames += 1;
  if (ms > spread.maxMs) { spread.maxMs = ms; spread.worstLayer = worst; }
  const drift = Math.abs(current.leadDt - current.dt) * 1000;
  spread.lastLeadDriftMs = drift;
  if (drift > spread.maxLeadDriftMs) spread.maxLeadDriftMs = drift;
  publishSpread();
}

function publishSpread() {
  const target = publishTarget;
  if (!target) return;
  target.worldClockSpreadMs = spread.lastMs;
  target.worldClockSpreadMaxMs = spread.maxMs;
  target.worldClockSpreadLayers = spread.layers;
  target.worldClockSpreadFrames = spread.frames;
  target.worldClockSpreadOffFrames = spread.offFrames;
  target.worldClockSpreadWorstLayer = spread.worstLayer;
  target.worldClockJumps = spread.jumps;
  target.worldClockLeadDriftMs = spread.lastLeadDriftMs;
  target.worldClockLeadDriftMaxMs = spread.maxLeadDriftMs;
}

export function getWorldClockSpread() { return { ...spread }; }

/** Test hook and new-session reset. */
export function resetWorldFrame() {
  current = EMPTY;
  frameNo = 0;
  lastPresentedS = NaN;
  lastLeadS = NaN;
  phaseS = 0;
  layerCount = 0;
  spread.lastMs = 0; spread.maxMs = 0; spread.layers = 0; spread.frames = 0; spread.offFrames = 0;
  spread.jumps = 0; spread.worstLayer = ''; spread.lastLeadDriftMs = 0; spread.maxLeadDriftMs = 0;
}

/**
 * The moment world-space visuals draw at. Live frames return the WorldFrame's t; a headless caller
 * that never began a frame (tests, benches, tools) is given its own state's sim clock.
 */
export function worldNowFor(state) {
  if (current !== EMPTY) return current.t;
  const t = state && state.simTime; // one-clock: headless fallback, no frame has begun
  return Number.isFinite(t) ? t : 0;
}

/** Drawn-world seconds per wall second this frame (1 where the frame free-runs). For UI gauges. */
export function worldAdvanceRatio() {
  if (current === EMPTY || current.free || !(current.wallDt > 0)) return 1;
  return Math.min(1.5, current.dt / current.wallDt);
}

// --- Presentation stamps --------------------------------------------------------------------
// The presented sim moment and the live table draw radius that the VFX read (was presentationSimClock).
// The render loop's wall clock keeps moving through pause, photo holds and the loading shell; these
// freeze with the world. vfx.update refreshes them once per frame.
let presentationSimS = 0;
let tableDrawWuS = NaN;

export function notePresentationFrame(state) {
  const t = worldNowFor(state);
  if (Number.isFinite(t)) presentationSimS = t;
  const draw = tableVfxDrawWuFromState(state || {});
  if (Number.isFinite(draw) && draw > 0) tableDrawWuS = draw;
}

export function presentationSimTime() { return presentationSimS; }
export function presentationTableDrawWu() { return tableDrawWuS; }

export function resetPresentationFrameClock() {
  presentationSimS = 0;
  tableDrawWuS = NaN;
}
