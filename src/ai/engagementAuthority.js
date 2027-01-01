import { entityIndexReady, entityIndexVersion } from '../core/entityIndexRead.js';
import { entityIndexFresh, queryLane, queryVersion } from '../core/entityQuery.js';
import { MIN_AI_RESPONSE_WINDOW_S, normalizeCombatDoctrineId } from '../data/aiPhaseTable.js';
import { adventureFireSense, SENSE_STATE } from './adventureSenses.js';
import { validFactionBehaviorProfile } from './factionBehavior.js';
import {
  RulesOfEngagement,
  activityAllowsOffense,
  effectiveActivityForAI,
  normalizeRoe,
} from './doctrine.js';
import { LAWFUL_STATION_FACTIONS } from '../data/factions.js';
import { bubblesFor } from '../data/stationBubbles.js';
import {
  HELIOS_STARTER_PROTECTION_RADIUS_WU,
  sectorGlobalOrigin,
} from '../data/sectorCoordinates.js';
import { isPlayerWanted } from '../systems/heatReadModel.js';
import { isDispatchedSecurityResponse } from '../systems/lawResponseReadModel.js';
import {
  AMBIENT_OBJECTIVE_KIND, entityById, nonEmpty, targetIsDisabled, isHostileForAI,
  isAuthorizedPredationRelation, isAuthorizedAmbientPredationRelation, isOpeningRaidAuthorized,
} from './hostility.js';
import { ObjectiveKind, distance2, compareEntityIds } from './contracts.js';
import { resolveCapitalOpening } from '../combat/subsystems.js';
import { playerTetherLink } from '../combat/attachments.js';

const TICKS_PER_SECOND = 60;
export { MIN_AI_RESPONSE_WINDOW_S };
export {
  AMBIENT_RAID_ID_PREFIX, AMBIENT_OBJECTIVE_KIND, AMBIENT_PREDATION_MOTIVE, AMBIENT_PREDATION_TRIGGER,
  openingRaidRaider,
  isAmbientRaidId, isAuthorizedCeresAmbushPreyRelation, isAuthorizedPredationRelation,
  isAuthorizedAmbientPredationRelation, isHostileForAI, projectedHostility, unopposedTeam, targetIsDisabled,
} from './hostility.js';
const FIRST_SESSION_DURATION_TICKS = 10 * 60 * TICKS_PER_SECOND;
const MAX_FIRST_SESSION_ATTACKERS = 2;
// A waiting attacker displaces an incumbent only when it is markedly closer to the shared target
// (hysteresis keeps ownership stable tick to tick when distances are similar).
const OWNER_DISPLACEMENT_HYSTERESIS = 1.5;
const LAWFUL_STATION_PROTECTION_MIN = 600;
const DOCTRINE_FIRE_PHASES = Object.freeze({
  interceptor_flyby: new Set(['strike', 'commit']),
  // Bruiser Brawler ordinary fights use this doctrine id, not interceptor_flyby. `commit` is the
  // advertised gun window (combatDoctrine enter() sets fireWindow on the same phase). Missing this
  // key fail-closed every live brawler shot even while the snapshot said the guns were hot.
  brawler_commit: new Set(['commit']),
  ranged_disengager: new Set(['fire_window']),
  // Quiet Ghost uses the same gun window as the disengager. enter() sets fireWindow on
  // fire_window for both; a missing key fail-closes the stalker after it telegraphs.
  ranged_stalker: new Set(['fire_window']),
  tether_control_raider: new Set(),
  // The anchor's guns are live only while it is committed to its drag-field hold. Its authored
  // hull carries a non-defensive autocannon and roe weapons_free; without this entry the label
  // resolved like a passive hauler and the whole fight fell to the escorts. The 30-tick
  // field_spool telegraph always precedes this phase.
  field_anchor_controller: new Set(['anchor_hold']),
  // Iron Maw / capital hulls telegraph on broadside_charge, then fire on broadside_fire.
  capital_broadside: new Set(['broadside_fire']),
  // The warden's hold is a real gun window (defensive burst while planted on the ward→threat
  // line) and the breach dart is its committed lunge. Same fail-closed rule as the brawler: a
  // missing key silences a live doctrine.
  escort_screen: new Set(['screen_hold', 'shield_dart']),
  // Combat-variety identities (src/data/combatDefs.js ENEMY_DOCTRINE_OVERRIDES). Same fail-closed
  // contract: the snapshot's fireWindow and this table must name the same phases or the hull
  // never fires. The swarm passes on strike; the mine-layer harasses through its drop line (the
  // wake_mines telegraph always precedes it); the shield-breaker fires only its telegraphed
  // lance; the two staged boss choreographies fire on their broadside_fire acts.
  swarm_pack: new Set(['strike']),
  pack_pursuit: new Set(['press']),
  mine_layer_wake: new Set(['mine_drop']),
  shield_breaker: new Set(['lance']),
  capital_broadside_tollman: new Set(['broadside_fire']),
  capital_broadside_ala: new Set(['broadside_fire']),
  // The dart's hull IS the weapon — its blast is a physics fact (impulseCharges proximity/death
  // fuse), not a fire intent. `commit` advertises fireWindow only so the shared pressure-break
  // machine can interrupt it; this table deliberately names no fire phase so a kamikaze hull can
  // never be authorized as an ordinary gunship.
  detonator_run: new Set(),
});
const ROBBERY_ESCALATION_TRIGGERS = new Set(['explicit_refusal', 'ignored_demand', 'player_attack']);
/** Read the same fail-closed phase table used by ordinary weapon authorization. */
export function isDoctrineFirePhase(doctrineId, phase) {
  return DOCTRINE_FIRE_PHASES[doctrineId]?.has(phase) === true;
}
const SCENARIO_47A_SCAVENGERS = new Map([
  ['scavenger_interceptor', Object.freeze({
    motive: 'break_claim_screen',
    doctrineId: 'interceptor_flyby',
  })],
  ['scavenger_harasser', Object.freeze({
    motive: 'screen_recovery_claim',
    doctrineId: 'ranged_disengager',
  })],
  ['scavenger_thief', Object.freeze({
    motive: 'recover_evidence_spindle',
    doctrineId: 'tether_control_raider',
  })],
]);
const SCENARIO_47A_INNER_SANCTUARY_RADIUS_WU = 1200;
const FIRST_SESSION_OWNERSHIP = new WeakMap();

