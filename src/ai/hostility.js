// Live target relations are shared by targeting, perception and combat.
// Firing still requires the execution checks in engagementAuthority.
import { RulesOfEngagement, normalizeRoe } from './doctrine.js';
import { validFactionBehaviorProfile } from './factionBehavior.js';
import { wantedForEnforcement } from '../systems/heatReadModel.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';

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
 * The opening hauler raid is staged inside Helios's ring, in front of a new pilot. Its raiders are
 * exempt from the ring only while that one raid is being fought, and only as members of its cast.
 */
export function openingRaidRaider(state, self) {
  const id = self?.data?.ai?.encounterId;
  const live = id == null ? null : state?.encounterDirector?.live?.[id];
  return live?.shapeId === 'opening_hauler_raid' && live.phase === 'conflict'
    && state.world?.currentSectorId === 'sector_helios_prime'
    && live.roles?.[self.id] === 'raider' ? live : null;
}

/** They may shoot the hauler they came for, and the pilot only once the pilot has taken a hand in it. */
export function isOpeningRaidAuthorized(state, self, target) {
  const live = openingRaidRaider(state, self);
  if (!live || !target) return false;
  if (live.roles[target.id] === 'hauler') return true;
  return target.id === state.playerId && Number.isFinite(live.data?.physicalEscape?.intervenedAt);
}

// Final fire authorization reads both live occupants and their shared binding.
// Return the existing objective to keep the two raid-specific gates allocation-free.
function liveRaidObjective(state, self, target, kind) {
  if (!state || self?.type !== 'ship' || target?.type !== 'ship' || self === target) return null;
  if (self.alive === false || target.alive === false || self.id == null || target.id == null) return null;
  if (target.id === state.playerId || target.team !== 2) return null;
  if (entityById(state, self.id) !== self || entityById(state, target.id) !== target) return null;
  const ai = self.data?.ai, cargo = target.data;
  if (!ai || ai.passive === true || ai.motiveSatisfied === true || ai.pirateDisengaged === true
    || self.data.predationRole !== 'raider' || cargo?.predationRole !== 'manifest_carrier') return null;
  const key = cargo.predationIdentityKey, objective = ai.predationObjective;
  if (!nonEmpty(key) || cargo.predationEncounterId !== self.data.predationEncounterId
    || ai.predationTargetId !== target.id || ai.predationTargetIdentityKey !== key
    || objective?.kind !== kind || objective.targetId !== target.id || objective.targetIdentityKey !== key) return null;
  const sector = state.world?.currentSectorId;
  const tick = Number.isInteger(state.tick) ? state.tick : 0;
  if (!nonEmpty(sector) || ai.sectorId !== sector || !Number.isInteger(objective.deadlineTick)
    || tick > objective.deadlineTick || targetIsDisabled(state, target)) return null;
  const leash = Number(ai.predationLeashRadius);
  if (!Number.isFinite(leash) || leash <= 0 || !self.pos || !target.pos) return null;
  const dx = self.pos.x - target.pos.x, dz = self.pos.z - target.pos.z;
  return Number.isFinite(dx) && Number.isFinite(dz) && dx * dx + dz * dz <= leash * leash ? objective : null;
}

// Authored raids require the exact live encounter and physical custody roles.
export function isAuthorizedPredationRelation(state, self, target) {
  const objective = liveRaidObjective(state, self, target, 'interdict_manifest');
  if (!objective) return false;
  const ai = self.data.ai, hauler = target.data.ai, id = self.data.predationEncounterId;
  if (!nonEmpty(id) || objective.encounterId !== id || ai.encounterId !== id || hauler?.encounterId !== id
    || ai.predationStatus !== 'active' || ai.encounterRole !== 'raider' || hauler.encounterRole !== 'hauler'
    || ai.motive !== 'cargo_raid' || ai.engagementTrigger !== 'manifest_predation') return false;
  const live = state.encounterDirector?.live?.[id];
  if (!live || live.phase === 'done' || live.id !== id
    || (live.shapeId !== 'curtain_convoy' && live.shapeId !== 'opening_hauler_raid')
    || live.sectorId !== ai.sectorId || hauler.sectorId !== ai.sectorId
    || live.roles?.[self.id] !== 'raider' || live.roles?.[target.id] !== 'hauler') return false;
  const data = live.data;
  if (data?.predationStatus !== 'active' || data.predationRaiderId !== self.id
    || data.predationTargetId !== target.id || data.predationTargetIdentityKey !== objective.targetIdentityKey
    || (Number.isFinite(data.predationDeadlineAt) && Number.isFinite(state.simTime)
      && state.simTime > data.predationDeadlineAt)) return false;
  return manifestRemainsWithCarrier(target);
}

