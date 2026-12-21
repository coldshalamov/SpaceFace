import { SECTOR_GLOBAL_ORIGINS } from '../data/sectorCoordinates.js';

// Shared timing and value interpolation for sector-owned presentation. Simulation membership may
// change at one fixed-step boundary; the player-facing presentation eases into that new identity.

export const SECTOR_VISUAL_TRANSITION_SECONDS = 1.5;

export function easeSectorTransition(value) {
  const t = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return t * t * (3 - 2 * t);
}

export function snapshotSectorPost(post, out = {}) {
  const source = post && typeof post === 'object' ? post : null;
  out.exposure = Number.isFinite(source && source.exposure) ? source.exposure : null;
  out.bloomStrengthScale = Number.isFinite(source && source.bloomStrengthScale)
    ? source.bloomStrengthScale
    : 1;
  out.bloomThresholdBias = Number.isFinite(source && source.bloomThresholdBias)
    ? source.bloomThresholdBias
    : 0;
  return out;
}

export function interpolateSectorPost(start, target, t, out = {}) {
  const a = start || {};
  const b = target || {};
  out.exposure = interpolateOptional(a.exposure, b.exposure, t);
  out.bloomStrengthScale = interpolateNumber(a.bloomStrengthScale, b.bloomStrengthScale, t, 1);
  out.bloomThresholdBias = interpolateNumber(a.bloomThresholdBias, b.bloomThresholdBias, t, 0);
  return out;
}

function interpolateOptional(start, target, t) {
  const hasStart = Number.isFinite(start);
  const hasTarget = Number.isFinite(target);
  if (hasStart && hasTarget) return start + (target - start) * t;
  if (hasTarget) return t >= 1 ? target : null;
  return hasStart ? (t >= 1 ? null : start) : null;
}

function interpolateNumber(start, target, t, fallback) {
  const a = Number.isFinite(start) ? start : fallback;
  const b = Number.isFinite(target) ? target : fallback;
  return a + (b - a) * t;
}

/** The departure remains authoritative while deferred entry changes membership. */
export function jumpDirection(state, out = {}) {
  const jump = state?.jump;
  if (!jump || jump._unfiled || (jump.state !== 'CHARGING' && jump.state !== 'JUMPING')) return null;
  const from = SECTOR_GLOBAL_ORIGINS[jump._departedSectorId ?? state.world?.currentSectorId];
  const to = SECTOR_GLOBAL_ORIGINS[jump.targetSectorId];
  if (!from || !to) return null;
  const x = to.x - from.x, z = to.z - from.z;
  const length = Math.hypot(x, z);
  if (!length) return null;
  out.x = x / length;
  out.z = z / length;
  return out;
}

// Called after the sky owner has selected this frame's plate and silhouette.
// A cancelled spool releases along its last axis. A crossing discards it outright.
export function updateTravelSky(sky, dt) {
  const state = sky.state, jump = state?.jump;
  const frame = sky._travelSky ??= { sector: sky._sectorId, amount: 0, waiting: false };
  const reduced = !!state?.settings?.video?.motionReduce;
  const changed = frame.sector !== sky._sectorId;
  if (changed) {
    frame.sector = sky._sectorId;
    frame.amount = 0;
    frame.waiting = true;
  }
  const pending = frame.waiting || (jump?.state === 'JUMPING' && jump.targetSectorId === frame.sector);
  if (!changed && !sky._sectorTransition?.active
      && (!sky._paintedSkyArt || sky._paintedSkyReady)
      && (!sky._skyBaseArt || sky.deepSkyBases?.readyId === sky._skyBaseArt.plate)) frame.waiting = false;
  if (pending) frame.amount = 0;
  else if (jumpDirection(state, frame)) {
    frame.amount = jump.state === 'CHARGING'
      ? 0.45 * easeSectorTransition(jump.chargeT / jump.chargeNeeded)
      : 0.45 + 0.55 * easeSectorTransition(jump.blend);
  } else frame.amount = Math.max(0, frame.amount - Math.max(0, Math.min(dt || 0, 0.05)) * 3);
  const edgePhase = Math.min(1, frame.amount * 4);
  frame.edge = reduced && edgePhase < 1 ? 0.045 * Math.sin(Math.PI * edgePhase) : 0;
  frame.quiet = reduced || pending;
  applyTravelStretch(sky.stars, frame);
  applyTravelStretch(sky.flares, frame);
  return frame;
}

function applyTravelStretch(layer, frame) {
  const u = layer?.mat?.uniforms;
  if (!u?.uSmearStretch) return;
  if (frame.quiet) u.uSmearStretch.value = 1;
  else if (frame.amount > 0) {
    u.uFlowWorld.value.set(frame.x, frame.z);
    u.uSmearStretch.value = 1 + frame.amount * 2;
  }
}