/**
 * The final fail-closed gate shared by ordinary weapon intent and SG-03 damage actions.
 * Squad selection is advisory; this function revalidates live hostility, authored motive,
 * response/telegraph time, doctrine phase, leash, and station jurisdiction at execution time.
 */
export function authorizeAIEngagement({
  state,
  self,
  target,
  tick = state && state.tick,
  objectiveReason = null,
  hostile = null,
  wanted,
  recentlyDamaged = false,
} = {}) {
  if (!state || !self || !target || self.alive === false || target.alive === false) return denied('actor_or_target_missing');
  if (self.id == null || target.id == null || self.id === target.id) return denied('invalid_target');
  const ai = self.data && self.data.ai;
  if (!ai || ai.passive) return denied('passive');
  if (self.data.runCohort === 'survival' && playerGripsFighter(state, self)) return denied('pilot_grip');
  if (ai.predationTargetId != null || ai.predationStatus === 'active') {
    const relation = ai.predationObjective?.kind === AMBIENT_OBJECTIVE_KIND
      ? isAuthorizedAmbientPredationRelation : isAuthorizedPredationRelation;
    if (!relation(state, self, target)) return denied('predation_relation_stale');
  }
  if (normalizeRoe(ai.roe) === RulesOfEngagement.HOLD_FIRE) return denied('hold_fire');
  const policy = ai.factionPresenceDoctrine;
  if (policy?.destroyTarget === false && targetIsDisabled(state, target) && validFactionBehaviorProfile(policy)) {
    return denied('target_disabled_nonlethal');
  }

  const missing = missingEngagementField(ai);
  if (missing) return denied(missing);
  if (ai.motiveSatisfied === true || ai.pirateDisengaged === true) return denied('motive_satisfied');
  if (ai.motive === 'cargo_extortion' && !ROBBERY_ESCALATION_TRIGGERS.has(ai.engagementTrigger)) {
    return denied('robbery_not_escalated');
  }
  const doctrineId = normalizeCombatDoctrineId(ai.combatDoctrineId);
  if (!doctrineId) return denied('combat_doctrine');
  const activity = effectiveActivityForAI(ai);
  if (!activity) return denied('activity');
  if (!activityAllowsOffense(activity)) return denied('activity_non_offensive');

  const liveHostile = hostile == null ? isHostileForAI(state, self, target) : hostile === true;
  if (!liveHostile) return denied('target_not_hostile');

  // Adventure senses: an ordinary world ship that has not seen, heard, or been warned about
  // the player cannot offend against them. Scripted/arena actors are exempt inside the gate.
  // Lawful responders are exempt: a CONTROL dispatch or a wanted-status enforcement IS the
  // alert — the law does not need to spot you first.
  if (target.id === state.playerId && !recentlyDamaged && !ai.lawful) {
    const sense = adventureFireSense(state, self, target, tick);
    if (sense !== SENSE_STATE.ENGAGED) {
      return denied(sense === SENSE_STATE.RETURNING ? 'adventure_returning' : 'adventure_unaware');
    }
  }

  const windowS = Number(ai.noFireResponseWindowS);
  if (!Number.isFinite(windowS) || windowS < MIN_AI_RESPONSE_WINDOW_S) return denied('noFireResponseWindowS');
  const nowTick = Number.isInteger(tick) ? tick : 0;
  const armedTick = activity.startedTick + Math.ceil(windowS * TICKS_PER_SECOND);
  if (nowTick < armedTick) return denied('response_window');

  const phase = doctrinePhase(objectiveReason, doctrineId);
  if (!phase || !DOCTRINE_FIRE_PHASES[doctrineId]?.has(phase)) return denied('doctrine_fire_window');
  // A disabled weapon battery closes the capital's shot. Hull percent does not.
  // Recovery is the subsystem coming back, not a presentation timer.
  if (doctrineId === 'capital_broadside'
    || doctrineId === 'capital_broadside_tollman'
    || doctrineId === 'capital_broadside_ala') {
    const opening = resolveCapitalOpening(self);
    if (opening.open) return denied('capital_subsystem_opening');
  }

  const arenaPursuer = state.run?.kind === 'survival' && state.run.phase !== 'inactive'
    && self.data?.runCohort === 'survival';
  const protection = arenaPursuer ? null : protectedStationAt(state, target);
  if (protection) {
    // Security dispatch is target-specific. It must work against a pirate even though the legacy
    // team model puts patrols and hostiles on team 1, and it must work against the clean player who
    // just fired on a patrol before WANTED heat crosses the global threshold.
    const dispatchedTarget = ai.securityTargetId != null && ai.securityTargetId === target.id;
    const lawfulEnforcement = !!ai.lawful && (
      (dispatchedTarget && ai.engagementTrigger === 'security_response')
      || ((recentlyDamaged || (wanted === undefined ? isPlayerWanted(state) : wanted))
        && (ai.engagementTrigger === 'wanted_status' || ai.engagementTrigger === 'player_attack'))
    );
    const scenarioCounterplay = is47aScavengerCounterplayAuthorized(state, self, target)
      || isOnboardingRaidWingAuthorized(state, self, target)
      || isOpeningRaidAuthorized(state, self, target);
    if (!lawfulEnforcement && !scenarioCounterplay) return denied('station_protection');
  }

  // A CONTROL-dispatched lawful response is an adjudicated escalation, not an opportunistic
  // threat: lawSecurity already sized the dispatch when the incident opened. The novice cap
  // exists to bound simultaneous ambient pressure, so wanted/self-defence lawful fire and every
  // hostile stay cap-bound — dispatched responders do not.
  if (inFirstSession(state, nowTick) && !isDispatchedSecurityResponse(ai, target)
    && !claimFirstSessionAttackerOwnership(state, self, target, hostile == null)) {
    return denied('first_session_attacker_cap');
  }

  return allowed();
}

