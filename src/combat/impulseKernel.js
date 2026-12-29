// PQ-009 / SF-09: pure weapon-impulse and collision-consequence contracts.
//
// This module computes identity and receipts only. It never mutates entity motion, health, combat
// state, or presentation. Runtime consumers must route its outputs through the physics/combat
// owners. Recent impulse attribution is held in WeakMaps so save/replay entity graphs stay clean.
import { finite, positive, clampNumber } from '../core/math.js';
import { isTumbling } from './tumbleStatus.js';

const RECENT_IMPULSES = new WeakMap();
const RECENT_IMPULSE_HISTORY = new WeakMap();
const ASSIST_CHAINS = new WeakMap();
const EMPTY_IMPULSE_HISTORY = Object.freeze([]);
const EMPTY_OPTS = Object.freeze({});
const OBSERVE_ONLY_OPTS = Object.freeze({ observeOnly: true });
const IMPULSE_PROVENANCE_HISTORY_LIMIT = 16;
/** Bumped on every recordImpulseProvenance so quiet consumers can wake without WeakMap.size. */
let IMPULSE_PROVENANCE_GENERATION = 0;

export const IMPULSE_PROVENANCE_MAX_AGE_TICKS = 180;

// SWARM-TRUTH-1: one assist-chain credit law. Deliberate player verbs stamp
// { rootActorId, rootVerb, startedAt, hops: 0 }; caused collisions, energise-by-contact,
// thrown rocks, and cook-offs propagate hops + 1 while hops <= 3 and age <= 4 s (+2 s tumbling).
export const ASSIST_CHAIN_MAX_HOPS = 3;
export const ASSIST_CHAIN_WINDOW_S = 4;
export const ASSIST_CHAIN_TUMBLE_BONUS_S = 2;

const PASSIVE_PROVENANCE_TAGS = Object.freeze(new Set([
  'direct_contact',
  'environment',
  'light_cookoff',
  'sympathetic',
  'detonator_dart',
  'material_impact',
  'npc_body_launch',
  'chain_impact',
]));

const TETHER_VERB_RE = /^(line_throw|tether_release|massline|rope_throw|thrown|plow_launch|sling|whip|bridle|twin_bridle|monofilament|snarl)/;
const FIELD_VERB_RE = /^(field_|well_grind|kinetic_catalyst)/;
const BOOST_RAM_VERB_RE = /^(boost_ram|ram_plate|tow_flail|pilot_kick)/;
const CHARGE_VERB_RE = /^(impulse_charge|bomb_|hull_burst|player_charge|player_mine|dead_weight)/;

export function classifyDeliberateVerb(tag, _weaponId = null) {
  const clean = stableTag(tag);
  if (!clean || PASSIVE_PROVENANCE_TAGS.has(clean)) return null;
  if (TETHER_VERB_RE.test(clean)) return 'tether_throw';
  if (FIELD_VERB_RE.test(clean)) return 'power_field';
  if (BOOST_RAM_VERB_RE.test(clean)) return 'boost_ram';
  if (CHARGE_VERB_RE.test(clean)) return 'player_charge';
  return 'weapon_hit';
}

export function stampAssistChain(entity, input = {}) {
  if (!entity || typeof entity !== 'object') return null;
  const rootActorId = input.rootActorId;
  const rootVerb = stableTag(input.rootVerb);
  if (rootActorId == null || !rootVerb) return null;
  const hops = nonNegativeInteger(input.hops);
  if (hops > ASSIST_CHAIN_MAX_HOPS) return null;
  const startedAt = Number.isFinite(input.startedAt) ? input.startedAt : null;
  const startedTick = Number.isFinite(input.startedTick) ? nonNegativeInteger(input.startedTick) : null;
  if (startedAt == null && startedTick == null) return null;

  const existing = ASSIST_CHAINS.get(entity) || null;
  if (existing && existing.rootActorId === rootActorId && hops > 0 && existing.hops <= hops) {
    // Keep a fresher or lower-hop chain from the same root instead of degrading hop 0 to hop 2.
    const existingFresh = (startedAt != null && existing.startedAt != null
      && startedAt - existing.startedAt <= ASSIST_CHAIN_WINDOW_S)
      || (startedTick != null && existing.startedTick != null
        && (startedTick - existing.startedTick) / 60 <= ASSIST_CHAIN_WINDOW_S);
    if (existingFresh && existing.hops < hops) return existing;
  }

  const record = Object.freeze({
    rootActorId,
    rootVerb,
    startedAt: startedAt != null ? startedAt : (startedTick / 60),
    startedTick: startedTick != null ? startedTick : Math.round(startedAt * 60),
    hasSimTime: startedAt != null,
    hops,
    ...(Number.isFinite(input.transferUntilTick) ? {
      transferUntilTick: input.transferUntilTick,
      transferEnergy: nonNegative(input.transferEnergy),
    } : {}),
  });
  ASSIST_CHAINS.set(entity, record);
  return record;
}

export function propagateAssistChain(sourceChain, target, transfer = sourceChain) {
  if (!sourceChain || !target || typeof target !== 'object') return null;
  const nextHops = nonNegativeInteger(sourceChain.hops) + 1;
  if (nextHops > ASSIST_CHAIN_MAX_HOPS) return null;
  return stampAssistChain(target, {
    rootActorId: sourceChain.rootActorId,
    rootVerb: sourceChain.rootVerb,
    startedAt: sourceChain.hasSimTime === false ? null : sourceChain.startedAt,
    startedTick: sourceChain.startedTick,
    hops: nextHops,
    transferUntilTick: transfer.transferUntilTick,
    transferEnergy: transfer.transferEnergy,
  });
}

export function readAssistChain(entity, state, opts = EMPTY_OPTS) {
  if (!entity || typeof entity !== 'object') return null;
  const rec = ASSIST_CHAINS.get(entity) || null;
  if (!rec) return null;
  if (rec.hops > ASSIST_CHAIN_MAX_HOPS || (rec.transferUntilTick != null && state?.tick > rec.transferUntilTick)) {
    if (!opts.observeOnly) ASSIST_CHAINS.delete(entity);
    return null;
  }
  let ageS = 0;
  if (rec.hasSimTime && Number.isFinite(state && state.simTime)) {
    ageS = state.simTime - rec.startedAt;
  } else if (Number.isFinite(state && state.tick)) {
    ageS = ((state.tick | 0) - rec.startedTick) / 60;
  } else if (Number.isFinite(state && state.simTime)) {
    ageS = state.simTime - rec.startedAt;
  }
  let maxAgeS = ASSIST_CHAIN_WINDOW_S;
  if (rec.transferUntilTick != null) maxAgeS = (rec.transferUntilTick - rec.startedTick) / 60;
  // Only a chain past the base window asks whether its body is still tumbling: every body the pilot
  // ever touched is asked here each step, and the status lookup was most of the price.
  else if (ageS > ASSIST_CHAIN_WINDOW_S + 1e-6
      && (opts.tumbling === true || (state ? isTumbling(state, entity) : false))) {
    maxAgeS += ASSIST_CHAIN_TUMBLE_BONUS_S;
  }
  if (!(ageS >= -1e-6 && ageS <= maxAgeS + 1e-6)) {
    if (!opts.observeOnly) ASSIST_CHAINS.delete(entity);
    return null;
  }
  return rec;
}

export function isPlayerOwnedActor(state, actorId) {
  if (!state || actorId == null || state.playerId == null) return false;
  if (actorId === state.playerId) return true;
  if (state.entities && typeof state.entities.get === 'function') {
    const actor = state.entities.get(actorId);
    if (actor && (actor.ownerId === state.playerId || actor.data?.ownerId === state.playerId
      || actor.data?.playerOwned === true || actor.data?.swarmDropTurret === true
      || actor.data?.swarmFortify != null || actor.data?.looseCannon === true)) return true;
  }
  return false;
}

export function readPlayerAssistChain(entity, state, opts = EMPTY_OPTS) {
  if (!entity || !state || state.playerId == null) return null;
  const playerId = state.playerId;
  const live = readAssistChain(entity, state, opts);
  if (live && isPlayerOwnedActor(state, live.rootActorId)) return live;
  // Only physical custody can renew the root. The sling observer can track a
  // release longer than its actual throw credit lasts.
  const tether = state.player && state.player.tether;
  const impacts = state.player && state.player.masslineImpacts;
  if ((tether && tether.active && tether.targetId === entity.id)
    || (impacts && impacts.tracking && !impacts.slung && impacts.massId === entity.id)) {
    return tetherAssistChainFor(state, playerId);
  }
  return null;
}

// The roped / slung body's hop-0 record is the same value for every reader in a tick, and the
// contact, mine and blast loops ask for it many times a tick: build it once per state per tick.
const TETHER_CHAIN_BY_STATE = new WeakMap();
function tetherAssistChainFor(state, playerId) {
  const tick = state.tick | 0;
  const hasSimTime = Number.isFinite(state.simTime);
  const now = hasSimTime ? state.simTime : (tick / 60);
  let slot = TETHER_CHAIN_BY_STATE.get(state);
  if (slot && slot.tick === tick && slot.now === now && slot.playerId === playerId) return slot.record;
  const record = Object.freeze({
    rootActorId: playerId,
    rootVerb: 'tether_throw',
    startedAt: now,
    startedTick: tick,
    hasSimTime,
    hops: 0,
  });
  if (!slot) {
    slot = { tick, now, playerId, record };
    TETHER_CHAIN_BY_STATE.set(state, slot);
  } else {
    slot.tick = tick; slot.now = now; slot.playerId = playerId; slot.record = record;
  }
  return record;
}

