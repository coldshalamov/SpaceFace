// scripts/lib/bench/scenarios/feel.knock_budget.mjs — B13 player knock budget, on the REAL path.
//
// THE REAL-PATH LAW: "A scenario that integrates its own physics is not a measurement."
// This module integrates no impulse, schedules no contacts, and writes no body motion. It boots
// the live `rapier-dynamic` authority, flies a straight cruise route through a seeded corridor of
// rock and slower in-lane traffic, and asks the physics authority itself what it did to the hull.
//
// Vision: "The owner's own ship is never knocked around." Bar B13.
// This step MEASURES. It does not fix. `barMet` may be false — that is the result.
//
// ONE KNOCK DEFINITION, shared with the Crucible bench (master's ruling, 2026-09-03): a knock is a
// `physics:impact` receipt with `playerInvolved`; its magnitude is the receipt's own
// `playerDeltaV` (= dp / player mass, `src/core/physics.js` `emitPhysicsImpact`). Consecutive
// receipt ticks are one EVENT — B13 counts events, not solver ticks.
//
// AMBIENT vs RAM (taste ruling, 2026-09-04). B13 is judged on AMBIENT contact only: rock, traffic,
// scrapes — the things that happen to a pilot who is just flying. A hostile that chooses to ram the
// player is a fight, not a bump, and is reported BESIDE the bar with its legibility rather than
// counted against it. The classification is `classifyKnockActor()` below and it is deliberately
// conservative: a knock counts as a ram only when the authority itself names a causal actor
// (`causalActorId`) AND that actor is a live hostile craft other than the player at that tick.
// Anything unattributed is ambient, so the bar can never be flattered by guessing. The independently measured
// velocity discontinuity is carried alongside as a CROSS-CHECK, never as the bar's number; if the
// two disagree the gap is published (`receiptVsMeasuredMaxGapFractionOfCruise`) rather than
// silently reconciled, because a receipt that misstates what the player feels is itself a finding.

import { readPhysicsTelemetry } from '../../../../src/core/physicsAuthority.js';
import { resolveGovernedCombatSpeed } from '../../../../src/core/flight/propulsionCatalog.js';
import { proxyWorldPrimitives, resolveCollisionProxyManifest } from '../../../../src/data/collisionProxyManifests.js';
import { bootRealPath, writeRealPathInput, REAL_PATH_DT } from '../realPath.mjs';
import { PLAYER_CONTACT_EVENT_BRIDGE_TICKS } from '../../../../src/core/sg02DynamicBodyOwner.js';
import { applyRearApproachYield } from '../../../../src/systems/trafficRoleOps.js';
import { isHostileToPlayer } from '../../../../src/systems/scannerReadModel.js';

// An event below this is not a knock the player could feel; it is solver settle. 0.5 % of cruise
// on the Kestrel is 0.98 WU/s.
const KNOCK_FLOOR_FRACTION = 0.005;
// Measured 2026-09-04 on this boot: `moveZ = 1` with no turn settles at EXACTLY combatSpeed
// (195.0 WU/s for the Kestrel) within 10 s and holds it. The counted window starts after that, so
// every number is taken at cruise and never during the spin-up.
const RAMP_IN_SECONDS = 12;
const JITTER_WINDOW_TICKS = 15;
// IMPORTED from the rule, never typed here. `PLAYER_CONTACT_EVENT_BRIDGE_TICKS` in
// src/core/sg02DynamicBodyOwner.js decides which receipts belong to ONE contact event and therefore
// share ONE budget; this instrument must count the same events the rule budgets or the two drift
// apart. `test/fun-measurer.test.mjs` pins the identity.
export const EVENT_BRIDGE_TICKS = PLAYER_CONTACT_EVENT_BRIDGE_TICKS;
// A DIFFERENT JOB, deliberately not the bridge: how far a sample must be from any receipt before
// this instrument will use it to measure its own noise floor. Rapier answers one graze over a run
// of consecutive ticks (measured 2026-09-03: one rock produced 8 ticks of response), so 6 clear
// ticks either side is enough to call a sample contact-free. Widening it to the event bridge would
// throw away most of the run and leave the floor measured on almost nothing.
const RECEIPT_QUIET_MARGIN_TICKS = 6;
// The `physics:impact` receipt is stamped with the POST-step tick while the step hook reports the
// PRE-step tick. Measured: receiptTick === sampleTick + 1 in every case. Comparing them raw makes
// every knock look receipt-less and every receipt look knock-less.
const RECEIPT_TICK_OFFSET = 1;

// No `aiPorts` / `tacticalAI`: ordinary traffic must not decide to fight the player, or the run
// stops being ordinary flight and becomes a deliberate engagement. Traffic is driven through the
// same `data.intent` actuator the AI itself writes, so flight and contact stay entirely real.
const SYSTEMS = ['actions', 'flightV3', 'collisionConsequences', 'physics'];

const PLAYER_HULL = 'ship_kestrel';

// ---- THE ARENA -----------------------------------------------------------------------------
// A ROLLING corridor: rock is seeded ahead of the hull along the direction it is actually moving,
// so the field can never be out-run and the hull can never be knocked out of its own arena into
// empty space (both of which the first version of this instrument did, silently, and printed a
// clean pass for it).
//
// A neutral ship merges while the player overtakes. Rocks are placed clear
// of the current course. A deflection can still carry the player into one
// later, and that impact stays in the measured window.
//
// Density is a SETUP number and is reported, because the knock RATE is a property of how much
// traffic a route passes and how the pilot steers — it is not a property of the game alone.
// The per-event magnitude (B13's "never more than 10 % of cruise in one event") is the
// density-independent clause and is the real bar.
const ROCK_SPACING_WU = 300;
const ROCK_LEAD_WU = 460;
const ROCK_RADIUS_MIN = 14;
const ROCK_RADIUS_SPAN = 20;
const ROCK_MASS_MIN = 250;
const ROCK_MASS_SPAN = 550;
const GRAZE_PERIOD_S = 30;
// Static rocks intentionally clear the hull: SG-02 preserves full normal braking when a fixed
// obstacle stops the player, so a rock scrape is a crash case rather than an ordinary-graze sample.
const ROCK_CLEARANCE_MIN = 1.25;
const ROCK_CLEARANCE_SPAN = 0.10;
// A clean miss is still a real body the solver has to carry; it just is not on the line.
const MISS_OFFSET_MIN = 1.40;
const MISS_OFFSET_SPAN = 4.60;
// Anything that overlaps by more than this fraction of the combined radius is a head-on, not a
// scrape, and is reported apart from the ordinary budget.
const HEAD_ON_OVERLAP_FRACTION = 0.55;
// COLLISION_CONSEQUENCE_LIMITS.tumbleDeltaV: the contract's own "deliberate big event" threshold,
// the point at which a contact takes the helm and is unmistakable to the player.
const LEGIBLE_EVENT_DELTA_V = 18;

