// Pure massline target-scoring helpers (massline rung 07; extended by packet T03 and the
// continuous telepathic latch ranker).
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
//   2. createAimField / aimAffinity / rankMasslineIntent / stabilizeMasslineSelection — the live
//      telepathic latch acquisition ranker consumed by tetherGameplay.js. It blends cursor point
//      precision, pointing-cone alignment (with depth compatibility), surface proximity, flyby
//      approach, and gentle designations (Focus, route, manual turn-pivot, hostile) with a
//      continuous aim-decisiveness weight (kappa) instead of brittle discrete profile switches:
//        - Decisive cursor aim (one body cleanly under or near the cursor) dominates even over a
//          closer body off to the side.
//        - Vague or open-space aim (flying past targets with the cursor idling ahead) hands weight
//          continuously to proximity and flyby trajectory so the nearby body you are passing wins.
//        - With no cursor (keyboard/idle stick), the steering heading stands in at lower
//          confidence so proximity, approach, and deliberate turns lead naturally.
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

// --- Telepathic acquisition constants -----------------------------------------------------------
// Cursor miss (world units from the body's surface) at which point-affinity falls to 0.5. Larger
// bodies are easier to point at, so tolerance widens slightly with radius.
export const AIM_POINT_SIGMA = 38;
const AIM_POINT_SIGMA_PER_RADIUS = 0.14;
const AIM_POINT_SIGMA_RADIUS_CAP = 150;
// Angular miss (radians beyond the body's own angular radius) at which cone-affinity falls to 0.5.
export const AIM_RAY_SIGMA_RAD = 0.18;
export const HEADING_SIGMA_RAD = 0.45;
// Radial gap (between cursor depth and target depth) at which cone depth-compatibility halves.
const MOUSE_DEPTH_SIGMA = 190;
const STICK_DEPTH_SIGMA = 320;
// Fraction of the Line's reach (surface distance) at which proximity falls to 0.5.
export const NEAR_SCALE = 0.28;
// Without a cursor the ship's nose is only a coarse direction cue, never a laser pointer: cap both
// its aim amplitude and its decisiveness so a body at the edge of range cannot beat a close rock.
const HEADING_AS_AIM_CONFIDENCE = 0.44;
const NO_CURSOR_KAPPA_SCALE = 0.45;
// A mouse cursor parked right on top of your own ship gives a noisy bearing; fade the cone in.
const RAY_MIN_CURSOR_DIST = 18;
const RAY_FULL_CURSOR_DIST = 75;
const RAY_BLEND_MOUSE = 0.34;
const RAY_BLEND_STICK = 0.88;
const RAY_MAX_ANGLE = 1.35;
// Direct point affinity >= this (or stick cursor affinity >= this) reads as 'cursor-paint'.
export const CURSOR_PAINT_AIM = 0.48;
// Substance discounts only passive proximity/closing on tiny non-ship, non-towable debris below
// the real-rock band (e.g. a 12-mass pebble), never ships, towables, real rocks, or cursor aim.
const SUBSTANCE_FLOOR = 0.18;
const SUBSTANCE_FULL_MASS = 48;
// Soft designations: worth more than a minor geometric edge, never enough to beat a direct cursor
// paint on another body.
const PRIOR_FOCUS = 0.28;
const PRIOR_ROUTE = 0.22;
const PRIOR_HOSTILE = 0.04;
const PRIOR_TURN_PIVOT = 0.28;
const TURN_PIVOT_MIN_TURN = 0.20;
const TURN_PIVOT_MIN_ALIGNMENT = 0.62;
const ALLY_PAINTED_FACTOR = 0.82;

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

// --- Telepathic latch acquisition ---------------------------------------------------------------

/**
 * Normalise the player's pointing into one pure field that per-target affinities read.
 *
 * @param {object} player            - { pos:{x,z} }
 * @param {object} [aim]
 * @param {boolean} [aim.active]     - genuine pointer/stick aim (never a gun-synthesised lead)
 * @param {{x:number,z:number}} [aim.point] - world point under the cursor
 * @param {boolean} [aim.fromStick]  - synthetic point along a gamepad/touch stick bearing
 * @param {number} [aim.scale=1]     - tolerance scale (e.g. Flyby Focus latchScale)
 * @param {{x:number,z:number}} [aim.heading] - steering/flight heading; fallback without cursor
 */
