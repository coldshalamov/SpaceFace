// Pure massline target-scoring helpers (massline rung 07; extended by packet T03 and the
// POLISH-LATCH-1 intent model).
//
// Single owner of "which target is the best massline (tether/slingshot) candidate?" — PURE
// scoring functions over (player, target, options) with NO state, NO bus, NO side effects. The
// caller resolves anything stateful (hostility, obstruction, ownership, cursor/heading, tether
// range) and passes the result in via options, so this module stays deterministic and
// unit-testable without a harness.
//
// Two surfaces live in this single pure module:
//   1. scoreMasslineTarget / rankMasslineTargets — the T03 swing-potential scorer. Legacy path
//      stays byte-identical when no T03 axis is supplied (pinned by check:massline:target-scoring
//      and test/massline-target-scoring-contract.test.mjs).
//   2. createAimField / aimAffinity / rankMasslineIntent / stabilizeMasslineSelection /
//      copyMasslineReasons — the live intent model consumed by tetherGameplay.js:
//        - Aim ray from the ship toward the cursor (mouse), stick direction (pad), or touch point
//          (falling back to steering/ship nose when no pointer or stick is active).
//        - Hard cone gate: candidates more than ~38 deg off the aim ray (edge angle from the ship)
//          are never chosen, unless the direct cursor sits inside the candidate's silhouette/radius,
//          a fast fly-by widens acceptance for a close pass strictly on the aim side, or a very
//          close wing pass admits a fast body off the wing (LATCH-2) while the pilot is not
//          clearly aiming to the other side of the ship's travel.
//        - Inside the cone: angular error normalised by apparent angular radius (big rocks are
//          easier to point at) plus a small distance-from-ship preference so nearer wins between
//          two close targets; a direct dead-centre cursor hit (within its radius) beats a nearer
//          body that is only near the ray.
//        - Single pass over pre-culled candidates: one pooled record per candidate, written in
//          place, so a refresh allocates nothing when the caller passes its scratch (LATCH-3).
//          Without a scratch the same function still returns fresh records for one-shot callers.
//
// NO WEAPON-AIM COUPLING: this module reads no weapon or reticle state of any kind. A locked gun
// must never steer massline target choice — pinned by the contract suite.

// Defaults mirror the live tether def (src/data/combatDefs.js: tether_standard.maxLength = 390).
const DEFAULT_MAX_RANGE = 390;
// Range comfort band: ideal at 30-75% of max range. <15% has too little room to swing; >90% has
// little steering/reel margin. Both extremes are less useful without implying the line will snap.
const RANGE_IDEAL_LO = 0.30;
const RANGE_IDEAL_HI = 0.75;
const RANGE_FLOOR = 0.15;
const RANGE_CEIL = 0.90;
// Mass band: anchors need enough mass that the line loads instead of yanking them away, but not so
// much that no energy transfers. Empirical sweet spot ~120-1200 wu-mass for the stock tether.
const MASS_IDEAL_LO = 120;
const MASS_IDEAL_HI = 1200;
const MASS_LIGHT_CEIL = 40;     // below this = drone/debris, whips away, barely an anchor
// Rating bands (mirror the release/snap-catch quality tiers).
const RATING_CLEAN = 0.80;
const RATING_GOOD = 0.55;
const RATING_ROUGH = 0.30;

// Factor weights (sum = 1.0). Swing geometry is the headline massline read; the rest break ties.
const W_SWING = 0.45;
const W_MASS = 0.20;
const W_RANGE = 0.20;
const W_HOSTILE = 0.15;

// --- T03 axis constants -------------------------------------------------------------------------
// Weight of the player-intent alignment axis WHEN an intent vector is supplied. The legacy axes
// are scaled by (1 - W_INTENT) so the blended weights still sum to 1; with no intent vector the
// legacy expression runs untouched (byte-identical scores).
const W_INTENT = 0.25;
// Painted-target bonus. Deliberately larger than the 0.08 latched tiebreak so an explicit player
// designation beats stickiness, while a full intent reversal (alignment swing of 1.0 x W_INTENT
// = 0.25) beats BOTH — reversal must always win immediately.
const PREFERRED_BONUS = 0.15;
// Ownership multipliers. 'own'/'station' are GATES handled before scoring (rating 'protected'),
// so they never reach this table. An ally is eligible (rescue/tow) but damped below any
// comparable hostile or neutral.
const ALLY_FACTOR = 0.35;
const OWNERSHIP_GATED = Object.freeze(new Set(['own', 'station']));

// Anchor floor: a rock or station at or above this mass is a pivot you can swing around.
export const MASSIVE_ANCHOR_MIN_MASS = 1800;
const TOW_TYPES = Object.freeze(new Set(['wreck', 'payload', 'pickup']));

// --- Intent model constants ---------------------------------------------------------------------
// Base half-angle of the acceptance cone measured from the ship to the candidate's silhouette edge.
// For a typical ship (apparent angular radius ~3-5 deg at combat range), 38 deg edge clearance
// puts the center cutoff right around ~41-43 deg — squarely inside the 35-45 deg band.
export const AIM_CONE_MAX_RAD = (38 * Math.PI) / 180;
// Hard center-angle ceiling for normal cone admission (prevents a giant body behind the ship whose
// huge radius grazes forward from slipping through the edge-angle check).
const AIM_CONE_CENTER_CAP_RAD = (75 * Math.PI) / 180;
// Keyboard-only (no cursor/stick) forward cone: slightly wider because steering yaw and ship nose
// are coarser than a pointer ray, while strictly forbidding anything behind the ship's beam.
const NO_CURSOR_CONE_MAX_RAD = (45 * Math.PI) / 180;
const NO_CURSOR_FORWARD_MIN_DOT = 0.05;
// Minimum apparent angular radius floor (~3.15 deg) so small hulls at long range stay pointable
// while larger rocks genuinely widen the denominator.
const MIN_APPARENT_RAD = 0.055;
// Normalised angular error at which rayScore falls to 0.5 (ray vs coarse keyboard heading).
export const RAY_NORM_SIGMA = 1.6;
const HEADING_NORM_SIGMA = 2.6;
const RAY_INSIDE_WEIGHT = 0.35;

// Dead-centre cursor precision (direct mouse/touch point only; never synthetic stick projection).
// A cursor within a candidate's radius beats a nearer candidate that is only near the ray.
// Giant bodies (stations, huge asteroids) taper dead-centre strength outside their inner core so
// a small ship inside a giant station's disc still wins cleanly.
const DEAD_CENTRE_CORE_CAP = 45;
const DEAD_CENTRE_FRINGE_SPAN = 20;
const DEAD_CENTRE_MIN_RADIUS = 4;

// Speed-aware close pass (the fly-by grab): when the ship is moving fast and a candidate is within
// a short range of the ship and strictly on the aim side (never behind the aim), widen acceptance
// and add a close-pass score lift.
export const FLYBY_SPEED_MIN = 75;
export const FLYBY_SPEED_FULL = 155;
export const FLYBY_CLOSE_RANGE = 125;
export const FLYBY_CONE_EXTRA_RAD = (34 * Math.PI) / 180;
const FLYBY_CENTER_CAP_RAD = (89.5 * Math.PI) / 180;
const FLYBY_MIN_AIM_DOT = 0;
const FLYBY_SIGMA_WIDEN = 1.15;

// Wing pass (LATCH-2). The owner: "if I'm flying by an enemy ship really fast sometimes I do want
// to hitch the thing near me ... but if I'm aiming totally off to the left side I clearly don't want
// to latch what's on the right side." The ordinary fly-by widening above is halved near abeam, so
// a fast pass of a body right off the wing used to lose its window ~0.1 s before abeam. A very
// close, fast body therefore gets its own admission out to ~100 deg off the aim ray — but only
// while the pilot is not clearly aiming away: an aim that sits on the far side of the ship's own
// velocity vector by more than ~30 deg refuses the wing grab outright.
export const FLYBY_WING_MAX_RAD = (100 * Math.PI) / 180;
export const FLYBY_WING_CLOSE_RANGE = FLYBY_CLOSE_RANGE * 1.5;
export const FLYBY_WING_AIM_AWAY_MIN_RAD = (30 * Math.PI) / 180;
// Cosine forms of the two angles above: the per-candidate hot path compares dots, never acos.
const FLYBY_WING_MAX_COS = Math.cos(FLYBY_WING_MAX_RAD);
const FLYBY_WING_AIM_AWAY_MIN_COS = Math.cos(FLYBY_WING_AIM_AWAY_MIN_RAD);
// Wing lift at the aim cone's edge vs at the 100 deg boundary (the band tapers as the body falls
// behind the wing). Scaled by the same fast ramp and closeness as the ordinary fly-by.
const FLYBY_WING_BASE = 0.35;
const FLYBY_WING_SPAN = 1 - FLYBY_WING_BASE;

