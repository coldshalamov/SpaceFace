// Deterministic tick-quantized activity scheduler.
//
// Input, flight, weapons, collisions, and required physics stay on the 60 Hz step. This helper
// only answers "does this owner run on this tick?" so inactive perception, traffic planning,
// remote economy/story, and similar owners can wake on a stable phase without touching RNG.
//
// Parity contract: period 1 always returns true. Phase is a hash of the owner key, not wall time.
// When world activityRuntime has stamped simTier, S2/S3/S4 owners do no per-tick think.

import { SIM_TIER } from '../world/activityClassification.js';
import { resolveActiveSimMode, SIM_MODE } from './catchupPolicy.js';

/** Spatial scope is independent of the existing table/near/calendar clock. */
export const SYSTEM_ACTIVITY_SCOPE = Object.freeze({
  GLOBAL: 'global',
  SECTOR: 'sector',
  NEAR_PLAYER: 'near-player',
  ENTITY_TIER: 'entity-tier',
});

export const NEAR_PLAYER_ACTIVITY_RADIUS_WU = 3000;

// One declaration per registered owner, keyed by canonical manifest ID. Declarations
// alone never suppress an update: each conversion must prove its reconstruction rule.
// Physics, control, combat, player records, cross-owner events and presentation stay
// global. Sector candidates own station/field/site/lane records. Historical sensor
// observations stay global; AI and traffic retain the existing simTier authority.
export const SYSTEM_ACTIVITY_SCOPES = Object.freeze({
  core: 'global',
  runSession: 'global',
  survivalWave: 'global',
  survivalRewards: 'global',
  survivalDraft: 'global',
  survivalResults: 'global',
  killReplay: 'global',
  chainKills: 'global',
  killcamRecorder: 'global',
  survivalAnnounce: 'global',
  survivalArena: 'global',
  swarmArena: 'global',
  swarmFortify: 'global',
  swarmSupply: 'global',
  swarmDrops: 'global',
  swarmChain: 'global',
  swarmJuice: 'global',
  swarmElites: 'global',
  swarmCourseTwists: 'global',
  survivalRun: 'global',
  voiceArbiter: 'global',
  input: 'global',
  autoTargetAssist: 'global',
  flybyFocus: 'global',
  bulletTime: 'global',
  cloak: 'global',
  scanner: 'global',
  spectrum: 'global',
  scanReveal: 'global',
  buildIdentity: 'global',
  lawSecurity: 'global',
  pirateDisguise: 'global',
  pirateParley: 'global',
  pirateDisengage: 'global',
  aceMemory: 'global',
  barkDirector: 'entity-tier',
  aiSlot: 'entity-tier',
  dockingCorridor: 'global',
  physics: 'global',
  latchNine: 'global',
  aiPorts: 'entity-tier',
  reactiveMatter: 'global',
  orbitalGallery: 'global',
  kineticLeague: 'global',
  tumbleStates: 'global',
  collisionConsequences: 'global',
  stuntGrammar: 'global',
  aiEncounter: 'global',
  actions: 'global',
  heroManeuvers: 'global',
  flightSlot: 'global',
  cruise: 'global',
  weapons: 'global',
  countermeasures: 'global',
  impulseCharges: 'global',
  hullBurst: 'global',
  mines: 'global',
  bombs: 'global',
  emergentPrimitives: 'global',
  environmentMaterials: 'global',
  massSeed: 'global',
  uniqueLootAbilities: 'global',
  fields: 'global',
  stormChase: 'global',
  gyreSnare: 'global',
  shieldPylons: 'global',
  environmentalMachinery: 'global',
  planetRuntime: 'global',
  combat: 'global',
  combatOutcome: 'global',
  aftermathWrecks: 'global',
  dyingHull: 'global',
  capitalBossEncounters: 'global',
  uniqueWrecks: 'global',
  titles: 'global',
  wingMorale: 'global',
  tetherGameplay: 'global',
  surrenderRecovery: 'global',
  shipjack: 'global',
  custodyConsequences: 'global',
  mercyService: 'global',
  wreckCourt: 'global',
  masslineTelemetry: 'global',
  masslineThreats: 'global',
  masslineImpacts: 'global',
  masslineSnares: 'global',
  masslineThrow: 'global',
  masslineImpactDamage: 'global',
  lootShards: 'global',
  understoryGardens: 'global',
  fulfillmentRoutes: 'global',
  pitbornCull: 'global',
  vaelLiens: 'global',
  archiveRedaction: 'global',
  choirResonance: 'global',
  vergeCourt: 'global',
  frontierHomesteads: 'global',
  terrainAnchors: 'global',
  jettisonImpulse: 'global',
  volatileExposure: 'global',
  mining: 'global',
  fieldDepletion: 'sector',
  cargo: 'global',
  fragileCargo: 'global',
  moistureLoss: 'global',
  economy: 'global',
  automation: 'global',
  asteroidSites: 'global',
  industrialDisasters: 'global',
  asteroidFormations: 'global',
  wingmen: 'global',
  intervention: 'global',
  lossLedger: 'global',
  provenanceLedger: 'global',
  chronicler: 'global',
  factionPresence: 'global',
  spawnBudget: 'global',
  world: 'global',
  heistFacilities: 'global',
  regionalEcology: 'global',
  tensionDirector: 'global',
  derelictExpedition: 'global',
  encounterDirector: 'global',
  convoyRaid: 'global',
  towjaw: 'global',
  kineticCatalysts: 'global',
  rockCore: 'global',
  scissorwake: 'global',
  nemesis: 'global',
  nemesisEncounter: 'global',
  nemesisSignals: 'global',
  routeFollower: 'global',
  travelLanes: 'global',
  livingPoiBehaviors: 'global',
  pirateRumor: 'global',
  ambushSignatures: 'sector',
  bountyHunt: 'global',
  stationSideEventDirector: 'global',
  stationContacts: 'global',
  stationContactLoadBoundary: 'global',
  stationServices: 'global',
  difficultyDirector: 'global',
  gateControlDirector: 'global',
  morrow: 'global',
  vesper: 'global',
  bracket: 'global',
  ravel: 'global',
  solstice: 'global',
  rubric: 'global',
  ruckus: 'global',
  ruud: 'global',
  docket: 'global',
  wexTicket: 'global',
  salvage: 'global',
  tallyThree: 'global',
  lastShift: 'global',
  lastShiftPrompt: 'global',
  redKite: 'global',
  redKitePrompt: 'global',
  sableVenn: 'global',
  ilexArk: 'global',
  ilexArkPrompt: 'global',
  kilnback: 'global',
  mothlight: 'global',
  mothlightPrompt: 'global',
  palletJack: 'global',
  palletJackPrompt: 'global',
  secondRinse: 'global',
  lossInvestigation: 'global',
  salvageActions: 'global',
  survivorPod: 'global',
  rookBooth: 'global',
  kesslerScale: 'global',
  furnaceIntake: 'global',
  gateThreeWeir: 'global',
  slateColumn: 'global',
  bouncer: 'global',
  receipt: 'global',
  mop: 'global',
  tallyho: 'global',
  tare: 'global',
  lamplighter: 'global',
  shepherd12: 'global',
  quill: 'global',
  holdfast: 'global',
  bellhop: 'global',
  gravedigger: 'global',
  recoveryEncounter: 'global',
  factions: 'global',
  massSignature: 'global',
  faction_concord: 'global',
  faction_meridian: 'global',
  faction_helix: 'global',
  faction_drift: 'global',
  lineHeads: 'global',
  sectorSim: 'global',
  towlineTable: 'global',
  towlineTablePrompt: 'global',
  shipbreakingYard: 'global',
  shipbreakingYardBrowser: 'global',
  rigWorkshop: 'global',
  salvageTender: 'global',
  salvageTenderPrompt: 'global',
  cinderglassJob: 'global',
  cinderglassJobPrompt: 'global',
  counterweightCircuit: 'global',
  counterweightCircuitPrompt: 'global',
  breakwaterSpur: 'global',
  breakwaterSpurPrompt: 'global',
  borrowedSun: 'global',
  borrowedSunPrompt: 'global',
  borrowedVoice: 'global',
  borrowedVoicePrompt: 'global',
  salvageOutfits: 'global',
  salvageOutfitsPrompt: 'global',
  npcJobsRuntime: 'global',
  careerOrigins: 'global',
  careerLadders: 'global',
  liveCareerLadderBranches: 'global',
  missions: 'global',
  careerContracts: 'global',
  economyContracts: 'global',
  postEndingReplay: 'global',
  story: 'global',
  scenarioRuntime: 'global',
  presentationOrchestrator: 'global',
  presentationAdapters: 'global',
  ships: 'global',
  crafting: 'global',
  heat: 'global',
  traffic: 'entity-tier',
  varianceAdjustmentBerth: 'global',
  drill: 'global',
  claims: 'global',
  beacons: 'global',
  bandRadio: 'global',
  plants: 'global',
  v2FlavorRuntime: 'global',
  longBerth: 'global',
  crew: 'global',
  onboarding: 'global',
  masslineHud: 'global',
  massSeedHud: 'global',
  fieldHud: 'global',
  gyreHud: 'global',
  pylonHud: 'global',
  planetHud: 'global',
  miningHud: 'global',
  survivalHud: 'global',
  swarmJuiceHud: 'global',
  crucibleFocus: 'global',
  sectorPostcard: 'global',
  sectorArrivalPlate: 'global',
  dockDenyBanner: 'global',
  stationBroadcast: 'global',
  hazardHints: 'global',
  noFireAdvisory: 'global',
  bulkHaulTag: 'global',
  dangerGradient: 'global',
  causeLedger: 'global',
  customsPrompt: 'global',
  impoundPayPrompt: 'global',
  warrantOfferPrompt: 'global',
  moralTrapPrompt: 'global',
  wreckChoicePrompt: 'global',
  stuckTowPrompt: 'global',
  deedRecord: 'global',
  historyWear: 'global',
  cargoConscience: 'global',
  securityReadoutSystem: 'global',
  priceForecastSystem: 'global',
  contractClausesSystem: 'global',
  moralTrapSystem: 'global',
  moralMemory: 'global',
  special500: 'global',
  special500Spectacle: 'global',
  special500Question: 'global',
  special500Invoice: 'global',
  special500PortraitBuoys: 'global',
  special500Sommelier: 'global',
  special500DockLedger: 'global',
  special500HullLog: 'global',
  special500ReadEverything: 'global',
  special500CollectiveHours: 'global',
  special500Confessional: 'global',
  special500DeathBell: 'global',
  special500ForgeKaraoke: 'global',
  mail: 'global',
  worldClock: 'global',
  worldPressure: 'global',
  lineProgression: 'global',
  render: 'global',
  vfx: 'global',
  feel: 'global',
  audio: 'global',
  ui: 'global',
  save: 'global',
});

