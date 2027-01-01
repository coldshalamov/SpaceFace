import { ionStormBlackout } from '../data/environmentalMachinery.js';
import { authoritativeAssignmentTargetId } from '../ai/doctrine.js';
import { CONTACT_HAIL_RANGE } from '../data/contactHailConstants.js';
import { currentPlayerRewardIdentity, isLawfulPrize, readPlayerFirstHitTruth } from '../combat/rewardEligibility.js';
import { EGRESS } from '../data/aiBehaviours.js';
import { isPlayerWanted, wantedForEnforcement } from './heatReadModel.js';

export const SCANNER_CONTACT_RANGE = CONTACT_HAIL_RANGE;

const UNSAFE_PLAYER_SECURITY = 0.45;
const LANE_CONTEXT_INNER_R = 900;
const LANE_CONTEXT_OUTER_R = 2200;
const PLAYER_DANGER_CONTEXTS = new Set([
  'interdiction', 'spawn_request', 'bounty_hunter', 'mission', 'encounter', 'tutorial_pirate',
  'zone_hostile',
]);

const NONCOMBAT_TRAFFIC_ROLES = new Set([
  'hauler', 'courier', 'miner', 'mining_barge', 'surveyor', 'salvor', 'tender', 'ore_carrier',
  'express', 'liner', 'rescue', 'tourist', 'tanker', 'arclight', 'civilian', 'trader',
  'fleeing_trader', 'smuggler', 'barge',
]);

function factionAggroOnPlayer(e, state) {
  const factions = state && state.factions;
  if (!factions || e.factionId == null) return false;
  const rec = factions[e.factionId];
  return !!(rec && rec.aggro === true);
}

function aggroCombatCapable(e, ai, data, state) {
  if (!e || (e.type !== 'ship' && e.type !== 'drone')) return false;
  if (ai && ai.passive) return false;
  const trafficRole = String(data.trafficRole || data.role || data.presentationRole || '').toLowerCase();
  if (NONCOMBAT_TRAFFIC_ROLES.has(trafficRole)) return false;
  if (Array.isArray(data.weapons) && data.weapons.length > 0) return true;
  const runtime = state && state.combat && state.combat.entities
    ? state.combat.entities[String(e.id)]
    : null;
  const caps = runtime && runtime.capabilities;
  if (Array.isArray(caps)) return caps.includes('ranged');
  return !!(caps && caps.ranged === true);
}

const NO_DATA = Object.freeze({});

// Scanners report the WANTED sheet. Enforcement also honors accepted custody.
export function isHostileToPlayer(e, playerTeam, state, enforcement = false) {
  if (!e || e.team === playerTeam || e.team === 0 || e.team === 2) return false;
  const data = e.data || NO_DATA;
  const ai = data.ai || null;
  if (ai?.passive) return false;
  const playerId = state && state.playerId;
  if (ai?.lawful) {
    if (ai.securityTargetId === playerId) return true;
    const wanted = enforcement && ai.lawful === true ? wantedForEnforcement(state) : isPlayerWanted(state);
    return wanted || factionAggroOnPlayer(e, state);
  }
  if (ai && ai.retaliationTargetId === playerId) return true;
  if (ai && Array.isArray(ai.hostileTeams) && ai.hostileTeams.includes(playerTeam)) return true;
  const combat = data.combat;
  if (combat && playerId != null && (combat.targetId === playerId || combat.lockTarget === playerId)) return true;
  if (ai && (ai.forcePlayerTarget || ai.huntPlayer)) return true;
  if (ai && playerId != null && authoritativeAssignmentTargetId(ai.activity) === playerId) return true;
  if (data.encounter) return true;
  const standingHostileBelow = ai && ai.standingHostileBelow;
  if (Number.isFinite(standingHostileBelow) && e.factionId) {
    const standing = state && state.factions && state.factions[e.factionId];
    const rep = standing && Number.isFinite(Number(standing.rep)) ? Number(standing.rep) : 0;
    if (rep >= standingHostileBelow) return false;
  }
  const context = String((ai && (ai.spawnContext || ai.context)) || '');
  if (PLAYER_DANGER_CONTEXTS.has(context)) return true;
  if (data.onboardingRaidWing === true && state?.onboarding?.raid?.active && !state?.onboarding?.raid?.wingDone) return true;
  const archetype = String((ai && (ai.archetype || ai.doctrine || ai.role)) || data.role || data.scenarioRole || '').toLowerCase();
  if (archetype.includes('trad') || archetype.includes('miner') || archetype.includes('civilian')) return false;
  if (context !== 'ambient' && archetype.includes('pirate')) return true;
  if (factionAggroOnPlayer(e, state) && aggroCombatCapable(e, ai, data, state)) return true;
  if (data.foldAberrant) return false;
  let security = ai?.sectorSecurity;
  let tier = ai?.sectorTier;
  if (!Number.isFinite(security) || !Number.isFinite(tier)) {
    const sector = currentSector(state);
    if (!Number.isFinite(security)) security = Number.isFinite(sector?.security) ? sector.security : 1;
    if (!Number.isFinite(tier)) tier = Number.isFinite(sector?.tier) ? sector.tier : 0;
  }
  return (security <= UNSAFE_PLAYER_SECURITY || tier >= 2) && playerIsInLaneDanger(state);
}