// Ambient pirates can threaten only their assigned civilian, never a lawful
// participant or a Ceres carrier, and the original manifest must still be aboard.
export function isAuthorizedAmbientPredationRelation(state, self, target) {
  const objective = liveRaidObjective(state, self, target, AMBIENT_OBJECTIVE_KIND);
  if (!objective) return false;
  const ai = self.data.ai, id = self.data.predationEncounterId;
  if (!isAmbientRaidId(id) || objective.raidId !== id || ai.sectorId === 'sector_ceres_belt'
    || ai.lawful === true || target.data.ai?.lawful === true
    || (ai.predationStatus !== 'telegraph' && ai.predationStatus !== 'active')
    || ai.motive !== AMBIENT_PREDATION_MOTIVE || ai.engagementTrigger !== AMBIENT_PREDATION_TRIGGER) return false;
  const manifest = target.data.cargoManifest;
  return nonEmpty(objective.manifestId) && manifest?.manifestId === objective.manifestId
    && hasManifestGoods(manifest);
}

// During a synchronous sensor gather, two ordinary members of this team
// cannot be hostile. Any side with an exception still needs the pair oracle.
// Final weapons authorization always reads the live relation independently.
export function unopposedTeam(entity) {
  // Teamless debris is always neutral. Reserve null for scripted relations
  // so a wing can bypass both rule scans for every pair with a neutral body.
  if (entity.team == null) return undefined;
  const data = entity.data, ai = data?.ai;
  if (entity.id == null || data?.strangeLit || data?.onboardingRaidWing
      || data?.predationRole === 'raider' || ai?.encounterRole === 'raider' || ai?.zoneId === CERES_ACTIVITY_AMBUSH_ZONE_ID
      || ai?.securityTargetId != null || ai?.retaliationTargetId != null
      || ai?.factionPresenceDoctrine?.firstFire) return null;
  return entity.team;
}