/**
 * Fail-closed bridge between the authored 47-A refusal contract and Helios jurisdiction.
 *
 * The demand is deliberately issued just outside the station's 1,200-WU inner sanctuary while
 * the broader 1,400-WU starter jurisdiction still applies. Only the three named scenario actors may
 * cross that outer 200-WU seam, and only after the player's explicit refusal plus the exact
 * authored no-fire deadline. Moving back into the inner sanctuary restores ordinary protection.
 */
/**
 * X-02 — the Claim Jumper's wing is a staged hostile inside the starter protection radius.
 * As narrow as the 47-A bridge: the ONE authored raid actor, only while its beat is live,
 * only against the player it is staged for, and never once it has been told to run.
 */
export function isOnboardingRaidWingAuthorized(state, self, target) {
  if (!state || !self || !target || target.id !== state.playerId) return false;
  const raid = state.onboarding && state.onboarding.raid;
  if (!raid || !raid.active || !raid.ids) return false;
  if (self.id !== raid.ids.wing) return false;
  const ai = self.data && self.data.ai;
  if (!ai || ai.forceFlee === true) return false;
  return !!(self.data && self.data.onboardingRaidWing);
}

// CONTROL reads this out as the patrol's ETA. It is how long the pilot has the raid to themselves.
export const OPENING_RAID_PATROL_ETA_S = 30;

