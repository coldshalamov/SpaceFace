// The presentation host samples the worker's retained history before servicing replies.
// One immutable record survives the entire callback, including cap skips and free frames.
// Time is in seconds except wallNowMs and the worker's deadlineMs (same monotonic epoch).
import { SIM_DT } from '../core/clock.js';
import { tableVfxDrawWuFromState } from './tabletopPolicy.js';

export const WORLD_DT_MAX_S = 0.25;
const DRAW_DELAY = 1.5 * SIM_DT;
const ARRIVAL_WINDOW_TICKS = 12;
const NO_PAIR = Object.freeze({ a: null, b: null, alpha: 1 });
const EMPTY = Object.freeze({
  frame: 0, wallNowMs: 0, wallDt: 0, uiDt: 0, steerDt: 0, wallT: 0, rate: 1, arrival: 1,
  gameT: 0, gameDt: 0, bracket: NO_PAIR, cut: null, worldState: 'held',
  worldReason: null, pictureStale: false, pace: 1,
  lifecycleGeneration: 0, originEpoch: 0, enterSerial: 0, admissionGeneration: 0,
  epoch: null, newestTick: null, newestTime: null,
  t: 0, dt: 0, leadT: 0, leadDt: 0, phase: 0, jumped: false, free: true,
});
let current = EMPTY;

// Tick ids, never references into the lane's reusable scratch. Pick the same adjacent
// committed pair as renderTable.bracket(), even if the writer publishes during this draw.
function bracketAt(ticks, count, time) {
  let i = 0;
  while (i + 2 < count && ticks[i + 1].simTime > time) i++;
  const b = ticks[i];
  const a = i + 1 < count ? ticks[i + 1] : b;
  const span = b.simTime - a.simTime;
  const alpha = span > 0 ? Math.max(0, Math.min(1, (time - a.simTime) / span)) : 1;
  return Object.freeze({
    a: a.tick, b: b.tick, alpha,
    publishA: a.publish, publishB: b.publish, timeA: a.simTime, timeB: b.simTime,
  });
}

/**
 * The runner supplies a callback id, its elapsed wall seconds and the newest-first lane
 * sample. A cap skip carries the previous callback's contribution to the next present.
 * Standalone render fixtures can supply an already sampled presentedS without a runner.
 */