/**
 * Keep a body's hop-0 root fresh while a continuous player verb (a field) holds it, without
 * minting a new record every tick: an existing same-root, same-verb hop-0 stamp younger than
 * ASSIST_CHAIN_REFRESH_TICKS is kept. The window still runs from the last refresh, so a body
 * leaving the field carries its chain at most a quarter second less than a per-tick stamp.
 */
const ASSIST_CHAIN_REFRESH_TICKS = 15;
export function refreshAssistChainRoot(entity, rootActorId, rootVerb, startedAt, startedTick) {
  if (!entity || typeof entity !== 'object') return null;
  const existing = ASSIST_CHAINS.get(entity);
  if (existing && existing.hops === 0 && existing.rootActorId === rootActorId
      && existing.rootVerb === rootVerb && Number.isFinite(startedTick)) {
    const age = startedTick - existing.startedTick;
    if (age >= 0 && age < ASSIST_CHAIN_REFRESH_TICKS) return existing;
  }
  return stampAssistChain(entity, { rootActorId, rootVerb, startedAt, startedTick, hops: 0 });
}

/**
 * Single Swarm/credit verdict: did a deliberate player verb (or a player-rooted chain within
 * hops <= 3 and age <= 4 s, +2 s while tumbling) cause this kill?
 */
export function isPlayerCreditedKill(state, payload, victim) {
  const playerId = state && state.playerId;
  if (playerId == null) return false;
  if (victim && readPlayerAssistChain(victim, state, OBSERVE_ONLY_OPTS)) return true;
  const payloadChain = payload && payload.assistChain;
  if (payloadChain && isPlayerOwnedActor(state, payloadChain.rootActorId)
    && (payloadChain.transferUntilTick == null || state.tick <= payloadChain.transferUntilTick)
    && nonNegativeInteger(payloadChain.hops) <= ASSIST_CHAIN_MAX_HOPS) {
    return true;
  }
  const killerId = payload && (payload.killerId ?? payload.provenance?.actorId);
  if (!isPlayerOwnedActor(state, killerId)) return false;
  const tag = (payload && (payload.provenance?.tag || payload.tag || payload.cause)) || '';
  if (tag === 'direct_contact' && state.run && state.run.kind === 'survival' && state.run.ruleset === 'swarm') {
    const player = state.entities && typeof state.entities.get === 'function' ? state.entities.get(playerId) : null;
    const derived = player && player.data && player.data.derived;
    const deliberateRam = !!(player && (
      (player.flags && player.flags.boosting)
      || (derived && (derived.towFlail || (Number(derived.ramDamageDealtMult) || 0) > 0))
    ));
    if (!deliberateRam) return false;
  }
  return true;
}

/** Monotonic generation for quiet-latch wake (tumbleStates RCS discovery). */
export function impulseProvenanceGeneration() {
  return IMPULSE_PROVENANCE_GENERATION;
}

// Ordinary flight bumps (player/NPC vs rock, two ships clipping) must not steal the helm.
// Craft contact takes the helm only with a fresh combat-attributed impulse record on the victim;
// the tags below are the ordinary-flight provenances that never count. Terrain and structure are
// provenance-blind in BOTH directions: a hard slam (deltaV at or above tumbleDeltaV) tumbles the
// ship no matter who or what caused it — the rock does the work (design/VISION.md: "slam them into
// asteroids", "discover an asteroid at several hundred meters per second") — and a scrape below
// that threshold stays helm-neutral even when the victim carries a fresh weapon tag, so a post-shot
// graze never reads as a concussion. Debris contact never takes the helm.
const HELM_NEUTRAL_COLLISION_TAGS = Object.freeze(new Set(['environment', 'direct_contact']));

export const HITSTUN_IMPULSE_EVENT = 'combat:hitstunImpulse';

// PQ-137.04 — one helm-loss duration and entry-spin law for every delivered impulse.
// u = (ΔV / cruise) * clamp(sqrt(attacker/victim), 0.5, 2.2). T is tick-quantized so a light
// hull at k = 0.30 (u = 0.30 when massFactor is 1) is exactly 1.00 s. The heavy gun-scale case
// (k=0.06, mF=2.2, u=0.132) stays exactly 0.
export const HITSTUN_LAW = Object.freeze({
  uFloor: 0.14,
  // T(u=0.30)=1.00 s so a light hull at k>=0.30 loses the helm for a full second even when
  // massFactor is 1 (world-body collision). The Kestrel/Wasp gun reference u~=0.3182 is slightly longer.
  slope: 6.25,
  durationMaxS: 3.5,
  massFactorMin: 0.5,
  massFactorMax: 2.2,
  spinPerExcessU: 12,
  spinMin: 0.4,
  spinMax: 6,
  // Static terrain/structure is not a combatant. Mapping the rock's collider mass (often huge
  // or infinite) into attackerMass clamps every hull to mF=2.2 and stuns an Atlas that B6
  // requires keep its helm at the same speed a Wasp loses it. The world strikes as a light
  // combatant; heavies shrug through an unclamped mass factor.
  worldRefMass: 16,
});

// The shove beat (owner direction 2026-09-21). A concussion-class hit already bleeds a light
// hull's speed, but two seconds later it is back on its line and back on the trigger. A
// shove-class hit must knock the victim about one visible screen — 126 WU, FEEL_CONTRACT B3,
// the same frame the inertial shunt tunes in — off the line it was flying, and the helm stays
// lost for the coast that does it: beat = screenWu / deltaV. A harder shove finishes the same
// displacement sooner, so the beat narrows as the shove grows and the base law's own duration
// (capped at durationMaxS) overtakes it in the upper band. The beat only ever EXTENDS a stun
// the base law already delivered — minU keeps it off hulls whose mass-weighted shove is not
// shove-class, so heavies keep the helm exactly where the base law gives it — and it never
// touches damage, spin, or the player.
export const SHOVE_BEAT_LAW = Object.freeze({
  minU: 0.3,
  screenWu: 126,
  maxS: 4.5,
});

// The delivered-impulse weapon family: hits whose payload is momentum (concussion slugs, vector
// mines, bomb blasts, impulse charges). Rope throws, well flings, terrain collisions and tether
// shares have their own tuned helm economies and keep the base law alone.
// A hull with a stability rating (src/data/hullStability.js) has a cliff, not a slope. The base law
// starts near zero past its floor, so a middling ship knocked just over it twitched a few degrees and
// flew on. Past the rating the jets are out for a real spell and the hull goes right over at least
// once. The rating reads the jolt actually delivered: mass already decided how big that was.
export const STABILITY_LAW = Object.freeze({
  durationMinS: 1.2,
  durationPerRatio: 0.9,
  durationMaxS: 3,
  uAtRating: 0.3,
  uPerRatio: 0.2,
  minTurns: 1.4,
});

const SHOVE_CLASS_HITSTUN_SOURCES = Object.freeze(new Set(['gun', 'weapon', 'bomb', 'impulse_charge', 'hull_burst']));

// SFQ-B036 — bound control denial without removing power. Repeated concussions/stuns in
// a row have diminishing returns (each chained hit keeps 0.65 of the duration it would
// otherwise add) and hit a 5.0 s continuous helm-loss ceiling; once a ship enters its
// post-tumble stabilization window, sub-shove grazes (u < 0.30) cannot re-tumble it.
export const HITSTUN_CHAIN_LAW = Object.freeze({
  decayPerChain: 0.65,
  maxChainDurationS: 5.0,
  recoveryReentryMinU: 0.30,
});

export function isShoveClassHitstunSource(source) {
  return SHOVE_CLASS_HITSTUN_SOURCES.has(source);
}

export function hitstunMassFactor(attackerMass, victimMass, opts = EMPTY_OPTS) {
  const min = Number.isFinite(opts.min) ? opts.min : HITSTUN_LAW.massFactorMin;
  const max = Number.isFinite(opts.max) ? opts.max : HITSTUN_LAW.massFactorMax;
  const ratio = Math.max(0.1, positive(attackerMass, 1)) / Math.max(0.1, positive(victimMass, 1));
  return clampNumber(Math.sqrt(ratio), min, max);
}

export function isWorldHitstunBody(entity) {
  const surface = collisionSurface(entity);
  return surface === 'terrain' || surface === 'structure';
}

export function hitstunAttackerMassForCollision(other) {
  if (isWorldHitstunBody(other)) return HITSTUN_LAW.worldRefMass;
  return positive(other && (other.physicsBody && other.physicsBody.mass || other.mass), 1);
}

