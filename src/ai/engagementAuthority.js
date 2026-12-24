import { entityIndexReady, entityIndexVersion } from '../core/entityIndexRead.js';
import { entityIndexFresh, queryLane, queryVersion } from '../core/entityQuery.js';
import { normalizeCombatDoctrineId } from './combatDoctrine.js';
import { shouldBlockForAdventureSense } from './adventureSenses.js';
import { normalizeFactionBehaviorProfile } from './factionBehavior.js';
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
import { isPlayerWanted } from '../systems/heat.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { ObjectiveKind, distance2, stableId } from './contracts.js';
import { resolveCapitalOpening } from '../combat/subsystems.js';
import { playerTetherLink } from '../combat/attachments.js';

const TICKS_PER_SECOND = 60;
export const MIN_AI_RESPONSE_WINDOW_S = 1;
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
// Ambient predation: unscripted team-1 pirates hunting manifested team-2 civilians. The director's
// cadenced evaluator (src/ai/ambientPredation.js) stamps these exact values; the relation below
// revalidates every one of them so the exception can never widen. Raid ids carry the `ambient:raid:`
// prefix so they can never collide with (or impersonate) a live scripted encounter id.
export const AMBIENT_RAID_ID_PREFIX = 'ambient:raid:';
export const AMBIENT_OBJECTIVE_KIND = 'ambient_manifest_raid';
export const AMBIENT_PREDATION_MOTIVE = 'ambient_cargo_raid';
export const AMBIENT_PREDATION_TRIGGER = 'ambient_manifest_predation';
export function isAmbientRaidId(value) {
  return typeof value === 'string' && value.startsWith(AMBIENT_RAID_ID_PREFIX);
}
const CERES_ACTIVITY_AMBUSH_ENCOUNTER_ID = 'ceres:activity:throughline-ambush';
const CERES_ACTIVITY_AMBUSH_ZONE_ID = 'zone_ceres_ambush';
const CERES_ACTIVITY_AMBUSH_HAULER_SLOT = 'ceres_ambush_loaded_hauler';
const CERES_ACTIVITY_AMBUSH_MARKER = 'ceresActivityAmbushPhase';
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
  wanted = isPlayerWanted(state),
  recentlyDamaged = false,
} = {}) {
  if (!state || !self || !target || self.alive === false || target.alive === false) return denied('actor_or_target_missing');
  if (self.id == null || target.id == null || self.id === target.id) return denied('invalid_target');
  const ai = self.data && self.data.ai;
  if (!ai || ai.passive) return denied('passive');
  if (self.data.runCohort === 'survival' && playerGripsFighter(state, self)) return denied('pilot_grip');
  if ((ai.predationTargetId != null || ai.predationStatus === 'active')
    && !isAuthorizedPredationRelation(state, self, target)
    && !isAuthorizedAmbientPredationRelation(state, self, target)) {
    return denied('predation_relation_stale');
  }
  if (normalizeRoe(ai.roe) === RulesOfEngagement.HOLD_FIRE) return denied('hold_fire');
  const factionBehavior = normalizeFactionBehaviorProfile(ai.factionPresenceDoctrine);
  if (targetIsDisabled(state, target) && factionBehavior && factionBehavior.destroyTarget === false) {
    return denied('target_disabled_nonlethal');
  }

  for (const key of ['motive', 'engagementTrigger', 'zoneId', 'approachTelegraph']) {
    if (!nonEmpty(ai[key])) return denied(key);
  }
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
    const senseCheck = shouldBlockForAdventureSense(state, self, target, {
      nowS: Number.isFinite(state.simTime) ? state.simTime : (tick / 60),
      recentlyDamaged,
    });
    if (senseCheck.blocked) return denied(senseCheck.sense === 'returning' ? 'adventure_returning' : 'adventure_unaware');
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
      || ((wanted || recentlyDamaged)
        && (ai.engagementTrigger === 'wanted_status' || ai.engagementTrigger === 'player_attack'))
    );
    const scenarioCounterplay = is47aScavengerCounterplayAuthorized(state, self, target)
      || isOnboardingRaidWingAuthorized(state, self, target);
    if (!lawfulEnforcement && !scenarioCounterplay) return denied('station_protection');
  }

  // A CONTROL-dispatched lawful response is an adjudicated escalation, not an opportunistic
  // threat: lawSecurity already sized the dispatch when the incident opened. The novice cap
  // exists to bound simultaneous ambient pressure, so wanted/self-defence lawful fire and every
  // hostile stay cap-bound — dispatched responders do not.
  if (inFirstSession(state, nowTick) && !isDispatchedSecurityResponse(ai, target)
    && !claimFirstSessionAttackerOwnership(state, self, target)) {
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
 * Authored Ceres Throughline ambush: the sprung zone cohort may treat the loaded
 * pocket hauler as a fire target. One-way (pirate → hauler) so the civilian flee
 * reflex does not get a new hostility oracle.
 */
export function isAuthorizedCeresAmbushPreyRelation(state, self, other) {
  if (!state || !self || !other || self === other) return false;
  if (self.alive === false || other.alive === false) return false;
  if (self.type !== 'ship' || other.type !== 'ship') return false;
  if (other.team !== 2) return false;
  if (other.data?.activityActorSlotId !== CERES_ACTIVITY_AMBUSH_HAULER_SLOT) return false;
  if (self.id === state.playerId || other.id === state.playerId) return false;

  const ai = self.data && self.data.ai;
  if (!ai || ai.passive === true) return false;
  if (ai.zoneId !== CERES_ACTIVITY_AMBUSH_ZONE_ID || ai.squadId !== CERES_ACTIVITY_AMBUSH_ZONE_ID) return false;
  if (ai[CERES_ACTIVITY_AMBUSH_MARKER] !== 'conflict') return false;
  if (normalizeRoe(ai.roe) === RulesOfEngagement.HOLD_FIRE) return false;

  const live = state.encounterDirector && state.encounterDirector.live
    && state.encounterDirector.live[CERES_ACTIVITY_AMBUSH_ENCOUNTER_ID];
  if (!live || live.phase !== 'conflict' || live.data?.ceresActivityAmbush !== true) return false;
  if (!Array.isArray(live.ids) || !live.ids.includes(self.id)) return false;

  const locked = (ai.activity && ai.activity.targetId != null)
    ? ai.activity.targetId
    : (self.data && self.data.combat && self.data.combat.targetId);
  return locked == null || locked === other.id;
}

/**
 * Target-specific authority for authored manifest-predation encounters (curtain convoy,
 * opening hauler raid).
 *
 * Team 2 remains neutral everywhere else. The relation is live only while the director owns the
 * exact encounter, exact raider entity, and exact manifest-carrier identity. Runtime Map identity,
 * stable role keys, drive/custody state, deadline, and leash are all re-read at the final gate so a
 * stale tactical frame or recycled numeric id cannot widen the exception.
 */
export function isAuthorizedPredationRelation(state, self, target) {
  if (!state || !self || !target || self === target || self.type !== 'ship' || target.type !== 'ship') return false;
  if (self.alive === false || target.alive === false || self.id == null || target.id == null) return false;
  if (target.id === state.playerId || target.team !== 2) return false;
  if (entityById(state, self.id) !== self || entityById(state, target.id) !== target) return false;

  const selfData = self.data;
  const targetData = target.data;
  const ai = selfData && selfData.ai;
  const targetAi = targetData && targetData.ai;
  if (!ai || ai.passive === true || ai.predationStatus !== 'active') return false;
  if (selfData.predationRole !== 'raider' || targetData?.predationRole !== 'manifest_carrier') return false;
  if (ai.encounterRole !== 'raider' || targetAi?.encounterRole !== 'hauler') return false;
  if (ai.motive !== 'cargo_raid' || ai.engagementTrigger !== 'manifest_predation') return false;
  if (ai.motiveSatisfied === true || ai.pirateDisengaged === true) return false;

  const encounterId = selfData.predationEncounterId;
  const identityKey = targetData.predationIdentityKey;
  if (!nonEmpty(encounterId) || !nonEmpty(identityKey)) return false;
  if (targetData.predationEncounterId !== encounterId
    || ai.encounterId !== encounterId || targetAi?.encounterId !== encounterId) return false;
  if (ai.predationTargetId !== target.id || ai.predationTargetIdentityKey !== identityKey) return false;

  const live = state.encounterDirector && state.encounterDirector.live
    && state.encounterDirector.live[encounterId];
  // The authorized shapes are the encounters that wire a designated raider through the
  // freight-custody stack: the cold-open curtain convoy and the hot opening hauler raid.
  if (!live || live.phase === 'done' || live.id !== encounterId
    || (live.shapeId !== 'curtain_convoy' && live.shapeId !== 'opening_hauler_raid')) return false;
  if (live.data?.predationStatus !== 'active'
    || live.data.predationRaiderId !== self.id
    || live.data.predationTargetId !== target.id
    || live.data.predationTargetIdentityKey !== identityKey) return false;
  if (live.roles?.[self.id] !== 'raider' || live.roles?.[target.id] !== 'hauler') return false;

  const sectorId = state.world && state.world.currentSectorId;
  if (!nonEmpty(sectorId) || live.sectorId !== sectorId
    || ai.sectorId !== sectorId || targetAi?.sectorId !== sectorId) return false;
  if (targetIsDisabled(state, target) || !manifestRemainsWithCarrier(target)) return false;

  const objective = ai.predationObjective;
  const nowTick = Number.isInteger(state.tick) ? state.tick : 0;
  if (!objective || objective.kind !== 'interdict_manifest'
    || objective.encounterId !== encounterId
    || objective.targetId !== target.id
    || objective.targetIdentityKey !== identityKey
    || !Number.isInteger(objective.deadlineTick)
    || nowTick > objective.deadlineTick) return false;
  if (Number.isFinite(live.data.predationDeadlineAt)
    && Number.isFinite(state.simTime)
    && state.simTime > live.data.predationDeadlineAt) return false;

  const leash = Number(ai.predationLeashRadius);
  if (!Number.isFinite(leash) || leash <= 0 || !self.pos || !target.pos) return false;
  const dx = self.pos.x - target.pos.x;
  const dz = self.pos.z - target.pos.z;
  return Number.isFinite(dx) && Number.isFinite(dz) && dx * dx + dz * dz <= leash * leash;
}

/**
 * Ambient counterpart to isAuthorizedPredationRelation: a director-assigned pirate stalking or
 * raiding a manifested civilian hauler. The raider's complete hostility set is the bound victim
 * while `telegraph`/`active` — it cannot peel onto the player or other neutrals. Runtime identity,
 * manifest custody, deadline, sector, and leash are all re-read here so a stale frame or recycled
 * id fails closed.
 */
export function isAuthorizedAmbientPredationRelation(state, self, target) {
  if (!state || !self || !target || self === target || self.type !== 'ship' || target.type !== 'ship') return false;
  if (self.alive === false || target.alive === false || self.id == null || target.id == null) return false;
  if (target.id === state.playerId || target.team !== 2) return false;
  if (entityById(state, self.id) !== self || entityById(state, target.id) !== target) return false;

  const selfData = self.data;
  const targetData = target.data;
  const ai = selfData && selfData.ai;
  const targetAi = targetData && targetData.ai;
  if (!ai || ai.passive === true || ai.lawful === true) return false;
  if (ai.predationStatus !== 'telegraph' && ai.predationStatus !== 'active') return false;
  if (selfData.predationRole !== 'raider' || !targetData || targetData.predationRole !== 'manifest_carrier') return false;
  if (ai.motive !== AMBIENT_PREDATION_MOTIVE || ai.engagementTrigger !== AMBIENT_PREDATION_TRIGGER) return false;
  if (ai.motiveSatisfied === true || ai.pirateDisengaged === true) return false;
  if (targetAi && targetAi.lawful === true) return false;

  const raidId = selfData.predationEncounterId;
  const identityKey = targetData.predationIdentityKey;
  if (!isAmbientRaidId(raidId) || !nonEmpty(identityKey)) return false;
  if (targetData.predationEncounterId !== raidId) return false;
  if (ai.predationTargetId !== target.id || ai.predationTargetIdentityKey !== identityKey) return false;

  const objective = ai.predationObjective;
  const nowTick = Number.isInteger(state.tick) ? state.tick : 0;
  if (!objective || objective.kind !== AMBIENT_OBJECTIVE_KIND
    || objective.raidId !== raidId
    || objective.targetId !== target.id
    || objective.targetIdentityKey !== identityKey
    || !nonEmpty(objective.manifestId)
    || !Number.isInteger(objective.deadlineTick)
    || nowTick > objective.deadlineTick) return false;

  const manifest = targetData.cargoManifest;
  if (!manifest || manifest.manifestId !== objective.manifestId
    || !Array.isArray(manifest.lines)
    || !manifest.lines.some((line) => line && nonEmpty(line.commodityId) && Number(line.qty) > 0)) {
    return false;
  }
  if (targetIsDisabled(state, target)) return false;

  const sectorId = state.world && state.world.currentSectorId;
  if (!nonEmpty(sectorId) || sectorId === 'sector_ceres_belt' || ai.sectorId !== sectorId) return false;

  const leash = Number(ai.predationLeashRadius);
  if (!Number.isFinite(leash) || leash <= 0 || !self.pos || !target.pos) return false;
  const dx = self.pos.x - target.pos.x;
  const dz = self.pos.z - target.pos.z;
  return Number.isFinite(dx) && Number.isFinite(dz) && dx * dx + dz * dz <= leash * leash;
}

// During a synchronous sensor gather, two ordinary members of this team
// cannot be hostile. Any side with an exception still needs the pair oracle.
// Final weapons authorization always reads the live relation independently.
export function unopposedTeam(entity) {
  const data = entity.data, ai = data?.ai;
  if (entity.id == null || data?.strangeLit || data?.onboardingRaidWing
      || data?.predationRole === 'raider' || ai?.zoneId === CERES_ACTIVITY_AMBUSH_ZONE_ID
      || ai?.securityTargetId != null || ai?.retaliationTargetId != null
      || ai?.factionPresenceDoctrine?.firstFire) return null;
  return entity.team;
}

/** Fresh hostility oracle for tactical perception and final execution authority. */
export function isHostileForAI(state, self, other) {
  if (!self || !other || self.team == null || other.team == null) return false;
  if (self.id === other.id) return false;

  // Avoid `|| {}` — empty-object fallback allocated on every miss and still paid property reads.
  const selfData = self.data;
  const otherData = other.data;
  const selfAi = selfData ? selfData.ai : null;
  const otherAi = otherData ? otherData.ai : null;

  // A flare drum alight (systems/strangeCargo.js): nobody with a gun can leave it alone.
  if (otherData && otherData.strangeLit === true) return self.id !== (state && state.playerId);

  // The pilot said it on the hail and is stopping: the law holds its fire until that hold ends.
  if (state?.lawSecurity?.playerSurrender?.asked === true
    && state.lawSecurity.playerSurrender.phase === 'holding'
    && ((other.id === state.playerId && selfAi?.lawful) || (self.id === state.playerId && otherAi?.lawful))) return false;

  // X-02 v4: the Claim Jumper's wing is authorized against the player while its raid beat is
  // live — without this, engagementAuthority refuses every shot 'target_not_hostile'.
  if (selfData && selfData.onboardingRaidWing === true
    && state?.onboarding?.raid?.active && !state?.onboarding?.raid?.wingDone
    && other.id === state.playerId) return true;

  // An authored predation role owns this actor's complete automatic hostility set while it is
  // standing by, telegraphing, or active. Existing retaliation/security flags must not let the
  // same raider peel off onto the player or another neutral before the bounded objective clears.
  // Ambient raids dispatch on their `ambient:raid:` id / objective kind into their own relation —
  // scripted raiders (encounter-owned) keep the authored relation untouched. A raider the player
  // has actually damaged no longer sits in this branch: encounterDirector strips the binding and
  // stamps ordinary self-defense retaliation when the hit lands.
  if (selfData && selfData.predationRole === 'raider') {
    const predationStatus = selfAi && selfAi.predationStatus;
    if (predationStatus === 'standby'
      || predationStatus === 'telegraph'
      || predationStatus === 'active') {
      if (isAmbientRaidId(selfData.predationEncounterId)
        || (selfAi && selfAi.predationObjective && selfAi.predationObjective.kind === AMBIENT_OBJECTIVE_KIND)) {
        return isAuthorizedAmbientPredationRelation(state, self, other);
      }
      return isAuthorizedPredationRelation(state, self, other);
    }
  }
  // Throughline ambush prey is a civilian hauler. Team 2 is otherwise never hostile, so the
  // sprung cohort would close to contact and never get a fire bit. This is the only sanctioned
  // pirate→loaded-hauler hostility path, and only while the authored encounter is in conflict.
  // Gate on team + authored zone before the deep relation (most pairs never qualify).
  if (other.team === 2
    && selfAi
    && selfAi.zoneId === CERES_ACTIVITY_AMBUSH_ZONE_ID
    && isAuthorizedCeresAmbushPreyRelation(state, self, other)) {
    return true;
  }
  // A named incident target outranks the coarse team number. This is the only sanctioned
  // same-team hostility path: lawful patrol response or direct self-defense, both explicit and
  // inspectable. It prevents team 1 from making patrols blind to team-1 raiders.
  if (selfAi) {
    if (selfAi.lawful && selfAi.securityTargetId === other.id) return true;
    if (selfAi.retaliationTargetId === other.id) return true;
    if (selfAi.factionPresenceDoctrine && hasFactionFirstFireAuthority(self, selfAi, other)) {
      return true;
    }
  }
  if (otherAi) {
    if (otherAi.lawful && otherAi.securityTargetId === self.id) return true;
    if (otherAi.retaliationTargetId === self.id) return true;
    if (otherAi.factionPresenceDoctrine && hasFactionFirstFireAuthority(other, otherAi, self)) {
      return true;
    }
  }
  if (self.team === other.team) return false;

  const playerId = state && state.playerId;
  const selfIsPlayer = playerId != null && self.id === playerId;
  const otherIsPlayer = playerId != null && other.id === playerId;
  // Team 0 is the player flight (player + wingmen). Lawful WANTED gating must cover the whole
  // flight — wingmen share the player's team but not the playerId, so id-only checks left them
  // exposed to team-mismatch hostility while the clean player was ignored.
  if (selfIsPlayer) return lawfulAwareHostileToPlayer(other, self.team, state);
  if (otherIsPlayer) return lawfulAwareHostileToPlayer(self, other.team, state);
  // The fold is the player's category error, not the sector's. Wingmen and civilians
  // do not inherit it; the player already answered above.
  if ((selfData && selfData.foldAberrant) || (otherData && otherData.foldAberrant)) return false;
  // The pack is there for the pilot. A harmless ship crossing the arena (the Gold Wasp) is not a target.
  if (selfData && selfData.runCohort === 'survival' && otherData && otherData.nonHostile === true) return false;
  const selfIsPlayerSide = self.team === 0;
  const otherIsPlayerSide = other.team === 0;

  if ((selfAi && selfAi.passive) || (otherAi && otherAi.passive)
    || self.team === 2 || other.team === 2) return false;
  if (selfAi && selfAi.lawful && otherIsPlayerSide) {
    return isPlayerWanted(state) && !acceptedPlayerSurrenderCovers(state);
  }
  if (otherAi && otherAi.lawful && selfIsPlayerSide) {
    return isPlayerWanted(state) && !acceptedPlayerSurrenderCovers(state);
  }
  return self.team !== other.team;
}

function hasFactionFirstFireAuthority(actor, ai, target) {
  if (!actor || !target || !ai || ai.passive) return false;
  const targetFaction = target.factionId;
  if (typeof targetFaction !== 'string' || !targetFaction) return false;
  const doctrine = ai.factionPresenceDoctrine;
  if (!doctrine || doctrine.firstFire !== true) return false;
  const profile = normalizeFactionBehaviorProfile(doctrine);
  return !!profile && profile.firstFire === true
    && profile.firstFireAgainst.includes(targetFaction);
}

function targetIsDisabled(state, target) {
  if (!target || target.alive === false) return true;
  if (target.disabled === true) return true;
  const runtime = state && state.combat && state.combat.entities
    && state.combat.entities[String(target.id)];
  return !!(runtime && runtime.capabilities && runtime.capabilities.drive === false);
}

function manifestRemainsWithCarrier(target) {
  const data = target && target.data;
  const manifest = data && data.cargoManifest;
  if (!manifest || !nonEmpty(manifest.manifestId) || !Array.isArray(manifest.lines)) return false;
  if (!manifest.lines.some((line) => line && nonEmpty(line.commodityId) && Number(line.qty) > 0)) return false;
  const custody = data.freightCustody;
  if (!custody) return true;
  return custody.status === 'carrier'
    && custody.carrierId === target.id
    && custody.carrierIdentityKey === data.predationIdentityKey;
}

/**
 * Reconcile deterministic two-slot attacker ownership from the complete tactical decision batch.
 * Slots describe commitment to a hostile target, not a transient weapon bit: ingress, cooldown,
 * reform, and non-burst offensive actions all retain ownership until the actor or target becomes
 * ineligible. Existing owners are never pre-empted; stable-id overflow promotes on release.
 */
export function refreshFirstSessionAttackerOwnership(state, decisions = []) {
  if (!state || typeof state !== 'object') return Object.freeze([]);
  const tick = Number.isInteger(state.tick) ? state.tick : 0;
  if (!inFirstSession(state, tick)) {
    FIRST_SESSION_OWNERSHIP.delete(state);
    return Object.freeze([]);
  }
  const runtime = ownershipRuntime(state);
  const batch = Array.isArray(decisions) ? decisions : [];
  const seenActors = new Set();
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
  reconcileOwnership(state, runtime);
  return ownershipSnapshot(runtime);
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
  let changed = false;
  for (const [actorId, targetId] of runtime.candidateTargetByActor) {
    const actor = entityById(state, actorId);
    const target = entityById(state, targetId);
    if (ownershipEligible(state, actor, target)) continue;
    runtime.candidateTargetByActor.delete(actorId);
    changed = true;
  }
  // No new candidates enter between decision batches. Preserve the already-sorted owner/waiting
  // slots unless a live eligibility change actually removed a candidate.
  if (changed) reconcileOwnership(state, runtime);
  return runtime.byTarget.size;
}

export function inspectFirstSessionAttackerOwnership(state, targetId = null) {
  const runtime = state && FIRST_SESSION_OWNERSHIP.get(state);
  if (!runtime) return targetId == null ? Object.freeze([]) : null;
  reconcileOwnership(state, runtime);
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
    runtime = { candidateTargetByActor: new Map(), byTarget: new Map() };
    FIRST_SESSION_OWNERSHIP.set(state, runtime);
  }
  return runtime;
}