// Runtime slots share the declaration of their canonical owner, never a second row.
const SYSTEM_ACTIVITY_ALIASES = Object.freeze({
  ai: 'aiSlot',
  tacticalAI: 'aiSlot',
  flight: 'flightSlot',
  moralTrap: 'moralTrapSystem',
  v2Flavor: 'v2FlavorRuntime',
});

export function getSystemActivityScope(systemId) {
  const id = Object.prototype.hasOwnProperty.call(SYSTEM_ACTIVITY_ALIASES, systemId)
    ? SYSTEM_ACTIVITY_ALIASES[systemId] : systemId;
  return Object.prototype.hasOwnProperty.call(SYSTEM_ACTIVITY_SCOPES, id)
    ? SYSTEM_ACTIVITY_SCOPES[id] : SYSTEM_ACTIVITY_SCOPE.GLOBAL;
}

/** A caller passes its existing authored radius; otherwise the contract is 3000 WU. */
export function getSystemActivityRadius(_systemId, authoredRadius) {
  return Number.isFinite(authoredRadius) && authoredRadius > 0
    ? authoredRadius : NEAR_PLAYER_ACTIVITY_RADIUS_WU;
}

function scopeSectorId(options) {
  const entity = options.entity;
  return options.sectorId ?? entity?.sectorId ?? entity?.data?.sectorId
    ?? entity?.homeSectorId ?? entity?.data?.homeSectorId ?? null;
}