export function createAimField(player, aim) {
  const src = aim || {};
  const scale = Number.isFinite(src.scale) && src.scale > 0 ? src.scale : 1;
  const px = finite(player && player.pos && player.pos.x, 0);
  const pz = finite(player && player.pos && player.pos.z, 0);
  const hasPoint = src.point && Number.isFinite(src.point.x) && Number.isFinite(src.point.z);
  const cursor = !!(src.active && hasPoint);
  let bearing = null;
  let cursorDistance = 0;
  let reliability = 0;
  if (cursor) {
    const bx = src.point.x - px;
    const bz = src.point.z - pz;
    const len = Math.hypot(bx, bz);
    cursorDistance = len;
    if (len > 1e-6) {
      bearing = { x: bx / len, z: bz / len };
      reliability = src.fromStick
        ? 1
        : clamp01((len - RAY_MIN_CURSOR_DIST) / (RAY_FULL_CURSOR_DIST - RAY_MIN_CURSOR_DIST));
    }
  }
  const heading = unitOrNull(src.heading);
  return {
    cursor,
    point: cursor ? { x: src.point.x, z: src.point.z } : null,
    fromStick: !!src.fromStick,
    bearing,
    cursorDistance,
    reliability,
    heading,
    scale,
  };
}

/**
 * Aim affinities of one body against an aim field. Pure and strictly per-target: moving the cursor
 * farther away from a body always reduces its affinity monotonically.
 *
 * @returns {{point:number, ray:number, cursor:number, heading:number, aim:number}}
 *   `point`   - direct cursor proximity to the body's surface/center (0..1)
 *   `ray`     - pointing-cone alignment along ship->cursor modulated by depth match (0..1)
 *   `cursor`  - combined cursor affinity (0..1)
 *   `heading` - alignment along the steering heading (0..1)
 *   `aim`     - active aim axis: `cursor` when pointing, else `heading * HEADING_AS_AIM_CONFIDENCE`
 */
export function aimAffinity(field, player, target) {
  const px = finite(player && player.pos && player.pos.x, 0);
  const pz = finite(player && player.pos && player.pos.z, 0);
  const tx = finite(target && target.pos && target.pos.x, 0);
  const tz = finite(target && target.pos && target.pos.z, 0);
  const radius = Math.max(0, finite(target && target.radius, 0));
  const dx = tx - px;
  const dz = tz - pz;
  const distance = Math.hypot(dx, dz);

  let point = 0;
  let ray = 0;
  if (field.cursor) {
    point = cursorPointAffinity(field, tx, tz, radius);
    if (field.bearing && field.reliability > 0 && distance > 1e-6) {
      const ang = angularAffinity(dx, dz, distance, radius, field.bearing, AIM_RAY_SIGMA_RAD * field.scale);
      const radialGap = Math.max(0, Math.abs(distance - field.cursorDistance) - radius);
      const depthSigma = (field.fromStick ? STICK_DEPTH_SIGMA : MOUSE_DEPTH_SIGMA) * field.scale;
      const depthFactor = 1 / (1 + (radialGap / depthSigma) * (radialGap / depthSigma));
      ray = ang * depthFactor * field.reliability;
    }
  }
  const rayBlend = field.fromStick ? RAY_BLEND_STICK : RAY_BLEND_MOUSE;
  // Monotonic probabilistic-OR: both partial derivatives (d/d point and d/d ray) are >= 0, so
  // moving the cursor away from a body can never make its affinity climb.
  const cursor = field.cursor
    ? clamp01(point + (1 - point) * rayBlend * ray)
    : 0;
  const heading = field.heading && distance > 1e-6
    ? angularAffinity(dx, dz, distance, radius, field.heading, HEADING_SIGMA_RAD)
    : 0;
  const aim = field.cursor ? cursor : heading * HEADING_AS_AIM_CONFIDENCE;
  return { point, ray, cursor, heading, aim };
}

function cursorPointAffinity(field, tx, tz, radius) {
  const dc = Math.hypot(field.point.x - tx, field.point.z - tz);
  const miss = Math.max(0, dc - radius);
  const sigma = (AIM_POINT_SIGMA + AIM_POINT_SIGMA_PER_RADIUS * Math.min(radius, AIM_POINT_SIGMA_RADIUS_CAP))
    * field.scale;
  const lorentz = 1 / (1 + (miss / sigma) * (miss / sigma));
  // Among bodies whose discs both cover the cursor, the one whose center is nearer wins cleanly.
  const centre = 1 - 0.30 * clamp01(dc / (radius + sigma));
  // Mild compactness preference only above small-hull radii (r > 14) so a small ship inside a
  // giant station's disc beats the station cleanly, while a lone station painted anywhere on its
  // hull still reads as a strong paint (0.76..0.84).
  const compact = 1 - 0.20 * clamp01(Math.max(0, radius - 14) / 140);
  return clamp01(lorentz * centre * compact);
}