export function is47aScavengerCounterplayAuthorized(state, self, target) {
  if (!state || !self || !target || target.id !== state.playerId || !target.pos
    || !Number.isFinite(target.pos.x) || !Number.isFinite(target.pos.z)) return false;
  if (state.world?.currentSectorId !== 'sector_helios_prime') return false;
  const scenario = state.scenario;
  const safe = scenario && scenario.safeOpening;
  if (scenario?.active?.id !== 'scenario.47a.mass-discrepancy') return false;
  if (!safe || safe.spindleClaimed !== true || safe.response !== 'refuse') return false;
  if (!Number.isFinite(safe.demandIssuedAt) || !Number.isFinite(safe.noFireUntilS)
    || safe.noFireUntilS < safe.demandIssuedAt || !Number.isFinite(state.simTime)
    || state.simTime < safe.noFireUntilS) return false;
  if ((state.story?.beatIndex | 0) < 1) return false;

  const data = self.data;
  const ai = data && data.ai;
  const actorId = data && data.scenarioActorId;
  const expected = SCENARIO_47A_SCAVENGERS.get(actorId);
  const binding = scenario.actorBindings && scenario.actorBindings[actorId];
  if (!expected || !binding || binding.status !== 'bound' || binding.entityId !== self.id
    || !ai || ai.liveColdStartSafe !== true
    || data._liveColdStartActivated !== true) return false;
  if (ai.dormantUntilBeat !== 'scavenger_arrival'
    || ai.engagementTrigger !== 'explicit_refusal'
    || ai.motive !== expected.motive
    || normalizeCombatDoctrineId(ai.combatDoctrineId) !== expected.doctrineId) return false;

  const station = stationSubstrateFor(state).slice.find((entity) => {
    const stationId = entity.data?.stationId || entity.stationId;
    return entity.alive !== false && stationId === 'station_helios' && entity.pos
      && Number.isFinite(entity.pos.x) && Number.isFinite(entity.pos.z);
  });
  if (!station) return false;
  const dx = target.pos.x - station.pos.x;
  const dz = target.pos.z - station.pos.z;
  return dx * dx + dz * dz >= SCENARIO_47A_INNER_SANCTUARY_RADIUS_WU
    * SCENARIO_47A_INNER_SANCTUARY_RADIUS_WU;
}

/**
 * Reconcile deterministic two-slot attacker ownership from the complete tactical decision batch.
 * Slots describe commitment to a hostile target, not a transient weapon bit: ingress, cooldown,
 * reform, and non-burst offensive actions all retain ownership until the actor or target becomes
 * ineligible or a markedly closer challenger takes a slot. Tactical AI skips the public snapshot.
 */
export function refreshFirstSessionAttackerOwnership(state, decisions = [], snapshot = true) {
  if (!state || typeof state !== 'object') return Object.freeze([]);
  const tick = Number.isInteger(state.tick) ? state.tick : 0;
  if (!inFirstSession(state, tick)) {
    FIRST_SESSION_OWNERSHIP.delete(state);
    return snapshot ? Object.freeze([]) : null;
  }
  const runtime = ownershipRuntime(state);
  const batch = Array.isArray(decisions) ? decisions : [];
  const seenActors = runtime.seenActors;
  seenActors.clear();
  for (const decision of batch) {
    if (!decision || decision.entityId == null) continue;
    seenActors.add(decision.entityId);
    const actor = entityById(state, decision.entityId);
    const targetId = committedTargetId(decision);
    const target = targetId == null ? null : entityById(state, targetId);
    if (ownershipEligible(state, actor, target)) runtime.candidateTargetByActor.set(actor.id, target.id);
    else runtime.candidateTargetByActor.delete(decision.entityId);
  }
  for (const actorId of runtime.candidateTargetByActor.keys()) {
    if (!seenActors.has(actorId)) runtime.candidateTargetByActor.delete(actorId);
  }
  // Every retained candidate was just checked against its live target.
  settleOwnership(state, runtime);
  return snapshot ? ownershipSnapshot(runtime) : null;
}