/**
 * Pure membership test for an opted-in owner; does not write stamps or schedule work.
 * Missing identity/position stays awake. Callers must still gate gameplay on the
 * reconstruction-ready flag before observing a newly active dormant record.
 */
export function isSystemScopeActive(state, systemId, options = {}) {
  return isActivityScopeActive(state, getSystemActivityScope(systemId), options);
}

/** Membership by scope, also usable before an owner opts into a spatial policy. */
export function isActivityScopeActive(state, scope, options = {}) {
  if (scope === SYSTEM_ACTIVITY_SCOPE.GLOBAL || !state) return true;
  if (resolveActiveSimMode(state) === SIM_MODE.SWARM) return true;
  const entity = options.entity;
  if (scope === SYSTEM_ACTIVITY_SCOPE.ENTITY_TIER) {
    // This is only the membership half; owner phase and near-work budget remain with
    // shouldOwnerThink/entityNeedsAiThink and the existing activity frame.
    if (!entity || entity.isPlayer === true || entity.id === state.playerId) return true;
    const activity = entity.activity;
    if (!activity || activity.pinnedExact) return true;
    return activity.simTier !== SIM_TIER.S2_ABSTRACT
      && activity.simTier !== SIM_TIER.S3_DORMANT
      && activity.simTier !== SIM_TIER.S4_AGGREGATE;
  }
  const sectorId = scopeSectorId(options);
  const currentSectorId = state.world?.currentSectorId;
  if (sectorId != null && currentSectorId != null && sectorId !== currentSectorId) return false;
  if (scope === SYSTEM_ACTIVITY_SCOPE.SECTOR) return true;
  const player = state.entities?.get?.(state.playerId);
  if (!player?.pos || !entity?.pos) return true;
  const x = entity.pos.x, z = entity.pos.z;
  const px = player.pos.x, pz = player.pos.z;
  if (!Number.isFinite(x) || !Number.isFinite(z)
      || !Number.isFinite(px) || !Number.isFinite(pz)) return true;
  const radius = getSystemActivityRadius(null, options.radius);
  const dx = x - px, dz = z - pz;
  return dx * dx + dz * dz <= radius * radius;
}