// Intent weights inside the cone (clamped to [0, 1]).
const W_RAY = 0.46;
const W_NEAR = 0.16;
const W_RAY_HEADING = 0.36;
const W_NEAR_HEADING = 0.28;
const W_DEAD_CENTRE = 0.36;
const W_FLYBY = 0.34;

// Compatibility affinity constants (used by aimAffinity(), H4 monotonic cursor read, and Swarm).
export const AIM_POINT_SIGMA = 38;
const AIM_POINT_SIGMA_PER_RADIUS = 0.14;
const AIM_POINT_SIGMA_RADIUS_CAP = 150;
export const AIM_RAY_SIGMA_RAD = 0.18;
const MOUSE_DEPTH_SIGMA = 190;
const STICK_DEPTH_SIGMA = 320;
// Fraction of the Line's reach (surface distance) at which proximity falls to 0.5.
export const NEAR_SCALE = 0.28;
// Without a cursor the ship's nose is only a coarse direction cue, never a laser pointer.
const HEADING_AS_AIM_CONFIDENCE = 0.44;
// A mouse cursor parked right on top of the ship center gives a noisy bearing; fall back below 6 wu.
const RAY_MIN_CURSOR_DIST = 6;
const RAY_FULL_CURSOR_DIST = 40;
const RAY_BLEND_MOUSE = 0.34;
const RAY_BLEND_STICK = 0.88;
// Direct point affinity >= this (or stick cursor affinity >= this) reads as 'cursor-paint'.
export const CURSOR_PAINT_AIM = 0.48;
// Substance discounts only passive proximity/flyby on tiny non-ship, non-towable debris below
// the real-rock band (e.g. a 12-mass pebble), never ships, towables, real rocks, or cursor aim.
const SUBSTANCE_FLOOR = 0.18;
const SUBSTANCE_FULL_MASS = 48;
// Soft designations: worth more than a minor geometric edge, never enough to beat a direct
// dead-centre cursor hit on another body.
const PRIOR_FOCUS = 0.24;
const PRIOR_ROUTE = 0.20;
const PRIOR_HOSTILE = 0.04;
const PRIOR_TURN_PIVOT = 0.24;
const TURN_PIVOT_MIN_TURN = 0.20;
const TURN_PIVOT_MIN_ALIGNMENT = 0.62;
const ALLY_PAINTED_FACTOR = 0.82;

const OUTSIDE_AIM_GATE = 'outside aim cone';

// Private synchronous scratch records — overwritten before every read, never returned to callers.
const _gateScratch = { blocked: false, rating: null, reason: null, dx: 0, dz: 0, distance: 0 };
const _metricsScratch = {
  inCone: false,
  onSilhouette: false,
  angleRad: 0,
  apparentRad: 0,
  edgeAngle: 0,
  normAngErr: 0,
  rayScore: 0,
  deadCentre: 0,
  flyby: 0,
  wing: 0,
  near: 0,
  point: 0,
  ray: 0,
  cursor: 0,
  heading: 0,
  aim: 0,
};
const _scoreScratch = {
  score: 0,
  substance: 1,
  rayContrib: 0,
  nearContrib: 0,
  deadCentreContrib: 0,
  flybyContrib: 0,
  wingContrib: 0,
  prior: 0,
  turnPivot: false,
};
const _defaultFieldScratch = makeEmptyAimField();

function makeEmptyAimField() {
  return {
    cursor: false,
    directCursor: false,
    point: null,
    fromStick: false,
    bearing: null,
    cursorDistance: 0,
    reliability: 0,
    heading: null,
    shipForward: null,
    rayDir: null,
    shipSpeed: 0,
    shipVelX: 0,
    shipVelZ: 0,
    scale: 1,
    _point: { x: 0, z: 0 },
    _bearing: { x: 0, z: 0 },
    _heading: { x: 0, z: 0 },
    _shipForward: { x: 0, z: 0 },
  };
}

const CONTEXT_LABELS = Object.freeze({
  'precision-pick': 'PICK',
  'massive-anchor-sling': 'ORBIT',
  'hostile-flyby': 'INTERCEPT',
  'tow/salvage': 'TOW',
  'route-anchor': 'ROUTE',
});

/**
 * The physical gates every massline ranking shares: ownership protection, obstruction, line-tier
 * and reach. Pure. Returns { gate, dx, dz, distance } where gate is null when the body is a legal
 * candidate and otherwise a ready-made score record (score 0, rating 'protected' | 'blocked' |
 * 'immovable' | 'out') so every ranker explains a refusal the same way.
 */
export function gateMasslineTarget(player, target, opts = {}) {
  const maxRange = positiveFinite(opts.maxRange, DEFAULT_MAX_RANGE);
  const reachAllowance = nonNegativeFinite(opts.reachAllowance, 0);
  const id = target && target.id != null ? target.id : null;

  if (!player || !player.pos || !target || !target.pos) {
    return { gate: zero(id, 'missing geometry'), dx: 0, dz: 0, distance: 0 };
  }

  // T03 hard gates run before any scoring. Order is deliberate: ownership protection outranks
  // obstruction (you are told a station is protected even when a rock also happens to block it),
  // and both outrank the range gate so the caller's reasons are the most actionable ones.
  const ownership = typeof opts.ownership === 'string' ? opts.ownership : null;
  if (ownership && OWNERSHIP_GATED.has(ownership)) {
    return { gate: gated(id, 'protected', `ownership ${ownership}`), dx: 0, dz: 0, distance: 0 };
  }
  if (opts.obstructed === true) {
    return { gate: gated(id, 'blocked', 'line of sight obstructed'), dx: 0, dz: 0, distance: 0 };
  }

  // Row 483 (ROCK-KATAMARI) opt-in gate: when the caller passes the Line rating tier
  // (opts.lineTier) plus a required-tier resolver (opts.throwTierOf), a body whose throw
  // class exceeds the Line's rating gates to 'immovable' — physics honesty: the Line
  // cannot budge it. Strictly opt-in: absent either option the legacy path is unchanged.
  if (Number.isFinite(opts.lineTier) && typeof opts.throwTierOf === 'function') {
    // Authored teaching bodies (the onboarding derelict) are scripted catches —
    // the rating lesson must never gate the lesson itself.
    const need = target && target.data && target.data.onboarding === true
      ? NaN
      : Number(opts.throwTierOf(target));
    if (Number.isFinite(need) && need > opts.lineTier) {
      return { gate: gated(id, 'immovable', `line tier ${need} required`), dx: 0, dz: 0, distance: 0 };
    }
  }

  const dx = finite(target.pos.x, 0) - finite(player.pos.x, 0);
  const dz = finite(target.pos.z, 0) - finite(player.pos.z, 0);
  const distance = Math.hypot(dx, dz);

  // Reachability gate: outside latch range (+ optional surface allowance) is not a candidate.
  // Comfort still uses raw center distance / maxRange so allowance does not inflate "ideal mid-band".
  const reachLimit = maxRange + reachAllowance;
  if (!(distance <= reachLimit) || !(distance > 1e-6)) {
    return { gate: zero(id, distance > reachLimit ? 'out of range' : 'degenerate distance'), dx, dz, distance };
  }
  return { gate: null, dx, dz, distance };
}

/**
 * Score one candidate target as a massline (tether/slingshot) anchor.
 *
 * Pure: reads only the arguments, writes nothing. Caller resolves hostility + max range.
 * This is the T03 swing-potential scorer; live latch acquisition uses rankMasslineIntent() below,
 * which shares gateMasslineTarget() with this scorer.
 *
 * @param {object} player   - { pos:{x,z}, vel?:{x,z} }
 * @param {object} target   - { id, pos:{x,z}, vel?:{x,z}, radius?, mass?, type? }
 * @param {object} [opts]
 * @param {number} [opts.maxRange=390]        - tether latch range (caller passes def.maxLength).
 * @param {number} [opts.reachAllowance=0]    - non-negative extra range (surface reach); opt-in.
 * @param {boolean} [opts.hostile=false]      - caller-resolved isHostileToPlayer flag.
 * @param {boolean} [opts.currentlyLatched=false] - small bonus to hold the target you already have.
 * @returns {{ id, score:0..1, rating:'clean'|'good'|'rough'|'poor'|'out', reasons:object }}
 *   Out-of-range targets return score 0, rating 'out' (they are not massline candidates).
 */
