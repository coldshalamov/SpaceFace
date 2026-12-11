// BP-07.1 MASS-FEEL.
//
// Pure before/after fitting readout. It splices a candidate fitting, calls the
// shipped getDerivedStats path for both sides, and reports the handling deltas a
// fitting UI can render later.
import { MODULES } from '../../data/modules.js';
import { SHIPS } from '../../data/ships.js';
import { buildSlotList, fits, getDerivedStats } from '../../systems/ships.js';
import { estimateBrakingSolution } from '../../core/flight/flightTelemetry.js';
import { resolvePropulsionProfile } from '../../core/flight/propulsionCatalog.js';
import { governedFightSpeedFor, travelSpeedFor, yawResponseFor } from '../../systems/shipCapabilities.js';

export const MASS_DELTA_METRICS = Object.freeze([
  // NXB-030: these chips used to read the legacy `turnRate`/`maxSpeed` spec fields, which kept
  // mass-scaling after the live law stopped — so a cargo pod claimed "Turn -14% · Top speed -22%"
  // for changes the kernel never commands. 'Turn' now reads yaw response (propulsion.yawAccel,
  // the channel mass actually moves) and 'Top speed' the travel ceiling the drive publishes.
  Object.freeze({ id: 'turn', label: 'Turn', source: 'propulsion.yawAccel', unit: 'pct', basis: 'fit', verbDown: 'sluggish', verbUp: 'twitchier' }),
  Object.freeze({ id: 'topSpeed', label: 'Top speed', source: 'propulsion.travelCeiling', unit: 'pct', basis: 'fit', verbDown: 'slower', verbUp: 'faster' }),
  // INF-081: braking is a SITUATIONAL prediction, not a fit stat — it depends on speed,
  // attitude, and load. The value comes from the live braking solution (same function,
  // same derived propulsion profile the undocked ship flies with), evaluated at the
  // canonical probe: top speed, cruising attitude. Fit stats are unconditional.
  Object.freeze({ id: 'stopDistance', label: 'Stop distance', source: 'flight.brakingSolution', unit: 'wu', basis: 'situational', assumption: 'best stop from governed fight speed', verbDown: 'shorter stop', verbUp: 'longer stop' }),
  Object.freeze({ id: 'bank', label: 'Bank', source: 'derived.bankFactor', unit: 'raw', basis: 'fit', verbDown: 'flatter', verbUp: 'rollier' }),
  Object.freeze({ id: 'massRatio', label: 'Mass ratio', source: 'derived.mass/baseMass', unit: 'raw', basis: 'fit', verbDown: 'lighter', verbUp: 'heavier' }),
]);

const MODULE_BY_ID = new Map(MODULES.map((moduleDef) => [moduleDef.id, moduleDef]));
const SHIP_BY_ID = new Map(SHIPS.map((shipDef) => [shipDef.id, shipDef]));

export function spliceCandidateFitting(shipId, beforeFittings = [], candidate = {}) {
  const shipDef = SHIP_BY_ID.get(shipId);
  if (!shipDef) return { ok: false, reason: 'unknown_ship', fittings: [] };
  const moduleDef = MODULE_BY_ID.get(candidate.moduleId);
  if (!moduleDef) return { ok: false, reason: 'unknown_module', fittings: normalizedFittings(shipDef, beforeFittings) };
  const slots = buildSlotList(shipDef);
  const fittings = normalizedFittings(shipDef, beforeFittings);
  const explicitSlot = Number.isInteger(candidate.slotIndex);
  const slotIndex = explicitSlot ? candidate.slotIndex : slots.findIndex((slot, index) => !fittings[index] && fits(slot, moduleDef));
  if (!explicitSlot && slotIndex < 0) {
    return { ok: false, reason: 'does_not_fit', moduleId: moduleDef.id, fittings };
  }
  const slot = slots[slotIndex];
  if (!slot) return { ok: false, reason: 'unknown_slot', fittings };
  if (!fits(slot, moduleDef)) {
    return { ok: false, reason: 'does_not_fit', slotIndex, slot, moduleId: moduleDef.id, fittings };
  }
  const next = fittings.slice();
  next[slotIndex] = moduleDef.id;
  return { ok: true, reason: 'ok', slotIndex, slot, moduleId: moduleDef.id, fittings: next };
}