const FNV_OFFSET = 2166136261;
const FNV_PRIME = 16777619;

export function hashOwnerKey(ownerKey) {
  const text = String(ownerKey == null ? '' : ownerKey);
  let hash = FNV_OFFSET;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, FNV_PRIME);
  }
  return hash >>> 0;
}

// Perf memo: ownerPhase/shouldRunOnTick run for every scheduled owner every tick, and the FNV
// walk over the owner key was re-done on each call. The phase is a pure function of
// (ownerKey, period), so the cache cannot drift from a fresh hash.
const PHASE_CACHE = new Map();
const PHASE_CACHE_MAX_ENTRIES = 4096;
let phaseCacheEntries = 0;

export function ownerPhase(ownerKey, periodTicks) {
  const period = Math.max(1, Math.floor(Number(periodTicks) || 1));
  let perPeriod = PHASE_CACHE.get(ownerKey);
  if (!perPeriod) {
    perPeriod = new Map();
    PHASE_CACHE.set(ownerKey, perPeriod);
  }
  let phase = perPeriod.get(period);
  if (phase === undefined) {
    // Entity ids keep advancing in a long session. Memoization must not retain
    // every retired owner; eviction only recomputes this same pure hash.
    if (phaseCacheEntries >= PHASE_CACHE_MAX_ENTRIES) {
      PHASE_CACHE.clear();
      phaseCacheEntries = 0;
      perPeriod = new Map();
      PHASE_CACHE.set(ownerKey, perPeriod);
    }
    phase = hashOwnerKey(ownerKey) % period;
    perPeriod.set(period, phase);
    phaseCacheEntries++;
  }
  return phase;
}