export function scoreMasslineTarget(player, target, opts = {}) {
  const maxRange = positiveFinite(opts.maxRange, DEFAULT_MAX_RANGE);
  const ownership = typeof opts.ownership === 'string' ? opts.ownership : null;
  const id = target && target.id != null ? target.id : null;

  const { gate, dx, dz, distance } = gateMasslineTarget(player, target, opts);
  if (gate) return gate;

  const swing = scoreSwingGeometry(player, target, dx, dz, distance);
  const mass = scoreMass(target);
  const range = scoreRangeComfort(distance, maxRange);
  const hostile = opts.hostile ? 1 : 0;
  const latchedBonus = opts.currentlyLatched ? 0.08 : 0;   // tiebreak, not a weighted factor

  const legacyWeighted = W_SWING * swing
    + W_MASS * mass
    + W_RANGE * range
    + W_HOSTILE * hostile;

  // Player-intent alignment: 1 = the line to this target points exactly where the player is
  // pointing, 0 = exactly opposite, 0.5 = orthogonal. Pure function of THIS call — flipping
  // intentDir flips the ranking on the very next call (immediate reversal by construction).
  const intent = readIntentAlignment(opts.intentDir, dx, dz, distance);
  const preferredBonus = opts.preferredId != null && id != null && opts.preferredId === id
    ? PREFERRED_BONUS : 0;

  let score;
  if (intent.present) {
    score = (1 - W_INTENT) * legacyWeighted + W_INTENT * intent.alignment
      + latchedBonus + preferredBonus;
  } else {
    // LEGACY PATH — byte-identical to rung 07 when no T03 axis is active.
    score = legacyWeighted + latchedBonus + preferredBonus;
  }

  const ownershipFactor = ownership === 'ally' ? ALLY_FACTOR : 1;
  score = clamp01(score * ownershipFactor);

  const reasons = { swing, mass, range, hostile, latchedBonus, distance };
  if (intent.present) reasons.intent = intent.alignment;
  if (preferredBonus > 0) reasons.preferredBonus = preferredBonus;
  if (ownership) reasons.ownership = ownership;

  return { id, score, rating: ratingFor(score), reasons };
}

/** A rock, station or flagged body heavy enough to swing around. */
export function isMassiveAnchor(target) {
  if (!target) return false;
  const anchorType = target.type === 'asteroid' || target.type === 'station'
    || target.data?.masslineAnchor === true;
  return anchorType && positiveFinite(target.mass, 0) >= MASSIVE_ANCHOR_MIN_MASS;
}

/** A wreck, payload, pickup or flagged salvage body: something you tow rather than orbit. */
export function isTowCandidate(target) {
  if (!target) return false;
  return TOW_TYPES.has(target.type)
    || target.data?.towable === true
    || target.data?.fractureChunk === true
    || target.data?.bulkHaul === true;
}

// --- Intent model: aim field, hard cone gate, single-pass ranking -------------------------------

/**
 * Normalise the player's pointing into one pure field that per-target evaluators read.
 * Pass `out` to reuse a caller-owned scratch field with zero per-frame allocations.
 *
 * @param {object} player            - { pos:{x,z}, vel?:{x,z}, rot?:number }
 * @param {object} [aim]
 * @param {boolean} [aim.active]     - genuine pointer/stick aim (never a gun-synthesised lead)
 * @param {{x:number,z:number}} [aim.point] - world point under the cursor or along a stick ray
 * @param {boolean} [aim.fromStick]  - synthetic point along a gamepad/touch stick bearing
 * @param {number} [aim.scale=1]     - tolerance scale (e.g. Flyby Focus latchScale)
 * @param {{x:number,z:number}} [aim.heading] - steering/flight heading; fallback without cursor
 * @param {object} [out]             - optional reusable scratch field
 */
export function createAimField(player, aim, out = null) {
  const field = out || makeEmptyAimField();
  if (!field._point) field._point = { x: 0, z: 0 };
  if (!field._bearing) field._bearing = { x: 0, z: 0 };
  if (!field._heading) field._heading = { x: 0, z: 0 };
  if (!field._shipForward) field._shipForward = { x: 0, z: 0 };

  const src = aim || null;
  const scale = src && Number.isFinite(src.scale) && src.scale > 0 ? src.scale : 1;
  const px = finite(player && player.pos && player.pos.x, 0);
  const pz = finite(player && player.pos && player.pos.z, 0);
  const pvx = finite(player && player.vel && player.vel.x, 0);
  const pvz = finite(player && player.vel && player.vel.z, 0);
  const shipSpeed = Math.hypot(pvx, pvz);

  const hasPoint = !!(src && src.point && Number.isFinite(src.point.x) && Number.isFinite(src.point.z));
  const cursor = !!(src && src.active && hasPoint);
  const fromStick = !!(src && src.fromStick);
  const directCursor = cursor && !fromStick;

  let bearing = null;
  let cursorDistance = 0;
  let reliability = 0;
  if (cursor) {
    field._point.x = src.point.x;
    field._point.z = src.point.z;
    const bx = src.point.x - px;
    const bz = src.point.z - pz;
    const len = Math.hypot(bx, bz);
    cursorDistance = len;
    if (len > 1e-6) {
      field._bearing.x = bx / len;
      field._bearing.z = bz / len;
      bearing = field._bearing;
      reliability = fromStick
        ? 1
        : clamp01((len - RAY_MIN_CURSOR_DIST) / (RAY_FULL_CURSOR_DIST - RAY_MIN_CURSOR_DIST));
    }
  }

  let shipForward = null;
  if (player && Number.isFinite(player.rot)) {
    field._shipForward.x = Math.cos(player.rot);
    field._shipForward.z = Math.sin(player.rot);
    shipForward = field._shipForward;
  } else if (shipSpeed > 1e-6) {
    field._shipForward.x = pvx / shipSpeed;
    field._shipForward.z = pvz / shipSpeed;
    shipForward = field._shipForward;
  }

  let heading = null;
  const rawHeading = src && src.heading;
  if (rawHeading && Number.isFinite(rawHeading.x) && Number.isFinite(rawHeading.z)) {
    const hLen = Math.hypot(rawHeading.x, rawHeading.z);
    if (hLen > 1e-9) {
      field._heading.x = rawHeading.x / hLen;
      field._heading.z = rawHeading.z / hLen;
      heading = field._heading;
    }
  }
  if (!heading && shipForward) {
    field._heading.x = shipForward.x;
    field._heading.z = shipForward.z;
    heading = field._heading;
  }

  const rayDir = (cursor && bearing && (fromStick || cursorDistance >= RAY_MIN_CURSOR_DIST))
    ? bearing
    : heading;

  field.cursor = cursor;
  field.directCursor = directCursor;
  field.point = cursor ? field._point : null;
  field.fromStick = fromStick;
  field.bearing = bearing;
  field.cursorDistance = cursorDistance;
  field.reliability = reliability;
  field.heading = heading;
  field.shipForward = shipForward;
  field.rayDir = rayDir;
  field.shipSpeed = shipSpeed;
  field.shipVelX = pvx;
  field.shipVelZ = pvz;
  field.scale = scale;
  return field;
}

/**
 * Wing-pass admission (LATCH-2). Returns a 0..1 lift: > 0 only when the ship is fast, the body is
 * inside ~1.5x the fly-by close range, the body is within ~100 deg of the aim ray, and the pilot is
 * not aiming away. "Aiming away" means the aim ray points more than ~30 deg to the far side of the
 * ship's velocity vector, measured from the ship: a wing-side body is on the velocity side, so an
 * aim that has crossed to the other side is a deliberate look elsewhere and refuses the grab.
 *
 * The band starts at the aim cone's edge and tapers to ~0.35 at 100 deg, so a body off the wing is
 * admitted and worth grabbing, but never outranks a body the pilot is actually pointing at.
 */
function wingPassLift(field, dx, dz, distance, angleRad, surfaceDist, fastFactor) {
  if (!(fastFactor > 0) || !field.rayDir || !(distance > 1e-6)) return 0;
  // Inside the ordinary cone the base fly-by widening already owns this band.
  if (angleRad <= AIM_CONE_MAX_RAD || angleRad > FLYBY_WING_MAX_RAD) return 0;
  const closeFactor = clamp01(1 - surfaceDist / FLYBY_WING_CLOSE_RANGE);
  if (!(closeFactor > 0)) return 0;
  const vx = finite(field.shipVelX, 0);
  const vz = finite(field.shipVelZ, 0);
  const speed = Math.hypot(vx, vz);
  if (speed > 1e-6) {
    const toX = dx / distance;
    const toZ = dz / distance;
    // A wing pass is a body you are about to fly PAST: it must sit inside the same ~100 deg
    // forward half of the ship's travel. A body behind the travel vector is behind you, whatever
    // the coarse keyboard heading says.
    const bodyVelDot = (toX * vx + toZ * vz) / speed;
    if (bodyVelDot < FLYBY_WING_MAX_COS) return 0;
    // Which side of the ship's travel is the body on, and which side is the aim on? Opposite
    // sides with the aim more than ~30 deg off the travel line is "the pilot is clearly aiming
    // away" (the owner: aiming off to the left does not mean grabbing what is on the right).
    const bodyCross = vx * toZ - vz * toX;
    const aimCross = vx * field.rayDir.z - vz * field.rayDir.x;
    if (bodyCross * aimCross < 0) {
      const aimVelDot = (field.rayDir.x * vx + field.rayDir.z * vz) / speed;
      if (aimVelDot < FLYBY_WING_AIM_AWAY_MIN_COS) return 0;
    }
  }
  // Taper from the cone edge out to the 100 deg boundary.
  const t = (angleRad - AIM_CONE_MAX_RAD) / Math.max(1e-6, FLYBY_WING_MAX_RAD - AIM_CONE_MAX_RAD);
  const band = 1 - FLYBY_WING_SPAN * clamp01(t);
  return fastFactor * Math.sqrt(closeFactor) * band;
}