export function beginWorldFrame({
  frame, wallNowMs, wallDt = 0, carry = false, history, deliberateHold = false,
  lifecycleGeneration = 0, originEpoch = 0, enterSerial = 0, admissionGeneration = 0,
  free = false, worldState, worldRun = null, presentedS, jumped = false,
} = {}) {
  const managed = frame !== undefined;
  if (current.managed && (!managed || (current.frame === frame
    && current.lifecycleGeneration === lifecycleGeneration))) return current;

  const newLife = current !== EMPTY && (lifecycleGeneration !== current.lifecycleGeneration
    || admissionGeneration !== current.admissionGeneration);
  if (newLife) resetWorldFrame();
  else finishWorldFrameSpread();
  const prev = current;
  const carried = carry && prev !== EMPTY;
  const before = carried ? prev.wallDt : 0;
  const elapsed = Number.isFinite(wallDt) ? Math.max(0, wallDt) : 0;
  const wall = Math.min(WORLD_DT_MAX_S, before + elapsed);
  const step = wall - before;
  const uiDt = Math.min(wall, 0.1);
  const wallT = prev.wallT + uiDt - (carried ? prev.uiDt : 0);
  const stateName = worldRun?.state ?? worldState ?? (free ? 'held' : 'running');
  const stalePicture = worldRun?.pictureStale === true;
  const running = stateName === 'running' && !stalePicture;
  const prevRunning = prev.worldState === 'running' && prev.pictureStale !== true;
  const count = history?.count ?? 0;
  const ticks = history?.ticks;
  const newest = count ? ticks[0] : null;
  const oldest = count ? ticks[count - 1] : null;
  const rate = Number.isFinite(newest?.rate) ? Math.max(0, newest.rate) : prev.rate;
  // Intentional simulation pace is its own field; wall time stays in wallDt/step.
  const intendedPace = Number.isFinite(worldRun?.pace) ? worldRun.pace : rate;
  // Ordinary battle pacing changes travel, never steering response. For a
  // timed hit, scale only this slice so a carried frame cannot rescale earlier input.
  const steerDt = running ? (carried ? prev.steerDt : 0) + step * (deliberateHold ? rate : 1) : 0;
  const epoch = newest?.epoch ?? prev.epoch;
  const direct = !managed && !free && Number.isFinite(presentedS);
  let cut = null;
  if (newLife) cut = 'lifecycle';
  else if (prev !== EMPTY && enterSerial !== prev.enterSerial) cut = 'sector';
  else if (prev !== EMPTY && originEpoch !== prev.originEpoch) cut = 'origin';
  else if (prev.epoch !== null && epoch !== prev.epoch) cut = 'epoch';
  else if (jumped || (direct && (presentedS < prev.gameT || presentedS - prev.gameT > WORLD_DT_MAX_S))
    || (newest && prev.newestTick !== null && (newest.tick < prev.newestTick
      || newest.simTime < prev.newestTime || newest.simTime - prev.newestTime > WORLD_DT_MAX_S))) cut = 'jump';
  else if (newest && prev.newestTick === null) cut = 'start';
  else if (running && !prevRunning && oldest && oldest.simTime > prev.gameT) cut = 'resume';

  let gameT = prev.gameT;
  let arrival = prev.arrival;
  if (direct) {
    gameT = presentedS;
  } else if (newest && cut) {
    gameT = Math.max(oldest.simTime, newest.simTime - DRAW_DELAY);
    if (cut === 'origin' || cut === 'sector') gameT = Math.max(prev.gameT, gameT);
  } else if (running && newest && step > 0 && rate > 0) {
    // Smooth in units of owed ticks. Count the whole batch once, including zero-tick
    // intervals between publications. A slow-time tick can span many display callbacks.
    const owed = step * rate / SIM_DT;
    const received = newest.tick - prev.newestTick;
    if (prevRunning) {
      // A batch can repay debt, but cannot make the worker faster than its stamp.
      arrival = Math.min(1, (ARRIVAL_WINDOW_TICKS * arrival + received) / (ARRIVAL_WINDOW_TICKS + owed));
    }
    const advance = step * rate * arrival;
    const predicted = prev.gameT + advance;
    const error = newest.simTime - DRAW_DELAY - predicted;
    // A steady 60 Hz source is a staircase on a faster display. Spread phase
    // correction across the arrival window instead of chasing every tick edge.
    const correction = error * owed / ARRIVAL_WINDOW_TICKS;
    const slew = Math.max(-0.1 * advance, Math.min(0.1 * advance, correction));
    gameT = Math.max(prev.gameT, oldest.simTime, Math.min(newest.simTime, predicted + slew));
  }
  if (cut || !running) arrival = 1;
  // Late pictures move the ships to the newest moment at once. It is the same fight, so sparks,
  // smoke and debris age with them, by one full step at most. A new place or timeline, a re-seat,
  // a step back and the return from a menu owe them nothing.
  const leap = gameT - prev.gameT;
  const caughtUp = !cut || (stateName === 'running' && prev.worldState === 'running' && !jumped && leap > 0
    && (cut === 'resume' || cut === 'jump' || cut === 'origin'));
  const delta = !caughtUp ? 0 : cut ? Math.min(WORLD_DT_MAX_S, leap) : leap;
  const gameDt = delta + (running && carried && caughtUp ? prev.gameDt : 0);
  let bracket = prev.bracket;
  if (newest && (cut || running)) bracket = bracketAt(ticks, count, gameT);
  else if (cut) bracket = NO_PAIR;
  if (carried) cut ||= prev.cut;
  current = Object.freeze({
    frame: frame ?? prev.frame + 1, managed, wallNowMs: wallNowMs ?? prev.wallNowMs + step * 1000,
    wallDt: wall, uiDt, steerDt, wallT, rate, pace: intendedPace, arrival, gameT, gameDt, bracket, cut,
    worldState: stateName, worldReason: worldRun?.reason ?? null, pictureStale: stalePicture,
    lifecycleGeneration, originEpoch, enterSerial, admissionGeneration, epoch,
    newestTick: newest?.tick ?? (cut ? null : prev.newestTick),
    newestTime: newest?.simTime ?? (cut ? null : prev.newestTime),
    // Existing presenters use these names. Free-scene decor may animate during a hold.
    t: gameT, dt: gameDt, leadT: gameT, leadDt: gameDt, jumped: !!cut, free: !running,
    phase: prev.phase + (running ? delta : step),
  });
  return current;
}

// The camera and VFX use the UI-clamped wall step. This view owns no time.
const clockRecord = {};
export function frameClock() {
  clockRecord.frame = current.frame;
  clockRecord.wallDt = current.uiDt;
  clockRecord.wallT = current.wallT;
  clockRecord.worldDt = current.gameDt;
  clockRecord.rate = current.rate;
  return clockRecord;
}

/** This rendered frame's clock. Stable (same object) until the next beginWorldFrame. */
export function getWorldFrame() { return current; }
export function worldTime() { return current.t; }
export function worldDt() { return current.dt; }
export function worldPhase() { return current.phase; }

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
  resetPresentationFrameClock();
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

/** The simulation tick on screen now, for what the sim stamps in ticks. A hold stops it; `phase` runs on. */
export function worldTickFor(state) {
  const { tick, simTime } = state || {};
  return Number.isFinite(tick) && Number.isFinite(simTime) ? tick + (worldNowFor(state) - simTime) / SIM_DT : NaN;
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