export function shouldRunOnTick(tick, ownerKey, periodTicks) {
  const period = Math.max(1, Math.floor(Number(periodTicks) || 1));
  if (period === 1) return true;
  const t = Number.isInteger(tick) ? tick : Math.floor(Number(tick) || 0);
  return ((t % period) + period) % period === ownerPhase(ownerKey, period);
}

export function nextRunTick(tick, ownerKey, periodTicks) {
  const period = Math.max(1, Math.floor(Number(periodTicks) || 1));
  const t = Number.isInteger(tick) ? tick : Math.floor(Number(tick) || 0);
  const phase = ownerPhase(ownerKey, period);
  const rem = ((t % period) + period) % period;
  if (rem === phase) return t;
  const delta = (phase - rem + period) % period;
  return t + delta;
}

/**
 * Sleep far, inactive, non-combat owners. Combatants, the player, and anything inside the
 * authority radius stay awake every tick so 47a/combat authority is unchanged.
 */
export function ownerAiRecord(owner) {
  if (!owner) return null;
  if (owner.ai && typeof owner.ai === 'object') return owner.ai;
  const data = owner.data;
  if (data && data.ai && typeof data.ai === 'object') return data.ai;
  return null;
}

export function ownerTeamId(owner) {
  if (!owner) return null;
  if (owner.team != null) return owner.team;
  if (owner.data && owner.data.team != null) return owner.data.team;
  return null;
}

export function isActiveOwner(owner, options = {}) {
  if (!owner) return false;
  if (owner.isPlayer === true || owner.id === options.playerId) return true;
  if (owner.alive === false) return false;
  const ai = ownerAiRecord(owner);
  const team = ownerTeamId(owner);
  const combat = ai && ai.combatant === true;
  const hostile = team != null && options.playerTeam != null && team !== options.playerTeam
    && ai && ai.passive !== true;
  if (combat || hostile) return true;
  const radius = Number(options.authorityRadius);
  if (!Number.isFinite(radius) || radius <= 0) return true;
  const origin = options.origin;
  const pos = owner.pos;
  if (!origin || !pos) return true;
  const dx = Number(pos.x) - Number(origin.x);
  const dz = Number(pos.z) - Number(origin.z);
  return (dx * dx + dz * dz) <= radius * radius;
}

export function shouldAmbientHaulerPlan(tick, owner, options = {}) {
  const ai = ownerAiRecord(owner);
  const team = ownerTeamId(owner);
  const combat = ai && ai.combatant === true;
  const hostile = !!(team != null && options.playerTeam != null
    && team !== options.playerTeam
    && ai && ai.passive !== true);
  if (combat || hostile) return true;
  // Ambient planning is never 60 Hz. Sleep at least as slow as the AI stack (8), not faster.
  const active = Math.max(2, Math.floor(Number(options.activePeriodTicks) || 2));
  const sleep = Math.max(8, Math.floor(Number(options.sleepPeriodTicks) || 8));
  const near = Math.max(2, Math.floor(Number(options.nearPeriodTicks) || 2));
  return shouldOwnerThink(tick, owner, {
    ...options,
    activePeriodTicks: active,
    sleepPeriodTicks: sleep,
    nearPeriodTicks: near,
  });
}