/** Fresh hostility oracle for tactical perception and final execution authority. */
export function isHostileForAI(state, self, other) {
  const selfTeam = self?.team, otherTeam = other?.team;
  if (selfTeam == null || otherTeam == null) return false;
  if (self.id === other.id) return false;

  // Avoid `|| {}` — empty-object fallback allocated on every miss and still paid property reads.
  const selfData = self.data;
  const otherData = other.data;
  const selfAi = selfData ? selfData.ai : null;
  const otherAi = otherData ? otherData.ai : null;

  // A flare drum alight (systems/strangeCargo.js): nobody with a gun can leave it alone.
  if (otherData && otherData.strangeLit === true) return self.id !== (state && state.playerId);

  // The pilot said it on the hail and is stopping: the law holds its fire until that hold ends.
  if (holdingSurrender(state)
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
  // The opening raid's crew came for the barge. They fight back against the law and whoever shoots
  // them, and everybody else is traffic: wanting a passer-by or a pilot they may not shoot kept the
  // whole wing circling with its guns shut.
  if (selfAi && selfAi.encounterRole === 'raider' && openingRaidRaider(state, self)
      && !(otherAi && otherAi.lawful) && selfAi.retaliationTargetId !== other.id) {
    return isOpeningRaidAuthorized(state, self, other);
  }
  // Throughline ambush prey is a civilian hauler. Team 2 is otherwise never hostile, so the
  // sprung cohort would close to contact and never get a fire bit. This is the only sanctioned
  // pirate→loaded-hauler hostility path, and only while the authored encounter is in conflict.
  // Gate on team + authored zone before the deep relation (most pairs never qualify).
  if (otherTeam === 2
    && selfAi
    && selfAi.zoneId === CERES_ACTIVITY_AMBUSH_ZONE_ID
    && isAuthorizedCeresAmbushPreyRelation(state, self, other)) {
    return true;
  }
  // A named incident target outranks the coarse team number. This is the only sanctioned
  // same-team hostility path: lawful patrol response or direct self-defense, both explicit and
  // inspectable. It prevents team 1 from making patrols blind to team-1 raiders.
  if (incidentTarget(selfAi, other) || incidentTarget(otherAi, self)) return true;
  if (selfTeam === otherTeam) return false;

  const playerId = state && state.playerId;
  const selfIsPlayer = playerId != null && self.id === playerId;
  const otherIsPlayer = playerId != null && other.id === playerId;
  // Team 0 is the player flight (player + wingmen). Lawful WANTED gating must cover the whole
  // flight — wingmen share the player's team but not the playerId, so id-only checks left them
  // exposed to team-mismatch hostility while the clean player was ignored.
  if (selfIsPlayer) return isHostileToPlayer(other, selfTeam, state, true);
  if (otherIsPlayer) return isHostileToPlayer(self, otherTeam, state, true);
  return nonPlayerHostility(state, selfTeam, otherTeam, selfData, otherData);
}

// A wing has already checked both hulls for scripted hostility exceptions.
// Player relations still need the surrender and WANTED rules above. A cloak
// callback discards the whole projection before another pair can use it.
export function projectedHostility(state, self, other, selfTeam, otherTeam) {
  if (selfTeam === undefined || otherTeam === undefined) return false;
  if (selfTeam === null || otherTeam === null) return isHostileForAI(state, self, other);
  if (selfTeam === otherTeam || self.id === other.id) return false;
  if (self.id === state.playerId) return projectedPlayerHostility(state, other, selfTeam);
  if (other.id === state.playerId) return projectedPlayerHostility(state, self, otherTeam);
  return nonPlayerHostility(state, selfTeam, otherTeam, self.data, other.data);
}

function holdingSurrender(state) {
  const hold = state?.lawSecurity?.playerSurrender;
  return hold?.asked === true && hold.phase === 'holding';
}

function projectedPlayerHostility(state, observer, playerTeam) {
  if (holdingSurrender(state) && observer.data?.ai?.lawful) return false;
  return isHostileToPlayer(observer, playerTeam, state, true);
}

function nonPlayerHostility(state, selfTeam, otherTeam, a, b) {
  // Civilians and the Fold stay neutral. A survival pack also ignores the Gold Wasp.
  if (selfTeam === 2 || otherTeam === 2 || a?.ai?.passive || b?.ai?.passive
      || a?.foldAberrant || b?.foldAberrant || (a?.runCohort === 'survival' && b?.nonHostile === true)) return false;
  if ((a?.ai?.lawful && otherTeam === 0) || (b?.ai?.lawful && selfTeam === 0)) {
    return wantedForEnforcement(state);
  }
  return true;
}

function incidentTarget(ai, target) {
  if (!ai) return false;
  if ((ai.lawful && ai.securityTargetId === target.id) || ai.retaliationTargetId === target.id) return true;
  const doctrine = ai.factionPresenceDoctrine;
  if (doctrine?.firstFire !== true || ai.passive) return false;
  const faction = target.factionId;
  // Normalization retains exactly the nonempty strings. Most targets are not
  // on this faction's list, so only a possible match needs full validation.
  return typeof faction === 'string' && faction !== '' && Array.isArray(doctrine.firstFireAgainst)
    && doctrine.firstFireAgainst.includes(faction) && validFactionBehaviorProfile(doctrine);
}

export function targetIsDisabled(state, target) {
  if (!target || target.alive === false) return true;
  if (target.disabled === true) return true;
  const runtime = state && state.combat && state.combat.entities
    && state.combat.entities[String(target.id)];
  return !!(runtime && runtime.capabilities && runtime.capabilities.drive === false);
}

function hasManifestGoods(manifest) {
  return Array.isArray(manifest.lines)
    && manifest.lines.some((line) => line && nonEmpty(line.commodityId) && Number(line.qty) > 0);
}

function manifestRemainsWithCarrier(target) {
  const data = target && target.data;
  const manifest = data && data.cargoManifest;
  if (!manifest || !nonEmpty(manifest.manifestId) || !hasManifestGoods(manifest)) return false;
  const custody = data.freightCustody;
  if (!custody) return true;
  return custody.status === 'carrier'
    && custody.carrierId === target.id
    && custody.carrierIdentityKey === data.predationIdentityKey;
}

export function entityById(state, id) {
  if (id == null || !state) return null;
  if (state.entities && typeof state.entities.get === 'function') return state.entities.get(id) || null;
  return Array.isArray(state.entityList) ? state.entityList.find((entity) => entity && entity.id === id) || null : null;
}

export function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}