export function resolveHitstunLaw(input = {}) {
  const deltaV = nonNegative(input.deltaV);
  const cruise = positive(input.victimCruise, 0);
  const k = cruise > 0 ? deltaV / cruise : 0;
  const worldBody = input.worldBody === true;
  const attackerMass = worldBody ? HITSTUN_LAW.worldRefMass : input.attackerMass;
  const mF = hitstunMassFactor(attackerMass, input.victimMass, worldBody ? { min: 0 } : {});
  const impactU = k * mF;
  let u = impactU;
  // A source may state its own stun length (the Filament wire). Speed then does not set it; a
  // heavier hull still shakes it off sooner, and the chain, recovery and continuous limits apply.
  const statedS = nonNegative(input.stunS);
  const rawDuration = statedS > 0
    ? statedS * Math.min(1, mF)
    : (u <= HITSTUN_LAW.uFloor ? 0 : HITSTUN_LAW.slope * (u - HITSTUN_LAW.uFloor));
  let baseDurationS = rawDuration <= 0
    ? 0
    : Math.min(HITSTUN_LAW.durationMaxS, Math.ceil(rawDuration * 60 - 1e-12) / 60);
  const over = statedS > 0 ? 0 : deltaV / positive(input.stabilityDv, Infinity) - 1;
  const toppled = over > 0;
  const earnsBeat = u >= SHOVE_BEAT_LAW.minU;
  if (toppled) {
    u = Math.max(u, STABILITY_LAW.uAtRating + STABILITY_LAW.uPerRatio * over);
    baseDurationS = Math.max(baseDurationS, Math.ceil(Math.min(STABILITY_LAW.durationMaxS,
      STABILITY_LAW.durationMinS + STABILITY_LAW.durationPerRatio * over) * 60 - 1e-12) / 60);
  }
  // The shove beat: extend a delivered stun to the coast that carries the victim about one
  // screen off the line it was flying. It never starts a stun — no base stun, no beat — and
  // never shortens one (consumers take max(existing, now + durationS)). `shoveBeatS` reports
  // only a beat that actually set the duration; a base law already past the screen reads 0.
  // fh2-strike-drift: a rope LAUNCH earns the same ballistic interval. A moderate throw's
  // base duration ends after ~50 WU, handing the helm back (and the flight servo's brake
  // with it) before the hull has crossed the screen it was thrown across; the launch beat
  // keeps it uncontrolled through that coast. The beat only ever extends the disruption —
  // when it ends, recovery begins with the hull's velocity untouched, never cancelled.
  let durationS = baseDurationS;
  let shoveBeatS = 0;
  if ((input.shove === true || input.launch === true) && baseDurationS > 0 && earnsBeat && deltaV > 0) {
    const beatS = Math.min(
      SHOVE_BEAT_LAW.maxS,
      Math.ceil((SHOVE_BEAT_LAW.screenWu / deltaV) * 60 - 1e-12) / 60,
    );
    if (beatS > durationS) {
      durationS = beatS;
      shoveBeatS = beatS;
    }
  }
  const rawSpin = durationS > 0
    ? clampNumber(HITSTUN_LAW.spinPerExcessU * (u - HITSTUN_LAW.uFloor), HITSTUN_LAW.spinMin, HITSTUN_LAW.spinMax)
    : 0;
  // TUMBLE-ANIM-1: a real lever arm separates glancing hits (high torque about CoM -> brisk spin)
  // from centred hits (line of action through CoM -> straight shove with low yaw twist and a
  // slower, heavier end-over-end turnover). Unmeasured callers (leverArm null/undefined) keep
  // the raw spin unchanged.
  const hasLeverArm = Number.isFinite(input.leverArm);
  const leverArm = hasLeverArm ? clampNumber(input.leverArm, -1, 1) : null;
  const armAbs = hasLeverArm ? Math.abs(leverArm) : 0;
  const entrySpin = durationS > 0
    ? (hasLeverArm
      ? clampNumber(rawSpin * (0.15 + 0.95 * Math.pow(armAbs, 0.85)), 0, HITSTUN_LAW.spinMax)
      : rawSpin)
    : 0;
  let flipSpin = durationS > 0
    ? (hasLeverArm
      ? clampNumber(rawSpin * (0.58 + 0.62 * armAbs), HITSTUN_LAW.spinMin, HITSTUN_LAW.spinMax * 1.25)
      : rawSpin)
    : 0;
  if (toppled) flipSpin = Math.max(flipSpin, Math.PI * 2 * STABILITY_LAW.minTurns / durationS);
  // SFQ-B036 — test the delivered impulse. The spin boost for a fragile hull
  // raises u to at least 0.30 and must not turn a graze into a second shove.
  const chainCount = nonNegativeInteger(input.chainCount);
  const recovering = input.recovering === true;
  if (recovering && durationS > 0 && impactU < HITSTUN_CHAIN_LAW.recoveryReentryMinU) {
    return Object.freeze({
      k, mF, u: impactU, durationS: 0, entrySpin: 0, shoveBeatS: 0, worldBody,
      ...(hasLeverArm ? { flipSpin: 0, leverArm } : {}),
    });
  }
  // SFQ-B036 — chained hits keep 0.65^n of the duration. Tick-quantized like the base law
  // so stacked receipts land on the same clock. First hits are bit-identical to before
  // (entry spin reads the undayed stun; only the clock decays).
  if (chainCount > 0 && durationS > 0) {
    durationS = Math.ceil(durationS * Math.pow(HITSTUN_CHAIN_LAW.decayPerChain, chainCount) * 60 - 1e-12) / 60;
  }
  if (chainCount > 0 || recovering) {
    return Object.freeze({
      k, mF, u, durationS, entrySpin, shoveBeatS, worldBody, chainCount,
      ...(hasLeverArm ? { flipSpin, leverArm } : toppled ? { flipSpin } : {}),
    });
  }
  return Object.freeze({
    k, mF, u, durationS, entrySpin, shoveBeatS, worldBody,
    ...(hasLeverArm ? { flipSpin, leverArm } : toppled ? { flipSpin } : {}),
  });
}

/**
 * Signed dimensionless lever arm in [-1, 1] for an impulse delivered at `hit.pos` about
 * `target`'s centre of mass: `(r x J_hat)_y / R`.
 *
 * Returns `null` when no contact position is available so callers can distinguish an
 * explicitly centred hit (~0, shove) from an unmeasured impulse.
 */
export function measureHitLeverArm(target, impulse, hit) {
  const ix = finite(impulse && (impulse.x != null ? impulse.x : impulse.dirX));
  const iz = finite(impulse && (impulse.z != null ? impulse.z : impulse.dirZ));
  const mag = Math.hypot(ix, iz);
  if (!(mag > 1e-9) || !hit || !hit.pos || !target || !target.pos) return null;
  const hx = Number(hit.pos.x);
  const hz = Number(hit.pos.z);
  const tx = Number(target.pos.x);
  const tz = Number(target.pos.z);
  if (!Number.isFinite(hx) || !Number.isFinite(hz) || !Number.isFinite(tx) || !Number.isFinite(tz)) return null;
  const rx = hx - tx;
  const rz = hz - tz;
  const radius = Math.max(2, positive(target.radius, 12));
  return clampNumber((rz * (ix / mag) - rx * (iz / mag)) / radius, -1, 1);
}

// For a measured contact, angular impulse = signed perpendicular distance ×
// delivered linear momentum. The stun envelope limits the kick. A centre hit
// leaves existing yaw alone and opposing hits can arrest or reverse a spin.
export function tumbleYawKick(arm, radius, momentum, inertia, currentSpin, entrySpin) {
  // measureHitLeverArm returns physical +Y. Game yaw is minus Rapier Y.
  const delta = -arm * Math.max(2, positive(radius, 12)) * momentum / inertia;
  return boundedYawKick(clampNumber(delta, -entrySpin, entrySpin), currentSpin);
}

// Limit only the new contact. A hull already above the limit keeps its momentum.
export function boundedYawKick(kick, currentSpin) {
  if (kick > 0) return Math.min(kick, Math.max(0, HITSTUN_LAW.spinMax - currentSpin));
  return Math.max(kick, Math.min(0, -HITSTUN_LAW.spinMax - currentSpin));
}

export function signedHitSide(target, impulse, hit, fallbackId) {
  const ix = finite(impulse && (impulse.x != null ? impulse.x : impulse.dirX));
  const iz = finite(impulse && (impulse.z != null ? impulse.z : impulse.dirZ));
  const mag = Math.hypot(ix, iz);
  if (hit && hit.pos && target && target.pos && mag > 1e-9) {
    const rx = finite(hit.pos.x) - finite(target.pos && target.pos.x);
    const rz = finite(hit.pos.z) - finite(target.pos && target.pos.z);
    const cross = rz * ix - rx * iz;
    if (Math.abs(cross) > 1e-6) return Math.sign(cross);
  }
  if (target && mag > 1e-9) {
    const rot = finite(target.rot);
    const fx = Math.cos(rot);
    const fz = Math.sin(rot);
    const headingCross = fz * ix - fx * iz;
    if (Math.abs(headingCross) > 1e-6) return Math.sign(headingCross);
  }
  return numericParity(fallbackId) ? 1 : -1;
}

/**
 * Contact lever vector and hit side for one force application (P12): the torque
 * impulse and the hitstun side both read the centre->contact vector, so the
 * monofilament sweep derives it once here instead of re-reading it in
 * signedHitSide. Same parameter order and finite() reads as signedHitSide;
 * hitSide follows that reader's cross -> heading -> parity chain exactly.
 * Sole production caller: impartMonofilamentMomentum (tetherGameplay.js).
 */
export function hitContactGeometry(target, impulse, hit, fallbackId = null) {
  const ix = finite(impulse && (impulse.x != null ? impulse.x : impulse.dirX));
  const iz = finite(impulse && (impulse.z != null ? impulse.z : impulse.dirZ));
  const mag = Math.hypot(ix, iz);
  const hasContact = !!(hit && hit.pos && target && target.pos);
  const rx = hasContact ? finite(hit.pos.x) - finite(target.pos.x) : 0;
  const rz = hasContact ? finite(hit.pos.z) - finite(target.pos.z) : 0;
  const cross = rz * ix - rx * iz;
  let hitSide = null;
  if (hasContact && mag > 1e-9 && Math.abs(cross) > 1e-6) {
    hitSide = Math.sign(cross);
  } else if (target && mag > 1e-9) {
    const rot = finite(target.rot);
    const fx = Math.cos(rot);
    const fz = Math.sin(rot);
    const headingCross = fz * ix - fx * iz;
    if (Math.abs(headingCross) > 1e-6) hitSide = Math.sign(headingCross);
  }
  if (hitSide == null) hitSide = numericParity(fallbackId) ? 1 : -1;
  return Object.freeze({ rx, rz, hitSide });
}