export function shouldOwnerThink(tick, owner, options = {}) {
  const activity = owner && owner.activity;
  const tier = activity && activity.simTier;
  if (tier === SIM_TIER.S2_ABSTRACT || tier === SIM_TIER.S3_DORMANT || tier === SIM_TIER.S4_AGGREGATE) {
    if (!(activity && activity.pinnedExact)) return false;
  }
  if (tier === SIM_TIER.S1_NEAR && !(activity && activity.pinnedExact)) {
    // Own period only. Glass callers pass activePeriodTicks: 1; inheriting that made S1 60 Hz.
    const named = Number(options.nearPeriodTicks);
    const period = Math.max(1, Math.floor(Number.isFinite(named) && named >= 1 ? named : 2));
    const key = owner && (owner.id != null ? `near:${owner.id}` : `near:${options.ownerKey || 'anon'}`);
    return shouldRunOnTick(tick, key, period);
  }
  if (!isActiveOwner(owner, options)) {
    const period = Math.max(1, Math.floor(Number(options.sleepPeriodTicks) || 8));
    const key = owner && (owner.id != null ? `sleep:${owner.id}` : `sleep:${options.ownerKey || 'anon'}`);
    return shouldRunOnTick(tick, key, period);
  }
  const period = Math.max(1, Math.floor(Number(options.activePeriodTicks) || 1));
  const key = owner && (owner.id != null ? `active:${owner.id}` : `active:${options.ownerKey || 'anon'}`);
  return shouldRunOnTick(tick, key, period);
}

export const NEAR_WORK_TOKEN_BUDGET = 16;

function ownerIsAlwaysAwake(owner, state) {
  if (!owner) return false;
  if (owner.isPlayer === true || (state && owner.id === state.playerId)) return true;
  const ai = ownerAiRecord(owner);
  if (ai && ai.combatant === true) return true;
  const slot = owner.data && owner.data.activityActorSlotId;
  return slot != null && slot !== '';
}

/**
 * Cache always-awake near-work membership on the entity. Invalidated when the
 * volatile AI/weapon index rebuilds (mid-life combatant/slot attach) so stamp
 * does not re-walk owner.ai / data.ai / activityActorSlotId every tick.
 */
export function refreshNearWorkAlwaysAwake(entity, state) {
  if (!entity) return false;
  const awake = ownerIsAlwaysAwake(entity, state);
  entity._nearWorkAlwaysAwake = awake;
  return awake;
}

export function invalidateNearWorkAlwaysAwake(entity) {
  if (!entity) return;
  entity._nearWorkAlwaysAwake = undefined;
}

function entityNearWorkAlwaysAwake(entity, state) {
  if (!entity) return false;
  const cached = entity._nearWorkAlwaysAwake;
  if (cached === true || cached === false) return cached;
  return refreshNearWorkAlwaysAwake(entity, state);
}

/**
 * Deterministic slice of S1 civilians that may think this tick. Hostiles and the
 * player are always included and do not consume the budget. Walk order is the
 * live shipLike index (spawn order).
 */
// Bench-only: restore pre-#82 always-awake Set inserts for A/B.
let _nearWorkAlwaysAwakeSetInsert = false;
export function setNearWorkAlwaysAwakeSetInsertForBench(enabled) {
  _nearWorkAlwaysAwakeSetInsert = enabled === true;
  return _nearWorkAlwaysAwakeSetInsert;
}
export function getNearWorkAlwaysAwakeSetInsertForBench() {
  return _nearWorkAlwaysAwakeSetInsert === true;
}

