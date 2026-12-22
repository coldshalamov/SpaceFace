// Pure deterministic response policy for lawful-jurisdiction incidents. The registered
// lawSecurity system owns lifecycle/events; this module owns only timing, strength, selection,
// and arrival geometry so those contracts can be tested without a world root.
import { hash32 } from '../core/rng.js';
import { THRESHOLD } from '../systems/heat.js';

export function authorityResponsePolicy(securityValue, offenceCount = null) {
  const security = round(clamp(Number(securityValue), 0, 1), 2);
  const ladder = authorityOffenceLadder(security, offenceCount);
  return Object.freeze({
    security,
    dispatchDelayS: roundQuarter(1.25 + (1 - security) * 5),
    responderCap: ladder.applies ? ladder.responderCap : (security >= 0.85 ? 3 : security >= 0.5 ? 2 : 1),
    reserveAllowed: ladder.applies && ladder.rung !== 'full' ? false : security >= 0.55,
    challengeWindowS: roundQuarter(1 + (1 - security) * 0.75),
  });
}

// ── OUTLAW-HOUR offence ladder (sectors with security >= 0.9 only) ──────────────────────────
// First priced offence: a hail and the fine offered on the spot — no dispatch. Second: one
// patrol. Third and after: the full response. Below 0.9 security the standing policy above is
// the whole answer, exactly as before. `offenceCount` is the heat owner's priced-offence ledger
// (`player.heatOffenceCount`); null (no count supplied) means the ladder does not apply, so
// every existing single-argument caller keeps today's behaviour byte for byte.
export const HIGH_SECURITY_LADDER_MIN = 0.9;
export const OFFENCE_LADDER_RUNG = Object.freeze({
  HAIL_FINE: 'hail_fine',
  PATROL: 'patrol',
  FULL: 'full',
});

export function authorityOffenceLadder(securityValue, offenceCount) {
  const security = round(clamp(Number(securityValue), 0, 1), 2);
  const n = offenceCount == null ? null : Math.max(0, Math.floor(Number(offenceCount) || 0));
  const applies = n != null && security >= HIGH_SECURITY_LADDER_MIN;
  const rung = !applies ? null
    : n <= 1 ? OFFENCE_LADDER_RUNG.HAIL_FINE
      : n === 2 ? OFFENCE_LADDER_RUNG.PATROL
        : OFFENCE_LADDER_RUNG.FULL;
  return Object.freeze({
    applies,
    security,
    offenceCount: n,
    rung,
    fineOffered: rung === OFFENCE_LADDER_RUNG.HAIL_FINE,
    dispatchAllowed: rung === OFFENCE_LADDER_RUNG.PATROL || rung === OFFENCE_LADDER_RUNG.FULL,
    responderCap: rung === OFFENCE_LADDER_RUNG.HAIL_FINE ? 0
      : rung === OFFENCE_LADDER_RUNG.PATROL ? 1
        : security >= 0.85 ? 3 : security >= 0.5 ? 2 : 1,
  });
}

export function rankLawfulResponders(candidates, anchor, {
  aggressorId = null,
  cap = 1,
  radius = Infinity,
} = {}) {
  const limitSq = Number.isFinite(radius) ? Math.max(0, radius) ** 2 : Infinity;
  const unique = new Map();
  for (const entity of Array.isArray(candidates) ? candidates : []) {
    // RC-CHASE (row 462): a wanted-sweep hull is lawful — it witnesses, it charges lawful_kill
    // when destroyed — but it is already committed to the bounty search. Letting the responder
    // pool retask it would pull the search party off the hunt and pollute every wreck frame it
    // flies through, so it marks itself off the dispatch list by its own tag.
    if (!entity || entity.alive === false || entity.type !== 'ship'
      || entity.id === aggressorId || !entity.data || !entity.data.ai || entity.data.ai.lawful !== true
      || entity.data.wantedSweepUnit === true
      || distanceSq(entity.pos, anchor) > limitSq) continue;
    unique.set(stableId(entity.id), entity);
  }
  return [...unique.values()]
    .sort((a, b) => distanceSq(a.pos, anchor) - distanceSq(b.pos, anchor)
      || stableId(a.id).localeCompare(stableId(b.id)))
    .slice(0, Math.max(0, Math.floor(Number(cap) || 0)));
}