function claimFirstSessionAttackerOwnership(state, actor, target) {
  const prepared = FIRST_SESSION_OWNERSHIP.get(state);
  if (prepared?.candidateTargetByActor.get(actor?.id) === target?.id) {
    if (!ownershipEligible(state, actor, target)) {
      prepared.candidateTargetByActor.delete(actor.id);
      reconcileOwnership(state, prepared);
      return false;
    }
    const targetState = prepared.byTarget.get(target.id);
    // refreshFirstSessionAttackerOwnership/maintainFirstSessionAttackerOwnership already settled
    // this exact batch. Do not rebuild every target map once per firing actor in the same tick.
    return !!targetState && targetState.owners.includes(actor.id);
  }
  const runtime = ownershipRuntime(state);
  if (!ownershipEligible(state, actor, target)) {
    if (actor && actor.id != null) runtime.candidateTargetByActor.delete(actor.id);
    reconcileOwnership(state, runtime);
    return false;
  }
  runtime.candidateTargetByActor.set(actor.id, target.id);
  reconcileOwnership(state, runtime);
  const targetState = runtime.byTarget.get(target.id);
  return !!targetState && targetState.owners.includes(actor.id);
}

function reconcileOwnership(state, runtime) {
  for (const [actorId, targetId] of runtime.candidateTargetByActor) {
    const actor = entityById(state, actorId);
    const target = entityById(state, targetId);
    if (!ownershipEligible(state, actor, target)) runtime.candidateTargetByActor.delete(actorId);
  }

  const candidatesByTarget = new Map();
  for (const [actorId, targetId] of runtime.candidateTargetByActor) {
    let ids = candidatesByTarget.get(targetId);
    if (!ids) {
      ids = [];
      candidatesByTarget.set(targetId, ids);
    }
    ids.push(actorId);
  }
  for (const ids of candidatesByTarget.values()) ids.sort(compareStableIds);

  // Deleting the entry currently being visited is safe for a Map iterator: it advances to the
  // next surviving entry, and no entry is added during this pass, so no key clone is needed.
  for (const targetId of runtime.byTarget.keys()) {
    if (!candidatesByTarget.has(targetId)) runtime.byTarget.delete(targetId);
  }
  for (const [targetId, candidates] of candidatesByTarget) {
    const previous = runtime.byTarget.get(targetId) || { owners: [], waiting: [] };
    const candidateSet = new Set(candidates);
    const target = entityById(state, targetId);
    const distanceOf = (id) => {
      const actor = entityById(state, id);
      if (!actor || !actor.pos || !target || !target.pos) return Infinity;
      const d = distance2(actor.pos, target.pos);
      return Number.isFinite(d) ? d : Infinity;
    };
    const owners = previous.owners.filter((id) => candidateSet.has(id));
    // Fill free seats in one walk over the sorted candidates, skipping retained owners. This
    // promotes the same waiters, in the same order, as filtering a provisional queue and shifting.
    for (const id of candidates) {
      if (owners.length >= MAX_FIRST_SESSION_ATTACKERS) break;
      if (!owners.includes(id)) owners.push(id);
    }
    // The cap bounds simultaneous threat, so a committed attacker parked far beyond reach must not
    // starve one already pressing the target — a markedly closer waiter displaces the farthest
    // incumbent. The hysteresis keeps ordinary engagements (similar ranges) on stable order.
    for (const id of candidates) {
      if (owners.includes(id)) continue;
      const challengerDistance = distanceOf(id);
      let farthestId = null;
      let farthestIndex = -1;
      let farthestDistance = -Infinity;
      for (let ownerIndex = 0; ownerIndex < owners.length; ownerIndex++) {
        const ownerId = owners[ownerIndex];
        const d = distanceOf(ownerId);
        if (d > farthestDistance) { farthestDistance = d; farthestId = ownerId; farthestIndex = ownerIndex; }
      }
      if (farthestId != null && challengerDistance * OWNER_DISPLACEMENT_HYSTERESIS < farthestDistance) {
        // `owners` is this reconciliation's freshly filtered array, never `previous.owners`, so
        // replacing the slot cannot mutate an earlier published owners list.
        owners[farthestIndex] = id;
      }
    }
    const ownerSet = new Set(owners);
    runtime.byTarget.set(targetId, {
      owners,
      waiting: candidates.filter((id) => !ownerSet.has(id)),
    });
  }
}