/**
 * Revalidate the current first-session attacker slots between tactical decision ticks.
 *
 * The committed decision batch only changes when tacticalAI produces a new result. Re-reading the
 * same batch on the two intervening simulation ticks rebuilt actor/target maps and frozen public
 * snapshots for no semantic change. This maintenance path still releases dead, disabled, or
 * otherwise ineligible actors immediately and promotes the already-authored waiting queue, while
 * leaving new candidate discovery to the next decision batch.
 */
export function maintainFirstSessionAttackerOwnership(state) {
  if (!state || typeof state !== 'object') return 0;
  const tick = Number.isInteger(state.tick) ? state.tick : 0;
  if (!inFirstSession(state, tick)) {
    FIRST_SESSION_OWNERSHIP.delete(state);
    return 0;
  }
  const runtime = FIRST_SESSION_OWNERSHIP.get(state);
  if (!runtime) return 0;
  // Only rebuild the queues when a live candidate leaves.
  if (pruneOwnership(state, runtime)) settleOwnership(state, runtime);
  return runtime.byTarget.size;
}

function pruneOwnership(state, runtime) {
  const candidates = runtime.candidateTargetByActor;
  const before = candidates.size;
  for (const [actorId, targetId] of candidates) {
    const actor = entityById(state, actorId);
    const target = entityById(state, targetId);
    if (!ownershipEligible(state, actor, target)) candidates.delete(actorId);
  }
  return candidates.size !== before;
}

export function inspectFirstSessionAttackerOwnership(state, targetId = null) {
  const runtime = state && FIRST_SESSION_OWNERSHIP.get(state);
  if (!runtime) return targetId == null ? Object.freeze([]) : null;
  pruneOwnership(state, runtime);
  settleOwnership(state, runtime);
  if (targetId != null) return ownershipTargetSnapshot(targetId, runtime.byTarget.get(targetId));
  return ownershipSnapshot(runtime);
}

export function resetFirstSessionAttackerOwnership(state) {
  if (state && typeof state === 'object') FIRST_SESSION_OWNERSHIP.delete(state);
}

/** Damage-bearing actions are offensive regardless of their display/action id. */
export function isOffensiveActionDef(def) {
  if (!def || typeof def !== 'object') return false;
  const tags = Array.isArray(def.tags) ? def.tags : [];
  if (tags.some((tag) => tag === 'weapon' || tag === 'burst' || tag === 'attack' || tag === 'disable')) return true;
  return Array.isArray(def.effects) && def.effects.some((effect) => effect && effect.type === 'damage');
}

/**
 * Deterministic jurisdiction lookup. Helios deliberately owns a broad starter protection volume;
 * other lawful stations use at least their patrol ring. Pirate/outlaw stations provide no shield.
 */