/**
 * May the pilot shoot this ship without it being a crime? This is the one live answer. The first hit
 * freezes it (combat/damage.js), and the law, the heat ledger, the bounty and the target panel all
 * read that, so none of them can disagree.
 *
 * Hostile ships are fair game. So is a raider in the middle of robbing somebody, and one that
 * attacked the pilot or the pilot's job and is now running, until its encounter is over and it has
 * got clean away. One that yielded, was paid off or never fired is not.
 */
export function isFairGame(e, playerTeam, state) {
  return isHostileToPlayer(e, playerTeam, state) || isMidRobbery(e, state) || isRunningFoe(e, state);
}

/** Guns free and a civilian in front of them. Stepping in to stop that is never the crime. */
function isMidRobbery(e, state) {
  const data = e?.data, ai = data?.ai;
  if (!ai || ai.passive || ai.lawful || ai.roe !== 'weapons_free') return false;
  if (ai.encounterRole !== 'raider' && data.predationRole !== 'raider') return false;
  // Between passes its order names no target, so read the order it goes back to.
  const markId = (ai.postureBaseActivity || ai.activity)?.targetId;
  const mark = markId == null ? null : state?.entities?.get?.(markId);
  return !!mark && mark.alive !== false && mark.team !== e.team && !mark.data?.ai?.lawful;
}

function isRunningFoe(e, state) {
  const ai = e?.data?.ai;
  if (ai?.pirateDisengaged !== true || ai.fsm === 'surrender') return false;
  const player = state?.entities?.get?.(state.playerId);
  // A raider the pilot was already fighting when it ran keeps that verdict, so the panel must say so.
  if (isLawfulPrize(readPlayerFirstHitTruth(e, currentPlayerRewardIdentity(state, player),
    state?.simTime)?.targetHostileToPlayer, ai.lawful)) return true;
  if (!ai.foughtPilot) return false;
  const live = state?.encounterDirector?.live?.[ai.foughtPilot.encounterId];
  if (live && live.phase !== 'done') return true;
  if (!player?.pos || !e.pos) return false;
  const dx = e.pos.x - player.pos.x, dz = e.pos.z - player.pos.z;
  return dx * dx + dz * dz <= EGRESS.distanceWu * EGRESS.distanceWu;
}

/** Whose line a Rope is. The rope shader, the thorns and the death camera's tape all read these numbers. */
export const ROPE_OF = Object.freeze({ PILOT: 0, FRIEND: 1, WORKER: 2, ENEMY: 3 });