// A reserve unit launching from its own station clears the dock ring by this much before it turns
// toward the incident, and never starts closer than this to the aggressor it is answering.
export const RESERVE_STATION_LAUNCH_CLEARANCE_WU = 40;
export const RESERVE_STATION_LAUNCH_MIN_LEG_WU = 150;

export const WITNESS_FRAME_HALF_WU = 126;

export function reserveArrivalPoint({
  anchor,
  aggressorPos,
  jurisdictionRadius,
  seed = 1,
  incidentId = 'law:incident',
  station = null,
  frameHalfWu = null,
} = {}) {
  const origin = finitePoint(anchor);
  const aggressor = finitePoint(aggressorPos, origin);
  // PQ-138.00 (the witness has a choice): reserves launch from the jurisdiction's own station when
  // that station is a real body in the world and the incident is inside its reach. The sector law
  // card promises "reserve units available"; those units live at the port, and a kill witnessed
  // near the port gets a pursuer the player can see within the ten seconds B10a allows. Before
  // this, every reserve entered on a ring of at least 2000 WU — ten camera widths out — so the
  // chase half of the choice always happened off-stage. Nothing still pops onto the fight: the
  // launch point sits on the dock ring's far side from the aggressor whenever the aggressor is
  // close, and a station that is not in the world (or is out of reach) keeps the ring below.
  const stationOrigin = station && station.pos
    && Number.isFinite(station.pos.x) && Number.isFinite(station.pos.z)
    ? { x: station.pos.x, z: station.pos.z }
    : null;
  if (stationOrigin) {
    const reach = Math.max(0, Number(jurisdictionRadius) || 0) + 700;
    if (distanceSq(stationOrigin, origin) <= reach * reach) {
      const launch = Math.max(60, Number(station.launchRadius) || 0) + RESERVE_STATION_LAUNCH_CLEARANCE_WU;
      const spread = (hash32(seed, incidentId, 'law_reserve_launch') / 0xffffffff - 0.5) * (Math.PI / 3);
      const toward = Math.atan2(origin.z - stationOrigin.z, origin.x - stationOrigin.x) + spread;
      const near = pointAt(stationOrigin, toward, launch);
      const far = pointAt(stationOrigin, toward + Math.PI, launch);
      const minLeg = RESERVE_STATION_LAUNCH_MIN_LEG_WU;
      if (distanceSq(near, aggressor) >= minLeg * minLeg) return Object.freeze(pullIntoFrame(near, aggressor, frameHalfWu, station));
      if (distanceSq(far, aggressor) >= minLeg * minLeg) return Object.freeze(pullIntoFrame(far, aggressor, frameHalfWu, station));
    }
  }
  const radius = Math.max(2000, Math.max(0, Number(jurisdictionRadius) || 0) + 700);
  const angle = hash32(seed, incidentId, 'law_reserve_arrival') / 0xffffffff * Math.PI * 2;
  const first = pointAt(origin, angle, radius);
  const opposite = pointAt(origin, angle + Math.PI, radius);
  const picked = distanceSq(first, aggressor) >= 900 * 900 ? first : opposite;
  return Object.freeze(pullIntoFrame(picked, aggressor, frameHalfWu, station));
}