export function protectedStationAt(state, entity) {
  if (!state || !entity || !entity.pos) return null;
  const substrate = stationSubstrateFor(state);
  const stations = substrate.slice;
  const sectorId = state.world && state.world.currentSectorId;
  if (sectorId === 'sector_helios_prime') {
    const origin = sectorGlobalOrigin(sectorId);
    const dx = entity.pos.x - origin.x;
    const dz = entity.pos.z - origin.z;
    if (dx * dx + dz * dz <= HELIOS_STARTER_PROTECTION_RADIUS_WU * HELIOS_STARTER_PROTECTION_RADIUS_WU) {
      // Before A07 the helios find ran over stationEntities output: the fresh-gather and
      // roster-walk lanes are alive-filtered per call, the ready-index lane is not. The
      // substrate records which lane it built from and reproduces that pick exactly.
      const helios = stations.find(
        (s) => s && (substrate.heliosUnfiltered || s.alive !== false)
          && (s && s.data && s.data.stationId || s && s.stationId) === 'station_helios') || null;
      return Object.freeze({
        stationId: 'station_helios',
        entityId: helios && helios.id != null ? helios.id : null,
        factionId: helios && (helios.factionId || helios.data && helios.data.factionId) || 'faction_scn',
        radius: HELIOS_STARTER_PROTECTION_RADIUS_WU,
      });
    }
  }
  for (const station of stations) {
    if (!station || station.alive === false || !station.pos) continue;
    // Jump-gate proxies are type=station with a lawful faction, but they are transit
    // infrastructure. Falling through to the numeric entity id minted a 600-WU sanctuary
    // around every gate.
    if (station.data && station.data.isGate) continue;
    const stationId = station.data && station.data.stationId || station.stationId || null;
    if (typeof stationId !== 'string' || !stationId) continue;
    const factionId = station.factionId || station.data && station.data.factionId || null;
    if (stationId !== 'station_helios' && !LAWFUL_STATION_FACTIONS.has(factionId)) continue;
    const rings = bubblesFor(station);
    const radius = stationId === 'station_helios'
      ? Math.max(HELIOS_STARTER_PROTECTION_RADIUS_WU, rings.patrol.radius)
      : Math.max(LAWFUL_STATION_PROTECTION_MIN, rings.patrol.radius);
    const dx = entity.pos.x - station.pos.x;
    const dz = entity.pos.z - station.pos.z;
    if (dx * dx + dz * dz > radius * radius) continue;
    return Object.freeze({
      stationId: String(stationId),
      entityId: station.id == null ? null : station.id,
      factionId,
      radius,
    });
  }
  return null;
}

/**
 * Shared station slice for one authoritative decision scope: a snapshot copy of the
 * stationEntities lane (membership and order), built once per (state identity, integer
 * tick, entityList identity+length, entityIndex identity+version, stations lane
 * version) instead of re-gathering the lane on every protectedStationAt call (once per
 * pilot per think on the live route). One module-level entry only: alternating states
 * simply rebuild, never serve another state's slice. The entry is {key fields, slice,
 * heliosUnfiltered}; heliosUnfiltered records a ready-but-not-fresh index lane (served
 * raw, not alive-filtered), mirroring stationEntities' branch order at build time.
 *
 * Only lane membership/order is cached. Every field check runs per call over the live
 * entity references in the slice — alive/pos/isGate/stationId/factionId and bubblesFor —
 * exactly as the uncached scan read them, so a producer's mid-tick field flip (a station
 * turning lawful, a gate/station id change, a death) is seen on the next call. Residual
 * divergence: a same-length, same-tick in-place roster swap bumping neither length nor
 * the stations lane version would serve the prior slice until the next tick/key change;
 * that shape has no live producer (core roster writes are push/swap-pop length changes
 * or lane-version-bumping index writes, both folded into the key; queryVersion is -1
 * when the index is not fresh, where tick+list identity+length carry the key). States
 * without an integer tick or an entityList array never cache: the slice is built fresh
 * per call, exactly the pre-A07 path. Nothing persisted; no RNG is drawn here.
 */
const stationSubstrateEntry = { current: null };

function stationSubstrateFor(state) {
  const tick = state && Number.isInteger(state.tick) ? state.tick : null;
  const list = state && Array.isArray(state.entityList) ? state.entityList : null;
  const cacheable = tick !== null && list !== null;
  const index = (state && state.entityIndex) || null;
  const indexVersion = entityIndexVersion(state);
  let laneVersion = -1;
  if (cacheable) {
    laneVersion = queryVersion(state, 'stations');
    const hit = stationSubstrateEntry.current;
    if (hit && hit.state === state && hit.tick === tick && hit.list === list
      && list.length === hit.listLength && hit.index === index && hit.indexVersion === indexVersion
      && hit.laneVersion === laneVersion) return hit;
  }
  // Mirrors stationEntities' branch order: fresh index gathers (alive-filtered), a ready
  // but not-fresh index serves its stations lane raw, everything else roster-walks.
  const heliosUnfiltered = !entityIndexFresh(state) && entityIndexReady(state)
    && !!(index && Array.isArray(index.stations));
  // stationEntities may return the shared stationScratch or the live index lane; copy now,
  // before any later call in this decision overwrites the borrowed array.
  const stations = stationEntities(state).slice();
  const entry = {
    state, tick, list, listLength: list ? list.length : -1, index, indexVersion,
    laneVersion, slice: stations, heliosUnfiltered,
  };
  if (cacheable) stationSubstrateEntry.current = entry;
  return entry;
}