function angularAffinity(dx, dz, distance, radius, dir, sigmaRad) {
  const cos = clamp((dx * dir.x + dz * dir.z) / distance, -1, 1);
  const angle = Math.acos(cos);
  if (angle > RAY_MAX_ANGLE) return 0;
  const half = Math.asin(Math.min(1, radius / distance));
  const miss = Math.max(0, angle - half);
  const lorentz = 1 / (1 + (miss / sigmaRad) * (miss / sigmaRad));
  // A body spanning a huge angular wedge is a less specific ray hit than a compact body.
  const specificity = 1 - 0.28 * clamp01(half / 0.35);
  return lorentz * specificity;
}

/** Surface-distance affinity: 1 touching, 0.5 at NEAR_SCALE of reach, smooth long tail. */
export function proximityAffinity(distance, radius, maxRange) {
  const surface = Math.max(0, finite(distance, 0) - Math.max(0, finite(radius, 0)));
  const scale = Math.max(1, NEAR_SCALE * positiveFinite(maxRange, DEFAULT_MAX_RANGE));
  return 1 / (1 + Math.pow(surface / scale, 1.4));
}

/**
 * Flyby / approach affinity: closing speed gated by how imminent the pass is (time to closest
 * approach). A body you are passing in 0.5 s is urgent; a body 2+ seconds ahead can wait until
 * you get closer or point right at it.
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
 * Substance discount on passive proximity/closing only: a tiny pebble asteroid is still latchable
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

/**
 * Rank candidate bodies by how likely each is the one the pilot means. Best first. Pure.
 *
 * Uses continuous dynamic weighting driven by aim decisiveness `kappa = clamp01(a1 - 0.55 * a2)`:
 *   - High kappa (one body clearly aimed at): aim weight climbs to ~0.80, proximity drops to ~0.12.
 *   - Low kappa (cursor idling in empty space, split between rivals, or no cursor): proximity and
 *     flyby trajectory dominate so the close body you are flying past wins naturally.
 *
 * @param {object} player       - { pos, vel? }
 * @param {Array<object>} candidates
 * @param {object} [opts]
 * @param {number} [opts.maxRange=390]
 * @param {object} [opts.aim]           - see createAimField
 * @param {object} [opts.aimField]      - pre-built field from createAimField
 * @param {number} [opts.turnIntent]    - genuine manual yaw (NOT helm-assist cursor slew)
 * @param {*} [opts.focusId] [opts.routeId] [opts.selectedId]
 * @param {Function} [opts.isHostile] [opts.isObstructed] [opts.ownershipOf] [opts.reachAllowanceOf]
 * @param {number} [opts.lineTier] [opts.throwTierOf]
 * @returns {Array<{id, score, rating, reasons}>}
 */
