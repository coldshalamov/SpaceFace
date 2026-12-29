import { copyJsonTree as clonePlain } from '../core/jsonTree.js';
import { ownsFiniteWinnowManifest } from '../world/vestaWinnowRecovery.js';
import { ownsFiniteCharonSupplyManifest } from '../world/charonSalvageSupply.js';
// aftermathWrecks.js - BP-01/C11 Battle-Aftermath Persistence.
//
// Event-sourced battle residue. Live `entity:killed` events anywhere in a sector become bounded,
// durable aftermath markers. A named sector zone gives the marker its name and threat band; a kill
// in the open black between zones is remembered just as durably, anchored to its position under
// the sector's zone-less wreck field. On sector entry those markers materialize as ordinary wreck
// entities so the shipped scanner/mining/salvage-action paths can read them without combat,
// salvage, or sectorSim edits.

import { hash32 } from '../core/rng.js';
import { occupantGenerationOf } from '../core/entity.js';
import { POOL_CAPS, registerPool } from '../core/poolCaps.js';

import { entityIndexObject } from '../core/entityIndexRead.js';
import { syncEntitySectorMembership } from '../core/entityIndex.js';
import { liveSurvivalRun } from '../core/runState.js';
import { salvagePoolFromManifest, spawnJettisonedCargoPod } from './lootShards.js';
import { queueKillWreck, spawnQueuedPair } from './deferredKillWreck.js';
import { breakupConsumed, peekPendingSlam, IMPACT_TEAROFF_LAW, reserveFracture, spawnCollisionTearOff,
  heldBreakupBody, keepBreakupBody, planDeferredFracture, shedArenaShard } from './hullFracture.js';
import { isDynamicPhysicsBodyEntity } from '../core/physicsAuthority.js';
import { SURVIVAL_COHORT_TAG } from './waveMaterialization.js';
import { indexedTypeScan } from '../world/livingWorldViews.js';
import { zoneAt, zoneThreat } from '../data/sectorZones.js';
import { globalToSectorLocalForSector, sectorMembershipAtGlobal } from '../data/sectorCoordinates.js';
import { wreckClassById, WRECK_COLLIDER_PROPORTIONS } from '../data/wreckClasses.js';
import { SECTORS, SECTOR_BY_ID } from '../data/sectors.js';
import { UNDERSTORY_GARDENS } from '../data/factions/understory.js';
import { gardenGrowthRadius } from '../data/understoryReceiver.js';
import { MOP } from '../data/mop.js';
import { mopCanConsume, mopLocalWreck } from '../characters/mopRules.js';
import { CINDER_TAG, CINDER_WASPS, cinderRetentionIds, cinderVictimMission } from '../missions/cinderRoute.js';
import { capturePatrolPaperwork, normalizePatrolPaperwork, normalizePatrolObservations, patrolPaperworkText, patrolPaperworkComparison } from '../missions/patrolPaperwork.js';
import {
  causalAftermath,
  causeContractOffer,
  normalizeCausalAftermath,
} from '../world/encounterCausality.js';
import { getFarActor, removeFarRecord } from '../world/farActorTable.js';
import { combatEventPosition } from '../combat/combatEventPosition.js';
import { rememberChainDeath, bindChainWreck, clearChainWreckWitnesses } from '../combat/killCausality.js';
import { announceWreckSettled, haulOwnBody, noteHaulLeavings, ownMassOf, readHaulStamp, settleFacts } from '../combat/haulState.js';
import { WARM_FREIGHTER_HOST, warmFreighterCollisionModel, warmFreighterWorldScale } from '../data/warmFreighter.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { wreckHulkBodyUpgrade } from '../data/wreckHulkCollision.js';
import { registrySlotFor } from '../data/shipRegistry.js';
import { GENERIC_ROLE_LABELS } from '../data/contactHail.js';
import { hasWholeHulkGeometry, isFreightMule, wholeHulkVisualForEntity, MULE_FACTION_KIT_BY_FACTION, MULE_SITE_COLLISION_PROFILE } from '../data/wholeShipVisualIdentity.js';
import { numberOr } from '../core/math.js';

export const IMPACT_COSMETIC_PER_TICK = 48;

const STATE_VERSION = 3;
const MAX_PER_SECTOR = 8;
const MAX_SPAWNED_PER_SECTOR = 6;
const MAX_CAUSES = 24;
const MAX_WRECK_DRIFT_SPEED = 400;
const MAX_WRECK_TUMBLE = 3.0;
const WRECK_RADIUS = 9;
// Arena law (build_map §22 B3): a kill in the Crucible leaves the ship's body. Arena kills are
// remembered under a run-namespaced field id (`arena:<arenaId>`) because the Crucible has no
// sector — `world.currentSectorId` is null there, which is why they used to leave nothing.
const ARENA_SECTOR_PREFIX = 'arena:';
const ARENA_WRECK_CAP = POOL_CAPS.wrecks.cap;
const ARENA_MARKER_CAP = 40;
// §25 Phase 3 "the hit you can see" (ZERO_TO_HERO 2026-09-23 §3): within 250 ms an ordinary
// arena kill must leave at least TWO moving, lit wreck bodies at ≥ the victim's own size. The
// marker still owns exactly one durable whole-body hulk (the victim's dead ship, ember-lit,
// grabbable); this unbound companion shard lands beside it on the same kill tick so the kill
// reads as bodies, not one silhouette. Pure hash-driven — never state.rng — so the sim stays
// deterministic (FEEL_CONTRACT §D.11).
const ARENA_SHARD_RADIUS_FLOOR = 6;
const ARENA_SHARD_MIN_SEPARATION_SPEED = 40;
const ARENA_SHARD_MAX_SEPARATION_SPEED = 110;
// The shard is grabbable on the same beam path as any wreck; a small pool keeps it worth a stop
// without competing with the marker's own residue. A fresh copy is handed out per shard because
// _drainWreck mutates the live pool object.
const ARENA_SHARD_SALVAGE_POOL = Object.freeze({ cmdty_scrap_metal: 1 });
// At-kill momentum keeps the dead hull's real motion; these ceilings only reject physics spikes.
// The tighter drift/tumble clamps stay for the re-entry spawn path, where they always lived.
const MAX_WRECK_KILL_SPEED = 600;
const MAX_WRECK_KILL_TUMBLE = 8;
// Same 10-sim-minute day as coreSystem / sectorSim / encounterDirector. Wreck fields age on
// this clock, never wall time. Ecology is a finite budget that decays — never a respawn loop.
export const WRECK_ECOLOGY_DAY_S = 600;
export const WRECK_ECOLOGY_BUDGET = 2;
export const WRECK_ECOLOGY_DECAY_S = WRECK_ECOLOGY_DAY_S * 4;
// Fresh-kill contest: a wreck field born from a manifested hull (real freight on the ground)
// draws its scavenger while the player is still working the site, not a full wreck-day later.
// Generic-residue fields keep the day cadence — nothing there is worth racing anyone for.
export const WRECK_FRESH_SCAV_RESPONSE_S = 50;
export const PLAYER_WRECK_KIND = 'player_wreck';
export const PLAYER_WRECK_ENCOUNTER_ID = 'scavengers_fresh_wreck';
// Hulls the ecology scavenger flies. Both must be ship-catalog ids (SHIP_BY_ID): the renderer
// and the wreck pool resolve data.defId there, and an unknown id falls back to a default hull.
const ECOLOGY_SCAVENGER_SHIPS = Object.freeze(['ship_wasp', 'ship_drifter']);
const ECOLOGY_ROLES = Object.freeze(['scavenger', 'squatter', 'trap']);
const WRECK_SALVAGE_TIME = 8;
const FREIGHT_IDENTITY_TEXT_MAX = 160;
const STRUCTURE_PATCH_RANGE_WU = 2400;
// Scavenger work loop: a wreck-field scavenger approaches the field's durable wrecks, strips the
// salvage pool into its own hold, then departs with the goods. A player kill recovers the value
// of the remaining cut as credits. Movement rides the shared NPC
// intent contract (data.intent.moveX/moveZ) — the same steer language every other hull speaks.
const SCAV_WORK_RANGE_WU = 70;
const SCAV_WORK_INTERVAL_S = 4;
const SCAV_TAKE_PER_WORK = 1;
const SCAV_HOLD_CAP = 6;
const SCAV_DEPART_RANGE_WU = 2400;
const SCAV_ARRIVAL_MIN_WU = 520;
// A drifting wreck can outrun a fighter's thrust; pursuit that never converges must give up
// rather than chase the hulk across the sector forever.
const SCAV_APPROACH_GIVE_UP_S = 90;
// The contest is physical, not polite: press a laden rival cutter's hull hard enough and it
// jettisons half its cut to run lighter. The pods are ordinary jettisoned cargo — whoever is
// there picks them up, which is the whole point.
const SCAV_PRESSURE_HULL_FRAC = 0.6;
const SCAV_PRESSURE_DROP_FRAC = 0.5;
// One ambient aftermath publish per this many sim-seconds, however many hulls die in a burst.
const AMBIENT_NEWS_WINDOW_S = 6;
const SHIPLIKE_TYPES = new Set(['ship', 'drone']);
const DEFAULT_POOL = Object.freeze({ cmdty_scrap_metal: 3, cmdty_salvage_electronics: 1 });
const STATION_INFO = new Map();
for (const sector of SECTORS) {
  for (const station of sector.stations || []) {
    STATION_INFO.set(station.id, {
      id: station.id,
      factionId: station.factionId || sector.factionId || null,
      sectorId: sector.id,
    });
  }
}

export function ensureAftermathState(state) {
  if (!state) return null;
  if (!state.aftermathWrecks || typeof state.aftermathWrecks !== 'object') {
    state.aftermathWrecks = { schemaVersion: STATE_VERSION, bySector: {}, causes: {}, ecology: {}, seed: seedOf(state) };
  }
  const own = state.aftermathWrecks;
  own.schemaVersion = STATE_VERSION;
  if (!own.bySector || typeof own.bySector !== 'object' || Array.isArray(own.bySector)) own.bySector = {};
  if (!own.causes || typeof own.causes !== 'object' || Array.isArray(own.causes)) own.causes = {};
  if (!own.ecology || typeof own.ecology !== 'object' || Array.isArray(own.ecology)) own.ecology = {};
  if (!own.patrolObservations || typeof own.patrolObservations !== 'object') own.patrolObservations = {};
  if (typeof own.seed !== 'number') own.seed = seedOf(state);
  if (!Number.isFinite(own.runToken) || own.runToken < 0) own.runToken = 0;
  else own.runToken = own.runToken >>> 0;
  return own;
}

export function aftermathForSector(state, sectorId) {
  const own = ensureAftermathState(state);
  if (!own || !sectorId || !Array.isArray(own.bySector[sectorId])) return [];
  return own.bySector[sectorId].slice();
}

// Incident sector/bucket stays immutable lore. Physical residency follows the saved
// global pose, so a hull carried across a corridor boundary returns where it was left.
function physicalWreckSector(marker, pos = marker && marker.pos) {
  if (!marker || isArenaWreckSectorId(marker.sectorId)) return marker && marker.sectorId;
  return pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)
    ? sectorMembershipAtGlobal(pos) || marker.sectorId : marker.sectorId;
}

function physicalWrecksForSector(state, sectorId) {
  const own = ensureAftermathState(state);
  return Object.values(own && own.bySector || {}).flatMap(rows => Array.isArray(rows) ? rows : [])
    .filter(marker => marker && physicalWreckSector(marker) === sectorId);
}

export function isPlayerWreckMarker(marker) {
  return !!(marker && (marker.playerWreck === true || marker.kind === PLAYER_WRECK_KIND));
}

// Markers the bounded cap must never evict: the player's own drifting hull and mission-pinned
// recovery wrecks (their live body unbinds on eviction and would never rematerialize).
function isProtectedMarker(marker) {
  return isPlayerWreckMarker(marker) || !!(marker && marker.pinWreck === true);
}

// A single authored site uses the existing marker as both its finite wreck record
// and its bounded terminal receipt. It is not a repeatable recovery offer.
function isSiteWreckMarker(marker) {
  return marker?.markerId === WARM_FREIGHTER_HOST.markerId
    && marker.sectorId === WARM_FREIGHTER_HOST.sectorId
    && marker.siteId === WARM_FREIGHTER_HOST.siteId && marker.source === 'authored_site';
}

function siteWreckClaimed(entity) {
  return entity?.playerOwned === true || entity?.data?.playerOwned === true
    || !!entity?.data?.claimedBy || !!entity?.data?.custodyOwner
    || entity?.data?.persistenceOwner !== 'aftermathWrecks';
}

function siteWreckHasSalvage(entity) {
  return Object.values(entity?.data?.salvagePool || {}).some(qty => Number(qty) > 0);
}

function recordSiteClaim(marker, entity) {
  marker.siteOutcome = 'claimed';
  if (entity.playerOwned === true || entity.data.playerOwned === true) marker.sitePlayerOwned = true;
  if (entity.data.claimedBy) marker.siteClaimedBy = boundedIdentityText(entity.data.claimedBy);
  if (entity.data.custodyOwner) marker.siteCustodyOwner = boundedIdentityText(entity.data.custodyOwner);
  if (entity.data.persistenceOwner !== 'aftermathWrecks') marker.siteCustodyOwner = boundedIdentityText(entity.data.persistenceOwner);
}

export function playerWreckMarker(state) {
  const own = ensureAftermathState(state);
  if (!own) return null;
  const sectorIds = Object.keys(own.bySector);
  for (let i = 0; i < sectorIds.length; i++) {
    const list = own.bySector[sectorIds[i]];
    if (!Array.isArray(list)) continue;
    for (let j = 0; j < list.length; j++) {
      if (isPlayerWreckMarker(list[j])) return list[j];
    }
  }
  return null;
}

export function aftermathFieldId(sectorId, zoneId) {
  return `aft:${sectorId || 'unknown'}:${zoneId || 'zone'}`;
}

export function isWreckEcologyInhabitant(entity, fieldId = null) {
  const data = entity && entity.data;
  if (!entity || entity.alive === false || !data) return false;
  if (!data.wreckFieldId || !ECOLOGY_ROLES.includes(data.wreckEcologyRole)) return false;
  return fieldId == null || data.wreckFieldId === fieldId;
}

export function wreckFieldEcology(state, fieldId) {
  const own = ensureAftermathState(state);
  if (!own || !fieldId || !own.ecology[fieldId]) return null;
  return own.ecology[fieldId];
}

export function listWreckFieldInhabitants(state, fieldId = null) {
  const out = [];
  const index = entityIndexObject(state);
  const lists = index && Array.isArray(index.shipLike)
    ? [index.shipLike, index.wrecks, index.payloads, index.mines]
    : [state && state.entityList];
  for (let l = 0; l < lists.length; l++) {
    const list = lists[l];
    if (!list) continue;
    for (let i = 0; i < list.length; i++) {
      const entity = list[i];
      if (isWreckEcologyInhabitant(entity, fieldId)) out.push(entity);
    }
  }
  return out;
}

export function countWreckFieldInhabitants(state, fieldId = null) {
  return listWreckFieldInhabitants(state, fieldId).length;
}

function ecologySlotKey(fieldId, slotId) {
  return `${fieldId}::${slotId}`;
}