// In-lane traffic the player overtakes — that is what ordinary traffic contact looks like. Parked
// off-lane traffic can never be met: SG-02 gives it a body only inside ~600 WU of the player
// (measured 2026-09-04: 600 WU → body, 900 WU → S4_AGGREGATE, no body, dV = 0 forever), which is
// one to three seconds of overlap at cruise.
// One ship per convoy is already merging across a lane. The other two
// keep their course and may yield. Starting every ship on the same course
// let all of them yield clear, so the contact meter never saw an impact.
// Offset is measured in sums of the hulls' lateral support radii.
const TRAFFIC_ROSTER = [
  { hullId: 'ship_hornet', offset: 3.6, strafe: 0.10 },
  { hullId: 'ship_mule', offset: 0.98, strafe: 0 },
  { hullId: 'ship_hornet', offset: 0.98, strafe: 0 },
];
const TRAFFIC_PERIOD_S = 20;
const TRAFFIC_LEAD_WU = 220;
// Keep the overtaking lane genuinely slower without turning a routine pass into a
// high-energy collision. Dynamic partners retain their native equal-and-opposite
// response, so the ordinary-contact bar must be exercised at a modest relative speed.
const TRAFFIC_THROTTLE = 0.95;

function finite(n, fallback = 0) {
  const v = Number(n);
  return Number.isFinite(v) ? v : fallback;
}

function wrapAngle(a) {
  let x = finite(a) % (Math.PI * 2);
  if (x <= -Math.PI) x += Math.PI * 2;
  if (x > Math.PI) x -= Math.PI * 2;
  return x;
}

function percentile(sorted, q) {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))));
  return sorted[i];
}

// The strip's own jitter rules, so this bench measures the SAME THING the pictures measure rather
// than something that sounds like it. Both numbers come straight from frameStripCapture.mjs:
// a reversal is counted when consecutive steps of the hull's heading (or of its motion) point
// opposite ways, and steps below these thresholds are not motion at all.
// B13's magnitude ceiling and its stated float tolerance — the same pair feelBars compares with.
const B13_MAX_KNOCK_FRACTION = 0.10;
const B13_FRACTION_TOLERANCE = 1e-6;

const STRIP_HEADING_STEP_EPS = 1e-3;      // rad, frameStripCapture measureVisibleJitter
const STRIP_JITTER_WINDOW_S = 0.5;        // s, VISIBLE_JITTER_WINDOW_S
const STRIP_CADENCE_TICKS = 8;            // every 8th sim tick ~= 7.5 fps, a strip's contact cadence
const SIM_MOTION_STEP_WU = 1e-3;          // WU, the world-space stand-in for the strip's 0.004 of screen

/**
 * B13's jitter clause in the strip's words, evaluated on the sim's own samples.
 *
 * The strip asks: in the half second after a contact the player was in, does the hull's heading, or
 * its motion, turn back on itself between consecutive FRAMES? This asks exactly that of consecutive
 * SAMPLES — once at the strip's contact cadence (every 8th tick) and once at the full 60 Hz, so a
 * wobble too fast for a strip to photograph cannot hide behind the frame rate.
 *
 * It is not a picture. The pictures witness for this clause is the Crucible strip, and feelBars
 * says so in plain words before it will accept this number for the flight bench.
 *
 * The motion half uses the hull's WORLD position, because headless there is no glass; the strip's
 * screen-space rule is named beside it so the difference is on the record rather than implied.
 */
function measureSimSampledJitter(samples, startIndices, ticks) {
  const windowTicks = Math.round(STRIP_JITTER_WINDOW_S * 60);
  const run = (stride) => {
    const out = { windows: 0, headingReversals: 0, motionReversals: 0, events: 0, strideTicks: stride };
    for (const startIdx of startIndices) {
      const rows = [];
      for (let i = startIdx; i < Math.min(ticks, startIdx + windowTicks + 1); i += stride) rows.push(samples[i]);
      if (rows.length < 3) continue;
      out.windows += 1;
      let headingRev = 0;
      let motionRev = 0;
      let prevDRot = null;
      let prevDx = null;
      let prevDz = null;
      for (let i = 1; i < rows.length; i++) {
        const dRot = wrapAngle(rows[i].rotAbs - rows[i - 1].rotAbs);
        if (prevDRot != null && Math.abs(dRot) > STRIP_HEADING_STEP_EPS
          && Math.abs(prevDRot) > STRIP_HEADING_STEP_EPS
          && Math.sign(dRot) !== Math.sign(prevDRot)) headingRev += 1;
        if (Math.abs(dRot) > STRIP_HEADING_STEP_EPS) prevDRot = dRot;
        const dx = rows[i].posX - rows[i - 1].posX;
        const dz = rows[i].posZ - rows[i - 1].posZ;
        const moved = Math.hypot(dx, dz) > SIM_MOTION_STEP_WU;
        if (prevDx != null && moved && (dx * prevDx + dz * prevDz) < 0) motionRev += 1;
        if (moved) { prevDx = dx; prevDz = dz; }
      }
      out.headingReversals += headingRev;
      out.motionReversals += motionRev;
      if (headingRev > 0 || motionRev > 0) out.events += 1;
    }
    // Fewer than three samples in every window is unmeasured, never a pass — the strip's rule.
    out.measured = out.windows > 0 || startIndices.length === 0;
    return out;
  };
  return {
    label: 'the strip\'s jitter definitions (a heading or motion reversal inside half a second after '
      + 'a contact) read off the SIM at the strip\'s frame cadence and at 60 Hz — not a picture; the '
      + 'pictures witness for this clause is the Crucible strip',
    windowS: STRIP_JITTER_WINDOW_S,
    headingStepEpsRad: STRIP_HEADING_STEP_EPS,
    motionStepWU: SIM_MOTION_STEP_WU,
    motionBasis: 'world position (headless has no glass; the strip measures screen position)',
    atStripCadence: run(STRIP_CADENCE_TICKS),
    at60Hz: run(1),
  };
}

function signFlips(values) {
  let flips = 0;
  let prev = 0;
  for (let i = 0; i < values.length; i++) {
    const s = Math.sign(values[i]);
    if (s === 0) continue;
    if (prev !== 0 && s !== prev) flips += 1;
    prev = s;
  }
  return flips;
}

/**
 * Was this contact something a hostile DID to the player, or something the player flew into?
 *
 * `physics:impact` carries `causalActorId`, which `sg02DynamicBodyOwner.directContactCausalActorId`
 * fills in for a direct, driven contact. A knock is RAM only when all of these hold:
 *   - the authority named a causal actor at all;
 *   - that actor is not the player (the player ramming something is the player's own doing);
 *   - that actor is a live craft (`ship` / `drone`), not rock, wreck, payload or station;
 *   - that craft is hostile. A neutral civilian is also on a different team.
 * Everything else — an unnamed contact, a rock, a wreck, a same-team hull, a dead actor — is
 * AMBIENT. The asymmetry is on purpose: an unattributed knock counts AGAINST the bar, so a gap in
 * attribution can never make B13 look better than the game is.
 *
 * @returns {'ram'|'ambient'}
 */