function ownershipEligible(state, actor, target) {
  if (!actor || !target || actor.id == null || target.id == null || actor.id === target.id) return false;
  if (actor.alive === false || target.alive === false || actor.type !== 'ship') return false;
  const ai = actor.data && actor.data.ai;
  if (!ai || ai.passive || ai.motiveSatisfied === true || ai.pirateDisengaged === true) return false;
  if (!nonEmpty(ai.motive) || !nonEmpty(ai.engagementTrigger) || !nonEmpty(ai.zoneId) || !nonEmpty(ai.approachTelegraph)) return false;
  if (!normalizeCombatDoctrineId(ai.combatDoctrineId)) return false;
  if (!Number.isFinite(Number(ai.noFireResponseWindowS)) || Number(ai.noFireResponseWindowS) < MIN_AI_RESPONSE_WINDOW_S) return false;
  if (normalizeRoe(ai.roe) === RulesOfEngagement.HOLD_FIRE) return false;
  if (!activityAllowsOffense(effectiveActivityForAI(ai))) return false;
  // Dispatched responders are never cap candidates: they fire outside the ownership system, so
  // registering them would only starve ambient attackers of slots the responders do not need.
  if (isDispatchedSecurityResponse(ai, target)) return false;
  return isHostileForAI(state, actor, target);
}