function pullIntoFrame(point, aggressor, frameHalfWu, station) {
  const half = Number(frameHalfWu);
  if (!(half > 0)) return point;
  const dx = point.x - aggressor.x;
  const dz = point.z - aggressor.z;
  const dist = Math.hypot(dx, dz);
  const keepOff = 40;
  // The chase picture is shorter than the 126 WU screen constant along the
  // near edge, so the visible ring sits at half of that constant.
  const edge = Math.max(keepOff, Math.min(half * 0.5, half - 16));
  let placed;
  if (dist <= half && dist >= keepOff) placed = { x: point.x, z: point.z };
  else if (dist < 1e-6) placed = { x: aggressor.x + edge, z: aggressor.z };
  else {
    const scale = edge / dist;
    placed = { x: aggressor.x + dx * scale, z: aggressor.z + dz * scale };
  }
  const origin = station && station.pos;
  if (!origin || !Number.isFinite(origin.x) || !Number.isFinite(origin.z)) return placed;
  const clear = Math.max(Number(station.launchRadius) || 0, 80);
  const clearOfStation = (p) => Math.hypot(p.x - origin.x, p.z - origin.z) >= clear;
  if (clearOfStation(placed)) return placed;
  // The close ring can sit entirely inside a station when the fight is beside
  // the port. Walk outward, both ways, and stop at the first point that is
  // still on the glass and outside the body.
  const away = Math.atan2(aggressor.z - origin.z, aggressor.x - origin.x);
  const inner = Math.max(keepOff, Math.hypot(placed.x - aggressor.x, placed.z - aggressor.z));
  const outer = Math.max(inner, half - 1);
  for (let ring = 0; ring <= 8; ring++) {
    const radius = inner + (outer - inner) * (ring / 8);
    for (let step = 0; step < 32; step++) {
      const turn = Math.ceil(step / 2) * (Math.PI / 16);
      const ang = away + (step % 2 === 0 ? turn : -turn);
      const candidate = {
        x: aggressor.x + Math.cos(ang) * radius,
        z: aggressor.z + Math.sin(ang) * radius,
      };
      if (clearOfStation(candidate)) return candidate;
    }
  }
  return {
    x: aggressor.x + Math.cos(away) * outer,
    z: aggressor.z + Math.sin(away) * outer,
  };
}

function pointAt(origin, angle, radius) {
  return {
    x: origin.x + Math.cos(angle) * radius,
    z: origin.z + Math.sin(angle) * radius,
  };
}

function finitePoint(value, fallback = { x: 0, z: 0 }) {
  return {
    x: Number.isFinite(value && value.x) ? value.x : fallback.x,
    z: Number.isFinite(value && value.z) ? value.z : fallback.z,
  };
}

function distanceSq(a, b) {
  const dx = (Number(a && a.x) || 0) - (Number(b && b.x) || 0);
  const dz = (Number(a && a.z) || 0) - (Number(b && b.z) || 0);
  return dx * dx + dz * dz;
}

function stableId(value) {
  return `${typeof value}:${String(value)}`;
}

function roundQuarter(value) {
  return Math.round(value * 4) / 4;
}

function round(value, digits) {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function clamp(value, min, max) {
  const finite = Number.isFinite(value) ? value : 0;
  return finite < min ? min : finite > max ? max : finite;
}

// ── One law ladder (2026-12-06, lane 2 build) ────────────────────────────────────────────────
// The response tier IS the heat tier. There is no second ladder: an incident never dispatches on
// its own timer from creation; it climbs with the player's heat and only the intercept tier
// authorizes weapons and spawns the patrol. Thresholds key off the heat system's own constants:
// the intercept gate IS the WANTED gate (0.15), so the patrol response and every other wanted
// consumer agree on what "the law is hunting you" means.
export const LAW_RESPONSE_TIER = Object.freeze({
  WARNING: 'warning',
  HAIL: 'hail',
  INTERCEPT: 'intercept',
});
export const LAW_RESPONSE_INTERCEPT_HEAT = THRESHOLD;   // the heat system's WANTED threshold
export const LAW_RESPONSE_HAIL_HEAT = 0.08;        // sustained fire climbs out of warning here

export function lawResponseTierFor(heat, ladderContext = null) {
  const h = Number(heat) || 0;
  // OUTLAW-HOUR: on the first priced offence in a >=0.9 sector the response never climbs past
  // hail, whatever the heat scalar says — the fine is offered and no patrol is dispatched.
  // The ladder context is optional; without it this is the standing one-ladder read.
  if (ladderContext && typeof ladderContext === 'object') {
    const ladder = authorityOffenceLadder(ladderContext.security, ladderContext.offenceCount);
    if (ladder.applies && ladder.rung === OFFENCE_LADDER_RUNG.HAIL_FINE && h >= LAW_RESPONSE_HAIL_HEAT) {
      return LAW_RESPONSE_TIER.HAIL;
    }
  }
  if (h >= LAW_RESPONSE_INTERCEPT_HEAT) return LAW_RESPONSE_TIER.INTERCEPT;
  if (h >= LAW_RESPONSE_HAIL_HEAT) return LAW_RESPONSE_TIER.HAIL;
  if (h > 0) return LAW_RESPONSE_TIER.WARNING;
  return null;
}