function doctrinePhase(reason, doctrineId) {
  const prefix = `combat_doctrine:${doctrineId}:`;
  const text = String(reason || '');
  return text.startsWith(prefix) ? text.slice(prefix.length) : null;
}

const stationScratch = [];
function stationEntities(state) {
  if (!state) return [];
  if (entityIndexFresh(state)) return queryLane(state, 'stations', stationScratch);
  const index = state.entityIndex;
  if (entityIndexReady(state) && Array.isArray(index.stations)) return index.stations;
  const order = Array.isArray(state.entityList) ? 'list' : 'map';
  return queryLane(state, 'stations', stationScratch, order);
}

function inFirstSession(state, tick) {
  // Adventure's opening protection must not turn an arena swarm into two shooters
  // surrounded by spectators. Run waves own pressure; every firing check still applies.
  if (state?.run?.kind === 'survival' && state.run.phase !== 'inactive'
    && state.run.phase !== 'ended') return false;
  if (Number.isFinite(state && state.simTime)) return state.simTime < 10 * 60;
  return tick < FIRST_SESSION_DURATION_TICKS;
}

function ownershipRuntime(state) {
  let runtime = FIRST_SESSION_OWNERSHIP.get(state);
  if (!runtime) {
    runtime = { candidateTargetByActor: new Map(), byTarget: new Map(), seenActors: new Set() };
    FIRST_SESSION_OWNERSHIP.set(state, runtime);
  }
  return runtime;
}

// Called after the firing gate has verified the same eligibility fields and
// excluded dispatched responders. Only ships can own a slot, and an explicit
// hostility override still needs an independent live relation for ownership.
function claimFirstSessionAttackerOwnership(state, actor, target, hostilityChecked) {
  const runtime = ownershipRuntime(state);
  const candidates = runtime.candidateTargetByActor;
  const eligible = actor.type === 'ship' && (hostilityChecked || isHostileForAI(state, actor, target));
  if (!eligible || candidates.get(actor.id) !== target.id) {
    if (eligible) candidates.set(actor.id, target.id);
    else candidates.delete(actor.id);
    pruneOwnership(state, runtime);
    settleOwnership(state, runtime);
  }
  return eligible && runtime.byTarget.get(target.id)?.owners.includes(actor.id) === true;
}

function attackerDistance(state, id, target) {
  const actor = entityById(state, id);
  if (!actor?.pos || !target?.pos) return Infinity;
  const d = distance2(actor.pos, target.pos);
  return Number.isFinite(d) ? d : Infinity;
}

function settleOwnership(state, runtime) {
  // Published rows are copies. Reuse each target's candidates and two seats.
  const groups = runtime.byTarget;
  for (const slot of groups.values()) slot.candidates.length = 0;
  for (const [actorId, targetId] of runtime.candidateTargetByActor) {
    let slot = groups.get(targetId);
    if (!slot) groups.set(targetId, slot = { owners: [], candidates: [] });
    slot.candidates.push(actorId);
  }
  for (const [targetId, { candidates, owners }] of groups) {
    if (!candidates.length) {
      groups.delete(targetId);
      continue;
    }
    candidates.sort(compareEntityIds);
    for (let i = owners.length - 1; i >= 0; i--) {
      if (!candidates.includes(owners[i])) owners.splice(i, 1);
    }
    for (const id of candidates) {
      if (owners.length >= MAX_FIRST_SESSION_ATTACKERS) break;
      if (!owners.includes(id)) owners.push(id);
    }
    if (candidates.length > owners.length) {
      // Distances cannot change during arbitration. Refresh only a displaced
      // seat while preserving the first farthest owner on ties.
      const target = entityById(state, targetId);
      const distances = owners.map(id => attackerDistance(state, id, target));
      for (const id of candidates) {
        if (owners.includes(id)) continue;
        const challenger = attackerDistance(state, id, target);
        let farthest = 0;
        for (let i = 1; i < owners.length; i++) {
          if (distances[i] > distances[farthest]) farthest = i;
        }
        if (challenger * OWNER_DISPLACEMENT_HYSTERESIS < distances[farthest]) {
          owners[farthest] = id;
          distances[farthest] = challenger;
        }
      }
    }
  }
}

function missingEngagementField(ai) {
  if (!nonEmpty(ai.motive)) return 'motive';
  if (!nonEmpty(ai.engagementTrigger)) return 'engagementTrigger';
  if (!nonEmpty(ai.zoneId)) return 'zoneId';
  return nonEmpty(ai.approachTelegraph) ? null : 'approachTelegraph';
}