export function publishHitstunImpulse(bus, payload = {}) {
  if (!bus || typeof bus.emit !== 'function') return false;
  if (payload.victimId == null) return false;
  const dirX = finite(payload.dirX);
  const dirZ = finite(payload.dirZ);
  const length = Math.hypot(dirX, dirZ);
  const leverArm = Number.isFinite(payload.leverArm) ? clampNumber(payload.leverArm, -1, 1) : null;
  bus.emit(HITSTUN_IMPULSE_EVENT, Object.freeze({
    schemaVersion: 1,
    source: stableTag(payload.source) || 'unknown',
    victimId: payload.victimId,
    attackerId: payload.attackerId == null ? null : payload.attackerId,
    attackerMass: positive(payload.attackerMass, 1),
    victimMass: positive(payload.victimMass, 1),
    deltaV: nonNegative(payload.deltaV),
    stunS: nonNegative(payload.stunS),
    dirX: length > 1e-9 ? dirX / length : 0,
    dirZ: length > 1e-9 ? dirZ / length : 0,
    hitSide: payload.hitSide === -1 ? -1 : 1,
    leverArm,
    worldBody: payload.worldBody === true,
    provenance: payload.provenance && typeof payload.provenance === 'object' ? payload.provenance : null,
    tick: nonNegativeInteger(payload.tick),
  }));
  return true;
}

// Hull-burst overhaul slice A, `combat.tumbleFling`: a hull that has lost its helm is a projectile.
// Craft-on-craft consequences used to read only the FIRST solver tick's momentum exchange (a flung
// Wasp meeting a second Wasp at 110 WU/s registered ~12 WU/s of knock and ~0.7 damage, so "flinging
// enemies into each other" did nothing). When the STRIKER is loose the struck hull's knock comes from
// the closing speed and both masses, as a bouncy (restitution) two-body collision:
//   deltaV = (1 + e) * closing * mStriker / (mStriker + mTarget)
// Placeholders; nothing has tuned them (design doc section 11.6).
export const PROJECTILE_HULL_LAW = Object.freeze({
  restitution: 0.6,
  // A hull thrown at another is ammunition, so it crumples what it hits harder than a ram does.
  craftDamage: 1.5,
  // Below this closing speed a loose hull only brushes its neighbour.
  minClosingSpeed: 20,
});

// A hand-off spends only the incoming normal energy. The equal-mass limit for
// restitution 0.6 is 64% per transfer; unlike a velocity multiplier, this also
// accounts for transferring between very different hulls. Cap by what the solver
// actually delivered. This controls credit only and never applies a second shove.
export function transferCollisionAssist(root, target, strikerMass, mass, closing, solvedDv, loose, tick) {
  if (!root || root.hops >= ASSIST_CHAIN_MAX_HOPS || !(closing >= PROJECTILE_HULL_LAW.minClosingSpeed)
    || !(solvedDv >= COLLISION_CONSEQUENCE_LIMITS.damageDeltaV)) return null;
  const transferUntilTick = root.transferUntilTick ?? root.startedTick
    + 60 * (ASSIST_CHAIN_WINDOW_S + (loose ? ASSIST_CHAIN_TUMBLE_BONUS_S : 0));
  if (tick > transferUntilTick) return null;
  const incoming = Math.min(root.transferEnergy ?? Infinity, 0.5 * strikerMass * closing * closing);
  const ratio = (1 + PROJECTILE_HULL_LAW.restitution) / (strikerMass + mass);
  const transferEnergy = Math.min(incoming * strikerMass * mass * ratio * ratio, 0.5 * mass * solvedDv * solvedDv);
  if (transferEnergy < 0.5 * mass * COLLISION_CONSEQUENCE_LIMITS.damageDeltaV ** 2) return null;
  return propagateAssistChain(root, target, { transferUntilTick, transferEnergy });
}

export const COLLISION_CONSEQUENCE_LIMITS = Object.freeze({
  minMomentum: 1,
  staggerDeltaV: 3,
  tumbleDeltaV: 18,
  // Damage begins once closing speed exceeds this; low enough that medium concussion stacks start
  // accruing terrain payoff before a long multi-hit charge, high enough that gentle scrapes stay soft.
  damageDeltaV: 8,
  maxStaggerTicks: 90,
  // Medium-mass universal ceiling. Lighter hulls scale up via damageMassRef / mass (boosted up to
  // maxDamageMassBoost) so a committed terrain slam can finish them; heavier hulls compress toward
  // maxDamage * maxDamageMassFloor. Craft contact still multiplies by SURFACE_DAMAGE_MULTIPLIER.craft.
  maxDamage: 190,
  damageMassRef: 60,
  maxDamageMassBoost: 2.5,
  maxDamageMassFloor: 0.5,
  // True kinetic-energy scale: impactDamage ≈ energyProxy * energyDamageScale * surfaceMult.
  // U11 WF-15: light (mass ~16) at a committed concussion-stack deltaV (~50) is near-lethal on terrain.
  // Medium first slam at ~28 wu/s needs ~0.011 so post-softener remaining hull dies on the wall
  // rather than on the next concussion tick. Impulse stays at the siege-lance budget (420).
  energyDamageScale: 0.011,
  maxDebris: 18,
});

// PQ-137.06 — terrain/structure damage from pre-solve closing speed. The solver bound stays a
// rate limit; this law is the story. Finite 0 is real (a sub-threshold scrape). Missing values
// keep the exchanged-dV energy path below so legacy/manual receipts stay bit-stable.
export const TERRAIN_CRUMPLE_LAW = Object.freeze({
  threshold: 30,
  refMass: 16,
  maxDamage: 400,
  massFloor: 0.27,
});

// PQ-140.01 — "a heavy is moving terrain". A hull this massive IS the wall for anything that meets
// it, so the same pre-solve closing-speed law decides what a light loses when it is thrown into
// one. 150 is the roster's own heavy boundary: `src/data/ships.js` gives every mass-150+ hull a
// `heavyMotion` turn-carry profile and nothing lighter has one.
//
// This is not a second damage rule and it is not hit-point scaling. Before it, craft contact used
// the exchanged-momentum energy proxy, and the solver's per-contact bound
// (`sg02DynamicBodyOwner.MAX_CONTACT_DV`) capped the input at 40 WU/s no matter how hard the throw
// was — the identical erasure PQ-137.06 removed for rock. The bound stays exactly what it was, a
// rate limit on the solver; only the DAMAGE reads the speed the hulls actually met at. The law is
// inverse in the victim's mass, so the heavy on the other side of the same contact still takes
// almost nothing: it is terrain, not a mutual grinder.
export const HEAVY_AS_TERRAIN_MASS = 150;

// CH-02 — ram damage for everyone. Below the heavy boundary craft contact still read its DAMAGE
// off the solver's bounded Δv: every contact is clamped to min(mass) x MAX_CONTACT_DV and the
// 12-tick pair cooldown drops the remainder, so a 130 WU/s ram dealt exactly what a 55 WU/s bump
// did, and the striker's mass never entered — a 90-mass Ironback ploughing into a 16-mass Wasp
// dented it like a peer. The ram law reads the speed the hulls actually met at and how big each
// one is: the victim's share of the closing speed in a dead (restitution 0, the craft contact
// material) two-body collision,
//   ramDeltaV = closing * mStriker / (mStriker + mVictim)
// fed to the SAME energy proxy, scale, craft multiplier and mass-relative cap the bounded read
// uses. It only ever raises that read (the solver bound stays a rate limit, exactly as PQ-137.06
// and PQ-140.01 left it), so every bump the solver resolves honestly is bit-stable — traffic
// grinding is not chaos — and a whip contact the craft multiplier zeroes stays zero. A heavy
// rams a light: the light's share is nearly the whole closing speed and it is wrecked. Equals
// meet: each takes half, and both crumple (the bounded read already carried a peer ram; the law
// lifts it only past the solver's ceiling). A light rams a heavy: it bounces off hurt while the
// heavy's share stays under the crumple floor — a light is still not terrain.
export const CRAFT_RAM_LAW = Object.freeze({
  restitution: 0,
  // The read fires only on a committed ram: the victim's share must itself clear the crumple
  // family's threshold before the law speaks. This is what keeps PQ-140.01's word true — a
  // light is not terrain, and its share in a heavy's frame is a bump, not a crumple.
  minShare: TERRAIN_CRUMPLE_LAW.threshold,
});

/**
 * The victim's honest Δv in a craft-on-craft contact at `closingSpeed`: its mass-ratio share of
 * the speed the two hulls met at. 0 for anything unreadable, so a receipt without a measured
 * closing speed or a massless partner keeps the bounded read.
 */
export function craftRamDeltaV(closingSpeed, victimMass, strikerMass) {
  if (!Number.isFinite(closingSpeed) || !(closingSpeed > 0)) return 0;
  if (!(victimMass > 0) || !(strikerMass > 0)) return 0;
  return (1 + CRAFT_RAM_LAW.restitution) * closingSpeed * strikerMass / (strikerMass + victimMass);
}

// §22 B5 — spall energy axis. Shares the feel/audio 8→150 WU/s ramp: below the touch speed a
// contact cannot throw chips at all, at the reference slam the chip count saturates.
export const COLLISION_DEBRIS_SPEED_TOUCH = 8;
export const COLLISION_DEBRIS_SPEED_SLAM = 150;
export const COLLISION_DEBRIS_MIN_SEVERITY = 0.08;

