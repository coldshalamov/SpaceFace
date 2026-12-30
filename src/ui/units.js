// src/ui/units.js — THE friendly unit print (owner 2026-10-28; plain-units sweep 2026-11-20;
// FIRST-UX-1 2026-11-30). One home for every displayed distance, speed and travel time.
//
// The sim measures in world units (wu). One world unit is one metre (ARCHITECTURE §units:
// "distances are world units (wu), ~1 m visually"), so a speed in wu/s prints in m/s and a gap
// in wu prints in m. The conversion is stated once here — never retyped at a call site — so
// speed × time = distance on every screen. If the world scale ever changes, it changes here and
// every surface follows; a surface that re-derives its own number is the bug this file exists
// to prevent (the "distances disagree by ten" class: two scales in two files).
//
// Pure text: no state, no DOM.

/** World units per displayed metre. The one conversion every surface shares. */
export const WU_PER_METRE = 1;

/** World units → the metres a player reads. */
export function worldUnitsToMetres(wu) {
  const n = Number(wu);
  return Number.isFinite(n) ? n / WU_PER_METRE : NaN;
}

/** The metres a player reads → world units (the inverse, for round-trip tests and callers that
 *  hold a designed metre figure). */
export function metresToWorldUnits(metres) {
  const n = Number(metres);
  return Number.isFinite(n) ? n * WU_PER_METRE : NaN;
}

/**
 * A speed: "32 m/s". The same unit the Speed Dial prints.
 */
export function formatSpeed(n) {
  const v = worldUnitsToMetres(n);
  if (!Number.isFinite(v)) return '—';
  return `${Math.round(v)} m/s`;
}

/**
 * A distance: "457 m" under a thousand, then "4.0 km" (one decimal below 10k, none above it).
 * The shared radar grammar's rule (tacticalMapGrammar.formatRadarDistance), so a map, a dial
 * and a hover tag all quote the same reading for the same world gap.
 */
export function formatDistance(n) {
  if (n == null || (typeof n === 'string' && !n.trim())) return '\u2014';
  const d = worldUnitsToMetres(n);
  if (!Number.isFinite(d)) return '—';
  const v = Math.abs(d);
  if (v >= 1000) return `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)} km`;
  return `${Math.round(v)} m`;
}

/**
 * An arrival time in the HUD's short form: "6s" under a minute, then "3m".
 * A non-finite or non-positive time is the em dash — never a fabricated ETA.
 */
export function formatEta(seconds) {
  const s = Number(seconds);
  if (!Number.isFinite(s) || s <= 0) return '—';
  return s < 60 ? `${Math.max(1, Math.round(s))}s` : `${Math.round(s / 60)}m`;
}

/**
 * A span of game time: "45s", "5m 3s", "1h 30m", and "2h" for a whole hour. `coarse` drops the seconds
 * from a minute up, for a line that is read once and not watched. A missing time reads "0s".
 */
export function formatDuration(seconds, { coarse = false } = {}) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  if (m > 0) return coarse ? `${m}m` : `${m}m ${s % 60}s`;
  return `${s}s`;
}

/**
 * The one travel readout: a distance, the closing speed and the ETA derived from the SAME two
 * numbers in the SAME unit. Every arrow/tracker/route surface uses this so a target can never
 * print "375 m" beside an ETA that implies a different scale.
 *
 * `closingSpeed` is the component of velocity toward the target in wu/s (positive = closing).
 * Below 5 m/s the ETA is unknown: a slow drift is not an arrival time.
 */
export function formatTravelReadout({ distance, closingSpeed = 0 } = {}, out = null) {
  const result = out && typeof out === 'object' ? out : {};
  const d = Number(distance);
  const closing = Number(closingSpeed);
  const valid = Number.isFinite(d) && d >= 0;
  const etaS = valid && Number.isFinite(closing) && closing > 5 ? d / closing : null;
  result.distance = valid ? d : null;
  result.closingSpeed = Number.isFinite(closing) ? closing : 0;
  result.etaS = etaS;
  result.distanceText = valid ? formatDistance(d) : '—';
  result.etaText = etaS == null ? 'ETA —' : `ETA ${formatEta(etaS)}`;
  return result;
}

/** Flight instruments sample position and velocity together, once per destination. */
export function travelFromPose(pilot, pos, out = {}) {
  if (!pilot?.pos || !pos) {
    out.distanceWu = null;
    out.closingSpeed = 0;
    out.etaS = null;
    out.distanceText = 'ROUTE PENDING';
    out.etaText = 'ETA —';
    return out;
  }
  const dx = pos.x - pilot.pos.x, dz = pos.z - pilot.pos.z;
  const distance = Math.hypot(dx, dz);
  const closingSpeed = distance > 0
    ? ((Number(pilot.vel?.x) || 0) * dx + (Number(pilot.vel?.z) || 0) * dz) / distance : 0;
  out.distanceWu = distance;
  return formatTravelReadout({ distance, closingSpeed }, out);
}