/**
 * Zero-allocation evaluator for a single candidate's intent geometry and affinities.
 * Writes directly into `out` and returns `out`.
 */
function evaluateAimMetrics(field, player, target, maxRange, out) {
  const px = finite(player && player.pos && player.pos.x, 0);
  const pz = finite(player && player.pos && player.pos.z, 0);
  const tx = finite(target && target.pos && target.pos.x, 0);
  const tz = finite(target && target.pos && target.pos.z, 0);
  const radius = Math.max(0, finite(target && target.radius, 0));
  const dx = tx - px;
  const dz = tz - pz;
  const distance = Math.hypot(dx, dz);
  const surfaceDist = Math.max(0, distance - radius);
  const scale = field.scale > 0 ? field.scale : 1;

  // 1. Direct cursor point & dead-centre silhouette check (mouse / direct touch only; not stick).
  let point = 0;
  let onSilhouette = false;
  let deadCentre = 0;
  if (field.cursor && field.point) {
    const dc = Math.hypot(field.point.x - tx, field.point.z - tz);
    point = cursorPointAffinityFromDist(dc, radius, scale);
    if (field.directCursor) {
      const silRadius = radius > 0 ? radius : DEAD_CENTRE_MIN_RADIUS;
      if (dc <= silRadius) {
        onSilhouette = true;
        if (radius <= DEAD_CENTRE_CORE_CAP) {
          deadCentre = 1 - 0.28 * clamp01(dc / Math.max(silRadius, 1));
        } else {
          // Giant bodies (stations, massive asteroids) keep full dead-centre inside their inner
          // core and taper quickly across their outer fringe so a compact ship sitting inside a
          // giant station's disc beats the station cleanly.
          const compact = 1 - 0.30 * clamp01((radius - DEAD_CENTRE_CORE_CAP) / 120);
          if (dc <= DEAD_CENTRE_CORE_CAP) {
            deadCentre = (1 - 0.25 * (dc / DEAD_CENTRE_CORE_CAP)) * compact;
          } else {
            const fringeT = clamp01(1 - (dc - DEAD_CENTRE_CORE_CAP) / DEAD_CENTRE_FRINGE_SPAN);
            deadCentre = 0.55 * compact * fringeT * fringeT;
          }
        }
      }
    }
  }

  // 2. Angular error relative to the aim ray, normalised by apparent angular radius.
  const apparentRad = distance > 1e-6 ? Math.asin(Math.min(1, radius / distance)) : Math.PI * 0.5;
  const effApparentRad = Math.max(MIN_APPARENT_RAD, apparentRad) * scale;
  let aimDot = 1;
  let angleRad = 0;
  let edgeAngle = 0;
  if (field.rayDir && distance > 1e-6) {
    aimDot = clamp((dx * field.rayDir.x + dz * field.rayDir.z) / distance, -1, 1);
    angleRad = Math.acos(aimDot);
    edgeAngle = Math.max(0, angleRad - apparentRad);
  }

  // 3. Speed-aware close pass: moving fast past a close body strictly on the aim side widens
  //    acceptance a little and lifts score so fly-by grabs feel natural.
  const fastFactor = clamp01((field.shipSpeed - FLYBY_SPEED_MIN) / (FLYBY_SPEED_FULL - FLYBY_SPEED_MIN));
  const closeFactor = clamp01(1 - surfaceDist / FLYBY_CLOSE_RANGE);
  const onAimSide = aimDot > FLYBY_MIN_AIM_DOT && angleRad <= FLYBY_CENTER_CAP_RAD;
  const flyby = (fastFactor > 0 && closeFactor > 0 && onAimSide)
    ? fastFactor * Math.sqrt(closeFactor) * (0.5 + 0.5 * aimDot)
    : 0;
  const flybyConeExtra = FLYBY_CONE_EXTRA_RAD * flyby;

  // 3b. Wing pass (LATCH-2): the body is very close and the ship is fast, so the pilot's hand is
  //     on the line even though the aim ray is off to one side. Admitted out to ~100 deg off the
  //     aim ray, but only while the pilot is not clearly aiming away — an aim more than ~30 deg to
  //     the far side of the ship's velocity vector refuses the grab (they are looking elsewhere).
  const wing = fastFactor > 0 ? wingPassLift(field, dx, dz, distance, angleRad, surfaceDist, fastFactor) : 0;

  // 4. Hard cone gate: never pick candidates outside the aim cone (or behind the ship) unless the
  //    direct cursor sits on the candidate's silhouette/radius, a fast close pass admits it, or the
  //    wing-pass band admits a very close body off the wing while the pilot is not aiming away.
  let inCone;
  if (!field.rayDir || distance <= 1e-6) {
    inCone = true;
  } else if (onSilhouette) {
    inCone = true;
  } else if (field.cursor) {
    const coneLimit = AIM_CONE_MAX_RAD * scale + flybyConeExtra;
    const centerCap = flyby > 0 ? FLYBY_CENTER_CAP_RAD : AIM_CONE_CENTER_CAP_RAD;
    inCone = (edgeAngle <= coneLimit && angleRad <= centerCap && aimDot > 0)
      || (wing > 0 && angleRad <= FLYBY_WING_MAX_RAD);
  } else {
    // Keyboard-only (no active cursor/stick): accept inside the forward cone (relative to steering
    // heading or ship nose), and NEVER anything behind the ship's beam.
    const fwdDir = field.shipForward || field.heading;
    const fwdDot = clamp((dx * fwdDir.x + dz * fwdDir.z) / distance, -1, 1);
    const fwdAngle = Math.acos(fwdDot);
    const fwdEdge = Math.max(0, fwdAngle - apparentRad);
    const bestEdge = edgeAngle < fwdEdge ? edgeAngle : fwdEdge;
    const coneLimit = NO_CURSOR_CONE_MAX_RAD * scale + flybyConeExtra;
    const minFwdDot = flyby > 0 ? 0 : NO_CURSOR_FORWARD_MIN_DOT;
    inCone = (fwdDot > minFwdDot && bestEdge <= coneLimit)
      || (wing > 0 && angleRad <= FLYBY_WING_MAX_RAD);
  }

  // 5. Normalised angular error & ray score inside the cone.
  const normAngErr = (edgeAngle + RAY_INSIDE_WEIGHT * Math.min(angleRad, apparentRad)) / effApparentRad;
  const baseSigma = field.cursor ? RAY_NORM_SIGMA : HEADING_NORM_SIGMA;
  const effSigma = baseSigma * (1 + FLYBY_SIGMA_WIDEN * flyby);
  const rayScore = inCone ? 1 / (1 + (normAngErr / effSigma) * (normAngErr / effSigma)) : 0;

  // 6. Compatibility cursor/heading affinities (for aimAffinity callers, Swarm, and H4 readouts).
  let ray = 0;
  if (field.cursor && field.bearing && field.reliability > 0 && distance > 1e-6 && inCone) {
    const radialGap = Math.max(0, Math.abs(distance - field.cursorDistance) - radius);
    const depthSigma = (field.fromStick ? STICK_DEPTH_SIGMA : MOUSE_DEPTH_SIGMA) * scale;
    const depthFactor = 1 / (1 + (radialGap / depthSigma) * (radialGap / depthSigma));
    ray = rayScore * depthFactor * field.reliability;
  }
  const rayBlend = field.fromStick ? RAY_BLEND_STICK : RAY_BLEND_MOUSE;
  const cursorAff = field.cursor && inCone
    ? clamp01(point + (1 - point) * rayBlend * ray)
    : 0;

  let headingAff = 0;
  if (field.heading && distance > 1e-6 && inCone) {
    const hDot = clamp((dx * field.heading.x + dz * field.heading.z) / distance, -1, 1);
    const hAngle = Math.acos(hDot);
    const hEdge = Math.max(0, hAngle - apparentRad);
    const hNormErr = (hEdge + RAY_INSIDE_WEIGHT * Math.min(hAngle, apparentRad)) / effApparentRad;
    headingAff = 1 / (1 + (hNormErr / HEADING_NORM_SIGMA) * (hNormErr / HEADING_NORM_SIGMA));
  }
  const aim = field.cursor ? cursorAff : headingAff * HEADING_AS_AIM_CONFIDENCE;

  out.inCone = inCone;
  out.onSilhouette = onSilhouette;
  out.angleRad = angleRad;
  out.apparentRad = apparentRad;
  out.edgeAngle = edgeAngle;
  out.normAngErr = normAngErr;
  out.rayScore = rayScore;
  out.deadCentre = deadCentre;
  out.flyby = flyby;
  out.wing = wing;
  out.near = proximityAffinity(distance, radius, maxRange);
  out.point = point;
  out.ray = ray;
  out.cursor = cursorAff;
  out.heading = headingAff;
  out.aim = aim;
  return out;
}