function classifyKnockActor(state, causalActorId, player) {
  if (causalActorId == null) return 'ambient';
  if (player && causalActorId === player.id) return 'ambient';
  const entities = state && state.entities;
  const actor = entities && typeof entities.get === 'function' ? entities.get(causalActorId) : null;
  if (!actor || actor.alive === false) return 'ambient';
  if (actor.type !== 'ship' && actor.type !== 'drone') return 'ambient';
  return isHostileToPlayer(actor, player?.team, state) ? 'ram' : 'ambient';
}

/**
 * The commanded (thrust-only) velocity change for this tick, read off the authority's own
 * telemetry. Subtracting it from the measured change isolates what CONTACT did — the same
 * separation `sg02DynamicBodyOwner.contactResponse.applyStructuralGive` performs internally.
 */
function commandedDeltaV(telemetry, dt) {
  const mass = finite(telemetry && telemetry.mass, 0);
  const force = telemetry && telemetry.force;
  if (!(mass > 0) || !force) return { x: 0, z: 0, dw: 0 };
  const inertiaY = finite(telemetry.inertiaY, 0);
  const torqueY = finite(telemetry.torque && telemetry.torque.y, finite(telemetry.torque, 0));
  return {
    x: finite(force.x) / mass * dt,
    z: finite(force.z) / mass * dt,
    dw: inertiaY > 0 ? torqueY / inertiaY * dt : 0,
  };
}

// SG-02 sums the magnitudes applied on impact ticks. One event can bridge
// multiple impacts, with steering recovery or even opposite impulses between
// them. Keep the net change over the whole window as a separate observation.
export function measureContactWindow(samples, start, end, receiptTicks) {
  let dx = 0, dz = 0, rotDrift = 0, impactTickDeltaV = 0;
  for (let i = start; i <= end; i++) {
    const sample = samples[i];
    dx += sample.contactDvx;
    dz += sample.contactDvz;
    rotDrift += sample.rotResidual;
    if (receiptTicks.has(sample.tick)) impactTickDeltaV += sample.contactDV;
  }
  return { measuredDeltaV: Math.hypot(dx, dz), impactTickDeltaV, rotDrift };
}

/**
 * The route runs straight down +X at rot 0 (measured 2026-09-04: rot 0 + moveZ 1 accelerates along
 * +X). Straight is not a convenience: the assisted governor caps only LOCAL FORWARD velocity, so a
 * hull that turns while thrusting accumulates unbounded lateral speed — a gentle weave measured
 * 2.8x cruise in 30 s. A weaving route would measure knocks at 546 WU/s and call it "ordinary".
 *
 * The heading the corridor is laid along is the hull's ACTUAL direction of travel, so a knock that
 * deflects the hull takes the arena with it.
 */
function travelDirection(player) {
  const vx = finite(player.vel && player.vel.x);
  const vz = finite(player.vel && player.vel.z);
  const speed = Math.hypot(vx, vz);
  if (speed > 50) return { x: vx / speed, z: vz / speed };
  const rot = finite(player.rot);
  return { x: Math.cos(rot), z: Math.sin(rot) };
}

/** Places one rock ahead of the hull at a planned lateral offset. Returns its plan record. */
function seedRock(host, player, graze) {
  const rng = host.state.rng;
  const dir = travelDirection(player);
  const nx = -dir.z;
  const nz = dir.x;
  const radius = ROCK_RADIUS_MIN + rng() * ROCK_RADIUS_SPAN;
  const physicalRadius = proxySupportRadius(player, { x: nx, z: nz });
  const combined = radius + physicalRadius;
  // Static rock contacts exercise fixed-wall braking, which intentionally preserves the
  // solver's full normal stop. Keep the ordinary-flight sample clear of those crash contacts;
  // the moving-traffic graze below is the representative ordinary contact.
  const factor = graze
    ? ROCK_CLEARANCE_MIN + rng() * ROCK_CLEARANCE_SPAN
    : MISS_OFFSET_MIN + rng() * MISS_OFFSET_SPAN;
  const side = rng() < 0.5 ? -1 : 1;
  const offset = side * factor * combined;
  const px = finite(player.pos && player.pos.x);
  const pz = finite(player.pos && player.pos.z);
  const entity = host.spawnObstacle({
    pos: { x: px + dir.x * ROCK_LEAD_WU + nx * offset, z: pz + dir.z * ROCK_LEAD_WU + nz * offset },
    radius,
    mass: ROCK_MASS_MIN + rng() * ROCK_MASS_SPAN,
  });
  return {
    id: entity.id,
    graze,
    radius,
    physicalRadius,
    offsetFactor: factor,
    // 0 = edges just touching, 1 = dead centre.
    overlapFraction: Math.max(0, 1 - factor),
    headOn: Math.max(0, 1 - factor) > HEAD_ON_OVERLAP_FRACTION,
  };
}

/** Places one slower ship in the lane ahead, for the player to overtake. */
function seedTraffic(host, player, index) {
  const rng = host.state.rng;
  const dir = travelDirection(player);
  const nx = -dir.z;
  const nz = dir.x;
  const route = TRAFFIC_ROSTER[index % TRAFFIC_ROSTER.length];
  const side = rng() < 0.5 ? -1 : 1;
  const px = finite(player.pos && player.pos.x);
  const pz = finite(player.pos && player.pos.z);
  const ship = host.spawnShip({
    hullId: route.hullId,
    pos: { x: px + dir.x * TRAFFIC_LEAD_WU, z: pz + dir.z * TRAFFIC_LEAD_WU },
    // Facing the way the player is going, moving slower, so the player overtakes it.
    rot: Math.atan2(dir.z, dir.x),
    isPlayer: false,
    team: 2,
    factionId: 'faction_free',
  });
  const playerSupport = proxySupportRadius(player, { x: nx, z: nz });
  const shipSupport = proxySupportRadius(ship, { x: nx, z: nz });
  const offset = side * route.offset * (playerSupport + shipSupport);
  ship.pos.x += nx * offset;
  ship.pos.z += nz * offset;
  return { ship, dir, strafe: -side * route.strafe, offsetFactor: route.offset,
    overlapFraction: Math.max(0, 1 - route.offset), playerSupport, shipSupport };
}

