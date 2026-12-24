import { ionStormBlackout } from '../data/environmentalMachinery.js';
import { authoritativeAssignmentTargetId } from '../ai/doctrine.js';
import { CONTACT_HAIL_RANGE } from '../data/contactHailConstants.js';
import { isPlayerWanted } from './heat.js';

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

export function isHostileToPlayer(e, playerTeam, state) {
  if (!e || e.team === playerTeam || e.team === 0) return false;
  const playerId = state && state.playerId;
  const data = e.data || {};
  const ai = data.ai || null;
  const combat = data.combat || null;
  const intent = data.intent || null;
  const targetsPlayer = !!(combat && playerId != null && (combat.targetId === playerId || combat.lockTarget === playerId));
  if (ai && ai.passive) return false;
  if (e.team === 2) return false;
  const factionAggro = factionAggroOnPlayer(e, state);
  if (ai && ai.lawful) return ai.securityTargetId === playerId || isPlayerWanted(state) || factionAggro;
  if (ai && ai.retaliationTargetId === playerId) return true;
  if (ai && Array.isArray(ai.hostileTeams) && ai.hostileTeams.includes(playerTeam)) return true;
  if (targetsPlayer) return true;
  if (intent && intent.fire && targetsPlayer) return true;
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
  if (factionAggro && aggroCombatCapable(e, ai, data, state)) return true;
  if (data.foldAberrant) return false;
  const security = finiteNumber(ai && ai.sectorSecurity, currentSectorSecurity(state));
  const tier = finiteNumber(ai && ai.sectorTier, currentSectorTier(state));
  if ((security <= UNSAFE_PLAYER_SECURITY || tier >= 2) && playerIsInLaneDanger(state)) return true;
  return false;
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

function currentSectorSecurity(state) {
  const sector = currentSector(state);
  return Number.isFinite(sector && sector.security) ? sector.security : 1;
}

function currentSectorTier(state) {
  const sector = currentSector(state);
  return Number.isFinite(sector && sector.tier) ? sector.tier : 0;
}

function finiteNumber(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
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
    return isHostileToPlayer(e, playerTeam, state) ? 'HOSTILE' : 'RAIDER';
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