const SURFACE_DAMAGE_MULTIPLIER = Object.freeze({
  terrain: 1.15,
  structure: 1,
  debris: 0.8,
  craft: 0.6,
  other: 0,
});

/**
 * The crumple law's own reading for one authored terrain-class contact: what a body of `mass`
 * meeting terrain at `speed` loses. The kernel's contact path is the only other writer of this
 * formula — an authored room hazard that shoves a hull into a fixed surface (the crusher's
 * anvil) routes the SAME reading instead of deriving a second damage rule. Terrain multiplier,
 * no craft contact, no per-body impact scale.
 */
export function terrainCrumpleDamage(speed, mass) {
  return resolveWallImpact({ targetClass: 'hostile', speed, mass }).damage;
}

/**
 * SWARM-SURVIVE-1 — the pilot's own wall.
 *
 * The hostile crumple law above is intentionally brutal: a light hull meeting rock at cruise
 * ought to come apart, and the room is the player's weapon. The pilot is not ammunition. A
 * newcomer boosting into the Foundry rim used to take the same reading — capped at 68 % of a
 * Hornet's hull per hit — so two glances at the wall ended the run before the first lesson.
 *
 * This law is the pilot's side of the same wall, and only the pilot's side: hostiles still take
 * terrainCrumpleDamage. It starts well above ordinary cruise (the Hornet cruises near 145–155
 * WU/s; the rim warning used to fire at 30) so flying into scenery is a nudge, and it tops out
 * at a share of the PILOT'S OWN hull, so no hull can be one-shot by a wall. The share rises by
 * stake: Easy is the teaching room, Standard/Hard keep real teeth. A boost contact is a sting
 * and a bounce, not a death sentence.
 */
export const PLAYER_TERRAIN_CRUMPLE_LAW = Object.freeze({
  // Start biting where a dedicated boost begins; ordinary cruise and gentle contact stay silent.
  threshold: 150,
  // A committed boost contact reaches the cap around here; above it the cap holds.
  fullSpeed: 240,
  // Per-hit share of the pilot's hull ceiling, by Swarm stake. Unknown stakes use the baseline.
  hullShare: Object.freeze({
    exhibition: 0.20,
    contender: 0.30,
    veteran: 0.40,
    ironbound: 0.50,
  }),
  defaultHullShare: 0.30,
  // Below this share a contact is only a flicker, never a damage number.
  minHullShare: 0.005,
  // WALL-BANK (Foundry law 'banks'): a real wall hit rebounds the body at this share of
  // the closing (normal) speed, capped by the caller at the body's governed combat
  // speed — the speed fights in that hall actually happen at.
  bounceShare: 0.60,
});

/**
 * What a pilot loses meeting room furniture at `speed`: a hull-share reading from the player
 * wall law. Pure. `stake` is the Swarm stake id (src/data/swarmStakes.js); a non-Swarm caller
 * may pass null and gets the baseline share. Returns 0 under the threshold and never more than
 * the stake's share of `hullMax`.
 */
export function playerTerrainCrumpleDamage(speed, hullMax, stake = null) {
  return resolveWallImpact({ targetClass: 'pilot', speed, hullMax, stake }).damage;
}

/**
 * The outward speed a real pilot wall hit gives back: `bounceShare` of the closing
 * speed, capped at `capSpeed` when the caller names the hall's combat speed.
 */
export function playerTerrainBounceSpeed(speed, capSpeed = 0) {
  return resolveWallImpact({ targetClass: 'pilot', speed, capSpeed }).bounceSpeed;
}

/**
 * WALL-BANK — the one wall law. One idea (a body meets a wall/rock at `speed`) read by
 * class, instead of the near-copies this replaces (terrainCrumpleDamage,
 * playerTerrainCrumpleDamage, and the crumple branch inside
 * resolveCollisionConsequence). The craft-on-craft energy/ram branch inside
 * resolveCollisionConsequence is a different contact (hull on hull) and stays there:
 *
 *   - 'hostile'         a hull meeting terrain — the mass-scaled crumple above
 *                       TERRAIN_CRUMPLE_LAW.threshold, surface multiplier applied.
 *   - 'pilot'           the pilot in Swarm — a hull-share reading above
 *                       PLAYER_TERRAIN_CRUMPLE_LAW.threshold (150), stake-scaled,
 *                       capped at the stake's share of the pilot's own hull.
 *   - 'pilot-adventure' the pilot outside Swarm — the same pilot reading, but the
 *                       damage threshold moves to the old fullSpeed (240): ordinary
 *                       Adventure flying into scenery banks free, a committed slam bites.
 *
 * Every class banks the same way (the Foundry's 'banks' law): above 150 closing the body
 * comes off at `bounceShare` of that speed, capped at `capSpeed` (the caller passes the
 * body's governed combat speed; absent/0 = uncapped). At 150 or less there is no bank.
 * `bounceSpeed` is the outward speed to END at, not a push to add: see wallBankDeltaV.
 * Returns a frozen { targetClass, threshold, damage, cap, bounceSpeed }. Pure.
 */
export function resolveWallImpact(input = {}) {
  const targetClass = input && input.targetClass ? String(input.targetClass) : 'hostile';
  const speed = input ? input.speed : undefined;
  const capSpeed = input && Number.isFinite(input.capSpeed) && input.capSpeed > 0
    ? input.capSpeed : Infinity;
  const bankSpeed = Number.isFinite(speed) && speed > PLAYER_TERRAIN_CRUMPLE_LAW.threshold
    ? Math.min(speed * PLAYER_TERRAIN_CRUMPLE_LAW.bounceShare, capSpeed) : 0;

  if (targetClass === 'pilot' || targetClass === 'pilot-adventure') {
    const law = PLAYER_TERRAIN_CRUMPLE_LAW;
    const threshold = targetClass === 'pilot-adventure' ? law.fullSpeed : law.threshold;
    const hullMax = input.hullMax;
    // Adventure moves only the damage floor to 240: the bank still starts at 150, so a
    // fast rock hit under 240 throws the ship back, free.
    const empty = { targetClass, threshold, damage: 0, cap: 0, bounceSpeed: bankSpeed };
    if (!Number.isFinite(speed) || !Number.isFinite(hullMax) || !(hullMax > 0)) return Object.freeze(empty);
    const over = speed - threshold;
    if (!(over > 0)) return Object.freeze(empty);
    const span = Math.max(1, law.fullSpeed - law.threshold);
    const t = clampNumber(over / span, 0, 1);
    const stake = input.stake;
    const share = targetClass === 'pilot' && stake && Object.hasOwn(law.hullShare, stake)
      ? law.hullShare[stake]
      : law.defaultHullShare;
    const fraction = share * t;
    return Object.freeze({
      targetClass,
      threshold,
      damage: fraction >= law.minHullShare ? hullMax * fraction : 0,
      cap: hullMax * share,
      bounceSpeed: bankSpeed,
    });
  }

  const threshold = TERRAIN_CRUMPLE_LAW.threshold;
  const mass = input ? input.mass : undefined;
  if (!Number.isFinite(speed) || !Number.isFinite(mass) || !(mass > 0)) {
    return Object.freeze({ targetClass: 'hostile', threshold, damage: 0, cap: 0, bounceSpeed: bankSpeed });
  }
  const crumple = Math.max(0, speed - threshold);
  const massScale = TERRAIN_CRUMPLE_LAW.refMass / mass;
  const surfaceMultiplier = input && Number.isFinite(input.surfaceMultiplier)
    ? Math.max(0, input.surfaceMultiplier) : SURFACE_DAMAGE_MULTIPLIER.terrain;
  const uncapped = 0.5 * crumple * crumple * massScale * surfaceMultiplier;
  const cap = TERRAIN_CRUMPLE_LAW.maxDamage * clampNumber(massScale, TERRAIN_CRUMPLE_LAW.massFloor, 1);
  return Object.freeze({
    targetClass: 'hostile',
    threshold,
    damage: crumple > 0 ? Math.min(uncapped, cap) : 0,
    cap,
    bounceSpeed: bankSpeed,
  });
}

/**
 * WALL-BANK — the push still owed after physics has answered a contact. A tumbling hull
 * already ricochets and a helmed one is only stopped (sometimes not all the way), so the
 * bank tops the outward speed up to `bounceSpeed` instead of adding on top of it. Adding
 * sent thrown hulls off a wall faster than they arrived. `vel` is the body's velocity
 * after the solve and (awayX, awayZ) the unit bearing out of the surface. Pure.
 */
export function wallBankDeltaV(bounceSpeed, vel, awayX, awayZ) {
  if (!(bounceSpeed > 0)) return 0;
  const out = (Number(vel && vel.x) || 0) * awayX + (Number(vel && vel.z) || 0) * awayZ;
  return Math.max(0, bounceSpeed - out);
}

export function resolveWeaponImpulseForHit(weapon, damage) {
  if (!weapon || typeof weapon !== 'object') return null;
  const authoredDamage = positive(weapon.dmg, 0);
  const actualDamage = nonNegative(damage);
  // A pure-kick gun (the Tumbler, 03 §10) authors no damage: a landed hit carries its full impulse.
  const fraction = authoredDamage > 0 ? clampNumber(actualDamage / authoredDamage, 0, 4) : (weapon.pureImpulse === true ? 1 : 0);
  const magnitude = nonNegative(weapon.impulsePerHit) * fraction;
  const tumbleTorque = nonNegative(weapon.tumbleTorque) * fraction;
  const provenance = stableTag(weapon.impulseProvenance);
  if (!provenance || (!(magnitude > 0) && !(tumbleTorque > 0))) return null;
  return Object.freeze({ magnitude, tumbleTorque, provenance });
}