export function rankMasslineIntent(player, candidates, opts = {}) {
  if (!Array.isArray(candidates) || !candidates.length) return [];
  const maxRange = positiveFinite(opts.maxRange, DEFAULT_MAX_RANGE);
  const field = opts.aimField || createAimField(player, opts.aim);
  const isHostile = typeof opts.isHostile === 'function' ? opts.isHostile : null;
  const isObstructed = typeof opts.isObstructed === 'function' ? opts.isObstructed : null;
  const ownershipOf = typeof opts.ownershipOf === 'function' ? opts.ownershipOf : null;
  const reachAllowanceOf = typeof opts.reachAllowanceOf === 'function' ? opts.reachAllowanceOf : null;

  const refDir = field.cursor && field.bearing && field.reliability > 0.3
    ? field.bearing
    : field.heading;

  const rows = [];
  for (const target of candidates) {
    if (!target || !target.pos) continue;
    const gateOpts = { maxRange };
    if (isObstructed) gateOpts.obstructed = !!isObstructed(target);
    if (ownershipOf) {
      const o = ownershipOf(target);
      if (typeof o === 'string') gateOpts.ownership = o;
    }
    if (reachAllowanceOf) {
      const a = reachAllowanceOf(target);
      if (Number.isFinite(a) && a >= 0) gateOpts.reachAllowance = a;
    }
    if (Number.isFinite(opts.lineTier) && typeof opts.throwTierOf === 'function') {
      gateOpts.lineTier = opts.lineTier;
      gateOpts.throwTierOf = opts.throwTierOf;
    }
    const { gate } = gateMasslineTarget(player, target, gateOpts);
    const dx = finite(target.pos.x, 0) - finite(player.pos && player.pos.x, 0);
    const dz = finite(target.pos.z, 0) - finite(player.pos && player.pos.z, 0);
    const distance = Math.hypot(dx, dz);
    const radius = Math.max(0, finite(target.radius, 0));
    // Gentle hemisphere modulation on passive proximity: ahead/abeam keeps 79-100%, directly
    // behind drops to 58%, so a rock behind your back does not steal from a target ahead along
    // your aim line while still remaining grab-able when nothing lies ahead.
    let hemisphere = 1;
    if (refDir && distance > 1e-6) {
      const forwardDot = (dx * refDir.x + dz * refDir.z) / distance;
      hemisphere = 0.58 + 0.42 * clamp01((forwardDot + 1) / 2);
    }
    rows.push({
      target,
      gate,
      ownership: gateOpts.ownership || null,
      hostile: isHostile ? !!isHostile(target) : false,
      distance,
      aff: aimAffinity(field, player, target),
      near: proximityAffinity(distance, radius, maxRange) * hemisphere,
      closing: closingAffinity(player, target, distance),
    });
  }

  // Aim decisiveness over the reachable pool (falls back to all rows when everything is gated so
  // refusal receipts still identify the body the player was pointing at). A direct cursor-on-body
  // hit (p1 >= 0.72) keeps decisiveness high even when a giant overlapping body shares the cursor,
  // preventing the huge body's smaller surface distance from stealing an explicit click.
  let a1 = 0;
  let a2 = 0;
  let p1 = 0;
  const live = rows.some((row) => !row.gate) ? rows.filter((row) => !row.gate) : rows;
  for (const row of live) {
    const a = row.aff.aim;
    if (a > a1) { a2 = a1; a1 = a; } else if (a > a2) a2 = a;
    if (field.cursor && row.aff.point > p1) p1 = row.aff.point;
  }
  const directPaintFloor = field.cursor ? clamp01((p1 - 0.72) / 0.28) * 0.85 : 0;
  const rawKappa = clamp01(Math.max(a1 - 0.55 * a2, directPaintFloor));
  const kappa = field.cursor ? rawKappa : rawKappa * NO_CURSOR_KAPPA_SCALE;
  const wAim = 0.20 + 0.62 * kappa;
  const wNear = 0.44 - 0.34 * kappa;
  const wHead = field.cursor ? 0.06 * (1 - kappa) : 0;
  const wClose = 0.14 * (1 - 0.6 * kappa);
  const wSum = wAim + wNear + wHead + wClose;

  const turnIntent = finite(opts.turnIntent, 0);
  const out = [];
  for (const row of rows) {
    const { target, aff } = row;
    const id = target.id != null ? target.id : null;
    const substance = substanceOf(target);
    const axes = {
      aim: aff.aim,
      proximity: row.near * substance,
      heading: field.cursor ? aff.heading : 0,
      closing: row.closing * substance,
    };
    const contributions = {
      aim: (wAim / wSum) * axes.aim,
      proximity: (wNear / wSum) * axes.proximity,
      heading: (wHead / wSum) * axes.heading,
      closing: (wClose / wSum) * axes.closing,
    };
    let prior = 0;
    if (opts.focusId != null && id === opts.focusId) prior += PRIOR_FOCUS;
    if (opts.routeId != null && id === opts.routeId) prior += PRIOR_ROUTE;
    if (row.hostile) prior += PRIOR_HOSTILE;
    const turnPivot = Math.abs(turnIntent) >= TURN_PIVOT_MIN_TURN
      && isMassiveAnchor(target)
      && headingAlignment(field, row, player) >= TURN_PIVOT_MIN_ALIGNMENT;
    if (turnPivot) {
      // A decisive cursor on another body dims the broad manual turn-pivot bias.
      prior += PRIOR_TURN_PIVOT * (field.cursor ? (1 - 0.55 * kappa) : 1);
    }
    contributions.prior = prior;
    let score = contributions.aim + contributions.proximity + contributions.heading
      + contributions.closing + prior;
    if (row.ownership === 'ally') {
      // Allies stay damped during vague/flyby flight so they never steal dogfight latches, but a
      // direct cursor paint on a wingman/ally softens the damping so rescue towing works cleanly.
      const allyFactor = field.cursor
        ? lerp(ALLY_FACTOR, ALLY_PAINTED_FACTOR, aff.point * aff.point)
        : ALLY_FACTOR;
      score *= allyFactor;
    }
    score = clamp01(score);

    const explicit = opts.selectedId != null && id === opts.selectedId;
    const context = describeContext(row, field, aff, a1, explicit, opts, turnPivot);
    context.axes = axes;
    context.contributions = contributions;
    context.leadingSignals = Object.entries(contributions)
      .sort((x, y) => (y[1] - x[1]) || (x[0] < y[0] ? -1 : 1))
      .slice(0, 3)
      .map(([name]) => name);
    context.explicit = explicit;
    context.hostile = row.hostile;

    if (row.gate) {
      const reasons = {
        ...row.gate.reasons,
        shadowScore: score,
        distance: row.distance,
        ...(row.ownership ? { ownership: row.ownership } : {}),
        context,
      };
      out.push({ id, score: 0, rating: row.gate.rating, reasons });
    } else {
      out.push({
        id,
        score,
        rating: ratingFor(score),
        reasons: {
          aim: aff.aim,
          proximity: axes.proximity,
          kappa,
          distance: row.distance,
          hostile: row.hostile ? 1 : 0,
          ...(row.ownership ? { ownership: row.ownership } : {}),
          context,
        },
      });
    }
  }

  out.sort((a, b) => (b.score - a.score)
    || (finite(b.reasons.shadowScore, 0) - finite(a.reasons.shadowScore, 0))
    || compareId(a.id, b.id));
  return out;
}