function isDispatchedSecurityResponse(ai, target) {
  return !!(ai && ai.lawful === true
    && ai.engagementTrigger === 'security_response'
    && ai.securityTargetId != null
    && target && target.id != null
    && ai.securityTargetId === target.id);
}

/**
 * NXI-056 — the parent settlement identity for an accepted player surrender. A lawful
 * observer arriving late validates this disposition instead of reopening the surrendered
 * lot as a fresh accusation. It counts only while custody is `accepted` AND carries its
 * cause identity — a provisional or malformed hold suppresses nothing. The hold is
 * session-scoped like the rest of the surrender state; settling the bill clears the sheet
 * itself, and a genuinely new cause reopens engagement through the normal authority (a
 * dispatch mark, retaliation, faction aggro), not through this read.
 */
function acceptedPlayerSurrenderCovers(state) {
  const hold = state && state.lawSecurity && state.lawSecurity.playerSurrender;
  return !!(hold && hold.phase === 'accepted' && nonEmpty(hold.causeId));
}

/**
 * `isHostileToPlayer`'s lawful line is a dispatch mark OR the WANTED sheet OR declared
 * faction aggro. The accepted surrender disposition covers the sheet term alone — the
 * surrendered lot — so a second lawful observer evaluating the same freight does not
 * reopen it. The mark and aggro terms are causes outside the lot and keep their answer.
 * Every early-out in the scanner's oracle (passive, same team, team 2) is preserved by
 * reading its answer first.
 */