function ownershipEligible(state, actor, target) {
  if (!actor || !target || actor.id == null || target.id == null || actor.id === target.id) return false;
  if (actor.alive === false || target.alive === false || actor.type !== 'ship') return false;
  const ai = actor.data && actor.data.ai;
  if (!ai || ai.passive || ai.motiveSatisfied === true || ai.pirateDisengaged === true) return false;
  if (missingEngagementField(ai)) return false;
  if (!normalizeCombatDoctrineId(ai.combatDoctrineId)) return false;
  const windowS = Number(ai.noFireResponseWindowS);
  if (!Number.isFinite(windowS) || windowS < MIN_AI_RESPONSE_WINDOW_S) return false;
  if (normalizeRoe(ai.roe) === RulesOfEngagement.HOLD_FIRE) return false;
  if (!activityAllowsOffense(effectiveActivityForAI(ai))) return false;
  // Dispatched responders are never cap candidates: they fire outside the ownership system, so
  // registering them would only starve ambient attackers of slots the responders do not need.
  if (isDispatchedSecurityResponse(ai, target)) return false;
  return isHostileForAI(state, actor, target);
}

// An attacker slot is a *commitment to fire*, so candidacy follows the stack's own
// combat-ordered set (stack.js runs a doctrine for ENGAGE/FOCUS/TUG members only). A reserve
// posture — SCREEN, HOLD, REFORM, RETREAT — carries a target the ship watches, not a lane it
// can shoot: its doctrine is forgotten and the engagement gate already refuses it on
// doctrine_fire_window, so counting the objective's targetId can only starve a committed
// attacker of a slot the reserve member can never spend.
const COMMITTED_OBJECTIVE_KINDS = new Set([ObjectiveKind.ENGAGE, ObjectiveKind.FOCUS, ObjectiveKind.TUG]);

function committedTargetId(decision) {
  const doctrineTarget = decision && decision.combatDoctrine && decision.combatDoctrine.targetId;
  if (doctrineTarget != null) return doctrineTarget;
  const objective = decision && decision.directive && decision.directive.objective;
  if (objective && objective.targetId != null && COMMITTED_OBJECTIVE_KINDS.has(objective.kind)) {
    return objective.targetId;
  }
  // A blocked or idle action selection carries the target it *wanted*, not one it is flying —
  // only a started action is a de facto attack commitment worth an owner slot.
  const action = decision && decision.action;
  return action && action.actionId != null && action.targetId != null ? action.targetId : null;
}

function ownershipSnapshot(runtime) {
  const rows = [...runtime.byTarget.entries()]
    .sort((a, b) => compareEntityIds(a[0], b[0]))
    .map(([targetId, value]) => ownershipTargetSnapshot(targetId, value));
  return Object.freeze(rows);
}

function ownershipTargetSnapshot(targetId, value) {
  if (!value) return null;
  return Object.freeze({
    targetId,
    owners: Object.freeze(value.owners.slice()),
    waiting: Object.freeze(value.candidates.filter(id => !value.owners.includes(id))),
  });
}

function allowed() {
  return { ok: true, reason: 'authorized' };
}

// The attach receipt gives us a lookup hint before the first tether sample.
// Only the attachment owner can say whether that line is still live.
const pendingGrip = new WeakMap();

export function notePilotAttachment(state, event) {
  if (event?.actorId === state.playerId) pendingGrip.set(state, event.attachmentId);
}

export function pilotGrip(state) {
  return playerTetherLink(state, pendingGrip.get(state));
}

// Special encounters keep their own restraint and steering rules.
export function ordinarySwarmFighter(state, entity) {
  const d = entity?.data;
  return d?.runCohort === 'survival' && entity.type === 'ship' && entity.alive !== false
    && entity.id !== state.playerId && d.boss == null && d.runRole !== 'elite' && !d.nemesis && !d.missionTag;
}

export function playerGripsFighter(state, entity, link = pilotGrip(state)) {
  return !!link && link.targetId === entity?.id && ordinarySwarmFighter(state, entity)
    && (link.targetGeneration == null || link.targetGeneration === entity.occupantGeneration);
}

function denied(reason) {
  return { ok: false, reason };
}