/**
 * Name the intent a pick represents, in the receipt's long-standing vocabulary (id, label, source).
 * Pure description: it never changes the ranking.
 */
function describeContext(row, field, aff, aimBest, explicit, opts, turnPivot) {
  const target = row.target;
  const id = target.id != null ? target.id : null;
  const tow = isTowCandidate(target);
  let source;
  let contextId;
  if (explicit) {
    source = 'scanner-selection';
    contextId = tow ? 'tow/salvage' : 'precision-pick';
  } else if (field.cursor && (field.fromStick ? aff.cursor : aff.point) >= CURSOR_PAINT_AIM
      && aff.cursor >= aimBest - 1e-9) {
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
  } else if (row.hostile) {
    source = 'closing-hostile';
    contextId = 'hostile-flyby';
  } else if (tow) {
    source = 'towable-present';
    contextId = 'tow/salvage';
  } else {
    source = 'general-pick';
    contextId = 'precision-pick';
  }
  return { id: contextId, label: CONTEXT_LABELS[contextId], source };
}

/** Loose "which side is it on" read of the heading: 1 dead ahead, 0.5 abeam, 0 astern. */
function headingAlignment(field, row, player) {
  if (!field.heading || !(row.distance > 1e-6)) return 0.5;
  const dx = finite(row.target.pos.x, 0) - finite(player.pos && player.pos.x, 0);
  const dz = finite(row.target.pos.z, 0) - finite(player.pos && player.pos.z, 0);
  return clamp01(((dx * field.heading.x + dz * field.heading.z) / row.distance + 1) / 2);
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
  const list = Array.isArray(ranked) ? ranked.filter(Boolean) : [];
  if (!list.length) return { selected: null, memory: null };
  const time = finite(now, 0);
  const forceId = opts.forceId;
  const eligible = list.filter((record) => record.score > 0);
  const forced = forceId != null ? eligible.find((record) => record.id === forceId) : null;
  const best = forced || eligible[0] || list[0];
  const previous = previousMemory && previousMemory.selectedId != null
    ? list.find((record) => record.id === previousMemory.selectedId)
    : null;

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

function unitOrNull(v) {
  if (!v || !Number.isFinite(v.x) || !Number.isFinite(v.z)) return null;
  const len = Math.hypot(v.x, v.z);
  return len > 1e-9 ? { x: v.x / len, z: v.z / len } : null;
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