export function stampNearWorkBudget(state, budget = NEAR_WORK_TOKEN_BUDGET) {
  const set = (state && state.nearWorkIds instanceof Set) ? state.nearWorkIds : new Set();
  set.clear();
  if (!state) return set;
  const ships = (state.entityIndex && state.entityIndex.shipLike) || [];
  const tick = state.tick | 0;
  const limit = Math.max(1, Math.floor(Number(budget) || NEAR_WORK_TOKEN_BUDGET));
  const n = ships.length;
  const start = n ? ((tick * limit) % n) : 0;
  let granted = 0;
  // hasNearWorkSlot short-circuits on the cached always-awake bit before consulting the
  // Set. Quiet stamps used to Set.add every always-awake shipLike every tick, then
  // clear that same population next tick — O(awake) rehash with no consumer. Production
  // only inserts the rotating S1 NEAR budget recipients. Bench toggle restores inserts.
  const insertAwake = _nearWorkAlwaysAwakeSetInsert === true;
  for (let i = 0; i < n; i++) {
    const entity = ships[(start + i) % n];
    if (!entity || entity.alive === false) continue;
    // Hot path: cached bit (filled on first touch / volatile AI cadence).
    let awake = entity._nearWorkAlwaysAwake;
    if (awake !== true && awake !== false) {
      awake = refreshNearWorkAlwaysAwake(entity, state);
    }
    if (awake === true) {
      if (insertAwake) set.add(entity.id);
      continue;
    }
    const tier = entity.activity && entity.activity.simTier;
    if (tier && tier !== SIM_TIER.S1_NEAR) continue;
    if (granted >= limit) {
      // Always-awake no longer join the Set, so the rotating budget is the only
      // remaining work — stop once it is full (was a full shipLike scan).
      if (!insertAwake) break;
      continue;
    }
    set.add(entity.id);
    granted++;
  }
  state.nearWorkIds = set;
  return set;
}

export function hasNearWorkSlot(state, entity) {
  if (!entity) return false;
  if (entityNearWorkAlwaysAwake(entity, state)) return true;
  const set = state && state.nearWorkIds;
  if (!set) return true;
  return set.has(entity.id);
}

function compareStableIds(left, right) {
  if (Number.isFinite(left) && Number.isFinite(right)) return left - right;
  const a = String(left);
  const b = String(right);
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Count-based cooperative slice for NEAR owners (traffic/law/npcJobs/scanner).
 * Leftover work resumes next primary tick in stable ID order. Not wall time.
 */
const NEAR_WORK_ORDER_SCRATCH = new Map();

function nearWorkOrderScratch(ownerKey, n) {
  const key = String(ownerKey || 'near');
  let order = NEAR_WORK_ORDER_SCRATCH.get(key);
  if (!order) {
    order = [];
    NEAR_WORK_ORDER_SCRATCH.set(key, order);
  }
  while (order.length < n) order.push({ item: null, id: null, index: 0 });
  return order;
}

export function takeNearWorkSlice(
  state,
  ownerKey,
  items,
  getId = (item) => item && item.id,
  budget = NEAR_WORK_TOKEN_BUDGET,
) {
  const list = Array.isArray(items) ? items : [];
  const n = list.length;
  if (n === 0) return list;
  const limit = Math.max(1, Math.floor(Number(budget) || NEAR_WORK_TOKEN_BUDGET));
  if (!state || n <= limit) return list;
  const key = String(ownerKey || 'near');
  const order = nearWorkOrderScratch(key, n);
  for (let i = 0; i < n; i++) {
    const slot = order[i];
    slot.item = list[i];
    slot.id = getId(list[i]);
    slot.index = i;
  }
  order.length = n;
  order.sort((a, b) => {
    const cmp = compareStableIds(a.id, b.id);
    return cmp !== 0 ? cmp : a.index - b.index;
  });
  const cursors = state.nearWorkCursors || (state.nearWorkCursors = Object.create(null));
  const cursor = cursors[key] | 0;
  const out = [];
  for (let i = 0; i < limit; i++) out.push(order[(cursor + i) % n].item);
  // Scratch retains capacity, not retired actors (and their component graphs).
  for (let i = 0; i < n; i++) order[i].item = null;
  cursors[key] = (cursor + limit) % n;
  return out;
}