/** Maximum support of the live collision silhouette along a world-space axis. */
function proxySupportRadius(entity, axis) {
  const length = Math.hypot(finite(axis?.x), finite(axis?.z));
  if (!(length > 1e-9)) return 0;
  const nx = axis.x / length, nz = axis.z / length;
  const manifest = resolveCollisionProxyManifest(entity);
  if (!manifest) return Math.max(0, finite(entity?.physicsBody?.radius, finite(entity?.radius, 0)));
  const originX = finite(entity?.pos?.x), originZ = finite(entity?.pos?.z);
  const primitives = proxyWorldPrimitives(entity, manifest);
  let support = 0;
  for (const primitive of primitives) {
    let extent = 0;
    if (primitive.kind === 'circle') {
      extent = Math.abs((primitive.x - originX) * nx + (primitive.z - originZ) * nz)
        + finite(primitive.r);
    } else if (primitive.kind === 'capsule') {
      const a = Math.abs((primitive.ax - originX) * nx + (primitive.az - originZ) * nz);
      const b = Math.abs((primitive.bx - originX) * nx + (primitive.bz - originZ) * nz);
      extent = Math.max(a, b) + finite(primitive.r);
    } else if (primitive.kind === 'obb') {
      const angle = finite(primitive.angleDeg) * Math.PI / 180;
      const cx = primitive.x - originX, cz = primitive.z - originZ;
      const localX = nx * Math.cos(angle) + nz * Math.sin(angle);
      const localZ = -nx * Math.sin(angle) + nz * Math.cos(angle);
      extent = Math.abs(cx * nx + cz * nz)
        + Math.abs(finite(primitive.hx) * localX)
        + Math.abs(finite(primitive.hz) * localZ);
    }
    if (extent > support) support = extent;
  }
  return support > 0 ? support : Math.max(0, finite(entity?.physicsBody?.radius, finite(entity?.radius, 0)));
}

function writeTrafficIntent(traffic, player, seed) {
  for (const entry of traffic) {
    const ship = entry.ship;
    if (!ship || ship.alive === false) continue;
    const data = ship.data || (ship.data = {});
    const intent = data.intent || (data.intent = {});
    // The merge ends once the hulls have passed. Flight and the solver own
    // all velocity and separation, including whether a contact occurs.
    const ahead = (ship.pos.x - player.pos.x) * entry.dir.x + (ship.pos.z - player.pos.z) * entry.dir.z;
    intent.moveX = ahead > -entry.playerSupport - entry.shipSupport ? entry.strafe : 0;
    intent.moveZ = TRAFFIC_THROTTLE;
    intent.turnIntent = 0;
    intent.boost = false;
    intent.brake = false;
    intent.fire = false;
    intent.fireGroup = null;
    // The real lane owner respects an active crossing and steers ordinary traffic clear.
    if (applyRearApproachYield(ship, player, intent, { allowUnstamped: true, seed })) entry.yielded = true;
  }
}

/**
 * Measure B13 on the live Rapier path.
 *
 * @param {number} seed
 * @param {{ simSeconds:number, emptyField?:boolean }} options `emptyField` spawns nothing to hit;
 *   it exists to measure this instrument's own noise floor, and it disables the arena guards.
 */