export function recordImpulseProvenance(entity, input = {}) {
  if (!entity || typeof entity !== 'object') return null;
  const tag = stableTag(input.tag || input.provenance);
  if (!tag) return null;
  const actorId = input.actorId == null ? null : input.actorId;
  const appliedTick = nonNegativeInteger(input.appliedTick);
  // A follow-up hit from the same actor while a flight hold is still running keeps the hold: a weak
  // plink that does not stun must not drop the credit for a hull the same player already sent flying.
  // A different actor replaces the record outright (the latest cause wins) and inherits nothing.
  const previous = RECENT_IMPULSES.get(entity) || null;
  const inheritedHold = previous && input.assistChain?.transferUntilTick == null && previous.holdUntilTick != null
    && previous.actorId === actorId && appliedTick <= previous.holdUntilTick
    ? previous.holdUntilTick : null;
  const record = Object.freeze({
    actorId,
    weaponId: input.weaponId == null ? null : String(input.weaponId),
    tag,
    appliedTick,
    magnitude: nonNegative(input.magnitude),
    ...(input.assistChain?.transferUntilTick != null ? { assistChain: input.assistChain } : {}),
    ...(input.sourceOwnerId != null ? { sourceOwnerId: input.sourceOwnerId } : {}),
    ...(inheritedHold != null ? { holdUntilTick: inheritedHold } : {}),
    // OVH-01c1 kick stamp — "a body you kicked" carries { by, at, impulse } on the SAME
    // provenance record (the packet's contract: extend the existing attribution, never a
    // parallel field). `at` is simTime seconds; `impulse` is the applied momentum vector;
    // `kickHops` counts hand-offs between bodies (0 on the projectile kick itself).
    ...(input.by != null ? {
      by: input.by,
      at: Number.isFinite(input.at) ? input.at : 0,
      impulse: input.impulse && Number.isFinite(input.impulse.x) && Number.isFinite(input.impulse.z)
        ? Object.freeze({ x: input.impulse.x, z: input.impulse.z }) : null,
      kickHops: nonNegativeInteger(input.kickHops),
      // A handed-on stamp keeps the original kick's identity so "once per kick"
      // (billiards' single kill) survives the hop onto the next body.
      ...(input.kickRoot ? { kickRoot: input.kickRoot } : {}),
    } : {}),
  });
  RECENT_IMPULSES.set(entity, record);
  IMPULSE_PROVENANCE_GENERATION = (IMPULSE_PROVENANCE_GENERATION + 1) >>> 0 || 1;
  let history = RECENT_IMPULSE_HISTORY.get(entity);
  if (!history) {
    history = { rows: [], head: 0, view: null };
    RECENT_IMPULSE_HISTORY.set(entity, history);
  }
  if (history.rows.length < IMPULSE_PROVENANCE_HISTORY_LIMIT) history.rows.push(record);
  else {
    history.rows[history.head] = record;
    history.head = (history.head + 1) % IMPULSE_PROVENANCE_HISTORY_LIMIT;
  }
  history.view = null;
  // SWARM-TRUTH-1: automatically stamp assist-chain root on deliberate verbs, or propagate
  // an explicit assistChain passed by chain producers (collisions, cook-offs, blasts).
  // Passive bumps ('direct_contact', 'environment') never open a root chain.
  if (input.assistChain) {
    if (ASSIST_CHAINS.get(entity) !== input.assistChain) stampAssistChain(entity, input.assistChain);
  } else if (actorId != null) {
    const rootVerb = classifyDeliberateVerb(tag, input.weaponId);
    if (rootVerb) {
      const hops = Number.isInteger(input.assistHops) ? input.assistHops : 0;
      stampAssistChain(entity, {
        rootActorId: actorId,
        rootVerb,
        startedAt: Number.isFinite(input.at) ? input.at : null,
        startedTick: appliedTick,
        hops,
      });
    }
  }
  return record;
}

export function readRecentImpulseProvenance(entity, tick, maxAgeTicks = IMPULSE_PROVENANCE_MAX_AGE_TICKS,
  observeOnly = false) {
  if (!entity || typeof entity !== 'object') return null;
  const record = RECENT_IMPULSES.get(entity) || null;
  if (!record) return null;
  const now = nonNegativeInteger(tick);
  const maxAge = nonNegativeInteger(maxAgeTicks);
  const age = now - record.appliedTick;
  // A held record (holdImpulseProvenance) outlives maxAge until its hold tick: a hull the player
  // knocked loose is still the player's kill on the far side of a 4 s flight.
  const held = record.holdUntilTick != null && now <= record.holdUntilTick;
  if (age < 0 || now > record.assistChain?.transferUntilTick || (age > maxAge && !held)) {
    // A deferred contact can ask about an earlier tick. Its query cannot retire a newer cause.
    if (!observeOnly) clearImpulseProvenance(entity);
    return null;
  }
  return record;
}

/**
 * Hull-burst overhaul, slice A: keep an entity's impulse record alive through a whole flight.
 *
 * A hull thrown or blasted hard coasts 3-4 s before it meets anything; IMPULSE_PROVENANCE_MAX_AGE_TICKS
 * is 3 s and every tumbleStates tick reads (and destructively clears) stale records, so the collision
 * that finally kills it used to be blamed on the hull itself and the player's loot never dropped.
 * The hold extends the record's life WITHOUT touching `appliedTick`: the RCS-disruptor latch reads
 * appliedTick and must not be re-armed, and a newer hit still outranks it (contactImpulseProvenance
 * picks the freshest appliedTick). It never shortens a hold, never creates a record, and is as
 * transient as the record itself (WeakMap-backed, never saved).
 */
export function holdImpulseProvenance(entity, untilTick, nowTick, causeAppliedTick = null) {
  if (!entity || typeof entity !== 'object') return null;
  const record = RECENT_IMPULSES.get(entity) || null;
  if (!record) return null;
  const now = nonNegativeInteger(nowTick);
  const until = Math.min(nonNegativeInteger(untilTick), record.assistChain?.transferUntilTick ?? Infinity);
  const age = now - record.appliedTick;
  const alreadyHeld = record.holdUntilTick != null && now <= record.holdUntilTick;
  // Never revive a dead record: drones are not in the per-tick RCS scan, so their stale records
  // are only ever cleared by a read, and extending one would credit a hit from many seconds ago.
  if (now > record.assistChain?.transferUntilTick
    || (!alreadyHeld && (age < 0 || age > IMPULSE_PROVENANCE_MAX_AGE_TICKS))) {
    clearImpulseProvenance(entity);
    return null;
  }
  // A fresh record is extended only if it is what caused THIS tumble. A hull already held is mid-flight
  // and any further tumble on it (a rock bounce, a second hull) extends the same credit; a hull that
  // merely carries an old weak hit does not inherit credit for an unrelated shove.
  if (!alreadyHeld && causeAppliedTick != null && record.appliedTick !== nonNegativeInteger(causeAppliedTick)) return null;
  if (record.holdUntilTick != null && until <= record.holdUntilTick) return record;
  const held = Object.freeze({ ...record, holdUntilTick: until });
  RECENT_IMPULSES.set(entity, held);
  return held;
}

// OVH-01c1 — the kick stamp's freshness window: 4 s of simulation time, measured off the
// record's `at` (simTime at the kick), not the tick window the ordinary provenance uses.
export const KICK_STAMP_WINDOW_S = 4;

/**
 * Read a body's fresh player kick stamp, or null. The stamp is the player-only slice of the
 * ordinary impulse-provenance record (`by`), so NPC kicks never carry one and a stale record
 * reads as no kick. Pure read — it never mutates the maps.
 */
export function readKickStamp(entity, state) {
  if (!entity || typeof entity !== 'object' || !state) return null;
  const record = RECENT_IMPULSES.get(entity) || null;
  if (!record || record.by == null || record.by !== state.playerId) return null;
  const now = Number.isFinite(state.simTime) ? state.simTime : 0;
  const at = Number.isFinite(record.at) ? record.at : -Infinity;
  if (!(now - at >= 0 && now - at <= KICK_STAMP_WINDOW_S)) return null;
  return Object.freeze({
    by: record.by,
    at,
    impulse: record.impulse || null,
    kickHops: Number.isInteger(record.kickHops) ? record.kickHops : 0,
    record,
  });
}

// Once-per-kick bookkeeping for bruiser_billiards: a stamp spends its single killing hit on
// the body carrying it — and the spend keys on the kick's ROOT record, so a stamp that hopped
// onto a second body (kickRoot) still counts the same kick. WeakSet-backed like the rest of
// this module so saves never see it; a fresh kick writes a fresh root and earns a new allowance.
const KICK_STAMP_SPENT = new WeakSet();
function kickStampRoot(stamp) {
  const record = stamp && stamp.record;
  return record ? (record.kickRoot || record) : null;
}
export function isKickStampSpent(entity, stamp) {
  const root = kickStampRoot(stamp);
  return !!entity && !!root && KICK_STAMP_SPENT.has(root);
}
export function markKickStampSpent(entity, stamp) {
  const root = kickStampRoot(stamp);
  if (!entity || !root) return;
  KICK_STAMP_SPENT.add(root);
}