/**
 * Aim affinities and intent metrics of one body against an aim field. Pure and strictly per-target.
 * Pass `out` to reuse a scratch record with zero allocations.
 */
export function aimAffinity(field, player, target, out = null) {
  const dest = out || {
    point: 0, ray: 0, cursor: 0, heading: 0, aim: 0,
    inCone: false, onSilhouette: false, deadCentre: 0, rayScore: 0,
    flyby: 0, wing: 0, angleRad: 0, apparentRad: 0, normAngErr: 0,
  };
  evaluateAimMetrics(field, player, target, DEFAULT_MAX_RANGE, _metricsScratch);
  dest.point = _metricsScratch.point;
  dest.ray = _metricsScratch.ray;
  dest.cursor = _metricsScratch.cursor;
  dest.heading = _metricsScratch.heading;
  dest.aim = _metricsScratch.aim;
  dest.inCone = _metricsScratch.inCone;
  dest.onSilhouette = _metricsScratch.onSilhouette;
  dest.deadCentre = _metricsScratch.deadCentre;
  dest.rayScore = _metricsScratch.rayScore;
  dest.flyby = _metricsScratch.flyby;
  dest.wing = _metricsScratch.wing;
  dest.angleRad = _metricsScratch.angleRad;
  dest.apparentRad = _metricsScratch.apparentRad;
  dest.normAngErr = _metricsScratch.normAngErr;
  return dest;
}

function cursorPointAffinityFromDist(dc, radius, scale) {
  const miss = Math.max(0, dc - radius);
  const sigma = (AIM_POINT_SIGMA + AIM_POINT_SIGMA_PER_RADIUS * Math.min(radius, AIM_POINT_SIGMA_RADIUS_CAP))
    * scale;
  const lorentz = 1 / (1 + (miss / sigma) * (miss / sigma));
  // Among bodies whose discs both cover the cursor, the one whose center is nearer wins cleanly.
  const centre = 1 - 0.30 * clamp01(dc / (radius + sigma));
  // Mild compactness preference only above small-hull radii (r > 14) so a small ship inside a
  // giant station's disc beats the station cleanly, while a lone station painted anywhere on its
  // hull still reads as a strong paint (0.76..0.84).
  const compact = 1 - 0.20 * clamp01(Math.max(0, radius - 14) / 140);
  return clamp01(lorentz * centre * compact);
}

/** Zero-allocation physical gate check writing into `out`. Mirrors gateMasslineTarget exactly. */
function checkPhysicalGate(player, target, maxRange, reachAllowance, ownership, obstructed, lineTier, throwTierOf, out) {
  out.blocked = false;
  out.rating = null;
  out.reason = null;
  if (!player || !player.pos || !target || !target.pos) {
    out.blocked = true;
    out.rating = 'out';
    out.reason = 'missing geometry';
    out.dx = 0;
    out.dz = 0;
    out.distance = 0;
    return out;
  }
  if (ownership && OWNERSHIP_GATED.has(ownership)) {
    out.blocked = true;
    out.rating = 'protected';
    out.reason = `ownership ${ownership}`;
    out.dx = 0;
    out.dz = 0;
    out.distance = 0;
    return out;
  }
  if (obstructed) {
    out.blocked = true;
    out.rating = 'blocked';
    out.reason = 'line of sight obstructed';
    out.dx = 0;
    out.dz = 0;
    out.distance = 0;
    return out;
  }
  if (lineTier != null && throwTierOf) {
    const need = target.data && target.data.onboarding === true ? NaN : Number(throwTierOf(target));
    if (Number.isFinite(need) && need > lineTier) {
      out.blocked = true;
      out.rating = 'immovable';
      out.reason = `line tier ${need} required`;
      out.dx = 0;
      out.dz = 0;
      out.distance = 0;
      return out;
    }
  }
  const dx = finite(target.pos.x, 0) - finite(player.pos.x, 0);
  const dz = finite(target.pos.z, 0) - finite(player.pos.z, 0);
  const distance = Math.hypot(dx, dz);
  const reachLimit = maxRange + reachAllowance;
  out.dx = dx;
  out.dz = dz;
  out.distance = distance;
  if (!(distance <= reachLimit) || !(distance > 1e-6)) {
    out.blocked = true;
    out.rating = 'out';
    out.reason = distance > reachLimit ? 'out of range' : 'degenerate distance';
  }
  return out;
}

/** Surface-distance affinity: 1 touching, 0.5 at NEAR_SCALE of reach, smooth long tail. */
export function proximityAffinity(distance, radius, maxRange) {
  const surface = Math.max(0, finite(distance, 0) - Math.max(0, finite(radius, 0)));
  const scale = Math.max(1, NEAR_SCALE * positiveFinite(maxRange, DEFAULT_MAX_RANGE));
  return 1 / (1 + Math.pow(surface / scale, 1.4));
}

/**
 * Flyby / approach affinity: closing speed gated by how imminent the pass is (time to closest
 * approach). Retained as a pure helper for callers/tests.
 */
export function closingAffinity(player, target, distance) {
  const px = finite(player && player.pos && player.pos.x, 0);
  const pz = finite(player && player.pos && player.pos.z, 0);
  const tx = finite(target && target.pos && target.pos.x, 0);
  const tz = finite(target && target.pos && target.pos.z, 0);
  const rvx = finite(target && target.vel && target.vel.x, 0) - finite(player && player.vel && player.vel.x, 0);
  const rvz = finite(target && target.vel && target.vel.z, 0) - finite(player && player.vel && player.vel.z, 0);
  const dx = tx - px;
  const dz = tz - pz;
  const closing = distance > 1e-6 ? -(dx * rvx + dz * rvz) / distance : 0;
  if (!(closing > 0)) return 0;
  const relSpeedSq = rvx * rvx + rvz * rvz;
  const tca = relSpeedSq > 1e-6 ? -(dx * rvx + dz * rvz) / relSpeedSq : Infinity;
  const closingScore = clamp01(closing / 120);
  const imminent = tca >= 0 && Number.isFinite(tca) ? 1 / (1 + (tca / 1.1) * (tca / 1.1)) : 0;
  return clamp01(closingScore * (0.25 + 0.75 * imminent));
}

/**
 * Substance discount on passive proximity/flyby only: a tiny pebble asteroid is still latchable
 * if you point at it, but during blind flyby flight a 12-mass pebble loses to a real anchor or
 * freighter. Ships, drones, stations, and towable salvage are never treated as pebbles.
 */
function substanceOf(target) {
  if (!target) return 1;
  if (target.type === 'ship' || target.type === 'drone' || target.type === 'station' || isTowCandidate(target)) {
    return 1;
  }
  const mass = positiveFinite(target.mass, 0);
  if (!(mass > 0) || mass >= SUBSTANCE_FULL_MASS) return 1;
  return SUBSTANCE_FLOOR + (1 - SUBSTANCE_FLOOR) * clamp01(mass / SUBSTANCE_FULL_MASS);
}