export function ropeOwner(link, state) {
  if (link.ownerId === state.playerId || link.controllerId === state.playerId) return ROPE_OF.PILOT;
  const owner = state.entities.get(link.ownerId);
  const team = state.entities.get(state.playerId)?.team ?? 0;
  if (isHostileToPlayer(owner, team, state)) return ROPE_OF.ENEMY;
  return owner?.type === 'ship' && owner.team === team ? ROPE_OF.FRIEND : ROPE_OF.WORKER;
}

function currentSector(state) {
  const world = state && state.world;
  const id = world && world.currentSectorId;
  return id && world && world.sectors ? world.sectors[id] : null;
}

function playerIsInLaneDanger(state) {
  const player = state && state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
  const active = state && state.world && state.world.activeSector;
  const gates = active && Array.isArray(active.gates) ? active.gates : [];
  const hazards = active && Array.isArray(active.hazards) ? active.hazards : [];
  if (!player || !player.pos) return false;
  const inner2 = LANE_CONTEXT_INNER_R * LANE_CONTEXT_INNER_R;
  const outer2 = LANE_CONTEXT_OUTER_R * LANE_CONTEXT_OUTER_R;
  for (const gate of gates) {
    if (!gate || !gate.pos) continue;
    const dx = player.pos.x - gate.pos.x;
    const dz = player.pos.z - gate.pos.z;
    const d2 = dx * dx + dz * dz;
    if (d2 >= inner2 && d2 <= outer2) return true;
  }
  for (const hazard of hazards) {
    if (!hazard || !hazard.center || !Number.isFinite(hazard.radius)) continue;
    const dx = player.pos.x - hazard.center.x;
    const dz = player.pos.z - hazard.center.z;
    const radius = Math.max(0, hazard.radius);
    if (dx * dx + dz * dz <= radius * radius) return true;
  }
  return false;
}

const THREAT_MASS_TIERS = [300, 1200, 4000];

export function contactMass(e) {
  if (!e) return 0;
  if (typeof e.mass === 'number') return e.mass;
  return (e.data && typeof e.data.mass === 'number') ? e.data.mass : 0;
}

export function contactThreatTier(e, hostile) {
  const m = contactMass(e);
  let tier = 0;
  for (let i = 0; i < THREAT_MASS_TIERS.length; i++) if (m >= THREAT_MASS_TIERS[i]) tier = i + 1;
  if (hostile && tier < 1) tier = 1;
  return tier;
}

export function playerSensorBlock(state, player) {
  if (ionStormBlackout(state, player)) return 'jammed';
  const book = state && state.combat && state.combat.entities;
  if (!book || !player || player.id == null) return null;
  const runtime = book[String(player.id)];
  if (!runtime) return null;
  const sensor = runtime.subsystems && runtime.subsystems.subsystem_sensor;
  if (sensor && sensor.effectiveDisabled === true) return 'out';
  if (runtime.capabilities && runtime.capabilities.sensor === false) return 'jammed';
  return null;
}

export function isWreckLike(entity) {
  const data = entity && entity.data || {};
  return entity && (
    entity.type === 'wreck' ||
    data.poiType === 'wreck' ||
    data.kind === 'wreck' ||
    data.kind === 'derelict' ||
    data.salvage === true
  );
}