function lawfulAwareHostileToPlayer(observer, playerTeam, state) {
  const base = isHostileToPlayer(observer, playerTeam, state);
  if (!base || !acceptedPlayerSurrenderCovers(state)) return base;
  const ai = observer && observer.data && observer.data.ai;
  if (!ai || ai.lawful !== true) return base;
  const playerId = state && state.playerId;
  if (ai.securityTargetId === playerId) return true;
  const standing = state.factions && observer.factionId != null
    ? state.factions[observer.factionId]
    : null;
  return !!(standing && standing.aggro === true);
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

function entityById(state, id) {
  if (id == null || !state) return null;
  if (state.entities && typeof state.entities.get === 'function') return state.entities.get(id) || null;
  return Array.isArray(state.entityList) ? state.entityList.find((entity) => entity && entity.id === id) || null : null;
}

function ownershipSnapshot(runtime) {
  const rows = [...runtime.byTarget.entries()]
    .sort((a, b) => compareStableIds(a[0], b[0]))
    .map(([targetId, value]) => ownershipTargetSnapshot(targetId, value));
  return Object.freeze(rows);
}

function ownershipTargetSnapshot(targetId, value) {
  if (!value) return null;
  return Object.freeze({
    targetId,
    owners: Object.freeze(value.owners.slice()),
    waiting: Object.freeze(value.waiting.slice()),
  });
}

function compareStableIds(a, b) {
  const an = Number(a);
  const bn = Number(b);
  if (Number.isFinite(an) && Number.isFinite(bn) && an !== bn) return an - bn;
  return stableId(a).localeCompare(stableId(b));
}

function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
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