export async function runKnockBudget(seed, { simSeconds, emptyField = false } = {}) {
  if (!Number.isFinite(simSeconds) || simSeconds <= 0) {
    throw new Error('feel.knock_budget: simSeconds must be a positive finite number');
  }
  const dt = REAL_PATH_DT;
  const rampTicks = Math.round(RAMP_IN_SECONDS / dt);
  const countedTicks = Math.round(simSeconds / dt);
  const totalTicks = rampTicks + countedTicks;

  const host = await bootRealPath({
    seed,
    systems: SYSTEMS,
    // The rolling corridor is unbounded deep space; a sector fence disk would herd the hull back to
    // origin once it crosses 2600 WU, corrupting the measured cruise speed and stalling the corridor.
    prepareState({ state }) {
      state.bounds = null;
    },
    hulls: [{
      hullId: PLAYER_HULL,
      pos: { x: 0, z: 0 },
      rot: 0,
      isPlayer: true,
      factionId: 'faction_free',
    }],
  });

  try {
    const player = host.player;
    if (!player) throw new Error('feel.knock_budget: bootRealPath returned no player hull');
    // FEEL_CONTRACT section B: "Cruise = the hull's governed combatSpeed." Read it off the hull.
    // Never the measured mean: a hull pinned against a rock has a low mean speed, which would
    // shrink the denominator and flatter the bar exactly when the game is behaving worst.
    const derived = player.data && player.data.derived;
    const derivedCombatSpeed = derived && derived.propulsion && Number(derived.propulsion.combatSpeed);
    // PQ-137.11 D: cruise is resolved THE WAY THE CONTACT RULE RESOLVES IT.
    // `contactResponse.applyPlayerStructuralGive` budgets a contact at 10 % of
    // `resolveGovernedCombatSpeed(entity, null, fallback)`. A bench dividing by any other number is
    // grading the rule against a denominator the rule never used. Same call, same arguments — the
    // rule does not pass `state` either.
    const governed = resolveGovernedCombatSpeed(
      player,
      null,
      Number.isFinite(derivedCombatSpeed) && derivedCombatSpeed > 0 ? derivedCombatSpeed : 0,
    );
    if (!(Number.isFinite(governed) && governed > 0)) {
      throw new Error('feel.knock_budget: the hull has no governed combatSpeed — cruise is undefined');
    }
    const cruiseSpeed = governed;
    const knockFloor = KNOCK_FLOOR_FRACTION * cruiseSpeed;
    const playerProxySupportWu = proxySupportRadius(player, { x: 0, z: 1 });

    // The rolling corridor's book-keeping. Everything here is a plan the arena WROTE DOWN before
    // the solver ran, so the rate this instrument reports can be audited against the geometry that
    // produced it rather than being a number only this scenario can vouch for.
    const rockPlans = [];
    const traffic = [];
    let travelSinceRock = 0;
    let travelSinceGraze = 0;
    let travelSinceTraffic = 0;
    let plannedGrazes = 0;
    let plannedHeadOns = 0;
    const headOnIds = new Set();

    const receipts = [];
    host.bus.on('physics:impact', (payload) => {
      if (!payload || !payload.playerInvolved) return;
      if (!Number.isFinite(payload.appliedPlayerDeltaV)) {
        if (!assertError) {
          assertError = new Error(`feel.knock_budget: player receipt at tick ${payload.tick} missing finite appliedPlayerDeltaV`);
        }
      }
      receipts.push({
        tick: finite(payload.tick, host.state.tick | 0),
        playerDeltaV: Math.abs(finite(payload.playerDeltaV)),
        appliedPlayerDeltaV: Number.isFinite(payload.appliedPlayerDeltaV)
          ? Math.abs(Number(payload.appliedPlayerDeltaV))
          : NaN,
        dp: finite(payload.dp),
        preSolveClosingSpeed: finite(payload.preSolveClosingSpeed),
        otherId: payload.aId === player.id ? payload.bId : payload.aId,
        causalActorId: payload.causalActorId == null ? null : payload.causalActorId,
        // Classified AT THE TICK: the actor's liveness and team are read while the contact is
        // happening, not afterwards, when it may be dead, retired or re-teamed.
        kind: classifyKnockActor(host.state, payload.causalActorId, player),
      });
    });

    const samples = [];
    const eventTrace = [{
      tick: host.state.tick | 0,
      type: 'scenario:start',
      data: { simSeconds, grazePeriodS: GRAZE_PERIOD_S, trafficPeriodS: TRAFFIC_PERIOD_S },
    }];
    let countWindowMarked = false;
    let minBodiesDuringWindow = Infinity;
    let assertedBodies = 0;
    let assertError = null;
    let lastPos = { x: finite(player.pos && player.pos.x), z: finite(player.pos && player.pos.z) };

    const vBefore = { x: 0, z: 0, rot: 0, wy: 0 };

    host.step(totalTicks, {
      before: ({ index, state }) => {
        writeRealPathInput(state, { moveZ: 1 });
        writeTrafficIntent(traffic, player, state.meta && state.meta.seed);
        // ---- roll the corridor forward ------------------------------------------------------
        // Seeded from `state.rng`, cadenced in DISTANCE TRAVELLED (not wall ticks), and laid along
        // the hull's actual direction of travel, so the arena is deterministic, cannot be out-run,
        // and follows the hull if a knock deflects it.
        if (!emptyField) {
          const px = finite(player.pos && player.pos.x);
          const pz = finite(player.pos && player.pos.z);
          const moved = Math.hypot(px - lastPos.x, pz - lastPos.z);
          lastPos = { x: px, z: pz };
          travelSinceRock += moved;
          travelSinceGraze += moved;
          travelSinceTraffic += moved;
          if (travelSinceRock >= ROCK_SPACING_WU) {
            travelSinceRock = 0;
            const graze = travelSinceGraze >= cruiseSpeed * GRAZE_PERIOD_S;
            if (graze) travelSinceGraze = 0;
            const plan = seedRock(host, player, graze);
            rockPlans.push(plan);
            if (plan.headOn) { plannedHeadOns += 1; headOnIds.add(plan.id); }
            else if (plan.overlapFraction > 0) plannedGrazes++;
          }
          if (travelSinceTraffic >= cruiseSpeed * TRAFFIC_PERIOD_S) {
            travelSinceTraffic = 0;
            const entry = seedTraffic(host, player, traffic.length);
            traffic.push(entry);
            if (entry.overlapFraction > HEAD_ON_OVERLAP_FRACTION) { plannedHeadOns += 1; headOnIds.add(entry.ship.id); }
            else if (entry.strafe || entry.overlapFraction > 0) plannedGrazes++;
          }
        }

        vBefore.x = finite(player.vel && player.vel.x);
        vBefore.z = finite(player.vel && player.vel.z);
        vBefore.rot = finite(player.rot);
        vBefore.wy = finite(player.angVel);
      },
      after: ({ tick, index }) => {
        if (index === rampTicks && !countWindowMarked) {
          countWindowMarked = true;
          eventTrace.push({ tick, type: 'scenario:countWindowStart', data: {} });
        }
        if (index < rampTicks) return;

        // The bodiless-entity trap, asserted where it can actually be true: SG-02 admits traffic
        // only within ~600 WU of the player (measured 2026-09-04: 600 WU body, 900 WU none), so
        // this must be checked at OVERTAKING RANGE, not at spawn — at spawn every traffic ship is
        // thousands of WU down-route and correctly bodiless. Rocks are STATIC bodies and
        // `readPhysicsTelemetry` returns null for them by design, so they are never asserted here;
        // their presence in the world is proved by the receipts they generate.
        if (!assertedBodies && !assertError) {
          const px = finite(player.pos && player.pos.x);
          const near = traffic
            .filter((t) => t.ship && t.ship.alive !== false
              && Math.abs(finite(t.ship.pos && t.ship.pos.x) - px) < 400)
            .map((t) => t.ship);
          if (near.length) {
            try {
              assertedBodies = host.assertBodies(near, 'feel.knock_budget traffic at overtaking range');
            } catch (err) {
              assertError = err;
              return false;
            }
          }
        }

        // `host.proof()` is the only honest source for this — `state.physicsRuntime` does not carry
        // `sg02Bodies`, and reading it there silently yields NaN, which makes the "alone in space"
        // guard below unable to fire. That is how the first version of this instrument printed a
        // clean pass for a run whose hull had out-flown every body in the world.
        const bodies = host.proof().sg02Bodies;
        if (Number.isFinite(bodies) && bodies < minBodiesDuringWindow) minBodiesDuringWindow = bodies;

        const telemetry = readPhysicsTelemetry(player);
        const cmd = commandedDeltaV(telemetry, dt);
        const vx = finite(player.vel && player.vel.x);
        const vz = finite(player.vel && player.vel.z);
        const rot = finite(player.rot);
        const contactDvx = (vx - vBefore.x) - cmd.x;
        const contactDvz = (vz - vBefore.z) - cmd.z;
        const expectedRot = wrapAngle(vBefore.rot + (vBefore.wy + cmd.dw) * dt);
        samples.push({
          tick,
          speed: Math.hypot(vx, vz),
          contactDvx,
          contactDvz,
          contactDV: Math.hypot(contactDvx, contactDvz),
          rotResidual: wrapAngle(rot - expectedRot),
          rotAbs: rot,
          angVel: finite(player.angVel),
          velX: vx,
          velZ: vz,
          rot: vBefore.rot,
          posX: finite(player.pos && player.pos.x),
          posZ: finite(player.pos && player.pos.z),
        });
      },
    });

    if (assertError) throw assertError;

    const proof = host.proof();
    if (proof.sg02Ready !== true || proof.backend !== 'rapier-dynamic') {
      throw new Error(`feel.knock_budget: not the real path (sg02Ready=${proof.sg02Ready}, backend=${proof.backend}) — a stand-in must never print a number`);
    }
    if (proof.contactCaptureEnabled !== true) {
      throw new Error('feel.knock_budget: SG-02 contact capture is OFF — the run would produce real contact physics and zero receipts');
    }

    const ticks = samples.length;
    if (ticks !== countedTicks) {
      throw new Error(`feel.knock_budget: counted ${ticks} ticks, expected ${countedTicks}`);
    }

    // ---- ARENA GUARDS: a zero must never be able to mean "the hull was alone in space" ---------
    const endX = samples[ticks - 1].posX;
    if (!emptyField) {
      if (minBodiesDuringWindow <= 1) {
        throw new Error(`feel.knock_budget: SG-02 held only ${minBodiesDuringWindow} body at some point in the counted window — the hull was alone in space, which is not a measurement`);
      }
      if (!assertedBodies) {
        throw new Error('feel.knock_budget: no traffic ever reached overtaking range with a physics body — the arena did not build');
      }
      const expectedGrazes = Math.floor(simSeconds / GRAZE_PERIOD_S);
      if (plannedGrazes + plannedHeadOns < expectedGrazes) {
        throw new Error(`feel.knock_budget: the arena laid ${plannedGrazes + plannedHeadOns} planned contacts, expected at least ${expectedGrazes} — the rolling corridor stalled`);
      }
    }

    let speedSum = 0;
    for (let i = 0; i < ticks; i++) speedSum += samples[i].speed;
    const meanSpeed = ticks > 0 ? speedSum / ticks : 0;

    // ---- receipts -> EVENTS (the one shared knock definition) ---------------------------------
    const countStartTick = samples[0].tick;
    const countEndTick = samples[ticks - 1].tick;
    const indexByTick = new Map();
    for (let i = 0; i < ticks; i++) indexByTick.set(samples[i].tick, i);

    const windowReceipts = receipts
      .filter((r) => r.tick >= countStartTick + RECEIPT_TICK_OFFSET && r.tick <= countEndTick + RECEIPT_TICK_OFFSET)
      .map((r) => ({ ...r, sampleTick: r.tick - RECEIPT_TICK_OFFSET }))
      .sort((a, b) => a.sampleTick - b.sampleTick);
    if (!emptyField && simSeconds >= GRAZE_PERIOD_S &&
        !windowReceipts.some(r => traffic.some(entry => entry.ship.id === r.otherId))) {
      throw new Error('feel.knock_budget: no traffic made contact during the measured window');
    }

    const receiptTicks = new Set(windowReceipts.map((r) => r.sampleTick));
    const events = [];
    let open = null;
    for (const r of windowReceipts) {
      if (open && r.sampleTick - open.lastTick <= EVENT_BRIDGE_TICKS) {
        open.lastTick = r.sampleTick;
        open.receiptDeltaV += r.appliedPlayerDeltaV;
        open.rawDeltaV += r.playerDeltaV;
        open.dp += r.dp;
        open.receiptCount += 1;
        if (r.preSolveClosingSpeed > open.maxPreSolveClosingSpeed) {
          open.maxPreSolveClosingSpeed = r.preSolveClosingSpeed;
        }
        if (r.otherId != null) open.others.add(r.otherId);
        // One ram receipt makes the whole event a ram: a hostile that drove into the player does
        // not stop being the cause because the solver answered over several ticks.
        if (r.kind === 'ram') open.kind = 'ram';
      } else {
        if (open) events.push(open);
        open = {
          firstTick: r.sampleTick,
          lastTick: r.sampleTick,
          receiptDeltaV: r.appliedPlayerDeltaV,
          rawDeltaV: r.playerDeltaV,
          dp: r.dp,
          receiptCount: 1,
          maxPreSolveClosingSpeed: r.preSolveClosingSpeed,
          kind: r.kind,
          others: new Set(r.otherId == null ? [] : [r.otherId]),
        };
      }
    }
    if (open) events.push(open);

    // ---- this instrument's own noise floor, measured in this run ------------------------------
    // Ticks with no receipt anywhere near them are, by the authority's own account, contact-free;
    // whatever residual they show is the resolution limit of the commanded-thrust reconstruction.
    const quietResiduals = [];
    const quietRotResiduals = [];
    const quietRotSteps = [];
    for (let i = 0; i < ticks; i++) {
      let nearReceipt = false;
      for (let d = -RECEIPT_QUIET_MARGIN_TICKS; d <= RECEIPT_QUIET_MARGIN_TICKS && !nearReceipt; d++) {
        if (receiptTicks.has(samples[i].tick + d)) nearReceipt = true;
      }
      if (nearReceipt) continue;
      quietResiduals.push(samples[i].contactDV);
      quietRotResiduals.push(Math.abs(samples[i].rotResidual));
      if (i > 0) quietRotSteps.push(Math.abs(wrapAngle(samples[i].rotAbs - samples[i - 1].rotAbs)));
    }
    quietResiduals.sort((a, b) => a - b);
    quietRotResiduals.sort((a, b) => a - b);
    quietRotSteps.sort((a, b) => a - b);
    const residualFloor = percentile(quietResiduals, 0.995);
    const residualMax = quietResiduals.length ? quietResiduals[quietResiduals.length - 1] : 0;
    const rotResidualFloor = percentile(quietRotResiduals, 0.995);
    // THE HEADING CLAUSE IS MEASURED ON THE HULL'S ACTUAL ROTATION, NOT ON A RESIDUAL.
    // The first version of this clause summed `rot - (rotBefore + (angVelBefore + commandedTorque/
    // inertia * dt) * dt)` across an event and reported 1.6 degrees of "heading change" — while the
    // hull's measured angular velocity through and after the same contact was 6.8e-6 deg/s, i.e.
    // the hull did not turn at all. The residual was the COMMANDED-TORQUE reconstruction being
    // imperfect (flight commands a torque the solver does not need to apply once the hull is
    // already on heading), not the game turning the player. Reporting that as a B13 failure would
    // have manufactured a defect out of this instrument's own arithmetic. The pilot's `turnIntent`
    // is 0 for the whole run, so any real rotation is contact-sourced and shows up directly in
    // `rot` and in `angVel`.
    const quietRotStepMax = quietRotSteps.length ? quietRotSteps[quietRotSteps.length - 1] : 0;

    // ---- per-event player-unit measures --------------------------------------------------------
    let maxKnockDeltaV = 0;
    let maxMeasuredDeltaV = 0;
    let maxReceiptVsMeasuredGap = 0;
    let maxReceiptVsImpactTickGap = 0;
    let knockDvSum = 0;
    let headingChangeEvents = 0;
    let maxHeadingChangeDeg = 0;
    let velocityHeadingChangeMaxDeg = 0;
    let jitterMaxSignFlips = 0;
    let jitterEvents = 0;
    let maxEventTicks = 0;
    let knockCount = 0;
    let maxDp = 0;
    let headOnEvents = 0;
    let headOnMaxDeltaV = 0;
    let maxAngVelAfterKnock = 0;
    let ramKnockEvents = 0;
    let ramMaxDeltaV = 0;
    let ramLegibleEvents = 0;
    let maxCommandedRotResidualDeg = 0;
    const knockFractions = [];
    // Where each COUNTED knock event started, so the jitter windows below open on the same events
    // the bar counts and not on sub-floor settle receipts.
    const countedKnockStartIdx = [];

    for (const ev of events) {
      const startIdx = indexByTick.get(ev.firstTick);
      const endIdx = indexByTick.get(ev.lastTick);
      if (startIdx == null || endIdx == null) continue;
      const { measuredDeltaV, impactTickDeltaV, rotDrift } =
        measureContactWindow(samples, startIdx, endIdx, receiptTicks);

      // Classify deliberate head-on/ram events from RAW delta-V before the governed applied-dV
      // noise floor. Ordinary B13 frequency/magnitude uses applied; raw impact is the legible event.
      let isHeadOn = false;
      for (const id of ev.others) if (headOnIds.has(id)) isHeadOn = true;
      const rawDeltaV = ev.rawDeltaV != null ? ev.rawDeltaV : ev.receiptDeltaV;
      if (isHeadOn) {
        if (!(rawDeltaV >= knockFloor)) continue;
        headOnEvents += 1;
        if (rawDeltaV > headOnMaxDeltaV) headOnMaxDeltaV = rawDeltaV;
        eventTrace.push({
          tick: samples[startIdx].tick,
          type: 'collision:playerHeadOn',
          data: {
            deltaV: rawDeltaV,
            deltaVFractionOfCruise: rawDeltaV / cruiseSpeed,
            eventTicks: endIdx - startIdx + 1,
          },
        });
        continue;
      }

      // Taste ruling: a hostile-initiated ram is a fight, not an ordinary bump. It is reported
      // beside the bar with its legibility, never counted against the ordinary-bump budget.
      if (ev.kind === 'ram') {
        if (!(rawDeltaV >= knockFloor)) continue;
        ramKnockEvents += 1;
        if (rawDeltaV > ramMaxDeltaV) ramMaxDeltaV = rawDeltaV;
        // "Legible" in the contract's sense: at or above the deliberate-big-event threshold, so the
        // player can tell something happened TO them rather than feeling a mystery nudge.
        if (rawDeltaV >= LEGIBLE_EVENT_DELTA_V) ramLegibleEvents += 1;
        eventTrace.push({
          tick: samples[startIdx].tick,
          type: 'collision:playerRammed',
          data: {
            deltaV: rawDeltaV,
            deltaVFractionOfCruise: rawDeltaV / cruiseSpeed,
            legible: rawDeltaV >= LEGIBLE_EVENT_DELTA_V,
            eventTicks: endIdx - startIdx + 1,
          },
        });
        continue;
      }

      if (!(ev.receiptDeltaV >= knockFloor)) continue;

      knockCount += 1;
      countedKnockStartIdx.push(startIdx);
      const evTicks = endIdx - startIdx + 1;
      if (evTicks > maxEventTicks) maxEventTicks = evTicks;
      if (ev.dp > maxDp) maxDp = ev.dp;
      knockDvSum += ev.receiptDeltaV;
      if (ev.receiptDeltaV > maxKnockDeltaV) maxKnockDeltaV = ev.receiptDeltaV;
      if (measuredDeltaV > maxMeasuredDeltaV) maxMeasuredDeltaV = measuredDeltaV;
      const gap = Math.abs(ev.receiptDeltaV - measuredDeltaV);
      if (gap > maxReceiptVsMeasuredGap) maxReceiptVsMeasuredGap = gap;
      maxReceiptVsImpactTickGap = Math.max(maxReceiptVsImpactTickGap, Math.abs(ev.receiptDeltaV - impactTickDeltaV));

      // What the hull's facing actually did across the contact, pilot input held at zero turn.
      const evTicks2 = endIdx - startIdx + 1;
      const rotBeforeEvent = (startIdx > 0 ? samples[startIdx - 1] : samples[startIdx]).rotAbs;
      const rotAfterEvent = samples[Math.min(ticks - 1, endIdx + JITTER_WINDOW_TICKS)].rotAbs;
      const rotChange = Math.abs(wrapAngle(rotAfterEvent - rotBeforeEvent));
      const headingThreshold = Math.max(quietRotStepMax * (evTicks2 + JITTER_WINDOW_TICKS) * 4, 1e-4);
      const headingDeg = rotChange * (180 / Math.PI);
      if (rotChange > headingThreshold) headingChangeEvents += 1;
      if (headingDeg > maxHeadingChangeDeg) maxHeadingChangeDeg = headingDeg;
      if (Math.abs(rotDrift) * (180 / Math.PI) > maxCommandedRotResidualDeg) {
        maxCommandedRotResidualDeg = Math.abs(rotDrift) * (180 / Math.PI);
      }
      // The hull's own spin through and just after the contact. A rot residual could in principle
      // be an artefact of reconstructing commanded rotation; a non-zero angular velocity on a hull
      // whose pilot is not turning cannot be. Both are reported.
      const spinEnd = Math.min(ticks, endIdx + 1 + JITTER_WINDOW_TICKS);
      for (let j = startIdx; j < spinEnd; j++) {
        const w = Math.abs(samples[j].angVel);
        if (w > maxAngVelAfterKnock) maxAngVelAfterKnock = w;
      }

      const pre = startIdx > 0 ? samples[startIdx - 1] : samples[startIdx];
      const post = samples[endIdx];
      const velDeg = Math.abs(wrapAngle(
        Math.atan2(post.velX, post.velZ) - Math.atan2(pre.velX, pre.velZ),
      )) * (180 / Math.PI);
      if (velDeg > velocityHeadingChangeMaxDeg) velocityHeadingChangeMaxDeg = velDeg;
      // Jitter: does the hull wobble after the bump? Lateral velocity in the pre-contact hull
      // frame, sign flips inside 0.25 s.
      const laterals = [];
      const jitterEnd = Math.min(ticks, endIdx + 1 + JITTER_WINDOW_TICKS);
      for (let j = endIdx + 1; j < jitterEnd; j++) {
        laterals.push(samples[j].velX * Math.cos(pre.rot) - samples[j].velZ * Math.sin(pre.rot));
      }
      knockFractions.push(Number((ev.receiptDeltaV / cruiseSpeed).toFixed(6)));
      const flips = signFlips(laterals);
      if (flips > jitterMaxSignFlips) jitterMaxSignFlips = flips;
      if (flips >= 2) jitterEvents += 1;

      eventTrace.push({
        tick: samples[startIdx].tick,
        type: 'collision:playerKnock',
        data: {
          deltaV: ev.receiptDeltaV,
          rawDeltaV: ev.rawDeltaV,
          appliedDeltaV: ev.receiptDeltaV,
          deltaVFractionOfCruise: ev.receiptDeltaV / cruiseSpeed,
          measuredDeltaV,
          impactTickDeltaV,
          headingChangeDeg: headingDeg,
          eventTicks: evTicks,
          receiptCount: ev.receiptCount,
          dp: ev.dp,
          preSolveClosingSpeed: ev.maxPreSolveClosingSpeed,
          preSolveClosingFraction: ev.maxPreSolveClosingSpeed / Math.max(1e-6, Math.hypot(pre.velX, pre.velZ)),
          contactSources: [...ev.others].map((id) => {
            const rock = rockPlans.find((row) => row.id === id);
            const entry = traffic.find((row) => row.ship?.id === id);
            const entity = host.state.entities && typeof host.state.entities.get === 'function'
              ? host.state.entities.get(id) : null;
            return {
              id,
              type: entity?.type || null,
              radius: Number.isFinite(entity?.radius) ? entity.radius : null,
              alive: entity?.alive !== false,
              plan: rock ? { kind: 'rock', graze: rock.graze, offsetFactor: rock.offsetFactor,
                overlapFraction: rock.overlapFraction, radius: rock.radius,
                playerSupport: rock.physicalRadius }
                : entry ? { kind: 'traffic', route: entry.strafe ? 'merge' : 'straight', offsetFactor: entry.offsetFactor,
                  overlapFraction: entry.overlapFraction, playerSupport: entry.playerSupport,
                  otherSupport: entry.shipSupport } : null,
            };
          }),
        },
      });
    }

    // ---- the jitter clause, in the strip's own words, read off the sim -------------------------
    // B13's last clause is "never produces visible jitter". The pictures witness for it is the
    // Crucible strip (Crucible first: the strip harness only drives Crucible scenarios, and this
    // corridor has no browser route). What this computes is the STRIP'S EXACT DEFINITIONS —
    // a heading reversal and a motion reversal inside half a second after a contact — evaluated on
    // the sim's own samples, at the strip's frame cadence and again at the full 60 Hz. It is not a
    // picture and never claims to be one; feelBars accepts it for this bench only alongside a
    // normal-speed Crucible strip that measured the same thing from frames.
    const jitterSimSampled = measureSimSampledJitter(samples, countedKnockStartIdx, ticks);

    const minutes = simSeconds / 60;
    const knockEventsPerMinute = minutes > 0 ? knockCount / minutes : 0;
    const maxKnockDeltaVFractionOfCruise = maxKnockDeltaV / cruiseSpeed;
    const maxContactDeltaVFractionOfCruise = events.reduce((max, ev) =>
      Math.max(max, ev.receiptDeltaV / cruiseSpeed), 0);
    // The ceiling is compared with the same stated float tolerance feelBars uses: the live rule
    // caps a contact event's cumulative applied delta-V at exactly 0.10 x cruise, and this bench
    // sums the per-tick values in a different order, so a run that spends the whole budget can land
    // one ulp above it. 1e-6 of cruise is 0.0002 WU/s at Kestrel — float slack, never headroom.
    const barMet = knockEventsPerMinute <= 2
      && maxKnockDeltaVFractionOfCruise <= B13_MAX_KNOCK_FRACTION + B13_FRACTION_TOLERANCE
      && headingChangeEvents === 0;

    eventTrace.push({
      tick: host.state.tick | 0,
      type: 'scenario:end',
      data: { knockCount, contactEvents: events.length },
    });

    return {
      eventTrace,
      metrics: {
        // --- the bar ---------------------------------------------------------------------------
        knockEventsPerMinute,
        maxKnockDeltaVFractionOfCruise,
        headingChangeEvents,
        barMet,
        // --- what the bar is measured against ---------------------------------------------------
        cruiseSpeed,
        cruiseSpeedSource: 'resolveGovernedCombatSpeed(player, null, fallback) — the contact rule\'s own cruise',
        // The hull's own derived number, so the two can be compared rather than assumed equal.
        derivedCombatSpeed: Number.isFinite(derivedCombatSpeed) ? derivedCombatSpeed : null,
        meanSpeed,
        playerMass: finite(player.mass, 0),
        simSeconds,
        ticks,
        knockSource: 'physics:impact(playerInvolved).appliedPlayerDeltaV',
        // The bar's three numbers above are AMBIENT ONLY, per the taste ruling. These are the
        // hostile-initiated rams that were excluded, with their legibility, so excluding them can
        // never hide a problem.
        knockScope: 'ambient (rock, traffic, scrapes); hostile-initiated rams reported separately',
        ramKnockEvents,
        maxRamKnockDeltaVFractionOfCruise: ramMaxDeltaV / cruiseSpeed,
        ramLegibleEvents,
        ramLegibleFraction: ramKnockEvents > 0 ? ramLegibleEvents / ramKnockEvents : 0,
        legibleEventDeltaV: LEGIBLE_EVENT_DELTA_V,
        knockFloorFractionOfCruise: KNOCK_FLOOR_FRACTION,
        // --- the events ------------------------------------------------------------------------
        contactEvents: events.length,
        maxContactDeltaVFractionOfCruise,
        // Kept under its historical name because `test/fun-bench.test.mjs` (the master's file)
        // asserts every scenario publishes it. Under the stand-in it counted invented encounters;
        // here it is the number of REAL contact events the physics authority reported on the player
        // hull in the counted window, knocks and sub-floor settles alike.
        contactEncounters: events.length,
        knockEvents: knockCount,
        receiptCount: windowReceipts.length,
        maxEventTicks,
        maxKnockDeltaV,
        meanKnockDeltaV: knockCount > 0 ? knockDvSum / knockCount : 0,
        maxDp,
        maxHeadingChangeDeg,
        maxAngVelAfterKnockDegPerS: maxAngVelAfterKnock * (180 / Math.PI),
        velocityHeadingChangeMaxDeg,
        knockFractionsOfCruise: knockFractions,
        // The earlier lateral-velocity sign-flip proxy. Reported BESIDE the clause, never folded
        // into it (the handoff's ruling stands): it is a different question from "does a viewer see
        // the hull wobble".
        jitterMaxSignFlips,
        jitterEvents,
        // The clause's own instrument on this bench.
        jitterSimSampled,
        // --- cross-check: does the receipt agree with what the hull actually did? ---------------
        measuredMaxKnockDeltaVFractionOfCruise: maxMeasuredDeltaV / cruiseSpeed,
        receiptVsMeasuredMaxGapFractionOfCruise: maxReceiptVsMeasuredGap / cruiseSpeed,
        receiptVsImpactTicksMaxGapFractionOfCruise: maxReceiptVsImpactTickGap / cruiseSpeed,
        // --- this instrument's own resolution ----------------------------------------------------
        residualFloorP995: residualFloor,
        residualMax,
        residualFloorFractionOfCruise: residualFloor / cruiseSpeed,
        rotResidualFloorP995: rotResidualFloor,
        quietRotStepMaxRad: quietRotStepMax,
        // Kept only so the discarded reconstruction can be seen next to the real number.
        maxCommandedRotResidualDeg,
        // --- the arena, so the RATE is auditable against the geometry that produced it ----------
        // The arena WROTE THESE DOWN before the solver ran. `plannedGrazes` is how many contacts the
        // corridor laid on the hull's line; `knockEvents` is how many the physics authority actually
        // reported. The RATE clause of B13 is a property of this density and of a pilot who never
        // steers, so it is reported with its arena, never on its own.
        rockCount: rockPlans.length,
        trafficCount: traffic.length,
        yieldingTrafficCount: traffic.filter(entry => entry.yielded).length,
        playerProxySupportWu,
        rockSpacingWU: ROCK_SPACING_WU,
        grazePeriodS: GRAZE_PERIOD_S,
        trafficPeriodS: TRAFFIC_PERIOD_S,
        plannedGrazes,
        plannedHeadOns,
        headOnEvents,
        headOnMaxDeltaVFractionOfCruise: headOnMaxDeltaV / cruiseSpeed,
        knocksPerPlannedGraze: plannedGrazes > 0 ? knockCount / plannedGrazes : 0,
        minBodiesDuringWindow: Number.isFinite(minBodiesDuringWindow) ? minBodiesDuringWindow : 0,
        assertedTrafficBodies: assertedBodies,
        routeEndX: endX,
        realPath: proof,
      },
    };
  } finally {
    host.dispose();
  }
}

export const scenario = {
  id: 'feel.knock_budget',
  label: 'B13 Player Knock Budget — contact-sourced velocity changes on the player hull (REAL PATH)',
  async run(seed) {
    return runKnockBudget(seed, { simSeconds: 120 });
  },
};