// One-word contact state for the strip. Derelicts read DERELICT; player-aligned ships WINGMAN/ALLY;
// opposing ships resolve to HOSTILE / PATROL / HAULER / COURIER / MINER via trafficRole + AI signals,
// with a plain team fallback so a contact never renders blank (respects the "one word" contract).
// Intent is the operational role (who they are / what they're doing), not a prose wall.
export function contactStateWord(e, playerTeam, state) {
  const data = (e && e.data) || {};
  if (data.poiType === 'cache' || data.kind === 'cache') return 'CACHE';
  if (isWreckLike(e)) return 'DERELICT';
  if (e && e.data && e.data.echoOfPlayer === true) return 'ECHO';
  // The Unclosed is not traffic. A quiet body is not a trader, and a classified
  // one is the fold, not a generic hostile. Scars, plates, and corners keep their own word.
  if (data.foldAberrant) {
    const role = data.foldAberrant.role;
    if (role === 'scar') return 'SCAR';
    if (role === 'plate') return 'PLATE';
    if (role === 'corner') return 'CORNER';
    const classified = !!(data.combat && state && state.playerId != null
      && data.combat.targetId === state.playerId);
    return classified ? 'FOLD' : 'QUIET';
  }
  const playerId = state && state.playerId;
  if (e.team === 0 && e.id !== playerId) return (e.data && e.data.isWingman) ? 'WINGMAN' : 'ALLY';
  const ai = data.ai;
  // A ship that has quit the fight says how, because one of these is a crime to shoot.
  if (ai?.fsm === 'surrender') return 'SURRENDERED';
  if (ai?.pirateDisengaged === true) return isFairGame(e, playerTeam, state) ? 'FLEEING' : 'WITHDRAWN';
  const combat = data.combat;
  const targetsPlayer = !!(combat && playerId != null && combat.targetId === playerId);
  const attacking = !!(ai && (ai.fsm === 'attack' || ai.fsm === 'pursue' || ai.fsm === 'strafe'));
  if ((attacking || targetsPlayer) && isHostileToPlayer(e, playerTeam, state)) return 'HOSTILE';

  // Traffic / encounter role is the primary readability channel (faction lives on the faction chip).
  const trafficRole = String(data.trafficRole || data.role || (ai && ai.encounterRole) || '').toLowerCase();
  if (trafficRole === 'patrol' || trafficRole === 'escort') return trafficRole === 'escort' ? 'ESCORT' : 'PATROL';
  if (trafficRole === 'miner' || trafficRole === 'mining' || trafficRole === 'mining_barge') return 'MINER';
  if (trafficRole === 'courier') return 'COURIER';
  if (trafficRole === 'hauler' || trafficRole === 'freighter') return 'HAULER';
  if (trafficRole === 'smuggler') return 'SMUGGLER';
  if (trafficRole === 'rescue') return 'RESCUE';
  if (trafficRole === 'surveyor') return 'SURVEY';
  if (trafficRole === 'salvor') return 'SALVOR';
  if (trafficRole === 'tender') return 'TENDER';
  if (trafficRole === 'ore_carrier') return 'BARGE';
  if (trafficRole === 'express') return 'LINER';
  if (trafficRole === 'pirate' || trafficRole === 'raider') {
    return isFairGame(e, playerTeam, state) ? 'HOSTILE' : 'RAIDER';
  }

  // Wreck-field scavengers ride passive AI with deliberately NO trafficRole (traffic's adoption
  // path would hijack the hull), so the passive fallthrough below used to label a looter
  // beelining to your kill site as TRADER. The ecology role stamp is their identity.
  if (data.wreckEcologyRole === 'scavenger') return 'SCAVENGER';

  if (ai) {
    if (ai.lawful) return 'PATROL';
    const ctx = String(ai.spawnContext || ai.context || '');
    if (ctx === 'patrol') return 'PATROL';
    if (ctx === 'convoy_civilian') return 'HAULER';
    if (ai.passive) return 'TRADER';
    const arch = String(ai.archetype || '');
    if (arch.includes('min')) return 'MINER';
    if (arch.includes('trad')) return 'TRADER';
  }
  if (isHostileToPlayer(e, playerTeam, state)) return 'HOSTILE';
  return 'NEUTRAL';
}

// Has a derelict/wreck been scan-resolved (manifest known)? Unscanned wrecks show only a ghost
// outline in the strip; a scan pulse fills in the manifest + weak point.
export function wreckScanned(e) {
  return !!(e && e.data && e.data.scanned);
}