// Immutable insertion-order view for consumers that must not lose an earlier same-tick impulse when
// another hit becomes the compatibility/latest record. Filtering is destructive just like the
// latest reader's stale path, but it never changes which record the latest reader returns.
export function readRecentImpulseProvenanceHistory(entity, tick, maxAgeTicks = IMPULSE_PROVENANCE_MAX_AGE_TICKS,
  observeOnly = false) {
  if (!entity || typeof entity !== 'object') return EMPTY_IMPULSE_HISTORY;
  const ring = RECENT_IMPULSE_HISTORY.get(entity);
  if (!ring) return EMPTY_IMPULSE_HISTORY;
  // The immutable view can outlive the next collision. Build it only for a
  // reader and share it until a write or destructive age filter changes it.
  if (!ring.view) {
    const rows = ring.rows;
    const ordered = new Array(rows.length);
    for (let i = 0; i < rows.length; i++) ordered[i] = rows[(ring.head + i) % rows.length];
    ring.view = Object.freeze(ordered);
  }
  const history = ring.view;
  const now = nonNegativeInteger(tick);
  const maxAge = nonNegativeInteger(maxAgeTicks);
  let recent = null;
  for (let i = 0; i < history.length; i++) {
    const record = history[i];
    const age = now - record.appliedTick;
    if (age >= 0 && age <= maxAge && !(now > record.assistChain?.transferUntilTick)) {
      if (recent) recent.push(record);
    } else if (recent === null) {
      // The eligible prefix already lives in history. Copy only when a record must be omitted.
      recent = history.slice(0, i);
    }
  }
  if (recent === null) return history;
  if (observeOnly) return recent.length > 0 ? Object.freeze(recent) : EMPTY_IMPULSE_HISTORY;
  if (recent.length === 0) {
    RECENT_IMPULSE_HISTORY.delete(entity);
    return EMPTY_IMPULSE_HISTORY;
  }
  ring.head = 0;
  ring.rows.length = recent.length;
  for (let i = 0; i < recent.length; i++) ring.rows[i] = recent[i];
  ring.view = Object.freeze(recent);
  return ring.view;
}

export function clearImpulseProvenance(entity) {
  if (entity && typeof entity === 'object') {
    RECENT_IMPULSES.delete(entity);
    RECENT_IMPULSE_HISTORY.delete(entity);
  }
}

/** 03 §5: outside Swarm an uncaused bump takes at most this share of the struck hull (and never the last point); in Swarm (`uncausedIsFree`) it takes none. */
export const UNCAUSED_HULL_SHARE = 0.15;
function finiteOr(v, fb) { const n = Number(v); return Number.isFinite(n) ? n : fb; }

export function resolveCollisionConsequence(input = {}) {
  const target = input.target;
  const other = input.other;
  // The caller may request damage-only calculation for a physically admitted payload or wreck.
  // This pure opt-in grants no damage authority; the owning consumer validates custody.
  const payloadDamageOnly = input.payloadDamageOnly === true && target?.type === 'payload';
  const wreckDamageOnly = input.wreckDamageOnly === true && target?.type === 'wreck';
  if (!target || !other || (!isConsequenceTarget(target) && !payloadDamageOnly && !wreckDamageOnly)) return null;
  const exchangedMomentum = nonNegative(input.exchangedMomentum);
  if (exchangedMomentum < COLLISION_CONSEQUENCE_LIMITS.minMomentum) return null;

  const mass = positive(target.physicsBody && target.physicsBody.mass, positive(target.mass, 1));
  let deltaV = exchangedMomentum / mass;
  // A loose striker's knock (see PROJECTILE_HULL_LAW). Only ever RAISES the knock the solver reported.
  const strike = input.projectileStrike;
  let projectileKnock = false;
  if (strike && positive(strike.strikerMass, 0) > 0 && Number.isFinite(strike.closingSpeed)
    && strike.closingSpeed >= PROJECTILE_HULL_LAW.minClosingSpeed) {
    const knock = (1 + PROJECTILE_HULL_LAW.restitution) * strike.closingSpeed
      * strike.strikerMass / (strike.strikerMass + mass);
    if (knock > deltaV) {
      deltaV = knock;
      projectileKnock = true;
    }
  }
  const surface = collisionSurface(other);
  const provenance = collisionProvenance(input);
  let control = deltaV >= COLLISION_CONSEQUENCE_LIMITS.tumbleDeltaV
    ? 'tumble'
    : deltaV >= COLLISION_CONSEQUENCE_LIMITS.staggerDeltaV ? 'stagger' : 'none';
  if (!collisionAllowsHelmLoss(surface, provenance, deltaV)) control = 'none';
  // R11 / 03 §5 / ledger D19 — the calm world's one safety net. A contact where NEITHER body was
  // moved by the player or a hazard in the last 3 s (no causal provenance: no gun kick, throw,
  // shove, pull, plow, ram, freight...) and neither body is the player is a bump: it cannot
  // tumble, cannot kill, and takes nothing in Swarm (uncausedIsFree) or at most UNCAUSED_HULL_SHARE of hull elsewhere. The caller decides
  // `uncaused`; physics (the bounce itself) is untouched.
  const uncaused = input.uncaused === true;
  if (uncaused) control = 'none';
  const staggerRange = COLLISION_CONSEQUENCE_LIMITS.tumbleDeltaV - COLLISION_CONSEQUENCE_LIMITS.staggerDeltaV;
  const stagger01 = clampNumber((deltaV - COLLISION_CONSEQUENCE_LIMITS.staggerDeltaV) / staggerRange, 0, 1);
  const staggerTicks = control === 'none'
    ? 0
    : Math.max(1, Math.round(stagger01 * COLLISION_CONSEQUENCE_LIMITS.maxStaggerTicks));

  // Craft contact has a real baseline; equipment such as the Ram Plate scales that baseline once
  // rather than replacing it or adding a second collision-damage packet.
  const impactDamageScale = Number.isFinite(other.physicsBody && other.physicsBody.impactDamageScale)
    ? Math.min(8, Math.max(0, other.physicsBody.impactDamageScale))
    : 1;
  // R13-1 bowling: a hull whipped on the player's Line strikes the hull it meets the way a thrown
  // rock does. The caller (collisionConsequences, on the whip receipt that claimed this contact)
  // names the struck side; that side reads the terrain crumple law below with the terrain
  // multiplier, so it loses exactly what a rock meeting it at the same closing speed would take.
  // One law, not a craft-damage multiplier: the receipt's surface stays 'craft' (it was a hull),
  // and the club's own side is decided by its caller exactly as before.
  const lineStruck = surface === 'craft' && input.struckByLineHull === true;
  const surfaceDamageMultiplier = (lineStruck ? SURFACE_DAMAGE_MULTIPLIER.terrain : surface === 'craft'
    ? (input.suppressCraftDamage === true
      ? 0
      : SURFACE_DAMAGE_MULTIPLIER.craft * positive(input.craftDamageMultiplier, 1)
        * (projectileKnock ? PROJECTILE_HULL_LAW.craftDamage : 1))
    : (SURFACE_DAMAGE_MULTIPLIER[surface] || 0)) * impactDamageScale;
  // Mass-relative ceiling: thin light hulls can crumple under a committed slam; mass-anchored
  // hulls keep the universal medium-class cap (or lower). The player never consumes this path —
  // collisionConsequences skips state.playerId before routing impactDamage.
  const massRelativeCap = COLLISION_CONSEQUENCE_LIMITS.maxDamage * clampNumber(
    COLLISION_CONSEQUENCE_LIMITS.damageMassRef / mass,
    COLLISION_CONSEQUENCE_LIMITS.maxDamageMassFloor,
    COLLISION_CONSEQUENCE_LIMITS.maxDamageMassBoost,
  );
  const worldSurface = surface === 'terrain' || surface === 'structure';
  // PQ-140.01: a mass-150+ craft is terrain for whatever hits it (see HEAVY_AS_TERRAIN_MASS).
  const heavyAsTerrain = surface === 'craft'
    && positive(other.physicsBody && other.physicsBody.mass, positive(other.mass, 0)) >= HEAVY_AS_TERRAIN_MASS;
  const useCrumple = (worldSurface || heavyAsTerrain || lineStruck) && Number.isFinite(input.preSolveClosingSpeed);
  let impactDamage;
  let damageCap = massRelativeCap;
  let ramDeltaV = 0;
  if (useCrumple) {
    // WALL-BANK: the world-surface crumple is the one wall law ('hostile' class);
    // identical numbers to the inline formula this replaces.
    const hit = resolveWallImpact({
      targetClass: 'hostile', speed: input.preSolveClosingSpeed, mass,
      surfaceMultiplier: surfaceDamageMultiplier,
    });
    damageCap = hit.cap;
    impactDamage = hit.damage;
  } else {
    const overDamageSpeed = Math.max(0, deltaV - COLLISION_CONSEQUENCE_LIMITS.damageDeltaV);
    const energyProxy = 0.5 * mass * overDamageSpeed * overDamageSpeed;
    impactDamage = clampNumber(
      energyProxy * COLLISION_CONSEQUENCE_LIMITS.energyDamageScale * surfaceDamageMultiplier,
      0,
      massRelativeCap,
    );
    // CH-02 (CRAFT_RAM_LAW): the damage reads the victim's mass-ratio share of the pre-solve
    // closing speed whenever the solver bound truncated it. Control, the receipt's `deltaV`
    // and every reader of them keep the solver's number.
    // The debris surface reads the same law: a wreck, a freight pod or a fracture shard is dead
    // craft matter, and the owner's game is throwing exactly that matter into hulls ("wreckage
    // you can throw", 03 §6.1 — a chain kill is a wreck carrying the player's cause into the
    // next hull). Restricting the share to live craft left the debris class reading the solver's
    // rate-limited exchange alone, so a wreck meeting a hull at 70+ WU/s crumpled itself (the
    // hull side is craft) while the hull took literally nothing — the thrown-ammunition verb
    // pq-154 pins was unobservable on the native path. Mass ratio and the minShare floor keep
    // gentle freight contact soft: a light pod's share of a bump never clears the crumple floor,
    // and the uncaused/energised net still caps everything else.
    if ((surface === 'craft' || surface === 'debris') && surfaceDamageMultiplier > 0) {
      const share = craftRamDeltaV(
        input.preSolveClosingSpeed,
        mass,
        positive(other.physicsBody && other.physicsBody.mass, positive(other.mass, 0)),
      );
      if (share > deltaV && share >= CRAFT_RAM_LAW.minShare) {
        const overRamSpeed = Math.max(0, share - COLLISION_CONSEQUENCE_LIMITS.damageDeltaV);
        const ramDamage = clampNumber(
          0.5 * mass * overRamSpeed * overRamSpeed
            * COLLISION_CONSEQUENCE_LIMITS.energyDamageScale * surfaceDamageMultiplier,
          0,
          massRelativeCap,
        );
        if (ramDamage > impactDamage) {
          impactDamage = ramDamage;
          ramDeltaV = share;
        }
      }
    }
  }
  if (uncaused && impactDamage > 0 && input.uncausedIsFree === true) {
    // Swarm: a bump the player did not cause is free.
    impactDamage = 0;
  } else if (uncaused && impactDamage > 0) {
    const hullMax = positive(target.hullMax, 0);
    const hull = Math.max(0, finiteOr(target.hull, hullMax));
    impactDamage = Math.min(impactDamage, hullMax * UNCAUSED_HULL_SHARE, Math.max(0, hull - 1));
  }
  const damage01 = damageCap > 0
    ? impactDamage / damageCap : 0;
  // §22 B5 — spall is moved mass: it reads the impact's energy, not only its damage packet. The
  // receipt's deltaV is solver-capped near mass·40 WU/s, so a damage-only count would paint a
  // 150 WU/s slam with a 40 WU/s nudge's chips — the same erasure the crumple law removed for
  // terrain hull damage. The energy axis shares the feel/audio 8→150 ramp; material surfaces
  // only ('other' has nothing to chip off, and a sub-threshold brush still throws nothing).
  const energy01 = Number.isFinite(input.preSolveClosingSpeed)
    ? clampNumber(
      (input.preSolveClosingSpeed - COLLISION_DEBRIS_SPEED_TOUCH)
        / (COLLISION_DEBRIS_SPEED_SLAM - COLLISION_DEBRIS_SPEED_TOUCH),
      0, 1)
    : 0;
  const materialSurface = (SURFACE_DAMAGE_MULTIPLIER[surface] || 0) > 0;
  const spall01 = Math.max(damage01, energy01);
  const debrisCount = materialSurface && (impactDamage > 0 || energy01 > COLLISION_DEBRIS_MIN_SEVERITY)
    ? clampNumber(Math.ceil(3 + spall01 * (COLLISION_CONSEQUENCE_LIMITS.maxDebris - 3)), 0, COLLISION_CONSEQUENCE_LIMITS.maxDebris)
    : 0;

  return Object.freeze({
    schemaVersion: 1,
    tick: nonNegativeInteger(input.tick),
    targetId: target.id,
    otherId: other.id,
    surface,
    exchangedMomentum,
    deltaV,
    ...(projectileKnock ? { projectileKnock: true } : {}),
    // CH-02: present only when the ram law raised the damage — the Δv the damage read.
    ...(ramDeltaV > 0 ? { ramDeltaV } : {}),
    control,
    staggerTicks: uncaused ? 0 : staggerTicks,
    impactDamage,
    ...(uncaused ? { uncaused: true } : {}),
    ...(lineStruck ? { lineHullStrike: true } : {}),
    debrisCount,
    pos: freezePoint(input.pos),
    normal: freezeDirection(input.normal),
    // C2 (Gap Report): presentation-only channel — the pre-solve closing speed, never the
    // solver-clamped receipt deltaV. feel.js's contact-size curve reads this; damage and
    // control semantics keep `deltaV` exactly as before.
    feelDeltaV: Number.isFinite(input.preSolveClosingSpeed)
      ? Math.max(0, input.preSolveClosingSpeed)
      : null,
    provenance,
  });
}