function normalizeEcologyPos(input) {
  if (!input || typeof input !== 'object') return null;
  const x = Number(input.x);
  const z = Number(input.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  return { x, z };
}

function inhabitantOffset(seed, fieldId, slotId, role) {
  const ang = (hash32(seed, fieldId, slotId, role, 'ang') % 360) * (Math.PI / 180);
  const radius = 32 + (hash32(seed, fieldId, slotId, role, 'r') % 28);
  return { x: Math.cos(ang) * radius, z: Math.sin(ang) * radius };
}

function secondEcologyRole(seed, fieldId) {
  return (hash32(seed, fieldId, 'wreckEcologySecond') % 2) === 0 ? 'squatter' : 'trap';
}

function normalizeEcologySlot(input) {
  if (!input || typeof input !== 'object') return null;
  const role = ECOLOGY_ROLES.includes(input.role) ? input.role : null;
  if (!role || !input.id) return null;
  const status = input.status === 'gone' ? 'gone' : 'live';
  return {
    id: String(input.id),
    role,
    status,
    spawnedAt: Number.isFinite(input.spawnedAt) ? input.spawnedAt : 0,
  };
}

function normalizeEcologyField(input) {
  if (!input || typeof input !== 'object' || !input.fieldId || !input.sectorId) return null;
  const pos = normalizeEcologyPos(input.pos) || { x: 0, z: 0 };
  const roster = (Array.isArray(input.roster) ? input.roster : [])
    .map(normalizeEcologySlot)
    .filter(Boolean)
    .slice(0, WRECK_ECOLOGY_BUDGET);
  const spent = Math.max(0, Math.floor(Number(input.spent) || roster.length));
  const budget = Math.max(0, Math.min(WRECK_ECOLOGY_BUDGET, Math.floor(
    Number.isFinite(input.budget) ? input.budget : Math.max(0, WRECK_ECOLOGY_BUDGET - spent),
  )));
  return {
    fieldId: String(input.fieldId),
    sectorId: String(input.sectorId),
    zoneId: input.zoneId == null ? null : String(input.zoneId),
    kind: typeof input.kind === 'string' ? input.kind : 'aftermath',
    pos,
    bornAt: Number.isFinite(input.bornAt) ? input.bornAt : 0,
    inhabitedAt: Number.isFinite(input.inhabitedAt) ? input.inhabitedAt : null,
    decayed: input.decayed === true,
    budget,
    spent,
    roster,
  };
}

function serializeEcology(ecology) {
  const out = {};
  for (const fieldId of Object.keys(ecology || {}).sort((a, b) => a.localeCompare(b))) {
    const field = normalizeEcologyField(ecology[fieldId]);
    if (field) out[fieldId] = field;
  }
  return out;
}

// The cut sits on the wreck hull, toward the scavenger. Inside the hull the contact is
// the scavenger; outside it is the near surface. Never a second marker.
function scavengeCutContact(wreck, scavenger) {
  const wx = wreck && wreck.pos && Number.isFinite(wreck.pos.x) ? wreck.pos.x : 0;
  const wz = wreck && wreck.pos && Number.isFinite(wreck.pos.z) ? wreck.pos.z : 0;
  const sx = scavenger && scavenger.pos && Number.isFinite(scavenger.pos.x) ? scavenger.pos.x : wx;
  const sz = scavenger && scavenger.pos && Number.isFinite(scavenger.pos.z) ? scavenger.pos.z : wz;
  const dx = sx - wx;
  const dz = sz - wz;
  const len = Math.hypot(dx, dz);
  const radius = wreck && Number(wreck.radius) > 0 ? wreck.radius : 0;
  const reach = len > 1e-6 ? Math.min(radius, len) : 0;
  const ux = len > 1e-6 ? dx / len : 1;
  const uz = len > 1e-6 ? dz / len : 0;
  return { x: wx + ux * reach, z: wz + uz * reach, direction: { x: ux, z: uz } };
}

function seedOf(state) {
  return (state && state.meta && state.meta.seed >>> 0) || 1;
}

export function wreckEcologyScavengerShipDefId(state, fieldId) {
  const pick = hash32(seedOf(state), fieldId, 'scavengerArchetype') % ECOLOGY_SCAVENGER_SHIPS.length;
  return ECOLOGY_SCAVENGER_SHIPS[pick];
}

function entityFor(state, id) {
  if (id == null || !state || !state.entities || typeof state.entities.get !== 'function') return null;
  return state.entities.get(id) || null;
}

function posFrom(payload, entity) {
  const pos = payload && payload.pos || entity && entity.pos;
  if (!pos) return null;
  const x = Number(pos.x);
  const z = Number(pos.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  const y = Number.isFinite(pos.y) ? pos.y : entity?.pos?.y;
  return Number.isFinite(y) && y !== 0 ? { x, y, z } : { x, z };
}

// Bounds on momentum the wreck ALREADY inherited. Not drag, not damping: the vector is scaled
// whole (never per-axis, which would rotate the direction) and the spin by magnitude, sign kept.
function boundedWreckVelocity(vel, limit, fallbackY = 0) {
  const x = Number(vel && vel.x);
  const z = Number(vel && vel.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return { x: 0, z: 0 };
  const y = Number.isFinite(vel?.y) ? vel.y : Number.isFinite(fallbackY) ? fallbackY : 0;
  const speed = y ? Math.hypot(x, y, z) : Math.hypot(x, z);
  if (!(speed > 0)) return { x: 0, z: 0 };
  const scale = speed > limit ? limit / speed : 1;
  return y ? { x: x * scale, y: y * scale, z: z * scale } : { x: x * scale, z: z * scale };
}

function boundedDriftVel(vel) {
  return boundedWreckVelocity(vel, MAX_WRECK_DRIFT_SPEED);
}

function boundedTumble(angVel, limit = MAX_WRECK_TUMBLE) {
  const w = Number(angVel);
  return Number.isFinite(w) ? Math.max(-limit, Math.min(w, limit)) : 0;
}

// At-kill momentum: same whole-vector rule as boundedDriftVel — scale, never per-axis — under
// the wider kill ceiling so the body keeps moving the way the hull died.
function boundedKillVel(vel, fallbackY) {
  return boundedWreckVelocity(vel, MAX_WRECK_KILL_SPEED, fallbackY);
}

function boundedKillTumble(angVel) {
  return boundedTumble(angVel, MAX_WRECK_KILL_TUMBLE);
}

function boundedVictimRadius(radius) {
  const r = Number(radius);
  return Number.isFinite(r) && r > 0 ? r : null;
}

function boundedVictimMass(mass) {
  const m = Number(mass);
  return Number.isFinite(m) && m > 0 ? m : null;
}

// The hull it was, beyond a bare def id: the render side resolves a wholeship file off
// lootTableId → silhouette → assetRef → trafficRole → defId, so a wreck that should draw as
// "the ship you killed" needs the same fields the victim's own admission read. Pure
// presentation metadata — none of it feeds a gameplay decision.
const VICTIM_VISUAL_FIELDS = Object.freeze(['defId', 'lootTableId', 'silhouette', 'assetRef', 'trafficRole']);

// `team` and the Swarm sheet's `hue` are what the live hull was painted from, so its wreck keeps its colours.
export function victimVisualFor(data, team = data?.team) {
  const src = data && typeof data === 'object' ? data : {};
  const visual = {};
  let any = false;
  for (const field of VICTIM_VISUAL_FIELDS) {
    const v = boundedIdentityText(src[field]);
    if (v) { visual[field] = v; any = true; }
  }
  // Its wreck keeps the freighter it was: the marker carries no side to tell it from the pilot's own.
  if (!visual.trafficRole && isFreightMule(src) && !MULE_FACTION_KIT_BY_FACTION[src.factionId]) visual.trafficRole = 'hauler';
  if (any && Number.isInteger(team)) visual.team = team;
  const hue = src.swarmCharacter?.hue ?? src.hue;
  if (any && Number.isFinite(hue) && hue >= 0) visual.hue = hue & 0xffffff;
  return any ? visual : null;
}

function normalizeVictimVisual(input) {
  return victimVisualFor(input);
}

// Old markers carry only the asset identity. Keep new fracture-only paint
// and tilt separate from the victim's mission and interaction identities.
function normalizeFractureVisual(input) {
  const visual = normalizeVictimVisual(input);
  if (!Number.isSafeInteger(input?.sourceId)) return visual;
  const out = { ...visual, sourceId: input.sourceId };
  for (const field of ['sourceGeneration', 'team', 'bank', 'pitch', 'rollVel', 'pitchVel']) {
    if (Number.isFinite(input[field])) out[field] = input[field];
  }
  if (boundedIdentityText(input.factionId)) out.factionId = boundedIdentityText(input.factionId);
  if (/^#[0-9a-f]{6}$/i.test(input.stripe)) out.stripe = input.stripe;
  return out;
}

// Optional provenance captured from the actual dying mission target. It identifies
// origin only: never a mission pin, sale permit, replacement body or payment owner.
function normalizeVictimMission(input) {
  if (!input || typeof input !== 'object') return null;
  const id = boundedIdentityText(input.id);
  const storyTag = boundedIdentityText(input.storyTag);
  if (!id || !storyTag || !Number.isSafeInteger(input.slot) || input.slot < 0
    || !Number.isSafeInteger(input.version) || input.version < 1) return null;
  return { id, slot: input.slot, storyTag, version: input.version };
}

// Pose is inherited as-is. Finite-or-zero only — not a new clamp, not drag.

function poseIsFlat(entity) {
  const pitch = Number(entity && entity.pitch) || 0;
  const bank = Number(entity && entity.bank) || 0;
  return !(Math.abs(pitch) > 1e-6 || Math.abs(bank) > 1e-6);
}

// The Crucible has no sector, so its kills remember under a run-namespaced field id. The id is
// never a real sector key, so sector entry/exit and re-entry materialization leave it alone.
function arenaWreckSectorId(state) {
  const run = liveSurvivalRun(state);
  if (!run) return null;
  return ARENA_SECTOR_PREFIX + String(run.arenaId || 'crucible');
}

function isArenaWreckSectorId(sectorId) {
  return typeof sectorId === 'string' && sectorId.startsWith(ARENA_SECTOR_PREFIX);
}

// Offscreen kills name their own sector. Otherwise use the field we can materialize.
function sectorIdFrom(state, payload) {
  return payload?.sectorId || currentWreckFieldId(state);
}

// The field id that counts as "here" for immediate materialization.
function currentWreckFieldId(state) {
  return arenaWreckSectorId(state)
    || (state && state.world && state.world.currentSectorId)
    || null;
}

function markerIdFor(state, sectorId, payload) {
  const victimId = payload && (payload.id != null ? payload.id : payload.entityId);
  const fingerprint = payload && payload.encounterFingerprint;
  // New Game recycles entity ids and the sim tick. A delayed salvage receipt from the
  // previous run must not complete the next wreck that inherits both.
  const own = state && state.aftermathWrecks;
  const runToken = own && Number.isFinite(own.runToken) ? own.runToken >>> 0 : 0;
  return 'aft_' + hash32(
    seedOf(state), sectorId, fingerprint || victimId, victimId,
    payload && payload.killerId, state && state.tick || 0, 'aftermath', runToken,
  ).toString(36);
}

function victimClassFor(entity, payload) {
  const data = entity && entity.data || {};
  return payload && payload.victimClass || data.shipClass || data.defId || entity && entity.type || 'ship';
}

function victimLabelFor(entity, payload) {
  const data = entity && entity.data || {};
  return data.name || data.shipName || data.callsign || data.callSign || payload && payload.label || victimClassFor(entity, payload);
}

// The killer's NAME has to be captured at record time: killerId is a bare entity id that
// recycles, and by scan time the shooter may be dead or despawned. The body is alive here —
// it just fired — so the same label chain the victim uses resolves while the record is made.
function killerLabelFor(state, killerId) {
  const entity = entityFor(state, killerId);
  const data = entity && entity.data || {};
  return data.name || data.shipName || data.callsign || data.callSign || null;
}

// The wreck history's person (inf-wreck-captain) rides the same record-time law as the
// killer label: the hull registry's mint is deterministic per (save seed, hull id), but
// entity ids recycle, so the captain who signed this manifest is captured while the hull
// in hand is still the body that died. Same mint rule as the hail path (shipRegistry.js,
// GENERIC_ROLE_LABELS) — the captain who answers a hail is the captain the black box names.
// A hull with an authored identity never mints, and stays exactly as written.
function victimRegistryFor(state, entity) {
  try {
    return registrySlotFor(entity, seedOf(state), GENERIC_ROLE_LABELS) || null;
  } catch (_) {
    return null;
  }
}

function classForVictim(victimClass) {
  const key = String(victimClass || '').toLowerCase();
  if (key.includes('patrol') || key.includes('law') || key.includes('military')) return 'military';
  if (key.includes('drone')) return 'fresh';
  return 'battlefield';
}

// Destruction residue law: a hull's freight neither vanishes with the hull nor survives intact.
// The manifest spill (lootShards D2 pod) already carries the whole shipment; the durable wreck
// keeps only the scoured remainder — floor(30%) per manifest line, capped — plus one unit of hull
// scrap. Pure and deterministic: no rng, the same manifest always yields the same residue. Hulls
// that never carried a manifest keep the generic residue below, so fighter kills read exactly as
// they always did.
const WRECK_CARGO_RESIDUE_RATE = 0.3;
const WRECK_CARGO_RESIDUE_CAP = 4;

function wreckCargoResidueFor(cargoManifest) {
  const carried = salvagePoolFromManifest(cargoManifest);
  const residue = {};
  let total = 0;
  for (const id of Object.keys(carried).sort((a, b) => a.localeCompare(b))) {
    if (total >= WRECK_CARGO_RESIDUE_CAP) break;
    const take = Math.min(
      Math.floor((Number(carried[id]) || 0) * WRECK_CARGO_RESIDUE_RATE),
      WRECK_CARGO_RESIDUE_CAP - total,
    );
    if (take <= 0) continue;
    residue[id] = take;
    total += take;
  }
  return total > 0 ? residue : null;
}

function normalizeSalvagePool(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const pool = {};
  for (const [commodityId, rawQty] of Object.entries(input)) {
    const qty = Math.max(0, Math.floor(Number(rawQty) || 0));
    if (qty > 0) pool[commodityId] = qty;
  }
  return pool;
}

export function initialPoolForMarker(marker) {
  if (marker && marker.salvagePool && typeof marker.salvagePool === 'object') {
    const custom = normalizeSalvagePool(marker.salvagePool);
    if (custom && Object.keys(custom).length) return custom;
  }
  const residue = marker && marker.manifestResidue;
  if (residue && Object.keys(residue).length) {
    // The +1 hull scrap is additive: a manifest that itself carried scrap must not swallow it.
    const pool = { ...residue };
    pool.cmdty_scrap_metal = (Math.floor(Number(pool.cmdty_scrap_metal) || 0)) + 1;
    return pool;
  }
  const cls = marker && marker.victimClass || '';
  if (String(cls).toLowerCase().includes('drone')) return { cmdty_scrap_metal: 2, cmdty_ore_iron: 1 };
  if (marker && marker.wreckClass === 'military') {
    return { cmdty_scrap_metal: 2, cmdty_salvage_electronics: 2 };
  }
  return { ...DEFAULT_POOL };
}

function boundedIdentityText(value) {
  if (value == null) return null;
  const text = String(value).trim();
  return text ? text.slice(0, FREIGHT_IDENTITY_TEXT_MAX) : null;
}

function freightIdentityFor(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const manifestId = boundedIdentityText(input.manifestId);
  const freighterKey = boundedIdentityText(input.freighterKey);
  const role = boundedIdentityText(input.role);
  if (!manifestId && !freighterKey && !role) return null;
  return { manifestId, freighterKey, role };
}

function isBoundWreck(entity, markerId) {
  const data = entity && entity.data;
  return !!(entity && entity.alive !== false && entity.type === 'wreck' && data
    && data.markerId === markerId
    && data.provenance && data.provenance.markerId === markerId);
}

// Wreck integrity, not the victim's hull (the victim is already dead). Old markers
// carried no integrity and keep the historical one-point hull; an explicit zero is
// unavailable, never a request for that legacy fallback or proof of a kill receipt.
function wreckIntegrity(input) {
  const max = Number.isFinite(input && input.wreckHullMax) && input.wreckHullMax > 0
    ? input.wreckHullMax : 1;
  const hull = Number.isFinite(input && input.wreckHull)
    ? Math.max(0, Math.min(max, input.wreckHull)) : max;
  return { wreckHull: hull, wreckHullMax: max };
}

// The marker owns the pool. Live immediate/rematerialized wrecks receive this same object, so
// partial salvage cannot fork an anonymous combat pool from the durable aftermath pool.
function poolForMarker(marker) {
  if (!marker) return { ...DEFAULT_POOL };
  if (!Object.prototype.hasOwnProperty.call(marker, 'salvagePool')) {
    marker.salvagePool = initialPoolForMarker(marker);
  }
  return marker.salvagePool;
}

function aftermathLine(marker) {
  if (isSiteWreckMarker(marker)) return 'The Warm Freighter — abandoned Mule hull; no recorded killer.';
  const zone = marker.zoneName || 'a local zone';
  if (isPlayerWreckMarker(marker)) return `Your wreck and pod remain in ${zone}.`;
  const victim = marker.victimLabel || marker.victimClass || 'ship';
  const cause = marker.cause;
  if (cause && cause.actor) return `${victim} destroyed in ${zone}; evidence links ${cause.actor} to ${cause.motiveId}.`;
  // The name was captured at record time — killerId is a bare id that may have recycled since.
  const killer = marker.killerLabel || (marker.killerId == null ? 'unknown' : 'unidentified');
  return `${victim} destroyed in ${zone}; black box lists killer ${killer}.`;
}

function newsLine(marker) {
  const zone = marker.zoneName || 'a local zone';
  if (isPlayerWreckMarker(marker)) {
    // SF-296: when the defeat left scoured cargo aboard, the line names it — the recovery job
    // must be spoken by the same voice that reports the loss, not discovered by accident.
    const residue = marker.manifestResidue && typeof marker.manifestResidue === 'object'
      ? marker.manifestResidue : null;
    let scouredUnits = 0;
    if (residue) {
      for (const id of Object.keys(residue)) scouredUnits += Math.max(0, Math.floor(Number(residue[id]) || 0));
    }
    return scouredUnits > 0
      ? `Your hull still drifts in ${zone} — ${scouredUnits} u of your cargo scoured aboard.`
      : `Your hull still drifts in ${zone}.`;
  }
  const victim = marker.victimLabel || marker.victimClass || 'ship';
  const where = marker.zoneId ? `drifting on the lane` : `drifting in the open`;
  return `Wreckage in ${zone}: ${victim} now ${where}.`;
}

function normalizeStructurePatch(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const receiptId = boundedIdentityText(input.receiptId || (input.data && input.data.receiptId));
  const text = boundedIdentityText(input.text);
  if (!receiptId || !text) return null;
  const markerId = boundedIdentityText(input.markerId || (input.data && input.data.markerId));
  const stationId = boundedIdentityText(input.stationId || (input.data && input.data.stationId));
  const placeId = boundedIdentityText(input.placeId || (input.data && input.data.placeId));
  return {
    t: Number.isFinite(input.t) ? input.t : 0,
    kind: boundedIdentityText(input.kind) || 'patched',
    text,
    receiptId,
    markerId,
    stationId,
    placeId,
    data: { receiptId, markerId, stationId, placeId },
  };
}

function nearestStructure(state, pos) {
  if (!pos || !state) return null;
  let best = null;
  let bestD = Infinity;
  const lists = [indexedTypeScan(state, 'stations'), indexedTypeScan(state, 'wrecks')];
  for (let l = 0; l < lists.length; l++) {
    const list = lists[l];
    if (!list) continue;
    for (const entity of list) {
      if (!entity || entity.alive === false || !entity.pos) continue;
      const data = entity.data || {};
      const isStation = entity.type === 'station' && !!data.stationId;
      const isPlace = !!(data.placeId || data.worldOneOff);
      if (!isStation && !isPlace) continue;
      const d = Math.hypot(entity.pos.x - pos.x, entity.pos.z - pos.z);
      if (!(d < bestD) || d > STRUCTURE_PATCH_RANGE_WU) continue;
      bestD = d;
      best = entity;
    }
  }
  return best;
}

function killMarkerAddress(state, payload, entity) {
  // The fold does not leave shiplike scrap. The splinter is the only drop.
  if (entity && entity.data && entity.data.foldAberrant) return null;
  const type = entity && entity.type || payload && payload.type;
  if (!SHIPLIKE_TYPES.has(type)) return null;
  const victimId = entity && entity.id != null ? entity.id : payload && payload.id;
  if (victimId == null || victimId === state.playerId) return null;
  // Combat reports the ship's home or last world sector for credit. A live
  // Swarm hull must leave its ammunition in the arena where it was killed.
  const arena = entity?.data?.runCohort === SURVIVAL_COHORT_TAG && arenaWreckSectorId(state);
  const sectorId = arena || sectorIdFrom(state, payload);
  if (!sectorId) return null;
  const pos = posFrom(payload, entity);
  if (!pos) return null;
  const data = entity?.data;
  const causality = data?.encounterCausality;
  const encounterFingerprint = data?.encounterFingerprint
    || (causality && typeof causality === 'object' ? causality.fingerprint : null) || null;
  const markerId = markerIdFor(state, sectorId, { id: victimId, killerId: payload?.killerId, encounterFingerprint });
  return { markerId, sectorId, pos, victimId, encounterFingerprint };
}

function makeMarker(state, payload, entity) {
  const address = killMarkerAddress(state, payload, entity);
  if (!address) return null;
  const { markerId, sectorId, pos, victimId, encounterFingerprint } = address;
  const local = globalToSectorLocalForSector(pos, sectorId);
  const zone = zoneAt(sectorId, local.x, local.z);

  const victimClass = victimClassFor(entity, payload);
  const data = entity && entity.data || {};
  const victimMission = normalizeVictimMission({
    id: data.missionId || data.missionTag, slot: data.missionTargetSlot,
    storyTag: data.missionStoryTag, version: data.missionRouteVersion,
  }) || normalizeVictimMission(cinderVictimMission(state, entity));
  const encounterCausality = data.encounterCausality && typeof data.encounterCausality === 'object'
    ? clonePlain(data.encounterCausality) : null;
  const wreckClass = classForVictim(victimClass);
  const cls = wreckClassById(wreckClass) || wreckClassById('battlefield');
  const marker = {
    schemaVersion: STATE_VERSION,
    markerId,
    sectorId,
    // Zone-less kills keep the same durable contract as zone kills (the player-wreck path has
    // always worked this way): the marker is position-anchored, named "open space", and groups
    // into the sector's zone-less wreck field via aftermathFieldId's null fallback.
    zoneId: zone ? zone.id : null,
    zoneName: zone ? (zone.name || zone.id) : 'open space',
    zoneType: zone ? (zone.type || null) : null,
    zoneThreat: zone ? zoneThreat(zone) : 0,
    pos,
    victimId,
    victimClass,
    ...(victimMission ? { victimMission } : {}),
    // The marker records how the hull actually died — its real velocity, spin, and radius —
    // sanity-bounded at record time. The tighter drift/tumble clamps belong to the re-entry
    // spawn path (_specForMarker), not to the record of the death.
    victimVel: boundedKillVel(payload?.victimVel || entity?.vel, entity?.vel?.y),
    victimAngVel: boundedKillTumble(entity && entity.angVel),
    victimMass: boundedVictimMass(entity && ownMassOf(state, entity)),
    victimRadius: boundedVictimRadius(entity && entity.radius),
    // The hull it was: enough identity for a render pass to draw the victim's own hull dead.
    victimDefId: boundedIdentityText(data.defId || null),
    victimVisual: victimVisualFor(data, entity?.team),
    victimRot: numberOr(entity && entity.rot),
    victimPitch: numberOr(entity && entity.pitch),
    victimBank: numberOr(entity && entity.bank),
    patrolPaperwork: capturePatrolPaperwork(state, entity),
    victimLabel: victimLabelFor(entity, payload),
    victimRegistry: victimRegistryFor(state, entity),
    victimFactionId: entity && entity.factionId || payload && payload.factionId || null,
    killerId: payload && payload.killerId != null ? payload.killerId : null,
    killerLabel: killerLabelFor(state, payload && payload.killerId),
    tick: state.tick || 0,
    t: Number(state.simTime || 0),
    wreckClass: cls ? cls.id : 'battlefield',
    wreckClassLabel: cls ? cls.label : 'Battlefield Wreck',
    source: 'entity:killed',
    encounterId: encounterCausality && encounterCausality.encounterId || data.ai && data.ai.encounterId || null,
    encounterFingerprint,
    motiveId: encounterCausality && encounterCausality.motiveId || null,
    freightIdentity: freightIdentityFor(data.cargoManifest),
    cause: null,
    headline: null,
    structurePatch: null,
  };
  // Newly authenticated B5 evidence is a substantive small salvage piece, not 1HP dust.
  // Match the 60-hull sealed tooling rack (salvageOutfits/catalog). This is kill-time
  // authoring only: normalization never upgrades old/damaged/saved or destroyed markers.
  if (marker.patrolPaperwork) { marker.wreckHull = 60; marker.wreckHullMax = 60; }
  marker.manifestResidue = (ownsFiniteWinnowManifest(state, entity) || ownsFiniteCharonSupplyManifest(state, entity)) ? null : wreckCargoResidueFor(data.cargoManifest);
  marker.salvagePool = initialPoolForMarker(marker);
  return marker;
}

function playerWreckMarkerId(state) {
  return 'pwreck_' + hash32(seedOf(state), 'player_wreck').toString(36);
}

function makePlayerWreckMarker(state, payload, entity) {
  const sectorId = sectorIdFrom(state, payload);
  if (!sectorId) return null;
  const pos = posFrom(payload, entity);
  if (!pos) return null;
  const local = globalToSectorLocalForSector(pos, sectorId);
  const zone = zoneAt(sectorId, local.x, local.z);
  const victimClass = victimClassFor(entity, payload);
  const wreckClass = classForVictim(victimClass);
  const cls = wreckClassById(wreckClass) || wreckClassById('fresh');
  const marker = {
    schemaVersion: STATE_VERSION,
    markerId: playerWreckMarkerId(state),
    sectorId,
    zoneId: zone && zone.id || null,
    zoneName: zone && (zone.name || zone.id) || 'open space',
    zoneType: zone && zone.type || null,
    zoneThreat: zone ? zoneThreat(zone) : 0,
    pos,
    victimId: state.playerId,
    victimClass,
    victimVel: boundedKillVel(payload?.victimVel || entity?.vel, entity?.vel?.y),
    victimAngVel: boundedKillTumble(entity && entity.angVel),
    victimMass: boundedVictimMass(entity && entity.mass),
    victimRadius: boundedVictimRadius(entity && entity.radius),
    victimDefId: boundedIdentityText(entity && entity.data && entity.data.defId || null),
    victimVisual: victimVisualFor(entity && entity.data, entity?.team),
    victimRot: numberOr(entity && entity.rot),
    victimPitch: numberOr(entity && entity.pitch),
    victimBank: numberOr(entity && entity.bank),
    victimLabel: victimLabelFor(entity, payload) || 'Your Hull',
    victimFactionId: entity && entity.factionId || payload && payload.factionId || null,
    killerId: payload && payload.killerId != null ? payload.killerId : null,
    killerLabel: killerLabelFor(state, payload && payload.killerId),
    tick: state.tick || 0,
    t: Number(state.simTime || 0),
    wreckClass: cls ? cls.id : 'fresh',
    wreckClassLabel: cls ? cls.label : 'Your Hull',
    source: 'player:death',
    encounterId: PLAYER_WRECK_ENCOUNTER_ID,
    encounterFingerprint: null,
    motiveId: null,
    freightIdentity: null,
    cause: null,
    headline: null,
    structurePatch: null,
    playerWreck: true,
    kind: PLAYER_WRECK_KIND,
  };
  // SF-296 dignified recovery: the defeat receipt names the exact cargo this loss scours off the
  // player's hold (buildRecoveryPlan.cargoLosses — combat removes precisely these units at
  // recovery). That scoured share keeps the same destruction-residue law as every manifest hull
  // (floor(30%) per line, capped): flying back to your own hull and salvaging it is a real,
  // attainable job with real cargo value — not a free bailout, not a total loss, and one pool
  // that drains like any wreck. Empty holds keep the generic pool, byte-identical to the old
  // behavior.
  const scouredLosses = payload && payload.recovery && Array.isArray(payload.recovery.cargoLosses)
    ? payload.recovery.cargoLosses
    : null;
  marker.manifestResidue = scouredLosses ? wreckCargoResidueFor({ lines: scouredLosses }) : null;
  marker.salvagePool = initialPoolForMarker(marker);
  return marker;
}

function trimCauses(causes) {
  const priority = { active: 5, offered: 4, open: 3, contained: 2, remedied: 1, exhausted: 0 };
  const list = Object.values(causes || {})
    .map(normalizeCausalAftermath)
    .filter(Boolean)
    .sort((a, b) => ((priority[b.status] || 0) - (priority[a.status] || 0))
      || (b.createdTick - a.createdTick)
      || (b.createdAt - a.createdAt)
      || String(a.fingerprint).localeCompare(String(b.fingerprint)))
    .slice(0, MAX_CAUSES);
  return Object.fromEntries(list.map((cause) => [cause.fingerprint, cause]));
}

export function causalAftermathForSector(state, sectorId) {
  const own = ensureAftermathState(state);
  if (!own || !sectorId) return [];
  return Object.values(own.causes)
    .filter((cause) => cause && cause.sectorId === sectorId)
    .map((cause) => clonePlain(cause))
    .sort((a, b) => (b.createdTick - a.createdTick) || String(a.fingerprint).localeCompare(String(b.fingerprint)));
}

const REMEDY_JOB_WORDS = Object.freeze({
  patrol_clear: 'patrol',
  recon_scan: 'survey',
  bounty_hunt: 'bounty',
  cargo_delivery: 'replacement freight',
  salvage_retrieval: 'recovery',
});

// The sector gives up on a wound: say so once, in plain words. `source` keeps the chronicler from
// also filing this record-channel line as a second story fact (the exhausted fact owns it).
function announceExhaustedCause(bus, cause) {
  if (!bus || typeof bus.emit !== 'function' || !cause) return null;
  const sector = SECTOR_BY_ID.get(cause.sectorId);
  const place = sector && sector.name || cause.zoneName || 'The sector';
  const job = REMEDY_JOB_WORDS[cause.remedyType] || String(cause.consequenceKind || 'repair');
  const headline = `${place}: the board stopped posting the ${job} job. Whatever broke here stays broken.`;
  bus.emit('news:headline', {
    headline,
    text: headline,
    kind: 'aftermath-exhausted',
    sectorId: cause.sectorId,
    fingerprint: cause.fingerprint,
    source: 'aftermath:causeExhausted',
  });
  bus.emit('news:publish', {
    id: `aft:exhausted:${cause.fingerprint}`,
    text: headline,
    kind: 'aftermath-exhausted',
    sectorId: cause.sectorId,
  });
  return headline;
}

function rememberCause(state, bus, payload) {
  const own = ensureAftermathState(state);
  const cause = causalAftermath(payload && payload.causality, payload && payload.outcome, {
    tick: state && state.tick,
    t: payload && payload.t,
  });
  if (!cause) return null;
  const prior = own.causes[cause.fingerprint];
  if (prior && (prior.status === 'remedied' || prior.status === 'exhausted')) return prior;
  const merged = normalizeCausalAftermath({ ...cause, ...(prior || {}) });
  own.causes[merged.fingerprint] = merged;
  own.causes = trimCauses(own.causes);
  for (const marker of own.bySector[merged.sectorId] || []) {
    if (marker && marker.encounterFingerprint === merged.fingerprint) marker.cause = clonePlain(merged);
  }
  if (bus && typeof bus.emit === 'function') {
    bus.emit('aftermath:causeRecorded', clonePlain(merged));
  }
  return merged;
}

// Select a single canonical row for each retained identity across the entire bag. A
// corrupt save may repeat the same id in many buckets; those copies cannot multiply
// the route's at-most-three-record overflow. Unrelated protected rows keep their law.
function retainedCinderRows(state, bySector, incomingMarker = null) {
  let canonical;
  function readCanonicalMarkers() {
    canonical = new Map();
    const normalized = [];
    for (const [sectorId, rows] of Object.entries(bySector || {})) {
      for (const row of Array.isArray(rows) ? rows : []) {
        if (!row || row.sectorId !== sectorId || canonical.has(row.markerId)) continue;
        const marker = normalizeMarker(row);
        if (!marker) continue;
        canonical.set(marker.markerId, row);
        normalized.push(marker);
      }
    }
    return normalized;
  }
  const ids = cinderRetentionIds(state, incomingMarker, readCanonicalMarkers);
  const retained = new Map();
  if (ids.size) {
    if (!canonical) readCanonicalMarkers();
    for (const id of ids) if (canonical.has(id)) retained.set(id, canonical.get(id));
  }
  return retained;
}

function isDuplicateRetainedRow(row, retained) {
  return row && retained.has(row.markerId) && retained.get(row.markerId) !== row
    && !isProtectedMarker(row);
}

function rememberMarker(state, bus, marker, onEvicted = null, { publishNews = true, owner = null } = {}) {
  const own = ensureAftermathState(state);
  if (!own || !marker || !marker.sectorId || !marker.markerId) return null;
  const arr = own.bySector[marker.sectorId] || (own.bySector[marker.sectorId] = []);
  if (arr.some((item) => item && item.markerId === marker.markerId)) return marker;
  if (marker.encounterFingerprint && own.causes[marker.encounterFingerprint]) {
    marker.cause = clonePlain(own.causes[marker.encounterFingerprint]);
  }
  arr.unshift(marker);
  const retained = retainedCinderRows(state, own.bySector, marker);
  if (retained.size) {
    for (const rows of Object.values(own.bySector)) {
      if (!Array.isArray(rows)) continue;
      for (let i = rows.length - 1; i >= 0; i--) {
        if (isDuplicateRetainedRow(rows[i], retained)) rows.splice(i, 1);
      }
    }
  }
  // Arena bodies are capped separately; retain a bounded history after bodies retire.
  const markerCap = isArenaWreckSectorId(marker.sectorId) ? ARENA_MARKER_CAP : MAX_PER_SECTOR;
  if (arr.length > markerCap) {
    // At most three real Cinder hull records may share the existing protected-row
    // overflow rule. This is metadata retention, never a live-body pin or sale permit.
    const evicted = [];
    while (arr.length > markerCap) {
      let idx = -1;
      for (let i = arr.length - 1; i >= 0; i--) {
        if (!isProtectedMarker(arr[i]) && retained.get(arr[i]?.markerId) !== arr[i]
            && !owner?._keepLiveMarker(arr[i])) {
          idx = i;
          break;
        }
      }
      if (idx < 0) break;
      evicted.push(arr.splice(idx, 1)[0]);
    }
    if (evicted.length && typeof onEvicted === 'function') onEvicted(evicted);
  }
  if (bus && typeof bus.emit === 'function') {
    const headline = marker.headline || newsLine(marker);
    marker.headline = headline;
    bus.emit('aftermathWreck:recorded', clonePlain(marker));
    if (!publishNews) return marker;
    bus.emit('news:headline', {
      headline,
      text: headline,
      kind: 'battle-aftermath',
      sectorId: marker.sectorId,
      zoneId: marker.zoneId,
      zoneName: marker.zoneName,
      markerId: marker.markerId,
    });
    // `news:headline` is a system-side record no UI presents; the player news surface presents
    // `news:publish` verbatim — but only lines carrying a citation key survive its
    // tickerEventRef gate, so the id here is load-bearing, not bookkeeping. Ambient battle
    // residue is throttled to one publish per window: an eight-kill fight must not fire eight
    // voice/toast lines in one tick. The player hull and recovery-offer lines always publish.
    const ambient = marker.source === 'entity:killed' && !isPlayerWreckMarker(marker);
    const now = Number(state && state.simTime) || 0;
    if (!ambient || !(own.lastAmbientNewsAt) || now - own.lastAmbientNewsAt >= AMBIENT_NEWS_WINDOW_S) {
      if (ambient) own.lastAmbientNewsAt = now;
      bus.emit('news:publish', {
        id: `aft:news:${marker.markerId}`,
        text: headline,
        kind: 'battle-aftermath',
        sectorId: marker.sectorId,
        zoneId: marker.zoneId,
        zoneName: marker.zoneName,
        markerId: marker.markerId,
      });
    }
  }
  return marker;
}

function normalizeVictimRegistry(input) {
  if (!input || typeof input !== 'object') return null;
  const shipName = boundedIdentityText(input.shipName);
  const captain = boundedIdentityText(input.captain);
  if (!shipName || !captain) return null;
  return { shipName, captain };
}

function normalizeMarker(input) {
  if (!input || typeof input !== 'object') return null;
  if (!input.markerId || !input.sectorId || !input.pos) return null;
  const x = Number(input.pos.x);
  const z = Number(input.pos.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  const victimMission = normalizeVictimMission(input.victimMission);
  const marker = {
    schemaVersion: STATE_VERSION,
    markerId: String(input.markerId),
    sectorId: String(input.sectorId),
    zoneId: input.zoneId || null,
    zoneName: input.zoneName || input.zoneId || 'Unknown Zone',
    zoneType: input.zoneType || null,
    zoneThreat: Number.isFinite(input.zoneThreat) ? input.zoneThreat : 0,
    pos: Number.isFinite(input.pos.y) && input.pos.y !== 0 ? { x, y: input.pos.y, z } : { x, z },
    victimId: input.victimId == null ? null : input.victimId,
    victimClass: input.victimClass || 'ship',
    ...(victimMission ? { victimMission } : {}),
    victimVel: boundedKillVel(input.victimVel),
    victimAngVel: boundedKillTumble(input.victimAngVel),
    victimMass: boundedVictimMass(input.victimMass),
    // Legacy markers carry no radius — normalize to null so the spawn spec falls back to
    // WRECK_RADIUS exactly like the day the marker was written.
    victimRadius: boundedVictimRadius(input.victimRadius),
    victimDefId: boundedIdentityText(input.victimDefId),
    // Legacy markers carry no visual identity — null falls back to the bare def id at resolve
    // time, exactly like the day the marker was written.
    victimVisual: normalizeVictimVisual(input.victimVisual),
    victimRot: numberOr(input.victimRot),
    victimPitch: numberOr(input.victimPitch),
    victimBank: numberOr(input.victimBank),
    victimLabel: input.victimLabel || input.victimClass || 'ship',
    victimFactionId: input.victimFactionId || null,
    killerId: input.killerId == null ? null : input.killerId,
    // Markers written before the record carried a name restore to null — the black box
    // then honestly reports an unidentified killer rather than guessing one.
    killerLabel: boundedIdentityText(input.killerLabel),
    // The minted captain rides the same law (inf-wreck-captain): markers written before
    // the capture restore to null, and the scan honestly stays silent about who was aboard
    // rather than re-minting against an id that may have recycled.
    patrolPaperwork: normalizePatrolPaperwork(input.patrolPaperwork),
    victimRegistry: normalizeVictimRegistry(input.victimRegistry),
    tick: Number.isFinite(input.tick) ? input.tick : 0,
    t: Number.isFinite(input.t) ? input.t : 0,
    wreckClass: input.wreckClass || 'battlefield',
    wreckClassLabel: input.wreckClassLabel || 'Battlefield Wreck',
    source: input.source || 'entity:killed',
    encounterId: input.encounterId || null,
    encounterFingerprint: input.encounterFingerprint || null,
    motiveId: input.motiveId || null,
    freightIdentity: freightIdentityFor(input.freightIdentity),
    cause: normalizeCausalAftermath(input.cause),
    headline: boundedIdentityText(input.headline),
    structurePatch: normalizeStructurePatch(input.structurePatch),
    ...wreckIntegrity(input),
  };
  // Restore the residue BEFORE the salvage pool fallback: a marker saved without an explicit
  // pool rebuilds its pool from its own residue, not from the generic class default.
  marker.manifestResidue = normalizeSalvagePool(input.manifestResidue);
  if (input.pinWreck === true) marker.pinWreck = true;
  if (input.haulMass > 0) marker.haulMass = boundedVictimMass(input.haulMass);
  if (input.physicalBreakup === true) marker.physicalBreakup = true;
  if (input.fracturePiece === 'remainder') {
    marker.fracturePiece = 'remainder';
    marker.fractureSeamId = boundedIdentityText(input.fractureSeamId);
    marker.fractureVisual = normalizeFractureVisual(input.fractureVisual);
    marker.fractureVictimRadius = boundedVictimRadius(input.fractureVictimRadius);
    marker.fractureRuptureFired = input.fractureRuptureFired === true;
  }
  if (isSiteWreckMarker(input)) {
    marker.siteId = WARM_FREIGHTER_HOST.siteId;
    marker.siteOutcome = ['live', 'destroyed', 'exhausted', 'claimed'].includes(input.siteOutcome)
      ? input.siteOutcome : 'live';
    marker.pinWreck = true;
    if (input.sitePlayerOwned === true) marker.sitePlayerOwned = true;
    if (input.siteClaimedBy) marker.siteClaimedBy = boundedIdentityText(input.siteClaimedBy);
    if (input.siteCustodyOwner) marker.siteCustodyOwner = boundedIdentityText(input.siteCustodyOwner);
  }
  if (input.playerWreck === true || input.kind === PLAYER_WRECK_KIND) {
    marker.playerWreck = true;
    marker.kind = PLAYER_WRECK_KIND;
    if (!marker.encounterId) marker.encounterId = PLAYER_WRECK_ENCOUNTER_ID;
  }
  const savedPool = normalizeSalvagePool(input.salvagePool);
  marker.salvagePool = savedPool == null ? initialPoolForMarker(marker) : savedPool;
  // Pre-rack saves have commodity counts only. Never replenish the pool
  // from optional provenance, even if a save was taken halfway through a cut.
  if (Array.isArray(input.salvageLots)) {
    const left = { ...marker.salvagePool };
    for (const row of input.salvageLots) {
      const id = row?.commodityId;
      if (!row?.lotId || typeof row.lotId !== 'string' || !(left[id] > 0)) continue;
      const qty = Math.min(left[id], Math.floor(Number(row.qty)));
      if (!(qty > 0)) continue;
      (marker.salvageLots ||= []).push({ lotId: row.lotId, commodityId: id, qty });
      left[id] -= qty;
    }
  }
  return marker;
}

function trimAndSort(markers, retained, cap = MAX_PER_SECTOR, capture = null) {
  let normalized = markers.filter(row => !isDuplicateRetainedRow(row, retained))
    .map(row => ({ row, marker: normalizeMarker(capture ? capture._snapshotMarker(row) : row) })).filter(item => item.marker);
  // The authored site has exactly one bounded row, including its terminal state.
  const siteRows = normalized.filter(item => isSiteWreckMarker(item.marker));
  if (siteRows.length > 1) {
    const rank = { live: 0, claimed: 1, exhausted: 2, destroyed: 3 };
    const winner = siteRows.reduce((a, b) => rank[b.marker.siteOutcome] > rank[a.marker.siteOutcome] ? b : a);
    normalized = normalized.filter(item => !isSiteWreckMarker(item.marker) || item === winner);
  }
  const keep = item => isProtectedMarker(item.marker) || retained.get(item.marker.markerId) === item.row;
  const protectedMarkers = normalized.filter(keep).map(item => item.marker);
  const rest = normalized
    .filter((item) => !keep(item)).map(item => item.marker)
    .sort((a, b) => (b.tick - a.tick) || (b.t - a.t) || String(a.markerId).localeCompare(String(b.markerId)))
    .slice(0, Math.max(0, cap - protectedMarkers.length));
  return [...protectedMarkers, ...rest].sort((a, b) => (b.tick - a.tick) || (b.t - a.t)
    || String(a.markerId).localeCompare(String(b.markerId)));
}

/**
 * W1 provenance at the `salvage:completed` seam: March's reconciliation counts a hull the PLAYER
 * recovered, not every producer that retires a wreck through the same event.
 *  - The player beam (`mining.js`) stamps `source: 'player_beam'`; the legacy `'mining'` value
 *    stays accepted for older emitters.
 *  - A missing or unknown source is not player work. Any future producer must opt in with an
 *    explicit player-salvage source rather than inheriting credit by leaving the field off.
 *  - `gravedigger:bury` is the pit's disposal path. It is excluded whether the ground buried the
 *    hull autonomously or paid the keeper's compost fee (`paid: true`): a paid compost is a
 *    disposal transaction, not a recovered manifest.
 *  - `rook:booth*` sales are purchases, not salvage.
 */
export function salvageCompletedByPlayer(payload) {
  const source = payload && payload.source;
  return source === 'mining' || source === 'player_beam';
}

export const aftermathWrecks = {
  name: 'aftermathWrecks',
  // trimAndSort/trimCauses/serializeEcology rebuild every marker, cause and field fresh — the
  // returned snapshot owns all of its branches.
  saveSnapshotOwned: true,

  init(ctx) {
    this.state = ctx && ctx.state;
    this.bus = ctx && ctx.bus;
    this.helpers = ctx && ctx.helpers || {};
    this.registry = ctx && ctx.registry || null;
    this._spawned = new Map();
    this._chipImpactCount = 0;
    this._chipImpactTick = -1;
    registerPool('wrecks', {
      count: () => this._arenaWreckBodies(arenaWreckSectorId(this.state)).length,
      evictOldest: (n) => this._enforceArenaWreckCap(arenaWreckSectorId(this.state), n),
    }, this.state);
    // Transient object identity, not another persistence ledger. A recycled numeric id
    // (even with copied marker data) is not the body this owner actually bound.
    this._boundWreckMarkers = new WeakMap();
    // Dead victim body -> { markerId, generation } (see _killLife).
    this._killLifeMarkers = new WeakMap();
    this._siteWreckLife = null;
    this._siteAdmissionPending = false;
    // Companion debris bodies, keyed by the marker whose kill threw them. Unbound (no
    // markerId/provenance on the entity) so no durable marker owns them — the map is their
    // only handle, and retiring a marker retires its shard with it (cap, eviction, completion).
    this._shards = new Map();
    this._ecologySpawned = new Map();
    // Bound occupant refs keyed by ecology slot key: entity ids recycle, so a queued
    // destroyed receipt for a dead occupant must not unbind the slot's live inhabitant.
    this._ecologySpawnedEntity = new Map();
    // liveId -> slotKey inversion of _ecologySpawned, kept at every bind/unbind site so
    // the inhabitant-gone join is O(1) instead of an O(map) walk per corpse. Only
    // singly-bound ids carry a reverse edge — a duplicated liveId falls back to the walk.
    this._ecologyLiveToKey = new Map();
    this._pendingOffers = new Map();
    // markerIds whose kill-wreck body is queued on the deferred spawn lane: mining asks
    // immediateWreckPlan inside the same entity:killed emit and must stand down (deferred),
    // exactly as it does for a cinder capacity refusal.
    this._pendingKillWrecks = new Set();
    // Enqueue-time cohort facts per pending marker (run/wave/settled), persisted
    // so a save landing in the deferred window restores the same wreck facts
    // the straight drain would have used.
    this._pendingKillWreckFacts = new Map();
    this._saveRestoring = false;
    ensureAftermathState(this.state);

    this._patrolScanWitnesses = new Map();
    this._patrolPulse = null;
    this._onPatrolPulse = payload => this._witnessPatrolPulse(payload);
    this._onPatrolResolved = payload => this._observePatrolWreck(payload);
    this._clearPatrolPulse = () => { this._patrolScanWitnesses.clear(); };
    this._resetPatrolPulse = () => { this._clearPatrolPulse(); this._patrolPulse = null; };
    this._onKilled = (payload) => {
      this._noteInhabitantGone(payload);
      if (this._retireKilledWreck(payload)) return;
      if (!payload?.shattered && !payload?.swarmBreak?.chunks.length) this._recordKill(payload || {});
    };
    this._onPlayerDeath = (payload) => this._recordPlayerDeath(payload || {});
    // Subscribed to the coalesced batch receipt (one dispatch per flush for the whole corpse
    // set) — ecology bookkeeping needs the ids, not one call per corpse. A bare single
    // payload still dispatches for hosts that emit entity:destroyed directly in tests.
    this._onDestroyed = (batch) => {
      const receipts = batch && batch.receipts;
      if (Array.isArray(receipts)) {
        for (const p of receipts) this._noteInhabitantGone(p);
      } else {
        this._noteInhabitantGone(batch);
      }
    };
    this._onFieldSource = (payload) => this.registerWreckFieldSource(payload || {});
    this._onSectorEnter = (payload) => {
      // Sync lane (emit listener, tests, save:loaded): drain the chunked steps inline.
      for (const _ of this._enterSteps(payload)) { /* inline */ }
    };
    this._enterSteps = function* (payload) {
      const sectorId = payload && payload.sectorId;
      // A tail-drained emit carries the epoch of the enter that minted it: a replayed
      // payload whose enterEpoch no longer matches the world's serial is stale — spawning
      // its wreck field mints bodies the exit path never removes (_clearLiveRefs only
      // unbinds tracking). Synthetic payloads carry no epoch and always run.
      if (payload && payload.enterEpoch != null && this.state && this.state.world
          && this.state.world.enterSerial != null
          && payload.enterEpoch !== this.state.world.enterSerial) return;
      yield* this._spawnForSectorSteps(sectorId);
    };
    this._onSectorExit = (payload) => { this._resetPatrolPulse(); clearChainWreckWitnesses(this.state); this._clearLiveRefs(payload && payload.sectorId); };
    this._onSalvageCompleted = (payload) => this._salvageCompleted(payload || {});
    this._onEncounterResolved = (payload) => {
      const cause = rememberCause(this.state, this.bus, payload || {});
      // The wreck materializes on the kill, which is before the raid resolves. Stamp the
      // cause onto that live body so a scan can read it without leaving and coming back.
      if (cause) this._stampLiveCause(cause);
      if (cause && this.state.player?.custodyLedger?.raidAftermath?.[`raid:${cause.fingerprint}`]?.status === 'settled') {
        this._settleMission({ source: 'encounterAftermath', causeFingerprint: cause.fingerprint }, true);
      }
    };
    this._onDocked = (payload) => this._offerAtStation(payload && payload.stationId);
    this._onFreightCustody = (payload) => this._relayRaidFreight(payload || {});
    this._onSurvivorEjected = (payload) => this._relayRaidSurvivor(payload || {});
    this._onCustodySettled = (payload) => this._settleMission({
      source: 'encounterAftermath', causeFingerprint: payload?.fingerprint,
    }, true);
    this._onOfferBoarded = (payload) => this._markOfferBoarded(payload || {});
    this._onMissionAccepted = (payload) => this._markMissionActive(payload || {});
    this._onMissionCompleted = (payload) => this._settleMission(payload || {}, true);
    this._onMissionFailed = (payload) => this._settleMission(payload || {}, false);
    this._onNewGame = () => this.newGame();
    this._onSaveRestoring = () => { this._resetPatrolPulse(); clearChainWreckWitnesses(this.state); this._saveRestoring = true;this._siteAdmissionPending = false; };
    this._onSaveLoaded = () => {
      clearChainWreckWitnesses(this.state);
      this._saveRestoring = false;
      this._spawned.clear();
      if (this._shards) this._shards.clear();
      // A marker whose kill-wreck sat on the deferred spawn lane at save time spawns
      // on the first restored tick, not at the load boundary, so its allocation
      // lands where the straight run's deferred job lands it.
      if (this.state?.restoreInProgress === true) this._pendingLoadSpawn = true;
      else this._spawnForSector(this.state && this.state.world && this.state.world.currentSectorId);
      if (this._siteAdmissionPending) {
        this._siteAdmissionPending = false;
        this.admitSiteWreck(WARM_FREIGHTER_HOST.siteId);
      }
    };
    this._onSaveError = () => { this._saveRestoring = false; };
    this._onHaulRelease = () => {
      const sectorId = arenaWreckSectorId(this.state);
      if (sectorId) this._enforceArenaWreckCap(sectorId, 0);
    };
    this._onLooseImpact = (payload) => this._shedImpactChips(payload || {});
    this._onRuptureFired = (payload) => this._setRuptureClipFired(payload || {});

    if (this.bus && typeof this.bus.on === 'function') {
      this.bus.on('scan:pulse', this._onPatrolPulse);
      this.bus.on('scan:wreckResolved', this._onPatrolResolved);
      this.bus.on('scan:completed', this._clearPatrolPulse);
      this.bus.on('entity:killed', this._onKilled);
      this.bus.on('player:death', this._onPlayerDeath);
      this.bus.on('entity:destroyedBatch', this._onDestroyed);
      this.bus.on('wreckField:source', this._onFieldSource);
      this.bus.on('physics:impact', this._onLooseImpact);
      this.bus.on('haul:dropped', this._onHaulRelease);
      this.bus.on('haul:shed', this._onHaulRelease);
      // Render-side rupture-clip reports: sim owns the durable fractureRuptureFired latch.
      this.bus.on('wreck:ruptureFired', this._onRuptureFired);
      this.bus.on('sector:enter', this._onSectorEnter);
      this.bus.on('sector:exit', this._onSectorExit);
      this.bus.on('salvage:completed', this._onSalvageCompleted);
      this.bus.on('encounter:resolved', this._onEncounterResolved);
      this.bus.on('dock:docked', this._onDocked);
      this.bus.on('freight:custodyChanged', this._onFreightCustody);
      this.bus.on('survivorPod:ejected', this._onSurvivorEjected);
      this.bus.on('custody:aftermathSettled', this._onCustodySettled);
      this.bus.on('mission:offerBoarded', this._onOfferBoarded);
      this.bus.on('mission:accepted', this._onMissionAccepted);
      this.bus.on('mission:completed', this._onMissionCompleted);
      this.bus.on('mission:failed', this._onMissionFailed);
      this.bus.on('mission:expired', this._onMissionFailed);
      this.bus.on('game:new', this._onNewGame);
      this.bus.on('game:newGame', this._onNewGame);
      this.bus.on('save:restoring', this._onSaveRestoring);
      this.bus.on('save:loaded', this._onSaveLoaded);
      this.bus.on('save:error', this._onSaveError);
    }
  },

  newGame() {
    this._resetPatrolPulse?.();
    clearChainWreckWitnesses(this.state);
    this._saveRestoring = false;
    this._siteWreckLife = null;
    this._siteAdmissionPending = false;
    const prior = this.state && this.state.aftermathWrecks && Number.isFinite(this.state.aftermathWrecks.runToken)
      ? this.state.aftermathWrecks.runToken >>> 0
      : 0;
    if (this.state) {
      this.state.aftermathWrecks = {
        schemaVersion: STATE_VERSION, bySector: {}, causes: {}, ecology: {}, seed: seedOf(this.state),
        runToken: (prior + 1) >>> 0,
      };
    }
    if (this._spawned) this._spawned.clear();
    if (this._shards) this._shards.clear();
    if (this._ecologySpawned) this._ecologySpawned.clear();
    if (this._ecologySpawnedEntity) this._ecologySpawnedEntity.clear();
    if (this._ecologyLiveToKey) this._ecologyLiveToKey.clear();
    if (this._pendingOffers) this._pendingOffers.clear();
    if (this._pendingKillWrecks) this._pendingKillWrecks.clear();
    if (this._pendingKillWreckFacts) this._pendingKillWreckFacts.clear();
  },

  update(_dt, state) {
    this._flushImpactChips();
    const sectorId = state && state.world && state.world.currentSectorId;
    if (!sectorId || this._saveRestoring) return;
    if (this._pendingLoadSpawn) {
      this._pendingLoadSpawn = false;
      // Re-enqueue lane-pending kill wrecks so they mint on the deferred lane's
      // own cadence, exactly as the straight run's queued jobs do.
      if (this._pendingKillWrecks && this._pendingKillWrecks.size
        && this.helpers && typeof this.helpers.deferEntitySpawnJob === 'function') {
        for (const markerId of [...this._pendingKillWrecks]) {
          const marker = this._markerById(markerId);
          if (!marker) {
            this._pendingKillWrecks.delete(markerId);
            if (this._pendingKillWreckFacts) this._pendingKillWreckFacts.delete(markerId);
            continue;
          }
          const facts = this._pendingKillWreckFacts ? this._pendingKillWreckFacts.get(markerId) : null;
          queueKillWreck(this, marker, facts);
        }
      }
      this._spawnForSector(sectorId);
    }
    this._reconcileSiteWreck();
    this._syncEcologyForSector(sectorId);
    this._driveScavengers(state, sectorId);
  },

  // Impact tear-off for loose bodies (hullFracture.IMPACT_TEAROFF_LAW): a wreck meeting
  // rock/station/craft at tumble-class closing speed sheds bounded chips — the
  // break-apart beat of the hull-burst overhaul (`combat.tumbleFling`), for the debris a
  // blast already sent flying. Admission here (cooldown, per-wreck lifetime cap, mass
  // floor, real dynamic body only); the chip bodies are hullFracture's own tear-off spec.
  // Ships keep the collisionConsequences path — this is the loose-body sibling, not a
  // second ship rule.
  _shedImpactChips(payload) {
    const state = this.state;
    if (!state || !payload) return;
    const tick = state.tick | 0;
    if (this._chipImpactTick !== tick) {
      this._flushImpactChips();
      this._chipImpactTick = tick;
      this._chipImpactCount = 0;
      const diag = this.registry?.get?.('physics')?._sg02?._diagnostics;
      if (diag) { diag.receiptsCosmetic = 0; diag.receiptsMerged = 0; }
    }
    const a = state.entities.get(payload.aId);
    const b = state.entities.get(payload.bId);
    if (a?.type !== 'wreck' && b?.type !== 'wreck') return;
    const diag = this.registry?.get?.('physics')?._sg02?._diagnostics;
    if (diag) diag.receiptsCosmetic = (diag.receiptsCosmetic || 0) + 1;
    if (this._chipImpactCount < IMPACT_COSMETIC_PER_TICK) {
      this._chipImpactCount++;
      this._processImpactChips(payload);
      return;
    }
    const dp = Math.abs(Number(payload.dp) || Number(payload.impulse) || 0);
    if (!(dp > 0)) return;
    if (diag) diag.receiptsMerged = (diag.receiptsMerged || 0) + 1;
    const pos = payload.pos || a?.pos || b?.pos || { x: 0, z: 0 };
    const key = `${Math.floor((Number(pos.x) || 0) / 160)},${Math.floor((Number(pos.z) || 0) / 160)}`;
    const cells = this._chipImpactCells || (this._chipImpactCells = new Map());
    const merged = cells.get(key);
    if (merged) merged.dp += dp;
    else cells.set(key, { aId: payload.aId, bId: payload.bId, dp,
      normal: { x: Number(payload.normal?.x) || 0, z: Number(payload.normal?.z) || 0 } });
  },

  _flushImpactChips() {
    const cells = this._chipImpactCells;
    if (!cells || cells.size === 0) return;
    for (const payload of cells.values()) this._processImpactChips(payload);
    cells.clear();
  },

  _processImpactChips(payload) {
    const state = this.state;
    if (!state || !payload) return;
    const dp = Math.abs(Number(payload.dp) || Number(payload.impulse) || 0);
    if (!(dp > 0)) return;
    const a = payload.aId != null ? state.entities.get(payload.aId) : null;
    const b = payload.bId != null ? state.entities.get(payload.bId) : null;
    // Both flanks of a wreck-vs-wreck contact shed independently: each is bounded by its
    // own cooldown, lifetime cap and mass floor, so a mutual slam costs two sprays only
    // when both hulls are heavy enough to earn one. The flank flag is positional, not
    // derived from the payload ids (aId/bId name entities; these are the entities).
    if (a && a.type === 'wreck') this._shedChipsFromWreck(a, true, payload, dp, state);
    if (b && b.type === 'wreck' && b !== a) this._shedChipsFromWreck(b, false, payload, dp, state);
  },

  _shedChipsFromWreck(wreck, wreckIsA, payload, dp, state) {
    if (!wreck || wreck.alive === false || !wreck.data) return;
    if (!isDynamicPhysicsBodyEntity(wreck) || breakupConsumed(wreck)) return;
    const data = wreck.data;
    const count = Number(data.impactChipCount) || 0;
    if (count >= IMPACT_TEAROFF_LAW.maxPerVictim) return;
    const mass = Math.max(0.1, Number(wreck.physicsBody && wreck.physicsBody.mass) || Number(wreck.mass) || 1);
    if (mass < IMPACT_TEAROFF_LAW.minVictimMass) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : (state.tick || 0) / 60;
    const lastAt = Number(data.lastImpactChipAt);
    if (Number.isFinite(lastAt) && now - lastAt < IMPACT_TEAROFF_LAW.cooldownS) return;
    const deltaV = dp / mass;
    if (!(deltaV >= IMPACT_TEAROFF_LAW.deltaV)) return;
    // The chips seed from the struck side: flip the solver's A→B axis so it points away
    // from the wreck's flank of the contact (spawnCollisionTearOff randomizes which side
    // of that line the chips leave on anyway; the note's normal only orients the line).
    const nx = Number(payload.normal && payload.normal.x) || 0;
    const nz = Number(payload.normal && payload.normal.z) || 0;
    const note = {
      victimId: wreck.id,
      pos: combatEventPosition(wreck.pos),
      vel: wreck.vel ? combatEventPosition(wreck.vel) : { x: 0, z: 0 },
      normal: { x: wreckIsA ? nx : -nx, z: wreckIsA ? nz : -nz },
      closingSpeed: deltaV,
      count: deltaV >= IMPACT_TEAROFF_LAW.heavyDeltaV ? 2 : 1,
      tick: state.tick | 0,
      mass,
      radius: Math.max(1, Number(wreck.radius) || 7),
      momentum: dp,
      sectorId: (state.world && state.world.currentSectorId) || null,
    };
    const ctx = { state, helpers: this.helpers, bus: this.bus };
    // Reserve the group on contact. A deferred callback may see the id already
    // occupied by another wreck, or be discarded on a hard sector exit.
    const admission = reserveFracture(state, note.count);
    if (!admission) return;
    data.lastImpactChipAt = now;
    const cancel = () => {
      admission.cancel();
      if (data.lastImpactChipAt === now) data.lastImpactChipAt = lastAt;
    };
    const mint = () => {
      if (state.entities.get(wreck.id) !== wreck || wreck.alive === false) return cancel();
      const spawned = spawnCollisionTearOff(ctx, note, admission);
      if (!spawned) return cancel();
      data.impactChipCount = count + spawned.length;
    };
    mint.ready = () => admission.ready(note.count);
    mint.cancel = cancel;
    if (!this.helpers.deferEntitySpawnJob) mint();
    else if (this.helpers.deferEntitySpawnJob(mint) === false) cancel();
  },

  // Per-tick scavenger behavior. Bounded: one slot per field, fields are few, and slots that are
  // not live scavengers cost one map lookup. Work pacing rides simTime, never wall time or dt, so
  // hitching cannot mint extra salvage and the loop stays deterministic per tick order.
  _driveScavengers(state, sectorId) {
    const own = ensureAftermathState(state);
    if (!own) return;
    const ecology = own.ecology;
    for (const fieldId in ecology) {
      const field = ecology[fieldId];
      if (!field || field.sectorId !== sectorId) continue;
      // The work loop below resolves marker-bound wrecks only (_nearestFieldWreck) — authored
      // salvage/unique field pools have other owners, so driving those fields' scavengers would
      // just order an instant departure. Their resident scavenger holds station until a
      // profession runtime (the Ceres salvor adoption) claims it, like the squatter does.
      if (field.kind !== 'aftermath') continue;
      for (const slot of field.roster || []) {
        if (!slot || slot.role !== 'scavenger' || slot.status !== 'live') continue;
        const entity = this._resolveEcologySlot(field, slot);
        // A shelved occupant resolves to its far row — it owns the slot but has no live
        // body to steer, so the work loop only drives entities that are actually live.
        if (entity && entityFor(this.state, entity.id) === entity) {
          this._driveScavenger(state, field, entity);
        }
      }
    }
  },

  _driveScavenger(state, field, entity) {
    const now = Number(state.simTime) || 0;
    const data = entity.data || (entity.data = {});
    // A hull carrying a job answers to the jobs runtime for steering; the ecology tick must not
    // also command it (an adopted scavenger on a marker-less approach would be ordered away from
    // the very wreck its job is wrangling).
    if (data.jobId) return;
    const work = data.scavengerWork
      || (data.scavengerWork = { state: 'approach', holdQty: 0, nextWorkAt: 0, announcedWreckId: null });

    if (work.state === 'depart') {
      this._scavengerDepart(state, field, entity, work);
      return;
    }

    // Pressed while laden: the rival drops half its cut and runs. Once per life — a hull the
    // player keeps leaning on after the drop has nothing left to scare out of it.
    if (work.holdQty > 0 && !work.pressured
      && entity.hullMax > 0 && (entity.hull / entity.hullMax) <= SCAV_PRESSURE_HULL_FRAC) {
      this._scavengerPressureDrop(state, field, entity, work);
    }

    const wreck = this._nearestFieldWreck(field, entity.pos);
    if (!wreck) {
      // Nothing left to take — with the hold or without it, the worker leaves. An empty-hold
      // idler parked on a stripped field reads as stuck AI, not as a rival.
      this._startScavengerDepart(state, field, entity, work);
      return;
    }

    const dx = wreck.pos.x - entity.pos.x;
    const dz = wreck.pos.z - entity.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > SCAV_WORK_RANGE_WU) {
      work.state = 'approach';
      if (work.approachSince == null) work.approachSince = now;
      else if (now - work.approachSince > SCAV_APPROACH_GIVE_UP_S) {
        this._startScavengerDepart(state, field, entity, work);
      } else {
        this._scavengerIntent(entity, { x: wreck.pos.x, z: wreck.pos.z });
      }
      return;
    }

    // At the wreck: hold station and strip the pool on the work clock. Aim at the wreck so the
    // flight layer keeps commanding the hull — all-zero intent with a settled aim reads as
    // 'no command' and the unbraked hull would coast out of the work ring.
    work.state = 'work';
    work.approachSince = null;
    this._scavengerIntent(entity, { x: wreck.pos.x, z: wreck.pos.z }, true);
    if (now < (work.nextWorkAt || 0)) return;
    work.nextWorkAt = now + SCAV_WORK_INTERVAL_S;
    const taken = this._scavengerTake(state, field, entity, work, wreck);
    if (taken) {
      if (work.announcedWreckId !== wreck.id) {
        work.announcedWreckId = wreck.id;
        this._emitScavenged(field, entity, wreck, taken, true);
      } else {
        this._emitScavenged(field, entity, wreck, taken, false);
      }
    }
    if (work.holdQty >= SCAV_HOLD_CAP || !this._fieldWreckHasSalvage(field)) {
      this._startScavengerDepart(state, field, entity, work);
    }
  },

  // Nearest durable marker-bound wreck in this field. Excluded: the player's own drifting hull
  // (a memorial, not NPC loot), mission-pinned recovery wrecks (mission-owned objects), and
  // authored/unique wrecks without a marker (salvage.js derelicts — their pools have other
  // owners). A wreck only qualifies while it still holds at least one whole work unit.
  _nearestFieldWreck(field, pos) {
    const markers = aftermathForSector(this.state, field.sectorId);
    let best = null;
    let bestD = Infinity;
    for (const marker of markers) {
      if (!marker || isProtectedMarker(marker)) continue;
      if (aftermathFieldId(marker.sectorId, marker.zoneId) !== field.fieldId) continue;
      const entity = this._resolveBoundWreck(marker.markerId);
      if (!entity) continue;
      const pool = entity.data && entity.data.salvagePool;
      if (!pool || !Object.values(pool).some((qty) => qty >= SCAV_TAKE_PER_WORK)) continue;
      const d = Math.hypot(entity.pos.x - pos.x, entity.pos.z - pos.z);
      if (!(d < bestD)) continue;
      bestD = d;
      best = entity;
    }
    return best;
  },

  _fieldWreckHasSalvage(field) {
    return !!this._nearestFieldWreck(field, field.pos);
  },

  // Move one work unit from the wreck's shared salvage pool into the scavenger's hold. The pool
  // object is the marker's own (poolForMarker passes it by reference), so the drain persists
  // across rematerialization exactly like a player beam drain. Draining the last unit retires the
  // marker through the same completion path the player's beam uses.
  _scavengerTake(state, field, entity, work, wreck) {
    const pool = wreck.data.salvagePool;
    if (!pool) return null;
    const markerId = wreck.data.markerId;
    const taken = {};
    let n = SCAV_TAKE_PER_WORK;
    for (const id of Object.keys(pool).sort((a, b) => a.localeCompare(b))) {
      if (n <= 0) break;
      const qty = Math.floor(Number(pool[id]) || 0);
      if (qty <= 0) continue;
      const take = Math.min(qty, n);
      pool[id] = qty - take;
      if (pool[id] <= 0) delete pool[id];
      const cargo = entity.data.cargo || (entity.data.cargo = { items: {} });
      cargo.items[id] = (Math.floor(Number(cargo.items[id]) || 0)) + take;
      work.holdQty += take;
      taken[id] = take;
      n -= take;
    }
    if (!Object.keys(taken).length) return null;
    const remaining = Object.values(pool).reduce((sum, qty) => sum + (Number(qty) || 0), 0);
    if (remaining <= 0 && markerId) {
      // Nothing left to fight over: retire the wreck and its marker like a player strip does,
      // minus the player-recovery receipts (missions/chronicler must not credit the player).
      // Complete BEFORE killing the body — the completion validator resolves the live binding,
      // which only recognizes an alive wreck.
      this._completeByEntity({ wreckId: wreck.id, markerId });
      wreck.alive = false;
    }
    return taken;
  },

  // The rival's whole cut jettisons half its hold as ordinary pods and breaks for the lane.
  // Deterministic scatter (hash-driven angle), shipped pod path, no special-case loot.
  _scavengerPressureDrop(state, field, entity, work) {
    const items = entity.data && entity.data.cargo && entity.data.cargo.items;
    if (!items) return;
    const total = Object.values(items).reduce((sum, qty) => sum + (Number(qty) || 0), 0);
    if (!(total > 0)) return;
    let toDrop = Math.max(1, Math.ceil(total * SCAV_PRESSURE_DROP_FRAC));
    const seed = seedOf(state);
    const dropped = {};
    const spawnPod = (commodityId, amount) => {
      const ang = (hash32(seed, field.fieldId, String(entity.id), commodityId, 'pressureDrop') % 360)
        * (Math.PI / 180);
      spawnJettisonedCargoPod(state, {
        commodityId,
        amount,
        pos: { x: entity.pos.x, z: entity.pos.z },
        vel: { x: Math.cos(ang) * 30, z: Math.sin(ang) * 30 },
        radius: 3,
        factionId: entity.factionId || 'faction_reach',
        ownerId: entity.id,
        ownerName: 'rival cutter',
      }, this.helpers);
    };
    for (const id of Object.keys(items).sort((a, b) => a.localeCompare(b))) {
      if (toDrop <= 0) break;
      const qty = Math.floor(Number(items[id]) || 0);
      if (qty <= 0) continue;
      const give = Math.min(qty, toDrop);
      items[id] = qty - give;
      if (items[id] <= 0) delete items[id];
      dropped[id] = give;
      toDrop -= give;
      spawnPod(id, give);
    }
    const droppedQty = Object.values(dropped).reduce((sum, qty) => sum + qty, 0);
    if (!(droppedQty > 0)) return;
    work.holdQty = Math.max(0, (work.holdQty || 0) - droppedQty);
    work.pressured = true;
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('wreckEcology:rivalPressured', {
        fieldId: field.fieldId,
        sectorId: field.sectorId,
        zoneId: field.zoneId,
        entityId: entity.id,
        dropped,
        droppedQty,
        heldQty: work.holdQty,
        pos: { x: entity.pos.x, z: entity.pos.z },
      });
    }
    // Lighter now, and done arguing: the rival runs for the lane with what it kept.
    this._startScavengerDepart(state, field, entity, work);
  },

  _startScavengerDepart(state, field, entity, work) {
    work.state = 'depart';
    const seed = seedOf(state);
    const angle = (hash32(seed, field.fieldId, 'scavengerDepart') / 0xffffffff) * Math.PI * 2;
    work.departTarget = {
      x: field.pos.x + Math.cos(angle) * SCAV_DEPART_RANGE_WU,
      z: field.pos.z + Math.sin(angle) * SCAV_DEPART_RANGE_WU,
    };
  },

  _scavengerDepart(state, field, entity, work) {
    const target = work.departTarget
      || (work.departTarget = { x: field.pos.x + SCAV_DEPART_RANGE_WU, z: field.pos.z });
    this._scavengerIntent(entity, target);
    const out = Math.hypot(entity.pos.x - field.pos.x, entity.pos.z - field.pos.z);
    if (out < SCAV_DEPART_RANGE_WU * 0.9) return;
    // Gone for good: the ecology budget was spent on this slot, it does not respawn.
    const slot = (field.roster || []).find((row) => row && row.role === 'scavenger' && row.status === 'live');
    if (slot) {
      slot.status = 'gone';
      if (this._ecologySpawned) this._unbindEcologyKey(ecologySlotKey(field.fieldId, slot.id));
    }
    entity.alive = false;
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('wreckEcology:departed', {
        fieldId: field.fieldId,
        sectorId: field.sectorId,
        zoneId: field.zoneId,
        entityId: entity.id,
        hold: clonePlain(entity.data && entity.data.cargo && entity.data.cargo.items || {}),
        holdQty: work.holdQty,
      });
    }
  },

  // Shared NPC steer language: local-frame move axes plus an aim angle. Passive AI never writes
  // this, so the driver owns the hull's intent while it works the field. holdPosition steers to
  // a stop while keeping the nose on the target (station-keeping, not coasting).
  _scavengerIntent(entity, target, holdPosition = false) {
    const data = entity.data || (entity.data = {});
    const intent = data.intent || (data.intent = {});
    if (!target) {
      intent.moveX = 0;
      intent.moveZ = 0;
      intent.fire = false;
      return;
    }
    const dx = target.x - entity.pos.x;
    const dz = target.z - entity.pos.z;
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len;
    const uz = dz / len;
    const cf = Math.cos(entity.rot || 0);
    const sf = Math.sin(entity.rot || 0);
    if (holdPosition) {
      intent.moveX = 0;
      intent.moveZ = 0;
    } else {
      intent.moveZ = Math.max(-1, Math.min(1, cf * ux + sf * uz));
      intent.moveX = Math.max(-1, Math.min(1, -sf * ux + cf * uz));
    }
    intent.aimAngle = Math.atan2(dz, dx);
    intent.fire = false;
  },

  _emitScavenged(field, entity, wreck, taken, first) {
    if (!this.bus || typeof this.bus.emit !== 'function') return;
    this.bus.emit('wreckEcology:scavenged', {
      fieldId: field.fieldId,
      sectorId: field.sectorId,
      zoneId: field.zoneId,
      entityId: entity.id,
      wreckId: wreck.id,
      markerId: wreck.data.markerId || null,
      taken,
      first,
    });
    // PIC-26: one cut record on the wreck at the scavenger's contact. The ecology budget,
    // the roster, and the marker are unchanged — this is the torch mark, not a new body.
    const contact = scavengeCutContact(wreck, entity);
    this.bus.emit('presentation:cue', {
      id: 'wreck.scavenge.cut',
      sourceEvent: 'wreckEcology:scavenged',
      sourceId: entity.id,
      targetId: wreck.id,
      position: { x: contact.x, z: contact.z },
      direction: contact.direction,
    });
  },

  // Kill producers emit before the corpse sweep. A repeated report may change killer
  // or tick, but still names the same body. A recycled id belongs to a new life.
  _killLife(entity) {
    if (!entity || typeof entity !== 'object' || !this._killLifeMarkers) return null;
    const life = this._killLifeMarkers.get(entity);
    return life && life.generation === occupantGenerationOf(entity) ? life : null;
  },

  _recordedWreck({ sectorId, markerId }) {
    const rows = ensureAftermathState(this.state).bySector[sectorId];
    return rows?.find(row => row?.markerId === markerId) ?? null;
  },

  _recordKill(payload) {
    const entity = entityFor(this.state, payload.id);
    // A repeat observation of a life already recorded: its row (or nothing, once the
    // row completed or was evicted). It never mints, publishes news or evicts for room.
    const life = this._killLife(entity);
    if (life) return this._recordedWreck(life);
    // Player pirate kills use lawSecurity's witness-gated rescue headline. The wreck still
    // exists even when nobody can report it; generic residue news must not invent a witness.
    const pirate = /pirate|raider|corsair|scavenger/.test(`${payload.victimClass || ''} ${entity?.data?.shipClass || ''} ${entity?.data?.ai?.archetype || ''}`.toLowerCase())
      || (entity?.factionId || payload.factionId) === 'faction_reach';
    const publishNews = !(payload.killerId === this.state.playerId && pirate);
    const marker = makeMarker(this.state, payload, entity);
    if (marker) marker.headline = newsLine(marker);
    // Make room before materializing the new body; its predecessor's marker remains durable.
    if (marker && isArenaWreckSectorId(marker.sectorId)) {
      this._enforceArenaWreckCap(marker.sectorId);
    }
    const remembered = rememberMarker(this.state, this.bus, marker, (evicted) => {
      if (!this._spawned) return;
      for (const item of evicted) {
        if (item && item.markerId) {
          if (isArenaWreckSectorId(item.sectorId)) {
            const body = this._resolveBoundWreck(item.markerId);
            if (body) body.alive = false;
          }
          this._spawned.delete(item.markerId);
          this._retireMarkerShard(item.markerId);
        }
      }
    }, { publishNews, owner: this });
    if (remembered && entity && typeof entity === 'object') {
      if (!this._killLifeMarkers) this._killLifeMarkers = new WeakMap();
      this._killLifeMarkers.set(entity, { sectorId: remembered.sectorId, markerId: remembered.markerId, generation: occupantGenerationOf(entity) });
    }
    if (remembered) {
      rememberChainDeath(this.state, remembered.markerId, payload, entity);
      this._stampNearbyStructurePatch(remembered, payload);
      // A manifested kill re-arms the field's contested stamp (memoized in _populateField) so a
      // freight hauler dying inside a young generic field still draws the fresh contest.
      if (remembered.manifestResidue && Object.keys(remembered.manifestResidue).length) {
        const own = ensureAftermathState(this.state);
        const field = own.ecology[aftermathFieldId(remembered.sectorId, remembered.zoneId)];
        if (field) field.contested = true;
      }
      const current = currentWreckFieldId(this.state);
      if (remembered.sectorId && remembered.sectorId === current) {
        if (isArenaWreckSectorId(remembered.sectorId)) {
          this._spawnArenaKillWreck(remembered, payload);
        } else {
          const playerKill = payload && payload.killerId != null
            && payload.killerId === this.state.playerId;
          if (playerKill) {
            this._spawnArenaKillWreck(remembered, payload);
            this._syncEcologyForSector(remembered.sectorId);
          } else {
            // Non-player adventure kills materialize the field's top-off (up to six bodies)
            // — the burst shape the deferred lane exists for. The fresh marker's own body is
            // mining's synchronous mint either way (unflagged: its plan stays live).
            const sectorId = remembered.sectorId;
            const materialize = () => {
              this._spawnForSector(sectorId);
              this._syncEcologyForSector(sectorId);
            };
            const deferJob = this.helpers && this.helpers.deferEntitySpawnJob;
            if (typeof deferJob === 'function') deferJob(materialize);
            else materialize();
          }
        }
      }
    }
    return remembered;
  },

  _forgetPlayerWrecks() {
    const own = ensureAftermathState(this.state);
    if (!own) return;
    for (const sectorId of Object.keys(own.bySector)) {
      const before = own.bySector[sectorId] || [];
      const after = before.filter((marker) => !isPlayerWreckMarker(marker));
      if (after.length === before.length) continue;
      if (this._spawned) {
        for (const marker of before) {
          if (isPlayerWreckMarker(marker) && marker.markerId) this._spawned.delete(marker.markerId);
        }
      }
      own.bySector[sectorId] = after;
    }
  },

  _recordPlayerDeath(payload) {
    const entity = entityFor(this.state, this.state && this.state.playerId);
    const marker = makePlayerWreckMarker(this.state, payload || {}, entity);
    if (!marker) return null;
    this._forgetPlayerWrecks();
    marker.headline = newsLine(marker);
    const remembered = rememberMarker(this.state, this.bus, marker, (evicted) => {
      if (!this._spawned) return;
      for (const item of evicted) {
        if (item && item.markerId) {
          this._spawned.delete(item.markerId);
          this._retireMarkerShard(item.markerId);
        }
      }
    }, { owner: this });
    if (remembered) {
      const current = currentWreckFieldId(this.state);
      if (remembered.sectorId && remembered.sectorId === current) {
        if (isArenaWreckSectorId(remembered.sectorId)) {
          // Your own hull is a memorial, not a battlefield body: it never counts toward the
          // arena cap (isProtectedMarker) and never competes with a fracture note — mining
          // does not see player:death, so no slam can be pending for this path.
          this._spawnArenaKillWreck(remembered, payload, { skipIfFracture: false });
        } else {
          const sectorId = remembered.sectorId;
          const materialize = () => {
            this._spawnForSector(sectorId);
            this._syncEcologyForSector(sectorId);
          };
          const deferJob = this.helpers && this.helpers.deferEntitySpawnJob;
          if (typeof deferJob === 'function') deferJob(materialize);
          else materialize();
        }
      }
    }
    return remembered;
  },

  // Count only arena bodies bound to ordinary markers, not protected recovery wrecks.
  _arenaWreckBodies(sectorId) {
    const own = ensureAftermathState(this.state);
    const list = own && Array.isArray(own.bySector[sectorId]) ? own.bySector[sectorId] : null;
    if (!list || !this._spawned) return [];
    const bound = [];
    for (const marker of list) {
      if (!marker || isProtectedMarker(marker)) continue;
      const entity = this._resolveBoundWreck(marker.markerId);
      // Aboard hulls share their carrier's body until haul returns them to physics.
      if (entity && !(entity._haul === 'aboard' && entity.physicsBody === false)) bound.push({ marker, entity });
    }
    return bound;
  },

  _keepLiveMarker(marker, body = this._resolveBoundWreck(marker.markerId)) {
    return keepBreakupBody(this.state, body)
      || keepBreakupBody(this.state, this._resolveMarkerShard(marker.markerId));
  },

  _enforceArenaWreckCap(sectorId, incoming = 1) {
    const bound = this._arenaWreckBodies(sectorId);
    if (bound.length + incoming <= ARENA_WRECK_CAP) return 0;
    const player = entityFor(this.state, this.state && this.state.playerId);
    const px = player && player.pos && Number.isFinite(player.pos.x) ? player.pos.x : 0;
    const pz = player && player.pos && Number.isFinite(player.pos.z) ? player.pos.z : 0;
    let retired = 0;
    while (bound.length && bound.length + incoming > ARENA_WRECK_CAP) {
      let pick = -1;
      let farthestSq = -1;
      for (let i = 0; i < bound.length; i++) {
        const entity = bound[i].entity;
        if (this._keepLiveMarker(bound[i].marker, entity)) continue;
        const dx = (entity.pos && Number.isFinite(entity.pos.x) ? entity.pos.x : 0) - px;
        const dz = (entity.pos && Number.isFinite(entity.pos.z) ? entity.pos.z : 0) - pz;
        const distSq = dx * dx + dz * dz;
        if (distSq > farthestSq) { farthestSq = distSq; pick = i; }
      }
      if (pick < 0) return false;
      const { marker, entity } = bound.splice(pick, 1)[0];
      this._writeBackBoundWreck(marker);
      entity.alive = false;
      this._spawned.delete(marker.markerId);
      this._retireMarkerShard(marker.markerId);
      retired++;
      if (this.bus && typeof this.bus.emit === 'function') {
        this.bus.emit('aftermathWreck:retired', {
          markerId: marker.markerId,
          entityId: entity.id,
          sectorId,
          reason: 'arena_cap',
        });
      }
    }
    return retired;
  },

  // The marker's whole body, at the victim's pose, carrying the momentum it died with. A
  // non-player arena kill, and a player kill in adventure, also throws one unbound companion
  // shard (_spawnArenaKillShard) so the death reads as bodies, not one silhouette. A slam kill's
  // body is hullFracture's two seam pieces — mining spawns them from the same entity:killed event
  // and binds the remainder to this marker, so a whole wreck here would draw two bodies for one
  // death; skipIfFracture suppresses the shard too.
  //
  // Keep admission synchronous. A held socket or fresh slam needs the body
  // in this kill emit. Free overkill upgrades the existing deferred job.
  _spawnArenaKillWreck(marker, payload, { skipIfFracture = true } = {}) {
    if (!marker || !this.helpers || typeof this.helpers.spawnEntity !== 'function') return null;
    // A duplicate kill receipt must not mint a second body on the same marker.
    const bound = this._resolveBoundWreck(marker.markerId);
    if (bound && bound.alive !== false) return bound;
    if (this._bodyDeferred(marker)) return null;
    // Fresh-window peek: a slam note whose kill never landed in-window must not suppress this
    // wreck or its companion shard (D168 — the tickless peek used to read stale notes as live).
    if (skipIfFracture && peekPendingSlam(this.state, marker.victimId, this.state.tick)) return null;
    // Hand the marker to mining in this same kill emit. The remove sweep
    // would sever the live socket before a deferred body could accept it.
    if (skipIfFracture && heldBreakupBody(this.state, marker.victimId)) return null;
    // Snapshot the cohort at kill: the run can close between the emit and the drain, and the
    // wreck must read as a body of the run that killed it, not the next one.
    const run = liveSurvivalRun(this.state);
    const runWave = run && Number.isInteger(run.wave) ? run.wave : null;
    // The ship is gone by the time a deferred job runs, so what it leaves is read now.
    const settled = settleFacts(this.state, payload);
    const deferJob = this.helpers && this.helpers.deferEntitySpawnJob;
    if (typeof deferJob === 'function') {
      if (!this._pendingKillWrecks) this._pendingKillWrecks = new Set();
      if (!this._pendingKillWreckFacts) this._pendingKillWreckFacts = new Map();
      this._pendingKillWrecks.add(marker.markerId);
      const facts = { run: !!run, runWave, settled: settled ? clonePlain(settled) : null };
      this._pendingKillWreckFacts.set(marker.markerId, facts);
      queueKillWreck(this, marker, facts);
      return null;
    }
    return this._materializeArenaKillWreck(marker, run, runWave, settled);
  },

  // The death listener runs after this marker was queued, while the donor
  // and borrowed damage receipt still describe the same life. A capacity
  // refusal also returns a deferred plan, but has no job to upgrade.
  deferFracture(markerId, victim, note) {
    const facts = this._pendingKillWreckFacts?.get(markerId);
    if (!facts || facts.fracture || facts.settled?.victimId !== victim.id) return;
    const marker = this._markerById(markerId);
    if (!marker || isProtectedMarker(marker)) return;
    facts.fracture = planDeferredFracture(this.state, victim, note, marker.victimVisual,
      hash32(seedOf(this.state), markerId, 'seam') / 4294967296);
  },

  // The body mint, whether called inside the kill emit (no defer lane on the host) or from
  // the deferred queue at sweep time. run/runWave are the enqueue-time cohort snapshot, and
  // `settled` what the dead ship left (settleFacts).
  _materializeArenaKillWreck(marker, run, runWave, settled = null, fracture = null) {
    if (!marker || !this.helpers || typeof this.helpers.spawnEntity !== 'function') return null;
    const bound = this._resolveBoundWreck(marker.markerId);
    if (bound && bound.alive !== false) return bound;
    if (this._bodyDeferred(marker, true)) return null;
    if (fracture && this._markerById(marker.markerId) === marker) {
      const main = spawnQueuedPair(this, marker, fracture, run, runWave, settled, poolForMarker(marker));
      if (main) return main;
    }
    const entity = this.helpers.spawnEntity(this._specForMarker(marker, { atKill: true }));
    if (!entity) return null;
    if (run && entity.data) {
      // The same cohort tag the wave's own hulls carry: the wreck reads as a body of this run
      // (Massline eligibility, arena census) rather than adventure scenery that wandered in.
      entity.data.runCohort = SURVIVAL_COHORT_TAG;
      if (runWave != null) entity.data.runWave = runWave;
    }
    if (!this._bindLiveMarker(marker, entity)) return null;
    bindChainWreck(this.state, marker.markerId, entity);
    // Same kill tick, companion body. A slam's seam pieces stay the whole story (the kill
    // never reaches this path); the player's own memorial hull is exempt in the shard call.
    noteHaulLeavings(this.state, settled, this._spawnArenaKillShard(marker, run, runWave));
    // Last: the shard takes its mass out of this wreck, and that gives the wreck a new body.
    announceWreckSettled(this.bus, settled, [entity]);
    return entity;
  },

  // §25 Phase 3 "the hit you can see": the unbound second body. Not a second whole ship — it
  // carries no hulkVisual/hulkOfDefId, so the render pass falls to a generic authored
  // place_aftermath_* fragment, and no marker provenance, so it is ordinary grabbable debris.
  // It keeps the victim's momentum plus a push that never opposes it, and its own small salvage
  // pool so the beam path finds it like any wreck. Pure hash-derived placement and spin: never
  // state.rng (FEEL_CONTRACT §D.11). The marker owns its lifetime (_retireMarkerShard).
  _spawnArenaKillShard(marker, run, runWave) {
    if (!marker || !marker.markerId) return null;
    if (isPlayerWreckMarker(marker)) return null;
    if (!this._shards || !this.helpers || typeof this.helpers.spawnEntity !== 'function') return null;
    const existing = this._resolveMarkerShard(marker.markerId);
    if (existing) return existing;
    const parent = this._resolveBoundWreck(marker.markerId);
    const entity = this._releaseArenaShard(marker, parent);
    if (!entity) return null;
    // run === undefined means a direct (non-deferred) call: read the cohort live as before.
    const liveRun = run === undefined ? liveSurvivalRun(this.state) : run;
    const liveWave = runWave !== undefined ? runWave
      : (liveRun && Number.isInteger(liveRun.wave) ? liveRun.wave : null);
    if (liveRun && entity.data) {
      entity.data.runCohort = SURVIVAL_COHORT_TAG;
      if (liveWave != null) entity.data.runWave = liveWave;
    }
    this._shards.set(marker.markerId, entity.id);
    return entity;
  },

  _releaseArenaShard(marker, parent) {
    const seed = seedOf(this.state);
    const victimVel = boundedKillVel(marker.victimVel);
    const speed = Math.hypot(victimVel.x, victimVel.z);
    const victimRadius = boundedVictimRadius(marker.victimRadius) || WRECK_RADIUS;
    const shardRadius = Math.max(ARENA_SHARD_RADIUS_FLOOR, victimRadius);
    // Spread along the actual separation vector. Drifting, the shard leaves 65-80 degrees off the
    // line of travel: thrown ahead, its recoil took half the hulk's speed. Spin picks the side, so
    // the surface speed it adds carries the shard further out, not back to dead ahead.
    const roll = hash32(seed, marker.markerId, 'shardSpreadAngle');
    const side = Math.sign(Number(parent?.angVel) || 0) || (roll % 2 ? 1 : -1);
    const angle = speed > 1e-6
      ? Math.atan2(victimVel.z, victimVel.x) + side * (65 + (roll >>> 1) % 16) * (Math.PI / 180)
      : (hash32(seed, marker.markerId, 'shardOffsetAngle') % 360) * (Math.PI / 180);
    const offsetR = victimRadius + shardRadius + 3 + (hash32(seed, marker.markerId, 'shardOffsetR') % 14);
    const spread = ARENA_SHARD_MIN_SEPARATION_SPEED
      + (hash32(seed, marker.markerId, 'shardSpread') % (ARENA_SHARD_MAX_SEPARATION_SPEED - ARENA_SHARD_MIN_SEPARATION_SPEED + 1));
    return shedArenaShard(this.state, this.helpers, parent, {
      type: 'wreck',
      pos: combatEventPosition({
        x: marker.pos.x + Math.cos(angle) * offsetR,
        z: marker.pos.z + Math.sin(angle) * offsetR,
      }, marker.pos.y),
      radius: shardRadius,
      hull: 1,
      hullMax: 1,
      physicsBody: { shape: 'capsule' },
      homeSectorId: marker.sectorId,
      data: {
        homeSectorId: marker.sectorId,
        sectorId: marker.sectorId,
        persistenceOwner: 'aftermathWrecks',
        parentType: 'ship',
        proportions: WRECK_COLLIDER_PROPORTIONS,
        wreckClass: 'battlefield',
        wreckClassLabel: 'Hull Debris',
        loot: [],
        // Fresh copy: _drainWreck mutates the live pool object, so the frozen constant must
        // never be handed out directly.
        salvagePool: { ...ARENA_SHARD_SALVAGE_POOL },
        salvageTimeLeft: WRECK_SALVAGE_TIME,
        scanLabel: 'Hull Debris',
        // The map's own back-reference for validation/retirement. Not a marker id: the shard is
        // deliberately unbound, so no durable marker or scanner row treats it as a named wreck.
        arenaShardOf: marker.markerId,
        arenaShardSectorId: marker.sectorId,
        killedAt: Number.isFinite(marker.t) ? marker.t : 0,
      },
    }, spread);
  },

  _resolveMarkerShard(markerId) {
    if (!markerId || !this._shards) return null;
    const entityId = this._shards.get(markerId);
    if (entityId == null) return null;
    const entity = entityFor(this.state, entityId);
    if (!entity || entity.alive === false || entity.type !== 'wreck'
      || !entity.data || entity.data.arenaShardOf !== markerId) {
      this._shards.delete(markerId);
      return null;
    }
    return entity;
  },

  _retireMarkerShard(markerId) {
    if (!markerId || !this._shards) return false;
    const entityId = this._shards.get(markerId);
    if (entityId == null) return false;
    this._shards.delete(markerId);
    const entity = entityFor(this.state, entityId);
    if (entity && entity.data && entity.data.arenaShardOf === markerId) entity.alive = false;
    return true;
  },

  /** Admit the one authored site without a victim death, recovery offer or reward. */
  admitSiteWreck(siteId) {
    const C = WARM_FREIGHTER_HOST, state = this.state;
    if (siteId !== C.siteId || !state
      || state.world?.currentSectorId !== C.sectorId
      || state.mode && state.mode !== 'flight') return null;
    if (this._saveRestoring) { this._siteAdmissionPending = true;return null; }
    this._reconcileSiteWreck();
    let marker = this._markerById(C.markerId);
    if (marker && !isSiteWreckMarker(marker)) return null;
    if (!marker) {
      marker = normalizeMarker({
        markerId: C.markerId, sectorId: C.sectorId, siteId: C.siteId, siteOutcome: 'live', source: 'authored_site',
        pos: sectorLocalToGlobalForSector(C.center, C.sectorId), victimId: null,
        victimClass: 'freighter', victimDefId: C.defId, victimVisual: { defId: C.defId },
        victimMass: C.mass, victimRadius: C.radius, victimRot: C.rot,
        victimVel: { x: 0, z: 0 }, victimAngVel: 0,
        victimLabel: 'The Warm Freighter', wreckClass: 'ancient', pinWreck: true,
        tick: state.tick || 0, t: Number(state.simTime) || 0,
      });
      rememberMarker(state, this.bus, marker, null, { publishNews: false });
    }
    if (marker.siteOutcome !== 'live') return null;
    // A recycled/mutated life never authorizes an adoption or a replacement.
    const prior = this._siteWreckLife;
    if (prior && state.entities.get(prior.entity.id) === prior.entity
      && prior.entity.occupantGeneration !== prior.generation) return null;
    if (!this.siteWreckBinding(siteId)) this._spawnForSector(C.sectorId);
    return this.siteWreckBinding(siteId);
  },

  siteWreckBinding(siteId) {
    const C = WARM_FREIGHTER_HOST, marker = this._markerById(C.markerId), life = this._siteWreckLife;
    if (siteId !== C.siteId || !isSiteWreckMarker(marker) || marker.siteOutcome !== 'live' || !life) return null;
    const host = life.entity;
    if (this.state.entities.get(host.id) !== host || host.occupantGeneration !== life.generation
      || this._boundWreckMarkers.get(host) !== marker.markerId || this._spawned.get(marker.markerId) !== host.id
      || !isBoundWreck(host, marker.markerId) || !(host.hull > 0) || siteWreckClaimed(host)
      || !siteWreckHasSalvage(host) || ![host.pos?.x, host.pos?.z, host.rot].every(Number.isFinite)) return null;
    return { siteId, markerId: marker.markerId, entityId: host.id, occupantGeneration: life.generation, host,
      pose: { x: host.pos.x, z: host.pos.z, rot: host.rot }, radius: host.radius, mass: host.mass,
      worldScale: warmFreighterWorldScale(host.radius) };
  },

  _reconcileSiteWreck() {
    const life = this._siteWreckLife;
    if (!life) return;
    const marker = this._markerById(WARM_FREIGHTER_HOST.markerId);
    if (!isSiteWreckMarker(marker) || ['destroyed', 'exhausted'].includes(marker.siteOutcome)) return;
    const entity = life.entity;
    if (entity.occupantGeneration !== life.generation) return;
    if (entity.alive === false && entity.hull <= 0) {
      this._retireDestroyedMarker(marker, entity.id);return;
    }
    if (this.state.entities.get(entity.id) !== entity || entity.alive === false) return;
    if (siteWreckClaimed(entity)) {
      const firstClaim = marker.siteOutcome !== 'claimed';
      recordSiteClaim(marker, entity);
      if (firstClaim) this.bus?.emit('aftermathWreck:siteUnavailable', { siteId: marker.siteId, markerId: marker.markerId, reason: 'claimed' });
    }
    if (!siteWreckHasSalvage(entity) && this._completeByEntity({ wreckId: entity.id, markerId: marker.markerId })) {
      if (this.helpers.removeEntity) this.helpers.removeEntity(entity.id, { immediate: true });
      else entity.alive = false;
    }
  },

  /** PQ-195.06: deterministic reduced-value recovery offered by a real mission-owned loss. */
  offerRecoveryWreck(payload = {}) {
    const state = this.state;
    if (!state || !payload || typeof payload !== 'object') return null;
    const sectorId = payload.sectorId
      || (state.world && state.world.currentSectorId) || null;
    const pos = payload.pos && typeof payload.pos === 'object' ? payload.pos : null;
    const x = pos ? Number(pos.x) : NaN;
    const z = pos ? Number(pos.z) : NaN;
    if (!sectorId || payload.victimId == null || !Number.isFinite(x) || !Number.isFinite(z)) {
      return null;
    }
    const local = globalToSectorLocalForSector({ x, z }, sectorId);
    const zone = local ? zoneAt(sectorId, local.x, local.z) : null; // zone-less death is tolerated
    const cls = wreckClassById(payload.wreckClass) || wreckClassById('fresh');
    const markerId = 'aft_' + hash32(
      seedOf(state), sectorId, 'recovery_wreck', String(payload.victimId),
    ).toString(36);
    const marker = {
      schemaVersion: STATE_VERSION,
      markerId,
      sectorId,
      zoneId: zone && zone.id || null,
      zoneName: zone && (zone.name || zone.id) || 'open space',
      zoneType: zone && zone.type || null,
      zoneThreat: zone ? zoneThreat(zone) : 0,
      pos: { x, z },
      victimId: payload.victimId,
      victimClass: payload.victimClass || 'payload',
      victimVel: boundedKillVel(payload.victimVel),
      victimAngVel: boundedKillTumble(payload.victimAngVel),
      victimMass: boundedVictimMass(payload.victimMass),
      victimRadius: boundedVictimRadius(payload.victimRadius),
      victimDefId: boundedIdentityText(payload.victimDefId),
      victimVisual: normalizeVictimVisual(payload.victimVisual),
      victimRot: numberOr(payload.victimRot),
      victimPitch: numberOr(payload.victimPitch),
      victimBank: numberOr(payload.victimBank),
      victimLabel: boundedIdentityText(payload.victimLabel) || 'Recovered Assembly',
      victimFactionId: payload.victimFactionId || null,
      killerId: payload.killerId == null ? null : payload.killerId,
      killerLabel: killerLabelFor(state, payload.killerId),
      tick: state.tick || 0,
      t: Number(state.simTime || 0),
      wreckClass: cls ? cls.id : 'fresh',
      wreckClassLabel: cls ? cls.label : 'Fresh Wreck',
      source: payload.source || 'recovery_offer',
      encounterId: payload.encounterId || null,
      encounterFingerprint: null,
      motiveId: payload.motiveId || null,
      freightIdentity: null,
      cause: null,
      headline: null,
      structurePatch: null,
      // A recovery wreck is a mission-owned object, not ambient residue: pin it so the far-actor
      // table never shelves it — shelving leans the data block and would lose the pool/binding the
      // opportunity IS. One pinned wreck per destruction, bounded by the one-marker guarantee.
      pinWreck: true,
    };
    marker.salvagePool = normalizeSalvagePool(payload.salvagePool) || initialPoolForMarker(marker);
    marker.headline = newsLine(marker);
    const remembered = rememberMarker(state, this.bus, marker, (evicted) => {
      if (!this._spawned) return;
      for (const item of evicted) {
        if (item && item.markerId) {
          this._spawned.delete(item.markerId);
          this._retireMarkerShard(item.markerId);
        }
      }
    });
    if (remembered) {
      const current = state.world && state.world.currentSectorId;
      if (remembered.sectorId && remembered.sectorId === current) {
        this._spawnForSector(remembered.sectorId);
        this._syncEcologyForSector(remembered.sectorId);
      }
    }
    return remembered;
  },

  // Claims already keep `{ t, kind, text, data }` receipts on a body. A player-caused kill
  // near a station or place writes that same receipt onto the nearest structure so the yard
  // patch is world state, not a checklist flag.
  _stampNearbyStructurePatch(marker, payload) {
    if (!marker || !this.state) return null;
    const killerId = payload && payload.killerId;
    if (killerId == null || killerId !== this.state.playerId) return null;
    if (marker.structurePatch && marker.structurePatch.receiptId) return marker.structurePatch;
    const structure = nearestStructure(this.state, marker.pos);
    if (!structure) return null;
    const data = structure.data || (structure.data = {});
    const receiptId = `aft_patch:${marker.markerId}`;
    const label = data.name || data.stationId || data.placeId || 'the structure';
    const receipt = normalizeStructurePatch({
      t: marker.t,
      kind: 'patched',
      text: `Yard crews patch ${label} after the ${marker.zoneName || 'local'} loss.`,
      receiptId,
      markerId: marker.markerId,
      stationId: data.stationId || null,
      placeId: data.placeId || null,
    });
    if (!receipt) return null;
    marker.structurePatch = receipt;
    if (!Array.isArray(data.receipts)) data.receipts = [];
    if (!data.receipts.some((row) => row && row.data && row.data.receiptId === receiptId)) {
      data.receipts.push(receipt);
    }
    data.structurePatch = receipt;
    return receipt;
  },

  // Production init order registers this system before mining. By the time mining observes the same
  // entity:killed event, the durable marker therefore exists and can author the one immediate wreck
  // spec. Returning null is now rare: only non-shiplike or unplaceable kills fall back to mining's
  // ordinary anonymous wreck.
  _markerForKill(payload) {
    const entity = entityFor(this.state, payload && payload.id);
    // A repeat observation of a recorded life (another killer or tick salts another
    // marker id) still names that life's one row, never an anonymous second body.
    const life = this._killLife(entity);
    if (life) return this._recordedWreck(life);
    const address = killMarkerAddress(this.state, payload || {}, entity);
    if (!address) return null;
    return this._recordedWreck(address);
  },

  retainedFreightFor(payload) {
    return this._markerForKill(payload)?.manifestResidue || null;
  },

  immediateWreckPlan(payload) {
    const marker = this._markerForKill(payload);
    if (!marker) {
      // This life's row already retired (salvaged or evicted): mining stands down rather
      // than mint an anonymous second body for a hull this owner already recorded.
      const retiredMarkerId = this._killLife(entityFor(this.state, payload && payload.id))?.markerId;
      return retiredMarkerId ? { markerId: retiredMarkerId, entityId: null, spec: null, deferred: true } : null;
    }
    const existing = this._resolveBoundWreck(marker.markerId);
    // Mining must respect the durable owner's capacity refusal rather than create an
    // anonymous fallback body beside a real deferred marker.
    if (!existing && this._bodyDeferred(marker)) {
      return { markerId: marker.markerId, entityId: null, spec: null, deferred: true };
    }
    // The kill's body is already owed by the deferred spawn lane (the same emit enqueued
    // it): mining stands down rather than mint a second wreck beside the queued one.
    if (!existing && this._pendingKillWrecks && this._pendingKillWrecks.has(marker.markerId)) {
      return { markerId: marker.markerId, entityId: null, spec: null, deferred: true };
    }
    return {
      markerId: marker.markerId,
      entityId: existing && existing.alive !== false ? existing.id : null,
      spec: existing && existing.alive !== false ? null : this._specForMarker(marker, { atKill: true }),
    };
  },

  // Mining remains the immediate wreck spawner; aftermath owns identity and persistence. This bind
  // adopts the durable provenance/pool defensively, then teaches sector-entry rematerialization that
  // this marker is already live.
  bindImmediateWreck(markerId, entity) {
    if (!markerId || !entity || !this.state || !this._spawned) return null;
    const marker = this._markerById(markerId);
    if (!marker) return null;
    if (isSiteWreckMarker(marker) && (['destroyed', 'exhausted'].includes(marker.siteOutcome)
      || marker.siteCustodyOwner
      || this._siteWreckLife?.entity === entity && this._siteWreckLife.generation !== entity.occupantGeneration)) return null;
    const existing = this._resolveBoundWreck(markerId);
    if (existing && existing.alive !== false && existing.id !== entity.id) return existing;

    // Restore motion only on first adoption. An already bound body may have
    // stopped or shed plates since its kill, even if it has no fracture mesh.
    const bound = this._boundWreckMarkers?.get(entity) === markerId;
    const identity = this._specForMarker(marker, { atKill: true });
    entity.data = Object.assign(entity.data || {}, identity.data);
    entity.data.salvagePool = poolForMarker(marker);
    // ANI-08: a bound fracture piece (the remainder) must keep its authored-fragment identity
    // across sector teardown — persist it on the marker so _specForMarker restamps it on the
    // rematerialized wreck instead of falling back to the whole-ship hulk.
    if (entity.data.fracturePiece) {
      marker.fracturePiece = entity.data.fracturePiece;
      marker.fractureSeamId = entity.data.fractureSeamId || null;
      marker.fractureVisual = entity.data.fractureVisual ? { ...entity.data.fractureVisual } : null;
      marker.fractureVictimRadius = Number.isFinite(entity.data.fractureVictimRadius)
        ? entity.data.fractureVictimRadius : null;
    }
    // Sector teardown reads the top-level field: an adopted mining body otherwise stays homeless
    // and survives eviction beside the marker's own respawn (same hole as the spec stamp).
    const residentSector = physicalWreckSector(marker, entity.pos);
    if (residentSector) entity.homeSectorId = entity.data.homeSectorId = residentSector;
    syncEntitySectorMembership(this.state && this.state.entityIndex, entity);
    // Adopt dead-man's motion only onto a wreck that is not already moving. A wreck mining spawned
    // from this same spec already carries the inherited momentum and must never be overwritten.
    const vx = Number(entity.vel && entity.vel.x) || 0;
    const vz = Number(entity.vel && entity.vel.z) || 0;
    if (!bound && !entity.data.fracturePiece && !entity.data.physicalBreakup
        && !(Math.hypot(vx, vz, entity.vel?.y || 0) > 1e-6)) {
      entity.vel.x = identity.vel.x; entity.vel.z = identity.vel.z;
      if (identity.vel.y) entity.vel.y = identity.vel.y;
      entity.angVel = identity.angVel;
      entity.mass = identity.mass;
    }
    // Same rule for pose: a parked-flat wreck may take the inherited tilt; a wreck that already
    // left the plane keeps the pose it spawned with.
    if (poseIsFlat(entity)) {
      entity.rot = identity.rot;
      entity.pitch = identity.pitch;
      entity.bank = identity.bank;
    }
    // Bind geometry only after retaining a live fracture/custom identity. Never
    // replace pose, custody, pool, occupant life or attachment state to fit a hull.
    const body = entity.physicsBody;
    const siteModel = isSiteWreckMarker(marker) ? warmFreighterCollisionModel() : null;
    const siteBound = siteModel && hasWholeHulkGeometry(entity)
      && wholeHulkVisualForEntity(entity)?.file === WARM_FREIGHTER_HOST.file
      && body?.shape === 'compound'
      && body.inertiaY === body.mass * entity.radius * entity.radius * siteModel.inertiaPerMassRadiusSquared
      && (body.collisionProxyManifest === siteModel.manifest
        || JSON.stringify(body.collisionProxyManifest) === JSON.stringify(siteModel.manifest));
    const upgrade = siteBound ? null : wreckHulkBodyUpgrade(entity);
    if (siteBound || upgrade) {
      if (upgrade?.changed) entity.physicsBody = upgrade.physicsBody;
      entity.data.hulkCollisionFile = siteBound ? WARM_FREIGHTER_HOST.file : upgrade.model.file;
      entity.data.hulkCollisionProfile = siteBound ? MULE_SITE_COLLISION_PROFILE : upgrade.model.profile;
    } else {
      delete entity.data.hulkCollisionFile;
      delete entity.data.hulkCollisionProfile;
    }
    if (!this._bindLiveMarker(marker, entity)) return null;
    bindChainWreck(this.state, markerId, entity);
    return entity;
  },

  // The marker already holds the joined cause. Copy it onto the bound hulk in place:
  // salvage, motion, and the pool stay where the player left them.
  _stampLiveCause(cause) {
    if (!cause || !cause.fingerprint || !this.state) return;
    const markers = aftermathForSector(this.state, cause.sectorId);
    for (const marker of markers) {
      if (!marker || marker.encounterFingerprint !== cause.fingerprint || !marker.cause) continue;
      const live = this._resolveBoundWreck(marker.markerId);
      if (!live || !live.data) continue;
      const data = live.data;
      const stamped = clonePlain(marker.cause);
      data.causeContract = stamped;
      if (data.aftermath && typeof data.aftermath === 'object') {
        data.aftermath.cause = clonePlain(marker.cause);
      }
      if (data.provenance && typeof data.provenance === 'object') {
        data.provenance.evidence = marker.cause.evidence || null;
        data.provenance.remedy = marker.cause.remedy || null;
        data.provenance.motiveId = marker.cause.motiveId || data.provenance.motiveId || null;
      }
      data.provenanceLine = aftermathLine(marker);
    }
  },

  _resolveBoundWreck(markerId) {
    if (!markerId || !this._spawned) return null;
    const entityId = this._spawned.get(markerId);
    if (entityId == null) return null;
    const entity = entityFor(this.state, entityId);
    if (!isBoundWreck(entity, markerId)) {
      this._spawned.delete(markerId);
      return null;
    }
    return entity;
  },

  _markerById(markerId) {
    const own = ensureAftermathState(this.state);
    for (const markers of Object.values(own && own.bySector || {})) {
      const marker = Array.isArray(markers)
        ? markers.find((item) => item && item.markerId === markerId)
        : null;
      if (marker) return marker;
    }
    return null;
  },

  _bodyDeferred(marker, atMint = false) {
    // Deferred kills compete for slots. If every body or its shard is in
    // use, keep the marker and refuse both the mint and mining's fallback.
    if (isArenaWreckSectorId(marker?.sectorId)) {
      if (isProtectedMarker(marker)) return false;
      return atMint ? this._enforceArenaWreckCap(marker.sectorId) === false
        : this._arenaWreckBodies(marker.sectorId).length >= ARENA_WRECK_CAP;
    }
    if (!marker || !cinderRetentionIds(this.state, marker).has(marker.markerId)) return false;
    let live = 0;
    const seen = new Set();
    for (const entity of indexedTypeScan(this.state, 'wrecks')) {
      const id = entity?.data?.markerId;
      if (!id || seen.has(id) || !isBoundWreck(entity, id)) continue;
      const record = this._markerById(id);
      if (!record || physicalWreckSector(record, entity.pos) !== physicalWreckSector(marker)) continue;
      if (id === marker.markerId) return false;
      seen.add(id);
      live++;
    }
    return live >= MAX_SPAWNED_PER_SECTOR;
  },

  // entity:killed is synchronous while the actual dead body is still in the store.
  // entity:destroyed is deliberately NOT used: residency and save teardown emit it too.
  _retireKilledWreck(payload) {
    if (!payload || payload.type !== 'wreck') return false;
    const entity = entityFor(this.state, payload.id);
    const markerId = entity && entity.data && entity.data.markerId;
    if (!entity || entity.type !== 'wreck' || entity.alive !== false
      || (payload.entity && payload.entity !== entity)
      || !Number.isFinite(entity.hull) || entity.hull > 0
      || entity.data.persistenceOwner !== 'aftermathWrecks'
      || !markerId || entity.data.provenance?.markerId !== markerId
      || this._spawned?.get(markerId) !== entity.id
      || this._boundWreckMarkers?.get(entity) !== markerId) return false;
    // Resolve the canonical row through the bound body's recorded sector. A malformed
    // earlier bucket containing the same id must neither authorize nor block retirement.
    const sectorId = entity.data.provenance.sectorId;
    const records = this.state.aftermathWrecks?.bySector?.[sectorId];
    const marker = Array.isArray(records)
      ? records.find(row => row?.markerId === markerId && row.sectorId === sectorId) : null;
    return this._retireDestroyedMarker(marker, entity.id);
  },

  _retireDestroyedMarker(marker, entityId = null, reason = 'destroyed') {
    if (!marker || !this.state) return false;
    const own = ensureAftermathState(this.state);
    const rows = own.bySector[marker.sectorId];
    const index = Array.isArray(rows) ? rows.indexOf(marker) : -1;
    if (index < 0) return false;
    if (isSiteWreckMarker(marker)) {
      if (this._siteWreckLife?.entity.id !== entityId
        || this._siteWreckLife.entity.occupantGeneration !== this._siteWreckLife.generation) return false;
      if (['destroyed', 'exhausted'].includes(marker.siteOutcome)) return false;
      marker.siteOutcome = 'destroyed';marker.wreckHull = 0;marker.salvagePool = {};
    } else {
      // Remove malformed duplicate rows too. Named sites retain their outcome above.
      for (const [sectorId, list] of Object.entries(own.bySector)) {
        if (Array.isArray(list)) own.bySector[sectorId] = list.filter(row => row?.markerId !== marker.markerId);
      }
    }
    this._spawned?.delete(marker.markerId);
    this._retireMarkerShard(marker.markerId);
    this.bus?.emit('aftermathWreck:retired', {
      markerId: marker.markerId, entityId, sectorId: marker.sectorId, reason,
    });
    return true;
  },

  gardenFeedMass(entity) { return this.looseWreckMass(entity); },
  looseWreckMass(entity) { return this._looseWreckMarker(entity) ? entity.mass : null; },
  _looseWreckMarker(entity) {
    const data = entity && entity.data, flags = entity && entity.flags || {};
    const markerId = data && data.markerId;
    if (!entity || entity.id === this.state?.playerId || !markerId
      || entityFor(this.state, entity.id) !== entity
      || !isBoundWreck(entity, markerId) || !Number.isFinite(entity.hull) || entity.hull <= 0
      || !Number.isFinite(entity.mass) || entity.mass <= 0
      || data.persistenceOwner !== 'aftermathWrecks'
      || this._spawned?.get(markerId) !== entity.id
      || this._boundWreckMarkers?.get(entity) !== markerId) return null;
    // Canonical does not mean unclaimed: recovery offers, authored sites, mission freight
    // and another owner's durable body retain their own custody/settlement authority.
    if (flags.persistent || flags.durable || flags.missionPinned || flags.invuln || flags.protected
      || data.missionId || data.missionPinned || data.missionTag || data.wreckMissionId
      || data.runtimeOwner || data.worldRecordId || data.identityKey || data.durable
      || data.uniqueWreckId || data.authoredWreckId || data.worldSiteStructural
      || data.poiId || data.authored || data.authoredCharacter || data.storyPropKind
      || data.contractClaimSiteOf || data.salvorClaimedBy || data.recoveryEncounterId
      || data.survivorPod || data.interventionId || data.onboarding
      || data.worldOneOff || data.oneOffId || data.berthConsign || data.rookClaimed
      || data.arenaShardOf || data.reefMineId || data.reefMine
      || data.physicalCustodyOnly || data.orchardId || data.alienSiteId || data.fieldId
      || data.resourceBodyId || data.worldSiteId || data.worldSitePayloadId || data.worldObjectId
      || data.siteId || data.activityObjectSlotId || data.claimId || data.claimedBy || data.custodyOwner
      || data.freightCustodyPod || data.freightCustody || data.caughtByNet || data.claimable
      || data.protected || data.anchored || data.living || data.playerOwned || data.persistent
      || data.originId || data.destinationId || data.originStationId || data.destStationId
      || data.cargoIdentity || data.ownership
      || (entity.ownerId != null && entity.ownerId !== this.state.playerId)
      || (data.ownerId != null && data.ownerId !== this.state.playerId)) return null;
    const sectorId = data.provenance.sectorId;
    const rows = this.state.aftermathWrecks?.bySector?.[sectorId];
    const marker = Array.isArray(rows)
      ? rows.find(row => row?.markerId === markerId && row.sectorId === sectorId) : null;
    if (!marker || marker.pinWreck === true) return null;
    // The one unresolved Cinder route still owns its marked tow choices. Its ordinary
    // completion releases any unsold survivors; eating them early must not strand Rook.
    return cinderRetentionIds(this.state, marker).has(markerId) ? null : marker;
  },

  /** Read only: is this bound wreck's marker still retained by a live contract — the
   *  Cinder route's marked tow choices. The same ownership law gardenFeedMass enforces
   *  on the Understory side (line above) applies to ambient salvor claims: a cutter
   *  staking the contract's only deliverable hull strands the pad sale forever. */
  contractRetainedWreck(entity) {
    const data = entity && entity.data;
    const markerId = data && data.markerId;
    if (!markerId || !isBoundWreck(entity, markerId)) return false;
    const marker = this._markerById(markerId);
    return !!marker && cinderRetentionIds(this.state, marker).has(markerId);
  },

  // Retire the bound marker before removal. Neither owner earns player salvage.
  consumeByMop(entity, drone) {
    if (this.state?.world?.currentSectorId !== MOP.sectorId || !drone?.alive || !drone.data?.mop
      || entityFor(this.state, drone.id) !== drone || !mopLocalWreck(entity, this.state.player)
      || !mopCanConsume(drone.pos, entity.pos)) return false;
    const marker = this._looseWreckMarker(entity);
    return !!marker && this._retireDestroyedMarker(marker, entity.id, 'mop');
  },
  consumeByGarden(entity, garden) {
    const marker = this._looseWreckMarker(entity);
    if (!marker) return false;
    if (!garden || entityFor(this.state, garden.id) !== garden || garden.alive === false
      || garden.type !== 'garden' || garden.factionId !== 'faction_understory'
      || garden.data?.understoryGarden !== true || !garden.data.gardenId
      || garden.data.gardenRetired === true || garden.data.gardenDestroyed === true
      || !Number.isFinite(garden.hull) || garden.hull <= 0
      || !Number.isFinite(garden.radius) || garden.radius <= 0) return false;
    const reach = gardenGrowthRadius(garden) * UNDERSTORY_GARDENS.absorbPadding
      + Math.max(0, Number(entity.radius) || 0);
    const distance = Math.hypot(entity.pos?.x - garden.pos?.x, entity.pos?.z - garden.pos?.z);
    if (!Number.isFinite(reach) || reach <= 0 || !Number.isFinite(distance) || distance > reach) return false;
    return this._retireDestroyedMarker(marker, entity.id, 'understory_garden');
  },

  _raidCausality(encounterId) {
    const live = this.state.encounterDirector?.live?.[encounterId];
    const cause = live?.causality || Object.values(ensureAftermathState(this.state).causes)
      .find((entry) => entry.encounterId === encounterId);
    return cause && ['opening_hauler_raid', 'salvage_tail'].includes(cause.shapeId) ? cause : null;
  },

  _relayRaidFreight(payload) {
    const cause = this._raidCausality(payload.encounterId);
    if (!cause || !payload.manifestId) return null;
    // Use the existing custody accounting, including pod respills. An offered choice or a
    // closed encounter is not proof that freight reached its owner.
    const scatteredQty = (Number(payload.livePodQty) || 0) + (Number(payload.playerCollectedQty) || 0)
      + (Number(payload.raiderSecuredQty) || 0) + (Number(payload.stationRecoveredQty) || 0)
      + (Number(payload.lostQty) || 0);
    if (!(scatteredQty > 0)) return null;
    const carrier = entityFor(this.state, payload.carrierId);
    const detail = {
      fingerprint: cause.fingerprint, sectorId: cause.sectorId,
      forPerson: carrier?.data?.ownerName || carrier?.data?.name || 'the raided hauler',
      pos: carrier?.pos ? { x: carrier.pos.x, z: carrier.pos.z } : null,
      manifestId: payload.manifestId, commodityId: payload.commodityId,
      scatteredQty, stationRecoveredQty: payload.stationRecoveredQty,
    };
    this.bus.emit('aftermath:custodyFreight', detail);
    return detail;
  },

  _relayRaidSurvivor(payload) {
    const victim = entityFor(this.state, payload.victimId);
    const cause = this._raidCausality(victim?.data?.ai?.encounterId)
      || (['opening_hauler_raid', 'salvage_tail'].includes(victim?.data?.encounterCausality?.shapeId)
        ? victim.data.encounterCausality : null);
    const pod = entityFor(this.state, payload.entityId);
    const survivorId = pod?.data?.survivorPodCausal?.memoryId;
    if (!cause || !survivorId) return null;
    this.bus.emit('aftermath:custodySurvivor', {
      fingerprint: cause.fingerprint, sectorId: cause.sectorId,
      forPerson: victim?.data?.name || 'the raided hauler',
      pos: pod?.pos ? { x: pod.pos.x, z: pod.pos.z } : null,
      survivorId, entityId: payload.entityId,
    });
    return survivorId;
  },

  _offerAtStation(stationId) {
    const station = STATION_INFO.get(stationId);
    if (!station || !this.state || !this.bus) return null;
    const own = ensureAftermathState(this.state);
    const candidates = causalAftermathForSector(this.state, station.sectorId)
      .filter((cause) => cause.status === 'open' && (cause.attempts | 0) < 3)
      .sort((a, b) => (a.createdTick - b.createdTick) || String(a.fingerprint).localeCompare(String(b.fingerprint)));
    for (const cause of candidates) {
      // This raid already has exact physical custody work. A generated replacement load or
      // synthetic salvage pocket beside it would post a second, unrelated way to settle it.
      if (this.state.player?.custodyLedger?.raidAftermath?.[`raid:${cause.fingerprint}`]) continue;
      if (this._pendingOffers.has(cause.fingerprint)) continue;
      const offer = causeContractOffer(cause, station, seedOf(this.state));
      if (!offer) continue;
      this._pendingOffers.set(cause.fingerprint, offer.id);
      this.bus.emit('mission:offered', offer);
      // Event delivery is synchronous. No mission:offerBoarded acknowledgement means the board
      // declined this slot (for example, one same-source offer is already visible); retry next dock.
      if (this._pendingOffers.get(cause.fingerprint) === offer.id) this._pendingOffers.delete(cause.fingerprint);
      return offer;
    }
    return null;
  },

  _causeForMissionPayload(payload) {
    if (!payload || payload.source !== 'encounterAftermath') return null;
    const fingerprint = payload.causeFingerprint || payload.fingerprint
      || payload.cause && payload.cause.fingerprint;
    const own = ensureAftermathState(this.state);
    return fingerprint && own.causes[fingerprint] || null;
  },

  _markOfferBoarded(payload) {
    const cause = this._causeForMissionPayload(payload);
    if (!cause) return false;
    cause.status = 'offered';
    cause.offerId = payload.offerId || this._pendingOffers.get(cause.fingerprint) || null;
    this._pendingOffers.delete(cause.fingerprint);
    return true;
  },

  _markMissionActive(payload) {
    const cause = this._causeForMissionPayload(payload);
    if (!cause || cause.status === 'remedied') return false;
    cause.status = 'active';
    cause.missionId = payload.missionId || null;
    return true;
  },

  _settleMission(payload, completed) {
    const cause = this._causeForMissionPayload(payload);
    if (!cause) return false;
    if (completed) {
      if (cause.rewardSettled) return false;
      cause.status = 'remedied';
      cause.rewardSettled = true;
      cause.resolvedAt = Number(this.state && this.state.simTime || 0);
      if (this.bus && typeof this.bus.emit === 'function') {
        const impulse = cause.consequenceKind === 'economic'
          ? { danger: -0.01, pricePressure: -0.06 }
          : cause.consequenceKind === 'security'
            ? { danger: -0.05, pricePressure: 0 }
            : cause.consequenceKind === 'distress'
              ? { danger: -0.025, pricePressure: -0.01 }
              : { danger: -0.015, pricePressure: -0.02 };
        this.bus.emit('sectorsim:impulse', {
          kind: `aftermath_remedy:${cause.consequenceKind}`,
          sectorId: cause.sectorId,
          danger: impulse.danger,
          pricePressure: impulse.pricePressure,
          fingerprint: cause.fingerprint,
        });
        this.bus.emit('aftermath:remedied', {
          fingerprint: cause.fingerprint,
          causeId: cause.causeId,
          missionId: payload.missionId || cause.missionId,
          consequenceKind: cause.consequenceKind,
          evidence: cause.evidence,
          remedy: cause.remedy,
        });
      }
    } else {
      // A cause the board already gave up on stays given up on: a replayed failure neither
      // counts again nor repeats the announcement.
      if (cause.status === 'exhausted') return false;
      cause.attempts = (cause.attempts | 0) + 1;
      const exhausted = cause.attempts >= 3;
      cause.status = exhausted ? 'exhausted' : 'open';
      cause.offerId = null;
      cause.missionId = null;
      // The board stops offering an exhausted cause; the sector-state wound it carries closes
      // with it (regionalEcology listens) so a stale open cause cannot lean danger forever.
      if (exhausted && this.bus && typeof this.bus.emit === 'function') {
        this.bus.emit('aftermath:causeExhausted', {
          fingerprint: cause.fingerprint,
          causeId: cause.causeId,
          sectorId: cause.sectorId,
          consequenceKind: cause.consequenceKind,
          remedyType: cause.remedyType || null,
        });
        announceExhaustedCause(this.bus, cause);
      }
    }
    const own = ensureAftermathState(this.state);
    for (const marker of own.bySector[cause.sectorId] || []) {
      if (marker && marker.encounterFingerprint === cause.fingerprint) marker.cause = clonePlain(cause);
    }
    return true;
  },

  _spawnForSector(sectorId) {
    // Sync lane (emit listener, save:loaded, kill/promote callers): drain the chunked
    // steps inline — the census drive holds the same generator across its slices.
    const steps = this._spawnForSectorSteps(sectorId);
    for (;;) { const s = steps.next(); if (s.done) return s.value; }
  },

  *_spawnForSectorSteps(sectorId) {
    const state = this.state;
    // Save restore re-enters the incoming sector before this system receives/deserializes the
    // incoming aftermath bag. Spawning in that window would materialize the outgoing run's markers
    // as orphaned, salvageable wrecks. The save:loaded edge below owns the one post-deserialize spawn.
    if (this._saveRestoring || state?.restoreInProgress === true) return 0;
    if (!state || !sectorId || !this.helpers || typeof this.helpers.spawnEntity !== 'function') return 0;
    // Explicit saved zero is unavailable, not proof of a kill receipt. Keep its
    // canonical row for diagnosis; never mint a healed body or a false retirement.
    this._writeBackAllBound();
    const listed = physicalWrecksForSector(state, sectorId)
      .filter((marker) => wreckIntegrity(marker).wreckHull > 0
        && (!isSiteWreckMarker(marker) || !['destroyed', 'exhausted'].includes(marker.siteOutcome) && !marker.siteCustodyOwner));
    const own = ensureAftermathState(state);
    const retained = cinderRetentionIds(state);
    const player = listed.filter(isPlayerWreckMarker);
    const pinned = listed.filter(marker => !isPlayerWreckMarker(marker) && isProtectedMarker(marker));
    const route = listed.filter(marker => !isProtectedMarker(marker) && retained.has(marker.markerId));
    const rest = listed.filter(marker => !isProtectedMarker(marker) && !retained.has(marker.markerId));
    // Record overflow never raises the six-body materialization budget. Existing
    // protected recovery bodies take precedence; Cinder waits as real marker data.
    const markers = [...player, ...pinned, ...route, ...rest].slice(0, MAX_SPAWNED_PER_SECTOR);
    // A live wreck that already carries a marker — a body that outlived residency churn or a
    // record shell — IS that marker's wreck; spawning beside it was the D89 duplicate. Adopt the
    // first claimant (bindImmediateWreck upgrades it to the full spec) and retire the rest.
    const claimants = new Map();
    // Snapshot the claimant bucket: salvage/demotion/lifetime sweeps splice it
    // between this loop's yields — iterating live lets a row slip past and its
    // marker mints a second wreck (the D89 duplicate class).
    for (const e of indexedTypeScan(state, 'wrecks').slice()) {
      if (e && e.alive !== false && e.type === 'wreck' && e.data && e.data.markerId != null) {
        const list = claimants.get(e.data.markerId) || [];
        list.push(e);
        claimants.set(e.data.markerId, list);
      }
      yield;
    }
    let count = 0;
    for (const marker of markers) {
      yield;
      const live = claimants.get(marker.markerId) || null;
      if (live && live.length) {
        const adopted = this.bindImmediateWreck(marker.markerId, live[0]);
        if (adopted) {
          // Every claimant that did not win the binding is a duplicate body for one marker.
          for (const e of live) {
            if (e.id === adopted.id) continue;
            if (this.helpers.removeEntity) this.helpers.removeEntity(e.id, { immediate: true });
            else e.alive = false;
          }
          this._mayStickAgain(marker, adopted);
          count++;
          continue;
        }
      }
      if (this._resolveBoundWreck(marker.markerId)) continue;
      if (this._pendingKillWrecks?.has(marker.markerId)) continue;
      if (this._bodyDeferred(marker)) continue;
      // Markers retire mid-slice (salvage completion, arena cap) while this pass is
      // suspended — spawning for a dead marker leaves an orphan body that claims nothing.
      const liveBag = own.bySector[marker.sectorId];
      if (Array.isArray(liveBag) && liveBag.indexOf(marker) === -1) continue;
      const entity = this.helpers.spawnEntity(this._specForMarker(marker));
      if (!entity) continue;
      this._bindLiveMarker(marker, entity);
      this._mayStickAgain(marker, entity);
      count++;
    }
    this._syncEcologyForSector(sectorId);
    return count;
  },

  _bindLiveMarker(marker, entity) {
    if (!marker || !entity || !this._spawned) return false;
    if (!isBoundWreck(entity, marker.markerId)) return false;
    const alreadyBound = this._spawned.get(marker.markerId) === entity.id;
    this._spawned.set(marker.markerId, entity.id);
    if (!this._boundWreckMarkers) this._boundWreckMarkers = new WeakMap();
    this._boundWreckMarkers.set(entity, marker.markerId);
    if (isSiteWreckMarker(marker)) this._siteWreckLife = { entity, generation: entity.occupantGeneration };
    if (!alreadyBound && this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('aftermathWreck:spawned', {
        markerId: marker.markerId,
        entityId: entity.id,
        sectorId: marker.sectorId,
        zoneId: marker.zoneId,
      });
    }
    return true;
  },

  /** A dead raider's wreck that is back in the world still climbs onto the haul that touches it. */
  _mayStickAgain(marker, entity) {
    if (!(marker.haulMass > 0) || readHaulStamp(entity)) return;
    announceWreckSettled(this.bus, { victimId: marker.victimId, mass: marker.haulMass, sticks: true, coreId: null, coreGen: null }, [entity]);
  },

  // options.atKill: the body materializing in the same tick as the death keeps the recorded
  // momentum whole (marker values are already sanity-bounded at record time). Without it —
  // sector re-entry and rematerialization — the drift/tumble clamps apply, as they always did.
  _specForMarker(marker, options) {
    const atKill = !!(options && options.atKill);
    const cls = wreckClassById(marker.wreckClass) || wreckClassById('battlefield');
    const line = aftermathLine(marker);
    const vel = atKill ? boundedKillVel(marker.victimVel) : boundedDriftVel(marker.victimVel);
    const angVel = atKill ? boundedKillTumble(marker.victimAngVel) : boundedTumble(marker.victimAngVel);
    const mass = boundedVictimMass(marker.victimMass);
    const rot = numberOr(marker.victimRot);
    const pitch = numberOr(marker.victimPitch);
    const bank = numberOr(marker.victimBank);
    const integrity = wreckIntegrity(marker);
    const cinderVictim = marker.victimMission;
    const cinderCallsign = cinderVictim?.storyTag === CINDER_TAG && this.state
      && cinderRetentionIds(this.state, marker).has(marker.markerId)
      ? `${CINDER_WASPS[cinderVictim.slot]} · marked hull` : null;
    const siteCollision = isSiteWreckMarker(marker) ? warmFreighterCollisionModel() : null;
    const wreckRadius = boundedVictimRadius(marker.victimRadius) || WRECK_RADIUS;
    const wreckMass = mass != null ? mass : 1e6;
    const spec = {
      type: 'wreck',
      pos: combatEventPosition(marker.pos),
      vel,
      angVel,
      rot,
      pitch,
      bank,
      // The wreck is the victim's body: it fills the circle the hull filled. Legacy markers
      // recorded no radius and keep the historical fallback.
      radius: wreckRadius,
      // Dead man's mass: the victim's real mass so the wreck is shoveable. 1e6 only when no mass
      // was ever recorded (legacy markers).
      mass: wreckMass,
      hull: integrity.wreckHull,
      hullMax: integrity.wreckHullMax,
      // SFQ-B025: the named operational mass rides the body spec itself — without an authored
      // physicsBody.mass the normalizer re-derives a wreck-density mass (0.10·R³) that has
      // nothing to do with the victim's real mass, and every rope/impact consumer that reads
      // physicsBody.mass first would see the wrong number.
      physicsBody: siteCollision
        ? { shape: 'compound', mass: wreckMass,
          inertiaY: wreckMass * wreckRadius * wreckRadius * siteCollision.inertiaPerMassRadiusSquared,
          collisionProxyManifest: siteCollision.manifest }
        : { shape: 'capsule', mass: wreckMass },
      // The physical residence owns this body, not its incident provenance: without homeSectorId it survived sector
      // teardown live and unbound, and the marker's re-entry spawn doubled it (D89).
      homeSectorId: physicalWreckSector(marker),
      data: {
        homeSectorId: physicalWreckSector(marker),
        sectorId: marker.sectorId,
        // The marker in state.aftermathWrecks IS this body's durable record: world.records and the
        // far-actor shelf must never persist a second copy of it.
        persistenceOwner: 'aftermathWrecks',
        ...(isSiteWreckMarker(marker) ? { siteId: marker.siteId,
          ...(marker.sitePlayerOwned ? { playerOwned: true } : {}),
          ...(marker.siteClaimedBy ? { claimedBy: marker.siteClaimedBy } : {}),
          ...(marker.siteCustodyOwner ? { custodyOwner: marker.siteCustodyOwner } : {}) } : {}),
        parentType: marker.wreckClass === 'military' ? 'military' : 'ship',
        proportions: WRECK_COLLIDER_PROPORTIONS,
        loot: [],
        salvagePool: poolForMarker(marker),
        ...(marker.salvageLots?.length ? { salvageLots: marker.salvageLots } : {}),
        salvageTimeLeft: WRECK_SALVAGE_TIME,
        // The active Cinder contract already identifies its marked hulls. Publish the callsign
        // before scan resolution without revealing the manifest or changing unmarked wrecks.
        ...(cinderCallsign ? { callsign: cinderCallsign } : {}),
        // A freight-laced hulk names itself: the scanner is where the player decides whether the
        // beam is worth the stop, so the residue is a visible fact, not a hidden yield delta.
        scanLabel: isPlayerWreckMarker(marker)
          ? 'Your Hull'
          : (marker.manifestResidue && Object.keys(marker.manifestResidue).length
            ? 'Freight-Laced Hulk'
            : (cls ? cls.scanLabel : 'Battle-scarred Hulk')),
        wreckClass: marker.wreckClass || 'battlefield',
        wreckClassLabel: isPlayerWreckMarker(marker)
          ? (marker.wreckClassLabel || 'Your Hull')
          : (cls ? cls.label : marker.wreckClassLabel || 'Battlefield Wreck'),
        playerWreck: isPlayerWreckMarker(marker),
        wreckClassBlurb: cls ? cls.blurb : null,
        // The hull it was: defId plus the same visual-identity fields the victim's own
        // admission read (lootTableId/silhouette/assetRef/trafficRole), so a dead-hull render
        // pass resolves the file the victim actually drew — faction kit and hostile-family
        // overrides included — not just the chassis map entry.
        patrolPaperwork: normalizePatrolPaperwork(marker.patrolPaperwork),
        hulkOfDefId: marker.victimDefId || null,
        hulkVisual: marker.victimVisual ? { ...marker.victimVisual } : null,
        hulkFactionId: marker.victimFactionId || null,
        // Fracture identity persists — the rematerialized remainder draws the authored aft
        // fragment (and its motion bank) instead of regressing to the whole-ship hulk. Only
        // stamped when the marker carries it: a null here would clobber a live fracture
        // piece's own stamp through the identity merge.
        ...(marker.physicalBreakup ? { physicalBreakup: true } : {}),
        ...(marker.fracturePiece ? {
          fracturePiece: marker.fracturePiece,
          fractureSeamId: marker.fractureSeamId || null,
          fractureVisual: marker.fractureVisual ? { ...marker.fractureVisual } : null,
          fractureVictimRadius: Number.isFinite(marker.fractureVictimRadius)
            ? marker.fractureVictimRadius : null,
          fractureRuptureFired: marker.fractureRuptureFired === true,
        } : {}),
        // Sim-time of the kill — the render's ember pass cools the hull off this stamp;
        // a marker from an old field spawns already-cold, which is the truth.
        killedAt: Number.isFinite(marker.t) ? marker.t : 0,
        provenanceLine: line,
        provenance: {
          source: isSiteWreckMarker(marker) ? 'authored_site' : isPlayerWreckMarker(marker) ? PLAYER_WRECK_KIND : 'battle-aftermath',
          markerId: marker.markerId,
          sectorId: marker.sectorId,
          zoneId: marker.zoneId,
          zoneName: marker.zoneName,
          victimClass: marker.victimClass,
          victimLabel: marker.victimLabel,
          victimRegistry: clonePlain(marker.victimRegistry) || null,
          victimDefId: marker.victimDefId || null,
          victimFactionId: marker.victimFactionId,
          killerId: marker.killerId,
          killerLabel: marker.killerLabel || null,
          tick: marker.tick,
          encounterId: marker.encounterId,
          fingerprint: marker.encounterFingerprint,
          motiveId: marker.motiveId,
          freightIdentity: clonePlain(marker.freightIdentity),
          evidence: marker.cause && marker.cause.evidence || null,
          remedy: marker.cause && marker.cause.remedy || null,
        },
        aftermath: clonePlain(marker),
        markerId: marker.markerId,
        encounterFingerprint: marker.encounterFingerprint,
        causeContract: marker.cause ? clonePlain(marker.cause) : null,
        // Recovery-offer wrecks are mission-owned objects: keep them materialized — a shelved
        // far row leans this whole data block away, and the pool/binding IS the opportunity.
        ...(marker.pinWreck === true ? { missionPinned: true } : {}),
      },
    };
    if (siteCollision && hasWholeHulkGeometry(spec)
      && wholeHulkVisualForEntity(spec)?.file === WARM_FREIGHTER_HOST.file) {
      // Preserve NativePlay's geometry-identical, already checked Mule profile.
      spec.data.hulkCollisionFile = WARM_FREIGHTER_HOST.file;
      spec.data.hulkCollisionProfile = MULE_SITE_COLLISION_PROFILE;
    } else {
      const upgrade = wreckHulkBodyUpgrade(spec);
      if (upgrade) {
        spec.physicsBody = upgrade.physicsBody;
        spec.data.hulkCollisionFile = upgrade.model.file;
        spec.data.hulkCollisionProfile = upgrade.model.profile;
      }
    }
    return spec;
  },

  _clearLiveRefs(sectorId) {
    this._reconcileSiteWreck();
    if (!sectorId || !this._spawned) {
      if (this._spawned) {
        this._writeBackAllBound();
        this._spawned.clear();
      }
      if (this._shards) this._shards.clear();
      if (this._ecologySpawned) this._ecologySpawned.clear();
    if (this._ecologySpawnedEntity) this._ecologySpawnedEntity.clear();
      if (this._ecologyLiveToKey) this._ecologyLiveToKey.clear();
      return;
    }
    // Exit precedes the world's residency teardown and currentSector change. Refresh
    // actual global pose/home first; a carried hull in another sector keeps its binding.
    this._writeBackAllBound();
    const markers = physicalWrecksForSector(this.state, sectorId);
    for (const marker of markers) {
      // Once-per-unbind receipt of where the body actually is. Without this a drifted wreck would
      // teleport back to its kill point on sector re-entry / Continue.
      if (marker && this._spawned.has(marker.markerId)) this._writeBackBoundWreck(marker);
      // Membership exit does not prove residency removal: the old sector may stay
      // resident, and a real live hull must still be able to die or be consumed once.
      if (!this._resolveBoundWreck(marker.markerId)) this._spawned.delete(marker.markerId);
      // The companion shard is unbound and non-durable: dropping the handle is the whole
      // unbind (arena teardown kills entities anyway; adventure kills leave none).
      if (this._shards) this._shards.delete(marker.markerId);
    }
    this._clearEcologyLiveRefs(sectorId);
  },

  // Only live transitions can rehome a body and update sector membership.
  _writeBackBoundWreck(marker) {
    if (!marker || !marker.markerId) return false;
    const entity = this._resolveBoundWreck(marker.markerId);
    if (!entity) return false;
    if (isSiteWreckMarker(marker) && (this._siteWreckLife?.entity !== entity
      || entity.occupantGeneration !== this._siteWreckLife.generation)) return false;
    this._copyWreckState(marker, entity);
    if (entity.pos && Number.isFinite(entity.pos.x) && Number.isFinite(entity.pos.z)) {
      const residentSector = physicalWreckSector(marker);
      if (residentSector) {
        entity.homeSectorId = entity.data.homeSectorId = residentSector;
        syncEntitySectorMembership(this.state && this.state.entityIndex, entity);
      }
    }
    return true;
  },

  // Write only the supplied row. The live owner and the save projection use the same
  // motion, damage and salvage rules. normalizeMarker detaches the saved lot records.
  _copyWreckState(marker, entity) {
    if (entity.pos && Number.isFinite(entity.pos.x) && Number.isFinite(entity.pos.z)) {
      marker.pos = combatEventPosition(entity.pos);
    }
    // Pool truth lives on the marker and is normally the SAME object the live wreck drains
    // (player beam, scavenger). A foreign drainer may have REPLACED the live pool object
    // (traffic's salvor empties the wreck this way); without this reconciliation the marker
    // would restore the stale full pool on rematerialization and the drain never happened.
    const livePool = entity.data && entity.data.salvagePool;
    if (livePool && typeof livePool === 'object' && !Array.isArray(livePool)
      && livePool !== marker.salvagePool) {
      marker.salvagePool = normalizeSalvagePool(livePool) || {};
    }
    if (entity.data?.salvageLots) marker.salvageLots = entity.data.salvageLots.filter(row => row.qty > 0);
    // Ordinary plates and arena shards debit the same body as a full split.
    // Persist that debit without marking an intact hull as fully fractured.
    // One that carries a haul weighs in as the haul, and is written down as itself.
    const fractured = entity.data?.fracturePiece || entity.data?.physicalBreakup;
    const { mass, physicsBody } = haulOwnBody(this.state, entity) || entity;
    if (fractured || (mass > 0 && mass < marker.victimMass && physicsBody?.mass === mass)) {
      marker.victimMass = boundedVictimMass(mass);
    }
    // It may stick to a haul, and still may when it is met again after a load or a jump.
    const stamp = readHaulStamp(entity);
    if (stamp) marker.haulMass = boundedVictimMass(stamp.mass);
    if (fractured) {
      marker.physicalBreakup = true;
      marker.victimRadius = boundedVictimRadius(entity.radius);
    }
    marker.victimVel = boundedDriftVel(entity.vel);
    marker.victimAngVel = boundedTumble(entity.angVel);
    marker.victimRot = numberOr(entity.rot);
    marker.victimPitch = numberOr(entity.pitch);
    marker.victimBank = numberOr(entity.bank);
    Object.assign(marker, wreckIntegrity({ wreckHull: entity.hull, wreckHullMax: entity.hullMax }));
    // The rupture clip already fired on the live piece — carry that so a rematerialized
    // fragment doesn't replay the kick long after the kill.
    if (entity.data && entity.data.fractureRuptureFired === true) marker.fractureRuptureFired = true;
  },

  // A save may fall between a hull changing hands or draining and the next ecology
  // update. Capture the outcome without retiring the body, emitting events or even
  // pruning a stale id from _spawned (which _resolveBoundWreck normally does).
  _snapshotMarker(marker) {
    if (!marker?.markerId) return marker;
    const site = isSiteWreckMarker(marker);
    let projected;
    if (site) {
      const life = this._siteWreckLife;
      if (!life || life.entity.occupantGeneration !== life.generation
        || marker.siteOutcome === 'destroyed' || marker.siteOutcome === 'exhausted') return marker;
      const body = life.entity;
      if (body.alive === false && body.hull <= 0) {
        return { ...marker, siteOutcome: 'destroyed', wreckHull: 0, salvagePool: {} };
      }
      if (body.alive === false || entityFor(this.state, body.id) !== body) return marker;
      if (siteWreckClaimed(body)) {
        projected = { ...marker };
        recordSiteClaim(projected, body);
      }
    }
    const entity = entityFor(this.state, this._spawned?.get(marker.markerId));
    if (!isBoundWreck(entity, marker.markerId) || (site && this._siteWreckLife.entity !== entity)) {
      return projected || marker;
    }
    projected ||= { ...marker };
    this._copyWreckState(projected, entity);
    if (site && !siteWreckHasSalvage(entity) && entity.data.persistenceOwner === 'aftermathWrecks'
      && this._boundWreckMarkers.get(entity) === marker.markerId && entity.data.provenance.sectorId === marker.sectorId) {
      projected.siteOutcome = 'exhausted';
      projected.salvagePool = {};
    }
    return projected;
  },

  // Render reports the rupture clip actually played ('wreck:ruptureFired'); sim owns the
  // durable latch on entity.data so the write-back above persists it into the marker and
  // a rematerialized fragment does not replay the kick. `fired:false` is the orphaned-commit
  // reversal — a disposed admission restores the latch for the next admission's re-fire.
  _setRuptureClipFired(payload) {
    const id = payload && (payload.entityId ?? payload.id);
    const entities = this.state && this.state.entities;
    const entity = id != null && entities && typeof entities.get === 'function' ? entities.get(id) : null;
    const data = entity && entity.data;
    if (!entity || !data || !data.fracturePiece) return;
    const generation = payload.occupantGeneration;
    if (generation != null && entity.occupantGeneration != null
        && entity.occupantGeneration !== generation) return; // recycled id — the report is not this occupant's
    data.fractureRuptureFired = payload.fired !== false;
  },

  _writeBackAllBound() {
    if (!this._spawned || !this._spawned.size || !this.state) return;
    const own = ensureAftermathState(this.state);
    if (!own) return;
    for (const markers of Object.values(own.bySector)) {
      if (!Array.isArray(markers)) continue;
      for (const marker of markers) {
        if (marker && this._spawned.has(marker.markerId)) this._writeBackBoundWreck(marker);
      }
    }
  },

  /** The `salvage:completed` seam: settle the bound marker, but only credit the player when the
   *  producer is the player's own beam. See salvageCompletedByPlayer for the source rules. */
  _salvageCompleted(payload) {
    return this._completeByEntity(payload || {}, { byPlayer: salvageCompletedByPlayer(payload) });
  },

  _completeByEntity(payload, options = {}) {
    const byPlayer = options && options.byPlayer === true;
    const wreckId = payload && typeof payload === 'object' ? payload.wreckId : payload;
    const claimedMarkerId = payload && typeof payload === 'object' ? payload.markerId : null;
    // The producer includes markerId for durable aftermath wrecks. A numeric entity ID alone is not
    // proof: IDs are recycled across New Game/travel and a delayed event could otherwise consume a
    // different wreck that happens to inherit the same number.
    if (wreckId == null || !claimedMarkerId || !this._spawned || !this.state) return false;
    if (this._spawned.get(claimedMarkerId) !== wreckId) return false;
    const live = this._resolveBoundWreck(claimedMarkerId);
    if (!live || live.id !== wreckId || live.data?.persistenceOwner !== 'aftermathWrecks'
      || this._boundWreckMarkers?.get(live) !== claimedMarkerId) return false;
    // A stamped receipt names one occupant life: a stale stamp from the wreck's
    // predecessor (same recycled number, earlier generation) completes nothing.
    // Unstamped receipts keep the _spawned/bound-object proof above, exactly as
    // the beam producer (mining.js) emits them.
    const claimedGeneration = [payload?.occupantGeneration, payload?.wreckGeneration, payload?.sourceGeneration]
      .find((v) => Number.isSafeInteger(v) && v > 0) ?? null;
    if (claimedGeneration != null && live.occupantGeneration != null
      && live.occupantGeneration !== claimedGeneration) return false;
    const markerId = claimedMarkerId;
    const own = ensureAftermathState(this.state);
    const sectorId = live.data.provenance.sectorId;
    const canonical = own.bySector[sectorId];
    if (!Array.isArray(canonical)
      || !canonical.some(marker => marker?.markerId === markerId && marker.sectorId === sectorId)) return false;
    const siteMarker = canonical.find(marker => marker?.markerId === markerId && isSiteWreckMarker(marker));
    if (siteMarker) {
      if (['destroyed', 'exhausted'].includes(siteMarker.siteOutcome) || siteWreckHasSalvage(live)
        || this._siteWreckLife?.entity !== live || this._siteWreckLife.generation !== live.occupantGeneration) return false;
      this._writeBackBoundWreck(siteMarker);
      siteMarker.siteOutcome = 'exhausted';siteMarker.salvagePool = {};
      this._spawned.delete(markerId);this._retireMarkerShard(markerId);
      this.bus?.emit('aftermathWreck:completed', { markerId, wreckId, sectorId, ...(byPlayer ? { byPlayer: true } : {}) });
      return true;
    }
    // One real consumed body retires every malformed duplicate of its durable id,
    // never a second completion or a hull that can be sold again after Continue.
    for (const key of Object.keys(own.bySector)) {
      const rows = own.bySector[key];
      if (Array.isArray(rows)) own.bySector[key] = rows.filter(marker => marker?.markerId !== markerId);
    }
    this._spawned.delete(markerId);
    this._retireMarkerShard(markerId);
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('aftermathWreck:completed', { markerId, wreckId, sectorId, ...(byPlayer ? { byPlayer: true } : {}) });
    }
    return true;
  },

  // Only the scanner's current synchronous pulse may resolve a body it actually reached.
  // Object identity + occupant generation prevent a recycled numeric id from inheriting proof.
  _witnessPatrolPulse(payload) {
    this._clearPatrolPulse();
    const player = entityFor(this.state, this.state.playerId);
    const now = this.state.simTime;
    if (this._saveRestoring || !player || player.alive === false || !player.pos
      || payload?.source !== 'player-scanner' || payload.scannerId !== player.id
      || payload.scannerGeneration !== player.occupantGeneration
      || !Number.isSafeInteger(payload.seq) || payload.seq < 1 || payload.simTime !== now
      || !Number.isFinite(payload.radius) || payload.radius <= 0
      || payload.pos?.x !== player.pos.x || payload.pos?.z !== player.pos.z) return;
    if (this._patrolPulse?.player === player && this._patrolPulse.generation === player.occupantGeneration
      && payload.seq <= this._patrolPulse.seq) return;
    this._patrolPulse = { player, generation: player.occupantGeneration, seq: payload.seq };
    const own = ensureAftermathState(this.state);
    for (const marker of own.bySector[this.state.world?.currentSectorId] || []) {
      if (!normalizePatrolPaperwork(marker.patrolPaperwork) || own.patrolObservations[marker.patrolPaperwork.captainId]) continue;
      const live = this._resolveBoundWreck(marker.markerId);
      if (!live || live.alive === false || live.data?.scanned === true || !live.pos
        || this._boundWreckMarkers.get(live) !== marker.markerId
        || Math.hypot(live.pos.x - player.pos.x, live.pos.z - player.pos.z) > payload.radius) continue;
      this._patrolScanWitnesses.set(marker.markerId, { entity: live, generation: live.occupantGeneration, now });
    }
  },

  _observePatrolWreck(payload) {
    const witness = this._patrolScanWitnesses.get(payload?.markerId);
    if (!witness) return false;
    this._patrolScanWitnesses.delete(payload.markerId);
    const marker = this._markerById(payload.markerId), live = this._resolveBoundWreck(payload.markerId);
    const paper = normalizePatrolPaperwork(marker?.patrolPaperwork);
    if (!paper || !live || live !== witness.entity || live.id !== payload.wreckId || live.alive === false
      || live.occupantGeneration !== witness.generation || this.state.simTime !== witness.now
      || live.data?.scanned !== true || this._boundWreckMarkers.get(live) !== marker.markerId
      || payload.sectorId !== marker.sectorId || payload.sectorId !== this.state.world?.currentSectorId
      || payload.pos?.x !== live.pos?.x || payload.pos?.z !== live.pos?.z) return false;
    const own = ensureAftermathState(this.state);
    if (own.patrolObservations[paper.captainId]) return false;
    own.patrolObservations[paper.captainId] = { ...paper, markerId: marker.markerId,
      sectorId: marker.sectorId, observedAt: this.state.simTime };
    this.bus.emit('comms:log', { from: 'WRECK RECORD', kind: 'story',
      text: patrolPaperworkComparison(this.state) || patrolPaperworkText(paper) + ' Label observed; contents not recovered. This does not identify Helix.' });
    return true;
  },

  serialize() {
    const own = this.state?.aftermathWrecks || {};
    const sectors = own.bySector || {};
    const retained = retainedCinderRows(this.state, sectors);
    const bySector = {};
    for (const sectorId of Object.keys(sectors)) {
      const markers = trimAndSort(Array.isArray(sectors[sectorId]) ? sectors[sectorId] : [], retained,
        isArenaWreckSectorId(sectorId) ? ARENA_MARKER_CAP : MAX_PER_SECTOR, this);
      if (markers.length) bySector[sectorId] = markers;
    }
    return {
      schemaVersion: STATE_VERSION,
      seed: typeof own.seed === 'number' ? own.seed : seedOf(this.state),
      runToken: own.runToken >= 0 ? own.runToken >>> 0 : 0,
      bySector,
      // Conditional emit: a save with no observations serializes byte-identically to one
      // written before the field existed; deserialize defaults the absent key to {}.
      ...(own.patrolObservations && Object.keys(own.patrolObservations).length
        ? { patrolObservations: normalizePatrolObservations(own.patrolObservations) } : {}),
      ...(this._pendingKillWrecks && this._pendingKillWrecks.size
        ? { pendingKillWrecks: [...this._pendingKillWrecks] } : {}),
      ...(this._pendingKillWreckFacts && this._pendingKillWreckFacts.size
        ? { pendingKillWreckFacts: [...this._pendingKillWreckFacts].map(([markerId, f]) => ({
            markerId, run: !!(f && f.run),
            runWave: f && Number.isInteger(f.runWave) ? f.runWave : null,
            settled: f && f.settled ? clonePlain(f.settled) : null,
            ...(f?.fracture ? { fracture: clonePlain(f.fracture) } : null),
          })) } : {}),
      causes: trimCauses(own.causes),
      ecology: serializeEcology(own.ecology),
    };
  },

  deserialize(data) {
    for (const _ of this.deserializeChunked(data)) { /* sync lane: every batch inline */ }
  },

  // Generator twin: each sector's marker sort/cause join is record-atomic — yields sit only at
  // sector boundaries so order and RNG consumption stay identical.
  *deserializeChunked(data) {
    this._resetPatrolPulse?.();
    const own = ensureAftermathState(this.state);
    const bySector = data && data.bySector && typeof data.bySector === 'object' ? data.bySector : {};
    // Choose one worksite globally from the incoming canonical snapshot BEFORE clearing
    // the outgoing bag. Per-sector selection could grant three extras to every fake route.
    const retained = retainedCinderRows(this.state, bySector);
    own.seed = data && typeof data.seed === 'number' ? data.seed >>> 0 : seedOf(this.state);
    own.runToken = data && Number.isFinite(data.runToken) && data.runToken >= 0 ? data.runToken >>> 0 : 0;
    own.bySector = {};
    own.patrolObservations = normalizePatrolObservations(data && data.patrolObservations);
    own.causes = trimCauses(data && data.causes);
    own.ecology = serializeEcology(data && data.ecology);
    this._pendingKillWrecks = new Set(Array.isArray(data?.pendingKillWrecks)
      ? data.pendingKillWrecks.filter((x) => typeof x === 'string') : []);
    this._pendingKillWreckFacts = new Map(
      (Array.isArray(data?.pendingKillWreckFacts) ? data.pendingKillWreckFacts : [])
        .filter((f) => f && typeof f.markerId === 'string')
        .map((f) => [f.markerId, {
          run: f.run === true,
          runWave: Number.isInteger(f.runWave) ? f.runWave : null,
          settled: f.settled && typeof f.settled === 'object' ? clonePlain(f.settled) : null,
          // Older pending jobs carry no fracture and keep their original whole wreck.
          ...(f.fracture?.note?.overkill === true && f.fracture.note.victimId === f.settled?.victimId
            ? { fracture: clonePlain(f.fracture) } : null),
        }]));
    // The ambient-news throttle is session-transient; a rewind to an earlier save must not
    // inherit the outgoing session's timestamp (it would suppress publishes until simTime
    // overtook it).
    own.lastAmbientNewsAt = 0;
    for (const sectorId of Object.keys(bySector)) {
      const markers = trimAndSort(Array.isArray(bySector[sectorId]) ? bySector[sectorId] : [], retained, isArenaWreckSectorId(sectorId) ? ARENA_MARKER_CAP : MAX_PER_SECTOR);
      for (const marker of markers) {
        if (marker.encounterFingerprint && own.causes[marker.encounterFingerprint]) {
          marker.cause = clonePlain(own.causes[marker.encounterFingerprint]);
        }
      }
      if (markers.length) own.bySector[sectorId] = markers;
      yield 'wrecks-sector';
    }
    if (this._spawned) this._spawned.clear();
    this._siteWreckLife = null;
    if (this._shards) this._shards.clear();
    if (this._ecologySpawned) this._ecologySpawned.clear();
    if (this._ecologySpawnedEntity) this._ecologySpawnedEntity.clear();
    if (this._ecologyLiveToKey) this._ecologyLiveToKey.clear();
    if (this._pendingOffers) this._pendingOffers.clear();
  },

  registerWreckFieldSource(source) {
    const state = this.state;
    const own = ensureAftermathState(state);
    if (!own || !source || !source.fieldId || !source.sectorId) return null;
    const pos = normalizeEcologyPos(source.pos);
    if (!pos) return null;
    const existing = own.ecology[source.fieldId];
    if (existing) {
      existing.pos = pos;
      if (source.zoneId && !existing.zoneId) existing.zoneId = String(source.zoneId);
      this._populateField(existing);
      return existing;
    }
    const field = normalizeEcologyField({
      fieldId: source.fieldId,
      sectorId: source.sectorId,
      zoneId: source.zoneId || null,
      kind: source.kind || 'aftermath',
      pos,
      bornAt: Number.isFinite(source.bornAt) ? source.bornAt : (Number(state?.simTime) || 0),
      inhabitedAt: null,
      decayed: false,
      budget: WRECK_ECOLOGY_BUDGET,
      spent: 0,
      roster: [],
    });
    own.ecology[field.fieldId] = field;
    if (source.cause === 'territory_flip') {
      // Offscreen war casualties are real aftermath, rather than an empty ecology anchor.
      // Use the normal marker/save/salvage pipeline; duplicate source receipts do not refill it.
      for (let index = 0; index < 3; index++) {
        const victimId = `front:${source.fieldId}:${field.bornAt}:${index}`;
        const corpse = { id: victimId, type: 'ship', radius: 10 + index * 2,
          mass: 30 + index * 10, pos: { x: pos.x + index * 48, z: pos.z + (index % 2 ? 38 : -38) },
          factionId: source.losingFactionId || null,
          data: { defId: index === 2 ? 'ship_mule' : 'ship_wasp',
            name: `${source.losingFactionId || 'Retreating'} front casualty ${index + 1}` } };
        const marker = makeMarker(state, { id: victimId, sectorId: source.sectorId,
          victimClass: 'military', type: 'ship' }, corpse);
        if (!marker) continue;
        marker.markerId = `aft_front_${hash32(seedOf(state), victimId).toString(36)}`;
        marker.source = 'territory_battle';
        rememberMarker(state, this.bus, marker, null, { publishNews: false });
      }
      if (state.world?.currentSectorId === source.sectorId) this._spawnForSector(source.sectorId);
    }
    this._populateField(field);
    return field;
  },

  _syncEcologyForSector(sectorId) {
    if (!sectorId || this._saveRestoring) return 0;
    this._registerAftermathFields(sectorId);
    const own = ensureAftermathState(this.state);
    let live = 0;
    for (const field of Object.values(own.ecology || {})) {
      if (!field || field.sectorId !== sectorId) continue;
      live += this._populateField(field);
    }
    return live;
  },

  _registerAftermathFields(sectorId) {
    const markers = aftermathForSector(this.state, sectorId);
    if (!markers.length) return;
    const groups = new Map();
    for (const marker of markers) {
      if (!marker || isSiteWreckMarker(marker)) continue;
      // Zone-less markers group into the sector's shared zone-less field ('aft:<sector>:zone')
      // so open-space battles feed the same wreck-field ecology a named zone gets.
      const key = aftermathFieldId(marker.sectorId, marker.zoneId);
      const group = groups.get(key) || [];
      group.push(marker);
      groups.set(key, group);
    }
    for (const [fieldId, group] of groups) {
      let bornAt = Infinity;
      let pos = null;
      for (const marker of group) {
        const t = Number(marker.t);
        if (Number.isFinite(t) && t < bornAt) bornAt = t;
        if (!pos && marker.pos) pos = marker.pos;
      }
      if (!Number.isFinite(bornAt)) bornAt = Number(this.state?.simTime) || 0;
      this.registerWreckFieldSource({
        fieldId,
        sectorId,
        zoneId: group[0].zoneId,
        kind: 'aftermath',
        pos,
        bornAt,
      });
    }
  },

  _populateField(field) {
    if (!field || this._saveRestoring) return 0;
    const now = Number(this.state?.simTime) || 0;
    const age = now - (Number.isFinite(field.bornAt) ? field.bornAt : 0);
    if (field.decayed || age >= WRECK_ECOLOGY_DECAY_S) {
      this._decayField(field);
      return 0;
    }
    if (age >= WRECK_ECOLOGY_DAY_S) {
      if (field.budget > 0 && field.roster.length < WRECK_ECOLOGY_BUDGET) {
        this._seedRoster(field, now, false);
      }
      return this._materializeRoster(field);
    }
    // Fresh-kill contest (see WRECK_FRESH_SCAV_RESPONSE_S): the scavenger slot only, so the
    // day-old-field roles (squatter/trap) still belong to fields that have had time to settle.
    // Contested is memoized once per field per session — this runs at 60 Hz — and a manifested
    // kill landing in a young field re-arms the stamp directly (_recordKill).
    if (age >= WRECK_FRESH_SCAV_RESPONSE_S && field.budget > 0 && !field.roster.length) {
      if (field.contested === undefined) field.contested = this._fieldIsContested(field);
      if (field.contested) this._seedRoster(field, now, true);
    }
    return this._materializeRoster(field);
  },

  // Contested = at least one marker in this field died carrying real freight (non-empty
  // manifestResidue). Fields of generic residue — fighter kills — stay on the day cadence.
  _fieldIsContested(field) {
    const markers = aftermathForSector(this.state, field.sectorId);
    for (const marker of markers) {
      if (!marker || isProtectedMarker(marker)) continue;
      if (aftermathFieldId(marker.sectorId, marker.zoneId) !== field.fieldId) continue;
      if (marker.manifestResidue && Object.keys(marker.manifestResidue).length) return true;
    }
    return false;
  },

  // Appends the not-yet-present roles the field's remaining budget can still carry, scavenger
  // first. `fresh` marks the early contest dispatch in the seeded event; slot ids keep the
  // whole-roster index scheme so normalizeEcologySlot round-trips them unchanged.
  _seedRoster(field, now, fresh) {
    const seed = seedOf(this.state);
    const have = new Set((field.roster || []).map((slot) => slot.role));
    // A fresh contest dispatch is eligible for the scavenger slot only; the full roster
    // (scavenger + squatter/trap) belongs to the day-cadence seed.
    const eligible = fresh === true
      ? ['scavenger']
      : ['scavenger', secondEcologyRole(seed, field.fieldId)];
    const roles = eligible.filter((role) => !have.has(role)).slice(0, field.budget);
    if (!roles.length) return false;
    field.roster = (field.roster || []).concat(roles.map((role, index) => ({
      id: `${role}:${field.roster.length + index}`,
      role,
      status: 'live',
      spawnedAt: now,
    })));
    field.spent = field.roster.length;
    field.budget = Math.max(0, WRECK_ECOLOGY_BUDGET - field.roster.length);
    field.inhabitedAt = now;
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('wreckEcology:seeded', {
        fieldId: field.fieldId,
        sectorId: field.sectorId,
        zoneId: field.zoneId,
        roles: field.roster.map((slot) => slot.role),
        bornAt: field.bornAt,
        inhabitedAt: field.inhabitedAt,
        fresh: fresh === true,
      });
    }
    return true;
  },

  _materializeRoster(field) {
    if (!field || !this.helpers || typeof this.helpers.spawnEntity !== 'function') return 0;
    const current = this.state && this.state.world && this.state.world.currentSectorId;
    if (field.sectorId !== current) return 0;
    let live = 0;
    for (const slot of field.roster) {
      if (!slot || slot.status !== 'live') continue;
      if (this._resolveEcologySlot(field, slot)) {
        live += 1;
        continue;
      }
      const entity = this._spawnInhabitant(field, slot);
      if (!entity) continue;
      this._bindEcologySlot(field, slot, entity);
      live += 1;
    }
    return live;
  },

  _spawnInhabitant(field, slot) {
    const seed = seedOf(this.state);
    if (slot.role === 'scavenger') {
      // Salvage/unique fields hold authored wrecks, never aftermath markers — a ring spawn
      // there has no marker-bound wreck to fly into and the worker would turn around and
      // leave inside a second. On an authored field the ecology's scavenger is resident:
      // it settles inside the field's working volume like the squatter/trap slots, which is
      // also where the jobs runtime's scavenger adoption expects to find it.
      if (field.kind !== 'aftermath') {
        const settled = inhabitantOffset(seed, field.fieldId, slot.id, slot.role);
        return this._spawnScavenger(field, {
          x: field.pos.x + settled.x,
          z: field.pos.z + settled.z,
        });
      }
      // The scavenger arrives from outside work range and flies in — the approach is the tell
      // that someone is racing you for the loot, so it never materializes on top of the wreck.
      const ang = (hash32(seed, field.fieldId, slot.id, slot.role, 'arrivalAng') % 360) * (Math.PI / 180);
      const radius = SCAV_ARRIVAL_MIN_WU + (hash32(seed, field.fieldId, slot.id, slot.role, 'arrivalR') % 400);
      return this._spawnScavenger(field, {
        x: field.pos.x + Math.cos(ang) * radius,
        z: field.pos.z + Math.sin(ang) * radius,
      });
    }
    const offset = inhabitantOffset(seed, field.fieldId, slot.id, slot.role);
    const pos = {
      x: field.pos.x + offset.x,
      z: field.pos.z + offset.z,
    };
    if (slot.role === 'squatter') return this._spawnSquatter(field, pos);
    if (slot.role === 'trap') return this._spawnTrap(field, pos);
    return null;
  },

  _stampEcologyData(entity, field, role) {
    if (!entity) return null;
    const data = entity.data || (entity.data = {});
    data.wreckFieldId = field.fieldId;
    data.wreckEcologyRole = role;
    data.wreckEcology = { fieldId: field.fieldId, role, sectorId: field.sectorId, zoneId: field.zoneId };
    // The field's sector owns this inhabitant: without the home stamp a scavenger/squatter/trap
    // survived the sector exit live and unbound (D207), and the next sector's salvor adopter
    // claimed it — stamping its sectorId, and its tow target's, with the wrong sector.
    if (field.sectorId && entity.homeSectorId == null) {
      entity.homeSectorId = field.sectorId;
      data.homeSectorId = field.sectorId;
      if (data.sectorId == null) data.sectorId = field.sectorId;
      syncEntitySectorMembership(this.state && this.state.entityIndex, entity);
    }
    return entity;
  },

  _spawnScavenger(field, pos) {
    const entity = this.helpers.spawnEntity({
      type: 'ship',
      team: 1,
      pos: { x: pos.x, z: pos.z },
      vel: { x: 0, z: 0 },
      rot: 0,
      radius: 8,
      mass: 14,
      hull: 48,
      hullMax: 48,
      factionId: 'faction_reach',
      data: {
        defId: wreckEcologyScavengerShipDefId(this.state, field.fieldId),
        shipClass: 'fighter',
        // Deliberately NO trafficRole: traffic's rematerialized-adoption path would claim the
        // hull as a hauler, steer it to a station (fighting this system's intent for the same
        // field), and mint a phantom cargoManifest on top of the work hold. `role` (not
        // trafficRole) is the occupation identity the jobs runtime's scavenger adoption and
        // the ordinary role reads (HUD/census) key on — traffic's gates all key trafficRole,
        // so stamping it does not reopen the hauler claim.
        role: 'scavenger',
        // Pressure jettisons real pods. Only the remaining cut counts toward kill recovery.
        cargo: { items: {} },
        scavengerWork: { state: 'approach', holdQty: 0, nextWorkAt: 0, announcedWreckId: null, approachSince: null },
        ai: {
          doctrine: 'scavenger',
          archetype: 'reaver',
          motive: 'wreck_scavenge',
          engagementTrigger: 'wreck_field_claim',
          zoneId: field.zoneId,
          passive: true,
        },
      },
    });
    return this._stampEcologyData(entity, field, 'scavenger');
  },

  _spawnSquatter(field, pos) {
    const pods = this.registry && this.registry.get && this.registry.get('survivorPod');
    if (pods && typeof pods.spawnWreckSquatter === 'function') {
      const entity = pods.spawnWreckSquatter({
        fieldId: field.fieldId,
        sectorId: field.sectorId,
        zoneId: field.zoneId,
        pos,
        factionId: 'faction_reach',
      });
      return this._stampEcologyData(entity, field, 'squatter');
    }
    const entity = this.helpers.spawnEntity({
      type: 'ship',
      team: 1,
      pos: { x: pos.x, z: pos.z },
      vel: { x: 0, z: 0 },
      rot: 0,
      radius: 7,
      mass: 16,
      hull: 36,
      hullMax: 36,
      factionId: 'faction_reach',
      data: {
        defId: 'ship_wasp',
        shipClass: 'fighter',
        trafficRole: 'squatter',
        ai: {
          doctrine: 'scavenger',
          archetype: 'reaver',
          motive: 'wreck_squat',
          engagementTrigger: 'wreck_field_claim',
          zoneId: field.zoneId,
          passive: true,
        },
      },
    });
    return this._stampEcologyData(entity, field, 'squatter');
  },

  _spawnTrap(field, pos) {
    const placeMine = this.helpers && this.helpers.placeMine;
    let entity = null;
    if (typeof placeMine === 'function') {
      entity = placeMine({
        ownerId: null,
        pos: { x: pos.x, z: pos.z },
        team: 1,
        factionId: 'faction_reach',
        armDelayS: 0,
        telegraph: false,
      });
    }
    if (!entity) {
      entity = this.helpers.spawnEntity({
        type: 'mine',
        pos: { x: pos.x, z: pos.z },
        vel: { x: 0, z: 0 },
        radius: 6,
        mass: 8,
        hull: 28,
        hullMax: 28,
        team: 1,
        factionId: 'faction_reach',
        data: {
          kind: 'mine',
          mine: true,
          armed: true,
          armedAt: 0,
          triggerRadius: 55,
        },
      });
    }
    return this._stampEcologyData(entity, field, 'trap');
  },

  _unbindEcologyKey(key) {
    if (!this._ecologySpawned) return;
    const liveId = this._ecologySpawned.get(key);
    this._ecologySpawned.delete(key);
    if (this._ecologySpawnedEntity) this._ecologySpawnedEntity.delete(key);
    if (liveId != null && this._ecologyLiveToKey && this._ecologyLiveToKey.get(liveId) === key) {
      this._ecologyLiveToKey.delete(liveId);
    }
  },

  _bindEcologySlot(field, slot, entity) {
    if (!field || !slot || !entity || !this._ecologySpawned) return false;
    slot.status = 'live';
    const key = ecologySlotKey(field.fieldId, slot.id);
    // Reverse edge stays honest only while this id is singly bound: if a second slot
    // claims the same live id, drop the reverse row so gone-lookups take the walk.
    const priorKey = this._ecologyLiveToKey ? this._ecologyLiveToKey.get(entity.id) : null;
    if (priorKey != null && priorKey !== key) this._ecologyLiveToKey.delete(entity.id);
    this._ecologySpawned.set(key, entity.id);
    if (this._ecologySpawnedEntity) this._ecologySpawnedEntity.set(key, entity);
    if (this._ecologyLiveToKey && priorKey == null) this._ecologyLiveToKey.set(entity.id, key);
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('wreckEcology:spawned', {
        fieldId: field.fieldId,
        slotId: slot.id,
        role: slot.role,
        entityId: entity.id,
        sectorId: field.sectorId,
        zoneId: field.zoneId,
      });
    }
    return true;
  },

  _resolveEcologySlot(field, slot) {
    if (!field || !slot || !this._ecologySpawned) return null;
    const entityId = this._ecologySpawned.get(ecologySlotKey(field.fieldId, slot.id));
    if (entityId == null) return null;
    const entity = entityFor(this.state, entityId);
    if (isWreckEcologyInhabitant(entity, field.fieldId)) return entity;
    // Virtualized is not gone: a shelved inhabitant still owns its slot. The lean far row
    // carries the ecology identity (leanIdentityData preserves it), so the body promotes
    // back intact on approach instead of being re-minted every materialize tick.
    const shelved = entity == null ? getFarActor(this.state, entityId) : null;
    if (shelved && shelved.alive !== false && isWreckEcologyInhabitant(shelved, field.fieldId)) {
      return shelved;
    }
    this._unbindEcologyKey(ecologySlotKey(field.fieldId, slot.id));
    return null;
  },

  _noteInhabitantGone(payload) {
    const entityId = payload && payload.id;
    if (entityId == null || !this._ecologySpawned) return false;
    const own = ensureAftermathState(this.state);
    // O(1) via the reverse map; a miss or a verify failure (the unsplittable
    // duplicate-liveId shape) falls back to the original full walk verbatim.
    let key = this._ecologyLiveToKey ? this._ecologyLiveToKey.get(entityId) : null;
    if (key != null && this._ecologySpawned.get(key) !== entityId) key = null;
    if (key == null) {
      for (const [k, liveId] of this._ecologySpawned) {
        if (liveId === entityId) { key = k; break; }
      }
      if (key == null) return false;
    }
    // A recycled id re-binds the slot under the same liveId value: only the bound
    // occupant's own receipt may unbind it, and the guard fails closed. Proof
    // accepted before unbinding: the receipt's entity ref IS the bound object
    // (core entity:destroyed receipts always carry it), a receipt generation
    // stamp equals the bound occupant's generation, or — for a bare kill
    // receipt, whose producer sets alive=false before emitting — no live
    // occupant wears the id any more. A bare or stale receipt naming a departed
    // life while a recycled replacement sits alive in the slot unbinds nothing.
    const bound = this._ecologySpawnedEntity && this._ecologySpawnedEntity.get(key);
    if (payload.entity) {
      if (bound && bound !== payload.entity) return false;
      if (!bound && payload.entity.id !== entityId) return false;
    } else {
      const stamped = occupantGenerationOf(payload)
        ?? (Number.isSafeInteger(payload.victimGeneration) && payload.victimGeneration > 0
          ? payload.victimGeneration : null);
      const boundGeneration = occupantGenerationOf(bound);
      if (stamped != null && boundGeneration != null) {
        if (stamped !== boundGeneration) return false;
      } else {
        const current = entityFor(this.state, entityId);
        const liveBody = current || getFarActor(this.state, entityId);
        if (liveBody && liveBody.alive !== false) return false;
      }
    }
    this._unbindEcologyKey(key);
    const sep = key.indexOf('::');
    const fieldId = key.slice(0, sep);
    const slotId = key.slice(sep + 2);
    const field = own.ecology[fieldId];
    if (!field) return true;
    const slot = (field.roster || []).find((row) => row && row.id === slotId);
    if (slot) slot.status = 'gone';
    return true;
  },

  _clearEcologyLiveRefs(sectorId) {
    const own = ensureAftermathState(this.state);
    if (!this._ecologySpawned) return;
    for (const field of Object.values(own.ecology || {})) {
      if (!field || (sectorId && field.sectorId !== sectorId)) continue;
      for (const slot of field.roster || []) {
        const key = ecologySlotKey(field.fieldId, slot.id);
        // A shelved occupant's far row survives the sector swap: keep the bind so re-entry
        // promotes the same body back into the slot instead of minting a twin beside it.
        const entityId = this._ecologySpawned.get(key);
        if (entityId != null) {
          const row = getFarActor(this.state, entityId);
          if (row && row.alive !== false && isWreckEcologyInhabitant(row, field.fieldId)) continue;
        }
        this._unbindEcologyKey(key);
      }
    }
  },

  _decayField(field) {
    if (!field || field.decayed) {
      if (field) field.budget = 0;
      return 0;
    }
    field.decayed = true;
    field.budget = 0;
    let removed = 0;
    for (const slot of field.roster || []) {
      if (!slot || slot.status !== 'live') continue;
      const entity = this._resolveEcologySlot(field, slot);
      slot.status = 'gone';
      if (entity) {
        entity.alive = false;
        // A shelved occupant resolves to its far row — dropping it leaves no
        // promote-blocked tombstone in the far table after decay.
        const table = this.state && this.state.world && this.state.world.farActors;
        if (table && table.byId && table.byId.get(entity.id) === entity) {
          removeFarRecord(table, entity);
        }
        removed += 1;
      }
      this._unbindEcologyKey(ecologySlotKey(field.fieldId, slot.id));
    }
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('wreckEcology:decayed', {
        fieldId: field.fieldId,
        sectorId: field.sectorId,
        zoneId: field.zoneId,
        removed,
      });
    }
    return removed;
  },

  destroy() {
    if (this.bus && typeof this.bus.off === 'function') {
      if (this._onKilled) this.bus.off('entity:killed', this._onKilled);
      if (this._onPlayerDeath) this.bus.off('player:death', this._onPlayerDeath);
      if (this._onDestroyed) this.bus.off('entity:destroyedBatch', this._onDestroyed);
      if (this._onFieldSource) this.bus.off('wreckField:source', this._onFieldSource);
      if (this._onLooseImpact) this.bus.off('physics:impact', this._onLooseImpact);
      if (this._onHaulRelease) {
        this.bus.off('haul:dropped', this._onHaulRelease);
        this.bus.off('haul:shed', this._onHaulRelease);
      }
      if (this._onSectorEnter) this.bus.off('sector:enter', this._onSectorEnter);
      if (this._onSectorExit) this.bus.off('sector:exit', this._onSectorExit);
      if (this._onPatrolPulse) this.bus.off('scan:pulse', this._onPatrolPulse);
      if (this._onPatrolResolved) this.bus.off('scan:wreckResolved', this._onPatrolResolved);
      if (this._clearPatrolPulse) this.bus.off('scan:completed', this._clearPatrolPulse);
      if (this._onSalvageCompleted) this.bus.off('salvage:completed', this._onSalvageCompleted);
      if (this._onEncounterResolved) this.bus.off('encounter:resolved', this._onEncounterResolved);
      if (this._onDocked) this.bus.off('dock:docked', this._onDocked);
      if (this._onFreightCustody) this.bus.off('freight:custodyChanged', this._onFreightCustody);
      if (this._onSurvivorEjected) this.bus.off('survivorPod:ejected', this._onSurvivorEjected);
      if (this._onCustodySettled) this.bus.off('custody:aftermathSettled', this._onCustodySettled);
      if (this._onOfferBoarded) this.bus.off('mission:offerBoarded', this._onOfferBoarded);
      if (this._onMissionAccepted) this.bus.off('mission:accepted', this._onMissionAccepted);
      if (this._onMissionCompleted) this.bus.off('mission:completed', this._onMissionCompleted);
      if (this._onMissionFailed) this.bus.off('mission:failed', this._onMissionFailed);
      if (this._onMissionFailed) this.bus.off('mission:expired', this._onMissionFailed);
      if (this._onNewGame) this.bus.off('game:new', this._onNewGame);
      if (this._onNewGame) this.bus.off('game:newGame', this._onNewGame);
      if (this._onSaveRestoring) this.bus.off('save:restoring', this._onSaveRestoring);
      if (this._onSaveLoaded) this.bus.off('save:loaded', this._onSaveLoaded);
      if (this._onSaveError) this.bus.off('save:error', this._onSaveError);
    }
    this._onKilled = this._onPlayerDeath = this._onDestroyed = this._onFieldSource = this._onSectorEnter = this._onSectorExit = null;
    this._onSalvageCompleted = this._onEncounterResolved = this._onDocked = null;
    this._onFreightCustody = this._onSurvivorEjected = null;
    this._onCustodySettled = null;
    this._onOfferBoarded = this._onMissionAccepted = this._onMissionCompleted = this._onMissionFailed = null;
    this._onNewGame = this._onSaveRestoring = this._onSaveLoaded = this._onSaveError = null;
    this._onPatrolPulse = this._onPatrolResolved = this._clearPatrolPulse = this._resetPatrolPulse = null;
    this._saveRestoring = false;
    if (this._spawned) this._spawned.clear();
    if (this._shards) this._shards.clear();
    if (this._ecologySpawned) this._ecologySpawned.clear();
    if (this._ecologySpawnedEntity) this._ecologySpawnedEntity.clear();
    if (this._ecologyLiveToKey) this._ecologyLiveToKey.clear();
    if (this._pendingOffers) this._pendingOffers.clear();
    if (this._pendingKillWrecks) this._pendingKillWrecks.clear();
    if (this._pendingKillWreckFacts) this._pendingKillWreckFacts.clear();
  },
};

export default aftermathWrecks;