/** Compute the scalar intent score (0..1) from already-evaluated metrics in `_metricsScratch`. */
function scoreCandidateFromMetrics(field, target, m, dx, dz, distance, opts, hostile, ownership, turnIntent, out) {
  const id = target.id != null ? target.id : null;
  const substance = substanceOf(target);
  const wRay = field.cursor ? W_RAY : W_RAY_HEADING;
  const wNear = field.cursor ? W_NEAR : W_NEAR_HEADING;
  const rayContrib = wRay * m.rayScore;
  const nearContrib = wNear * m.near * substance;
  const deadCentreContrib = W_DEAD_CENTRE * m.deadCentre;
  const flybyContrib = W_FLYBY * m.flyby * substance;
  const wingContrib = W_FLYBY * m.wing * substance;
  let prior = 0;
  if (opts.focusId != null && id === opts.focusId) prior += PRIOR_FOCUS;
  if (opts.routeId != null && id === opts.routeId) prior += PRIOR_ROUTE;
  if (hostile) prior += PRIOR_HOSTILE;
  const turnPivot = Math.abs(turnIntent) >= TURN_PIVOT_MIN_TURN
    && isMassiveAnchor(target)
    && headingAlignmentScalar(field, dx, dz, distance) >= TURN_PIVOT_MIN_ALIGNMENT;
  if (turnPivot) {
    // Manual yaw onto a massive anchor; damped when active pointer aim is in play so a direct
    // cursor paint on another body always wins cleanly.
    prior += PRIOR_TURN_PIVOT * (field.cursor ? 0.35 : 1);
  }
  let score = rayContrib + nearContrib + deadCentreContrib + flybyContrib + wingContrib + prior;
  if (ownership === 'ally') {
    const paintStrength = m.deadCentre > 0 ? m.deadCentre : m.point * m.point;
    const allyFactor = field.directCursor
      ? lerp(ALLY_FACTOR, ALLY_PAINTED_FACTOR, paintStrength)
      : ALLY_FACTOR;
    score *= allyFactor;
  }
  out.score = clamp01(score);
  out.substance = substance;
  out.rayContrib = rayContrib;
  out.nearContrib = nearContrib;
  out.deadCentreContrib = deadCentreContrib;
  out.flybyContrib = flybyContrib;
  out.wingContrib = wingContrib;
  out.prior = prior;
  out.turnPivot = turnPivot;
  return out;
}

// --- Result scratch ---------------------------------------------------------------------------
// rankMasslineIntent is the ONE scoring formula (the old selectBestMasslineIntent duplicate is
// gone: its only caller was a test, and a second copy of the weights drifts silently).
//
// A live refresh runs every ~80 ms over every in-cone body, so the ranker writes into caller-owned
// scratch when it is given one: the array it returns and every record (and every nested reason
// block) inside it are recycled by the next call. Records are only valid until the next ranking
// with the same scratch; `copyMasslineReasons` snapshots one for anything that must outlive it
// (the published acquisition receipt does exactly that).

/** Per-host ranking scratch. One per tetherGameplay host; never shared between players/runs. */
export function createMasslineRankScratch() {
  return { ranked: [], records: [] };
}

function makeContextScratch() {
  return {
    id: 'precision-pick',
    label: 'PICK',
    source: 'general-pick',
    explicit: false,
    hostile: false,
    axes: { aim: 0, ray: 0, proximity: 0, deadCentre: 0, flyby: 0, wing: 0, heading: 0 },
    contributions: { ray: 0, proximity: 0, deadCentre: 0, flyby: 0, wing: 0, prior: 0 },
  };
}

function makeRecordScratch() {
  return {
    id: null,
    score: 0,
    rating: 'poor',
    reasons: {
      gate: null,
      shadowScore: 0,
      aim: 0,
      ray: 0,
      proximity: 0,
      deadCentre: 0,
      flyby: 0,
      wing: 0,
      angleRad: 0,
      normAngErr: 0,
      distance: 0,
      hostile: 0,
      ownership: null,
      context: makeContextScratch(),
    },
  };
}

/**
 * Snapshot one ranking record's reasons into a plain object that survives the next refresh.
 * The per-candidate contribution breakdown stays behind: no reader consumes it, and the receipt
 * has a fixed serialized budget (COMBAT_DRAW_ACQUISITION_CAPACITY) to fit inside.
 */
export function copyMasslineReasons(record) {
  if (!record || !record.reasons) return null;
  const r = record.reasons;
  const context = r.context;
  const reasons = { context: null };
  if (r.gate != null) {
    reasons.gate = r.gate;
    reasons.angleRad = r.angleRad;
    reasons.distance = r.distance;
    if (r.shadowScore > 0) reasons.shadowScore = r.shadowScore;
  } else {
    reasons.aim = r.aim;
    reasons.ray = r.ray;
    reasons.proximity = r.proximity;
    reasons.deadCentre = r.deadCentre;
    reasons.flyby = r.flyby;
    reasons.wing = r.wing;
    reasons.angleRad = r.angleRad;
    reasons.normAngErr = r.normAngErr;
    reasons.distance = r.distance;
    reasons.hostile = r.hostile;
  }
  if (r.ownership != null) reasons.ownership = r.ownership;
  reasons.context = {
    id: context.id,
    label: context.label,
    source: context.source,
    explicit: context.explicit,
    hostile: context.hostile,
    axes: {
      aim: context.axes.aim,
      ray: context.axes.ray,
      proximity: context.axes.proximity,
      deadCentre: context.axes.deadCentre,
      flyby: context.axes.flyby,
      wing: context.axes.wing,
      heading: context.axes.heading,
    },
  };
  return reasons;
}

/**
 * Rank candidate bodies in a SINGLE PASS by pilot intent. Best first. Pure.
 *
 * Intent model:
 *   1. Aim ray from ship toward cursor (mouse), stick direction (pad), or touch point (falling
 *      back to steering/ship nose when no cursor/stick is active).
 *   2. Hard gate: candidates outside the ~38 deg cone (edge angle from ship) or behind the ship
 *      score 0 (gate: 'outside aim cone'), unless the direct cursor sits inside the candidate's
 *      radius or a fast fly-by widens acceptance for a close pass strictly on the aim side.
 *   3. Inside the cone: score combines normalised angular error (by apparent angular radius), a
 *      small distance-from-ship preference (nearer wins between two close targets), a dead-centre
 *      cursor bonus (within radius beats a nearer near-ray target), and fast close-pass lift.
 *
 * @param {object} player       - { pos, vel?, rot? }
 * @param {Array<object>} candidates
 * @param {object} [opts]
 * @param {number} [opts.maxRange=390]
 * @param {object} [opts.aim]           - see createAimField
 * @param {object} [opts.aimField]      - pre-built field from createAimField
 * @param {object} [opts.scratch]       - createMasslineRankScratch(): reuse records across calls
 * @param {number} [opts.turnIntent]    - genuine manual yaw (NOT helm-assist cursor slew)
 * @param {*} [opts.focusId] [opts.routeId] [opts.selectedId]
 * @param {boolean} [opts.omitOutOfCone=false] - skip emitting score-0 out-of-cone records (hot path)
 * @param {Function} [opts.isHostile] [opts.isObstructed] [opts.ownershipOf] [opts.reachAllowanceOf]
 * @param {number} [opts.lineTier] [opts.throwTierOf]
 * @returns {Array<{id, score, rating, reasons}>} records owned by opts.scratch when one is passed:
 *   they are overwritten by the next ranking with the same scratch (copyMasslineReasons snapshots).
 */