function isConsequenceTarget(entity) {
  return entity.type === 'ship' || entity.type === 'drone';
}

function collisionAllowsHelmLoss(surface, provenance, deltaV) {
  if (surface === 'craft') {
    const tag = provenance && provenance.tag;
    return !!tag && !HELM_NEUTRAL_COLLISION_TAGS.has(tag);
  }
  if (surface === 'terrain' || surface === 'structure') {
    return nonNegative(deltaV) >= COLLISION_CONSEQUENCE_LIMITS.tumbleDeltaV;
  }
  return false;
}

/**
 * The surface classification every collision consequence is written against. Exported so the
 * durable ship-history reader (src/combat/hullScars.js) records the same word the consequence
 * receipt uses — a station scrape must not become a rock scrape in the ledger.
 */
export function collisionSurface(entity) {
  switch (entity && entity.type) {
    case 'asteroid':
    case 'planet': return 'terrain';
    case 'station': return 'structure';
    case 'wreck':
    case 'payload':
    case 'debris':
    case 'pod':
    case 'prop':
    case 'buoy':
    case 'pickup': return 'debris';
    case 'ship':
    case 'drone': return 'craft';
    default: return physicalBodySurface(entity);
  }
}

function physicalBodySurface(entity) {
  if (!entity || entity.type === 'fx' || entity.type === 'projectile') return 'other';
  if (entity.collides === false) return 'other';
  const body = entity.physicsBody;
  if (!body || typeof body !== 'object') return 'other';
  const material = body.material;
  if (material === 'projectile' || material === 'massline_sensor' || material === 'sensor') {
    return 'other';
  }
  if (body.collides === false || !(positive(body.mass, 0) > 0)) return 'other';
  if (material === 'rock') return 'terrain';
  if (material === 'station') return 'structure';
  if (material === 'ship') return 'craft';
  return body.dynamic === false ? 'structure' : 'debris';
}

// Environment is the absence of a responsible actor. A nearest-player id on
// that tag is not a throw. A matching recent impulse from another actor is a
// real cause and keeps the actor; the victim's own force must not self-credit
// a later environmental contact. Damage does not read this id.
function collisionProvenance(input) {
  const raw = normalizeProvenance(input.provenance, input.tick);
  if (raw.tag !== 'environment' || raw.actorId == null) return raw;
  if (raw.actorId === input.target?.id) return Object.freeze({
    actorId: null,
    weaponId: null,
    tag: 'environment',
    appliedTick: raw.appliedTick,
  });
  if (recentImpulseMatches(input.target, input.other, raw.actorId, input.tick)) return raw;
  return Object.freeze({
    actorId: null,
    weaponId: null,
    tag: 'environment',
    appliedTick: raw.appliedTick,
  });
}

function recentImpulseMatches(target, other, actorId, tick) {
  const onTarget = readRecentImpulseProvenance(target, tick, undefined, true);
  if (onTarget && onTarget.actorId === actorId && onTarget.tag && onTarget.tag !== 'environment') return true;
  const onOther = readRecentImpulseProvenance(other, tick, undefined, true);
  return !!(onOther && onOther.actorId === actorId && onOther.tag && onOther.tag !== 'environment');
}

function normalizeProvenance(value, tick) {
  if (!value || typeof value !== 'object') {
    return Object.freeze({ actorId: null, weaponId: null, tag: 'environment', appliedTick: nonNegativeInteger(tick) });
  }
  // A flight hold outlives the impulse window without moving appliedTick. The law card reads
  // this copy, so dropping the hold here classed a throw the sim still credits as stale.
  const holdUntilTick = Number.isFinite(value.holdUntilTick) ? nonNegativeInteger(value.holdUntilTick) : null;
  const normalized = {
    actorId: value.actorId == null ? null : value.actorId,
    weaponId: value.weaponId == null ? null : String(value.weaponId),
    tag: stableTag(value.tag || value.provenance) || 'environment',
    appliedTick: nonNegativeInteger(value.appliedTick),
  };
  if (holdUntilTick != null) normalized.holdUntilTick = holdUntilTick;
  return Object.freeze(normalized);
}

function freezePoint(value) {
  return Object.freeze({ x: finite(value && value.x), z: finite(value && value.z) });
}

function freezeDirection(value) {
  const x = finite(value && value.x);
  const z = finite(value && value.z);
  const length = Math.hypot(x, z);
  if (!(length > 1e-9)) return Object.freeze({ x: 0, z: 0 });
  return Object.freeze({ x: x / length, z: z / length });
}

function stableTag(value) {
  const text = String(value || '');
  return /^[a-z0-9_]+$/.test(text) ? text : '';
}

function nonNegative(value) {
  return Math.max(0, finite(value));
}

function nonNegativeInteger(value) {
  return Math.max(0, Math.trunc(finite(value)));
}

function numericParity(value) {
  if (Number.isFinite(value)) return Math.abs(Math.trunc(value)) % 2;
  const text = String(value == null ? '' : value);
  let sum = 0;
  for (let i = 0; i < text.length; i++) sum += text.charCodeAt(i);
  return sum % 2;
}