export function buildMassDelta(shipId, options = {}) {
  const shipDef = SHIP_BY_ID.get(shipId);
  if (!shipDef) return null;
  const beforeFittings = normalizedFittings(shipDef, options.beforeFittings || []);
  const after = Array.isArray(options.afterFittings)
    ? { ok: true, reason: 'provided_after', fittings: normalizedFittings(shipDef, options.afterFittings) }
    : spliceCandidateFitting(shipId, beforeFittings, {
      moduleId: options.candidateModuleId,
      slotIndex: options.slotIndex,
    });
  if (!after.ok) return Object.freeze({
    shipId,
    ok: false,
    reason: after.reason,
    slotIndex: after.slotIndex,
    moduleId: after.moduleId || options.candidateModuleId || null,
    beforeFittings: Object.freeze(beforeFittings),
    afterFittings: Object.freeze(after.fittings || beforeFittings),
    metrics: Object.freeze([]),
    summary: '',
  });

  const beforeStats = summarizeStats(shipId, beforeFittings, options.player || null);
  const afterStats = summarizeStats(shipId, after.fittings, options.player || null);
  const metrics = MASS_DELTA_METRICS.map((metric) => deltaMetric(metric, beforeStats, afterStats));
  return Object.freeze({
    shipId,
    ok: true,
    reason: after.reason,
    slotIndex: after.slotIndex,
    moduleId: after.moduleId || null,
    beforeFittings: Object.freeze(beforeFittings),
    afterFittings: Object.freeze(after.fittings.slice()),
    before: Object.freeze(beforeStats),
    after: Object.freeze(afterStats),
    metrics: Object.freeze(metrics),
    summary: formatMassDelta(metrics),
  });
}

export function summarizeStats(shipId, fittings = [], player = null) {
  const shipDef = SHIP_BY_ID.get(shipId);
  if (!shipDef) return null;
  const derived = getDerivedStats(shipId, fittings, player);
  const baseMass = finite(shipDef.mass, 1);
  return Object.freeze({
    turn: yawResponseFor(derived),
    topSpeed: travelSpeedFor(derived),
    stopDistance: liveStopDistance(derived),
    bank: finite(derived.bankFactor, 0),
    massRatio: baseMass > 0 ? finite(derived.mass, baseMass) / baseMass : 1,
  });
}

/**
 * INF-081: stop distance from the LIVE braking solution, not a parallel formula. The old
 * readout used v^2/2·reverseAccel only, which ignores the flip-and-burn the arrival cue
 * and the route follower assume — it quoted stops roughly twice as long as the ship
 * actually flies. This feeds the derived propulsion profile of THIS fit (the same shape
 * resolvePropulsionProfile hydrates undocked) into the same estimator, at the canonical
 * probe both displays can share: governed fight speed, cruising attitude. Null when the
 * fit cannot move or cannot brake, so displays render '—' instead of a fantasy number.
 */
export function liveStopDistance(derived) {
  // The probe speed is the governed fight cap — the same basis the same screen's own stop
  // forecast reads (shipBandModels.liveStopDistance), never the legacy spec field that used
  // to masquerade as top speed (NXB-030).
  const speed = governedFightSpeedFor(derived);
  if (!(speed > 0)) return null;
  const solution = estimateBrakingSolution(
    { pos: { x: 0, z: 0 }, vel: { x: speed, z: 0 }, rot: 0, angVel: 0 },
    (derived && derived.propulsion) || {},
  );
  if (!solution) return null;
  const best = Math.min(solution.directDistance, solution.flipBurnDistance);
  return Number.isFinite(best) ? best : null;
}

/**
 * FH2-HEAVY-HOLD: the stop distance this body needs from its CURRENT velocity, flown
 * on the live propulsion profile the flight model resolves for it (cargo mass already
 * folded into that profile by the ships owner). This is the in-flight reader beside
 * the fit-screen probe above: same braking estimator, live speed instead of the
 * governed-fight-speed probe. Null when the body cannot be read, so callers show no
 * number rather than a fantasy one; 0 at rest.
 */