export function rankMasslineIntent(player, candidates, opts = {}) {
  const scratch = opts.scratch && Array.isArray(opts.scratch.ranked) && Array.isArray(opts.scratch.records)
    ? opts.scratch
    : null;
  const out = scratch ? scratch.ranked : [];
  out.length = 0;
  if (!Array.isArray(candidates) || !candidates.length) return out;
  const maxRange = positiveFinite(opts.maxRange, DEFAULT_MAX_RANGE);
  const field = opts.aimField || createAimField(player, opts.aim, _defaultFieldScratch);
  const isHostile = typeof opts.isHostile === 'function' ? opts.isHostile : null;
  const isObstructed = typeof opts.isObstructed === 'function' ? opts.isObstructed : null;
  const ownershipOf = typeof opts.ownershipOf === 'function' ? opts.ownershipOf : null;
  const reachAllowanceOf = typeof opts.reachAllowanceOf === 'function' ? opts.reachAllowanceOf : null;
  const lineTier = Number.isFinite(opts.lineTier) ? opts.lineTier : null;
  const throwTierOf = typeof opts.throwTierOf === 'function' ? opts.throwTierOf : null;
  const turnIntent = finite(opts.turnIntent, 0);
  const omitOutOfCone = opts.omitOutOfCone === true;
  let used = 0;

  for (let i = 0; i < candidates.length; i++) {
    const target = candidates[i];
    if (!target || !target.pos) continue;
    const id = target.id != null ? target.id : null;
    const rawOwn = ownershipOf ? ownershipOf(target) : null;
    const ownership = typeof rawOwn === 'string' ? rawOwn : null;
    const obstructed = isObstructed ? !!isObstructed(target) : false;
    const reachAllowance = reachAllowanceOf ? nonNegativeFinite(reachAllowanceOf(target), 0) : 0;

    const g = checkPhysicalGate(
      player, target, maxRange, reachAllowance, ownership, obstructed, lineTier, throwTierOf, _gateScratch,
    );
    const m = evaluateAimMetrics(field, player, target, maxRange, _metricsScratch);

    const explicit = opts.selectedId != null && id === opts.selectedId;
    if (!m.inCone && !explicit) {
      if (omitOutOfCone) continue;
      const hostile = isHostile ? !!isHostile(target) : false;
      const record = acquireRecord(scratch, used++);
      record.id = id;
      record.score = 0;
      record.rating = 'out';
      const reasons = record.reasons;
      reasons.gate = OUTSIDE_AIM_GATE;
      reasons.shadowScore = 0;
      reasons.angleRad = m.angleRad;
      reasons.distance = g.distance;
      reasons.ownership = ownership;
      writeReasonContext(reasons.context, target, field, m, explicit, opts, hostile, false);
      const axes = reasons.context.axes;
      axes.aim = m.aim;
      axes.ray = 0;
      axes.proximity = 0;
      axes.deadCentre = 0;
      axes.flyby = 0;
      axes.wing = 0;
      axes.heading = field.cursor ? m.heading : 0;
      const contributions = reasons.context.contributions;
      contributions.ray = 0;
      contributions.proximity = 0;
      contributions.deadCentre = 0;
      contributions.flyby = 0;
      contributions.wing = 0;
      contributions.prior = 0;
      out.push(record);
      continue;
    }

    const hostile = isHostile ? !!isHostile(target) : false;
    const evaluated = scoreCandidateFromMetrics(
      field, target, m, g.dx, g.dz, g.distance, opts, hostile, ownership, turnIntent, _scoreScratch,
    );
    const record = acquireRecord(scratch, used++);
    record.id = id;
    const reasons = record.reasons;
    reasons.ownership = ownership;
    const context = reasons.context;
    writeReasonContext(context, target, field, m, explicit, opts, hostile, evaluated.turnPivot);
    const axes = context.axes;
    axes.aim = m.aim;
    axes.ray = m.rayScore;
    axes.proximity = m.near * evaluated.substance;
    axes.deadCentre = m.deadCentre;
    axes.flyby = m.flyby * evaluated.substance;
    axes.wing = m.wing * evaluated.substance;
    axes.heading = field.cursor ? m.heading : 0;
    const contributions = context.contributions;
    contributions.ray = evaluated.rayContrib;
    contributions.proximity = evaluated.nearContrib;
    contributions.deadCentre = evaluated.deadCentreContrib;
    contributions.flyby = evaluated.flybyContrib;
    contributions.wing = evaluated.wingContrib;
    contributions.prior = evaluated.prior;
    if (g.blocked) {
      record.score = 0;
      record.rating = g.rating;
      reasons.gate = g.reason;
      reasons.shadowScore = evaluated.score;
      reasons.angleRad = m.angleRad;
      reasons.distance = g.distance;
    } else {
      record.score = evaluated.score;
      record.rating = ratingFor(evaluated.score);
      reasons.gate = null;
      reasons.shadowScore = 0;
      reasons.aim = m.aim;
      reasons.ray = m.rayScore;
      reasons.proximity = m.near * evaluated.substance;
      reasons.deadCentre = m.deadCentre;
      reasons.flyby = m.flyby * evaluated.substance;
      reasons.wing = m.wing * evaluated.substance;
      reasons.angleRad = m.angleRad;
      reasons.normAngErr = m.normAngErr;
      reasons.distance = g.distance;
      reasons.hostile = hostile ? 1 : 0;
    }
    out.push(record);
  }

  out.sort((a, b) => (b.score - a.score)
    || (finite(b.reasons.shadowScore, 0) - finite(a.reasons.shadowScore, 0))
    || compareId(a.id, b.id));
  return out;
}

/**
 * One pool record for this candidate. Without a caller scratch every call still allocates — a
 * one-shot test or a preview build reads records after the call returns — but the live refresh
 * passes the host's scratch and reuses the records it already owns.
 */
function acquireRecord(scratch, index) {
  const record = scratch ? (scratch.records[index] || (scratch.records[index] = makeRecordScratch()))
    : makeRecordScratch();
  // The pool is keyed by slot, not by candidate, so every optional field is cleared: a record must
  // never inherit the previous refresh's gate, ownership, hostile flag or axis contributions.
  const reasons = record.reasons;
  reasons.gate = null;
  reasons.shadowScore = 0;
  reasons.aim = 0;
  reasons.ray = 0;
  reasons.proximity = 0;
  reasons.deadCentre = 0;
  reasons.flyby = 0;
  reasons.wing = 0;
  reasons.angleRad = 0;
  reasons.normAngErr = 0;
  reasons.distance = 0;
  reasons.hostile = 0;
  reasons.ownership = null;
  return record;
}

/**
 * Name the intent a pick represents, in the receipt's long-standing vocabulary (id, label, source).
 * Pure description: it never changes the ranking. Writes into the record's reused context block.
 */
function writeReasonContext(context, target, field, m, explicit, opts, hostile, turnPivot) {
  const id = target.id != null ? target.id : null;
  const tow = isTowCandidate(target);
  let source;
  let contextId;
  if (explicit) {
    source = 'scanner-selection';
    contextId = tow ? 'tow/salvage' : 'precision-pick';
  } else if (field.cursor && (m.onSilhouette || (field.fromStick ? m.cursor : m.point) >= CURSOR_PAINT_AIM)) {
    source = 'cursor-paint';
    contextId = tow ? 'tow/salvage' : 'precision-pick';
  } else if (opts.focusId != null && id === opts.focusId) {
    source = 'flyby-focus';
    contextId = 'hostile-flyby';
  } else if (opts.routeId != null && id === opts.routeId) {
    source = 'route-anchor';
    contextId = 'route-anchor';
  } else if (turnPivot) {
    source = 'turn-side-anchor';
    contextId = 'massive-anchor-sling';
  } else if (hostile) {
    source = 'closing-hostile';
    contextId = 'hostile-flyby';
  } else if (tow) {
    source = 'towable-present';
    contextId = 'tow/salvage';
  } else {
    source = 'general-pick';
    contextId = 'precision-pick';
  }
  context.id = contextId;
  context.label = CONTEXT_LABELS[contextId];
  context.source = source;
  context.explicit = explicit;
  context.hostile = hostile;
}

/** Loose "which side is it on" read of the heading: 1 dead ahead, 0.5 abeam, 0 astern. */
function headingAlignmentScalar(field, dx, dz, distance) {
  if (!field.heading || !(distance > 1e-6)) return 0.5;
  return clamp01(((dx * field.heading.x + dz * field.heading.z) / distance + 1) / 2);
}

function selectNow(record, time) {
  return {
    selected: record,
    memory: {
      selectedId: record && record.id,
      selectedSince: time,
      challengerId: null,
      challengerSince: null,
    },
  };
}

/**
 * Pure Schmitt-style candidate memory. A challenger must beat the visible candidate by a margin
 * for holdS (default 200 ms). Exact leases, invalidation, deliberate reversal, and opt-in
 * landslide leads (instantMargin) switch immediately — and between switchMargin and instantMargin
 * the required hold scales smoothly down toward zero so decisive aim shifts feel instant without
 * introducing near-tie flicker.
 */
export function stabilizeMasslineSelection(ranked, previousMemory, now, opts = {}) {
  if (!Array.isArray(ranked) || !ranked.length) return { selected: null, memory: null };
  const time = finite(now, 0);
  const forceId = opts.forceId;
  let firstEligible = null;
  let forced = null;
  let denialFallback = null;
  let previous = null;
  const prevId = previousMemory && previousMemory.selectedId != null ? previousMemory.selectedId : null;
  for (let i = 0; i < ranked.length; i++) {
    const record = ranked[i];
    if (!record) continue;
    if (record.score > 0) {
      if (!firstEligible) firstEligible = record;
      if (forceId != null && !forced && record.id === forceId) forced = record;
    } else if (!denialFallback && (!record.reasons || record.reasons.gate !== OUTSIDE_AIM_GATE)) {
      denialFallback = record;
    }
    if (prevId != null && !previous && record.id === prevId) previous = record;
  }
  const best = forced || firstEligible || denialFallback;
  if (!best) return { selected: null, memory: null };

  if (!previous || previous.score <= 0 || opts.forceSwitch === true || forced) {
    return selectNow(best, time);
  }
  if (best.id === previous.id) {
    return {
      selected: previous,
      memory: {
        selectedId: previous.id,
        selectedSince: finite(previousMemory.selectedSince, time),
        challengerId: null,
        challengerSince: null,
      },
    };
  }

  const lead = best.score - previous.score;
  const instantMargin = Number.isFinite(opts.instantMargin) && opts.instantMargin >= 0
    ? opts.instantMargin : Infinity;
  if (lead >= instantMargin) {
    return selectNow(best, time);
  }
  const margin = nonNegativeFinite(opts.switchMargin, 0.08);
  const holdS = nonNegativeFinite(opts.holdS, 0.2);
  if (!(lead >= margin)) {
    return {
      selected: previous,
      memory: {
        selectedId: previous.id,
        selectedSince: finite(previousMemory.selectedSince, time),
        challengerId: null,
        challengerSince: null,
      },
    };
  }

  // When instantMargin is configured, smoothly shorten the hold as the challenger's margin grows
  // from switchMargin up toward instantMargin.
  const effectiveHoldS = Number.isFinite(instantMargin) && instantMargin > margin
    ? holdS * (1 - clamp01((lead - margin) / (instantMargin - margin)))
    : holdS;

  const sameChallenger = previousMemory.challengerId === best.id;
  const challengerSince = sameChallenger
    ? finite(previousMemory.challengerSince, time)
    : time;
  if (time - challengerSince >= effectiveHoldS) return selectNow(best, time);
  return {
    selected: previous,
    memory: {
      selectedId: previous.id,
      selectedSince: finite(previousMemory.selectedSince, time),
      challengerId: best.id,
      challengerSince,
    },
  };
}