export function liveFlightStopDistance(body, state = null) {
  if (!body || !body.vel || !body.pos) return null;
  const speed = Math.hypot(finite(body.vel.x, 0), finite(body.vel.z, 0));
  if (!(speed > 0)) return 0;
  const profile = resolvePropulsionProfile(body, state);
  if (!profile) return null;
  const solution = estimateBrakingSolution(body, profile);
  if (!solution) return null;
  const best = Math.min(solution.directDistance, solution.flipBurnDistance);
  return Number.isFinite(best) ? best : null;
}

/**
 * The heavy-hold tell, as one plain line: shown only when the distance needed to stop
 * exceeds the surface distance to the nearest gate or rock. `hazard` is
 * { label: 'gate' | 'rock', distance } in metres (world units read as metres, the
 * same unit the speed dial prints). Null when the stop fits or either side is unknown.
 */
export function heavyHoldWarningText(stopDistance, hazard) {
  const stop = finite(stopDistance, NaN);
  const gap = hazard ? finite(hazard.distance, NaN) : NaN;
  if (!Number.isFinite(stop) || !Number.isFinite(gap) || !(stop > gap)) return null;
  const label = hazard.label === 'gate' ? 'gate' : 'rock';
  return `Stop ${formatMetres(stop)} m · ${label} ${formatMetres(gap)} m`;
}

function formatMetres(value) {
  return String(Math.round(finite(value, 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function stopDistanceEstimate(flightModel) {
  const speed = finite(flightModel && flightModel.maxSpeed, 0);
  const brake = Math.max(0, finite(flightModel && flightModel.reverseAccel, 0));
  if (speed <= 0 || brake <= 0) return 0;
  return speed * speed / (2 * brake);
}

export function formatMassDelta(metrics = []) {
  return metrics
    .filter((metric) => metric.id !== 'massRatio')
    .map((metric) => `${metric.label} ${formatDelta(metric)}`)
    .join(' · ');
}

function deltaMetric(metric, beforeStats, afterStats) {
  const rawBefore = beforeStats && beforeStats[metric.id];
  const rawAfter = afterStats && afterStats[metric.id];
  // A null side (e.g. a fit that cannot brake) is unknown, not zero: the readout must
  // not print a confident +0 against a fantasy baseline.
  if (rawBefore == null || rawAfter == null) {
    return Object.freeze({
      id: metric.id,
      label: metric.label,
      source: metric.source,
      before: null,
      after: null,
      delta: null,
      pct: null,
      unit: metric.unit,
      basis: metric.basis || 'fit',
      assumption: metric.assumption || null,
      verb: 'unknown',
    });
  }
  const before = finite(rawBefore, 0);
  const after = finite(rawAfter, 0);
  const delta = after - before;
  const pct = before !== 0 ? (delta / Math.abs(before)) * 100 : 0;
  return Object.freeze({
    id: metric.id,
    label: metric.label,
    source: metric.source,
    before: round3(before),
    after: round3(after),
    delta: round3(delta),
    pct: round2(pct),
    unit: metric.unit,
    basis: metric.basis || 'fit',
    assumption: metric.assumption || null,
    verb: delta < 0 ? metric.verbDown : (delta > 0 ? metric.verbUp : 'unchanged'),
  });
}

function formatDelta(metric) {
  if (metric.before == null || metric.after == null || metric.delta == null) return '—';
  if (metric.unit === 'pct') return `${signed(round1(metric.pct))}%`;
  if (metric.unit === 'wu') return `${signed(Math.round(metric.delta))} m`;
  return signed(metric.delta);
}

function normalizedFittings(shipDef, fittings) {
  const slots = buildSlotList(shipDef);
  const out = new Array(slots.length).fill(null);
  for (let i = 0; i < slots.length; i++) out[i] = fittings && fittings[i] || null;
  return out;
}

function signed(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || Object.is(n, -0)) return '0';
  return n > 0 ? `+${n}` : `${n}`;
}

function finite(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function round1(value) {
  return Math.round(finite(value, 0) * 10) / 10;
}

function round2(value) {
  return Math.round(finite(value, 0) * 100) / 100;
}

function round3(value) {
  return Math.round(finite(value, 0) * 1000) / 1000;
}