/**
 * Normalise an intent vector and read the [0,1] alignment of the target bearing against it.
 * Absent, zero-length, or non-finite intent reads as not-present (legacy scoring path).
 */
function readIntentAlignment(intentDir, dx, dz, distance) {
  if (!intentDir || typeof intentDir !== 'object') return { present: false, alignment: 0.5 };
  const ix = finite(intentDir.x, 0);
  const iz = finite(intentDir.z, 0);
  const len = Math.hypot(ix, iz);
  if (!(len > 1e-9)) return { present: false, alignment: 0.5 };
  const dot = (dx / distance) * (ix / len) + (dz / distance) * (iz / len);
  return { present: true, alignment: clamp01((dot + 1) / 2) };
}

/**
 * Rank candidate targets by massline score, best first. Pure; does not mutate the input array
 * (returns a new sorted array of score records).
 *
 * @param {object} player
 * @param {Array<object>} candidates
 * @param {object} [opts]  - forwarded to scoreMasslineTarget for each candidate. May also pass
 *   opts.isHostile(target) -> boolean and/or opts.isLatched(target) -> boolean to let the caller
 *   resolve hostility and current-latch status per-candidate (both optional).
 * @returns {Array<object>} sorted score records ({id, score, rating, reasons}), descending.
 */
export function rankMasslineTargets(player, candidates, opts = {}) {
  if (!Array.isArray(candidates) || !candidates.length) return [];
  const isHostileFn = typeof opts.isHostile === 'function' ? opts.isHostile : null;
  const isLatchedFn = typeof opts.isLatched === 'function' ? opts.isLatched : null;
  const isObstructedFn = typeof opts.isObstructed === 'function' ? opts.isObstructed : null;
  const ownershipOfFn = typeof opts.ownershipOf === 'function' ? opts.ownershipOf : null;
  const reachAllowanceOfFn = typeof opts.reachAllowanceOf === 'function' ? opts.reachAllowanceOf : null;
  const out = [];
  for (const c of candidates) {
    const subOpts = { ...opts };
    if (isHostileFn) subOpts.hostile = !!isHostileFn(c);
    if (isLatchedFn) subOpts.currentlyLatched = !!isLatchedFn(c);
    if (isObstructedFn) subOpts.obstructed = !!isObstructedFn(c);
    if (ownershipOfFn) {
      const o = ownershipOfFn(c);
      if (typeof o === 'string') subOpts.ownership = o;
    }
    if (reachAllowanceOfFn) {
      const a = reachAllowanceOfFn(c);
      if (Number.isFinite(a) && a >= 0) subOpts.reachAllowance = a;
    }
    const rec = scoreMasslineTarget(player, c, subOpts);
    if (rec) out.push(rec);
  }
  // Deterministic sort: score desc, then id asc (stable across equal scores so reruns hash-equal).
  out.sort((a, b) => (b.score - a.score) || compareId(a.id, b.id));
  return out;
}

// ---- factor scorers (each 0..1) ----

// Swing geometry: how perpendicular is the target's motion to the line? A purely tangential
// (perpendicular) catch is the ideal slingshot — you convert all that sideways speed into a whip.
// A radial catch (flying straight at/away from you) has nothing to swing on. Measured as
// |tangential| / max(|relative|, floor) so a SLOW but purely-tangential target still scores its
// geometry, but a STATIC target scores 0 (no swing to convert).
function scoreSwingGeometry(player, target, dx, dz, distance) {
  const pvx = finite(player.vel && player.vel.x, 0);
  const pvz = finite(player.vel && player.vel.z, 0);
  const tvx = finite(target.vel && target.vel.x, 0);
  const tvz = finite(target.vel && target.vel.z, 0);
  const rvx = pvx - tvx;
  const rvz = pvz - tvz;
  const rel = Math.hypot(rvx, rvz);
  if (rel < 1e-6) return 0;                     // static catch — nothing to swing on
  const lineUnit = distance > 1e-9 ? { x: dx / distance, z: dz / distance } : { x: 1, z: 0 };
  // 2D cross = tangential magnitude (unsigned for scoring).
  const tangential = Math.abs(rvx * lineUnit.z - rvz * lineUnit.x);
  return clamp01(tangential / rel);             // 1 = perfectly perpendicular, 0 = purely radial
}

// Mass band: sweet spot in the middle; penalize at both extremes. Below MASS_LIGHT_CEIL is barely
// an anchor (drone/debris whips away); above MASS_IDEAL_HI the target barely budges (still a usable
// anchor but less satisfying). Returns 0..1.
function scoreMass(target) {
  const mass = positiveFinite(target && target.mass, 0);
  if (mass <= 0) {
    // No mass data (some fixtures). Neutral — don't reward or penalize.
    return 0.5;
  }
  if (mass < MASS_LIGHT_CEIL) return 0.1;       // too light: yanks free
  if (mass < MASS_IDEAL_LO) return lerp(0.1, 0.9, (mass - MASS_LIGHT_CEIL) / (MASS_IDEAL_LO - MASS_LIGHT_CEIL));
  if (mass <= MASS_IDEAL_HI) return 1.0;        // ideal anchor band
  // Heavy tail: gradually decay but never to 0 — a capital ship is still a fine anchor, just stolid.
  return clamp01(1.0 - 0.4 * (mass - MASS_IDEAL_HI) / MASS_IDEAL_HI);
}

// Range comfort: ideal mid-band, penalize at the extremes. Too close has no swing room; too far has
// little steering/reel margin. Returns 0..1.
function scoreRangeComfort(distance, maxRange) {
  const r = clamp01(distance / maxRange);
  if (r < RANGE_FLOOR) return 0.2;              // too close — no swing room
  if (r > RANGE_CEIL) return 0.2;               // low control margin
  if (r >= RANGE_IDEAL_LO && r <= RANGE_IDEAL_HI) return 1.0;
  if (r < RANGE_IDEAL_LO) return lerp(0.2, 1.0, (r - RANGE_FLOOR) / (RANGE_IDEAL_LO - RANGE_FLOOR));
  return lerp(1.0, 0.2, (r - RANGE_IDEAL_HI) / (RANGE_CEIL - RANGE_IDEAL_HI));
}

// ---- helpers ----

function ratingFor(score) {
  if (score >= RATING_CLEAN) return 'clean';
  if (score >= RATING_GOOD) return 'good';
  if (score >= RATING_ROUGH) return 'rough';
  return 'poor';
}

function zero(id, reason) {
  return { id, score: 0, rating: 'out', reasons: { gate: reason } };
}

// T03 gate record: same shape as zero() but with the gate's own rating so a consumer can tell
// "not a candidate at all" ('out') from "physically blocked" ('blocked') from "yours/protected"
// ('protected') without parsing prose.
function gated(id, rating, reason) {
  return { id, score: 0, rating, reasons: { gate: reason } };
}

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

function clamp01(v) { return Number.isFinite(v) ? (v < 0 ? 0 : v > 1 ? 1 : v) : 0; }

function lerp(a, b, t) { return a + (b - a) * clamp01(t); }

function finite(v, fb) { return Number.isFinite(v) ? v : fb; }

function positiveFinite(v, fb) {
  return Number.isFinite(v) && v > 0 ? v : fb;
}

function nonNegativeFinite(v, fb) {
  return Number.isFinite(v) && v >= 0 ? v : fb;
}

function compareId(a, b) {
  // Stable numeric-first comparison (id 2 before id 10), falling back to strings for non-numeric ids.
  if (a === b) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  if (Number.isFinite(a) && Number.isFinite(b)) return a - b;
  if (Number.isFinite(a)) return -1;
  if (Number.isFinite(b)) return 1;
  const sa = String(a), sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}
