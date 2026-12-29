import { copyJsonTree, copyRecordValue as clonePlain } from '../core/jsonTree.js';
import { isDetachedCapitalPlate, isCapitalPlateRecord, captureCapitalPlateSource, capitalPlateSpecFromRecord } from '../combat/capitalPlatePersistence.js';
import { entityIndexMarked } from '../core/entityIndexRead.js';
import { forEachLivingWorldActor, indexedTypeScan } from './livingWorldViews.js';
import { TETHYS_BLACK_MARKET_RUN } from '../data/tethysBlackMarket.js';
import { starterBuoyRecordMarker, starterBuoyFromRecord, isStarterBuoyRecord } from '../missions/starterWorkday.js';
import { captureOrchardWorkDamage } from '../combat/orchardWorkDamage.js';
import {claimsTallyAssessor} from './tallyThreeIdentity.js';
import { ceresWorkfleetRoleForEntity } from '../data/ceresWorkfleetIdentity.js';
import { ceresWorkfleetHardwareSpec, ceresWorkfleetHardwareRoleForRecord, isCeresWorkfleetRecordIdentity } from '../data/ceresWorkfleetHardware.js';
import { captureLanternWardHardware, isLanternWardHardwareEntity, isLanternWardRecordIdentity,
  lanternWardHardwareRoleForRecord, lanternWardHardwareSpec } from '../data/lanternWardHardware.js';
import { LANTERN_WARD_SECTOR } from '../data/lanternWardLayout.js';
import { isLanternWardActorRecord, lanternWardActorRoleForRecord,
  lanternWardActorSpec } from './lanternWardActors.js';
import { captureNinthMouthBody, isNinthMouthBody, isNinthMouthRecordIdentity,
  ninthMouthRoleForRecord, ninthMouthBodySpec } from './ceresNinthMouthBodies.js';
// Pure durable world-entity record schema + rematerialization helpers (M2-C2).
//
// Owned exclusively by systems/world.js for capture on demote and rematerialize on promote.
// Not a second world authority — residency tiers and live bags remain world-owned.
//
// Determinism: stable record IDs from hash32(seed, tags); no Math.random; positions are
// galactic-global XZ (global_v1). Runtime-only liveEntityId is never serialized.

import { hash32 } from '../core/rng.js';
import { RECORD_KIND, quantizeGlobal, stableRecordId } from './worldRecordIdentity.js';
export { RECORD_KIND, quantizeGlobal, stableRecordId };
import { SIM_TIER } from './activityClassification.js';
import { normalizeIntent } from './worldCatchup.js';
import { SECTORS } from '../data/sectors.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { SHIP_BY_ID } from '../data/ships.js';
import { PLANET_SITE } from '../data/planets.js';
import { makeShipEntitySpec } from '../systems/shipSpec.js';

export const WORLD_RECORDS_SCHEMA_ID = 'spaceface.worldRecords.v1';
export const WORLD_RECORDS_SCHEMA_VERSION = 3;

/** Durable retention is independent from simulation residency/tier. */
export const RETENTION_CLASS = Object.freeze({
  PERMANENT: 'permanent',
  RECENT: 'recent',
  AGGREGATE: 'aggregate',
});

const RETENTION_CLASSES = new Set(Object.values(RETENTION_CLASS));

const DURABLE_KINDS = new Set(Object.values(RECORD_KIND));

/** Max durable records retained per sector (evict oldest by lastSeenTick). */
export const MAX_RECORDS_PER_SECTOR = 48;
// Ambient convoy churn is bounded separately from the shared per-sector ceiling: the ledger
// keeps at most this many ALIVE convoy records per sector. Existing identities always
// refresh; only first-time convoy captures count against the cap, so excess live haulers
// stay ambient and simply do not persist. (Release soak: top-up stamped a fresh
// worldRecordId for every load's replacement batch — ~+8 records/roundtrip — until the
// 5MB localStorage quota refused writes around cycle ~94.)
export const MAX_ALIVE_CONVOY_RECORDS_PER_SECTOR = 24;

// Ambient kill tombstones (a plain NPC/convoy hull with no player-authored markers and no
// recipe identity) are memorial only, but each kill mints a unique recordId so the bag grows
// without bound: every NPC-vs-NPC death in a materialized sector persisted ~1-2 KB forever.
// The sector remembers the newest few; recipe tombstones are exempt because the embodiment
// reconcile needs the surviving recordId to suppress a re-roll.
export const MAX_AMBIENT_TOMBSTONE_RECORDS_PER_SECTOR = 24;

/** Generic observed actors stay as recent-memory this long (simTime seconds). */
export const RECENT_MEMORY_WINDOW_S = 180;

/** Bounded deterministic receipts for cap decisions made during restore or runtime upsert. */
export const MAX_RETENTION_RECEIPTS = 64;

/** Newest player hull losses kept on the durable bag (oldest rows retire first). */
export const MAX_HULL_LOSSES = 200;

/** Explicit capture sentinel for intentionally clearing a scheduled wake. */
export const CLEAR_NEXT_EVENT_AT_T = Symbol('spaceface.clearNextEventAtT');

/**
 * Marks a record object that normalizeRecord produced. Symbol-keyed, so JSON/structuredClone
 * serialization drops it (a restored bag re-normalizes once) while in-memory pokes of raw
 * records stay unmarked and still force a full normalize. Lets ensureWorldRecords skip the
 * per-tick whole-bag deep copy without weakening the repair-corrupt-bag contract.
 */
const RECORD_NORMALIZED = Symbol('spaceface.worldRecord.normalized');

/** Return capture options that intentionally clear the durable wake and its event ids. */
export function clearScheduledWake(options = {}) {
  return {
    ...options,
    nextEventAtT: CLEAR_NEXT_EVENT_AT_T,
    scheduledEventIds: [],
  };
}

function hasPermanentMarkersBeyondOutcome(rec) {
  if (rec.kind === RECORD_KIND.MISSION_TARGET || rec.kind === RECORD_KIND.WRECK
    || rec.kind === RECORD_KIND.AFTERMATH) return true;
  if (rec.playerOwned === true || rec.playerCreated === true || rec.named === true) return true;
  if (rec.missionId || rec.missionTag || rec.jobId) return true;
  if (rec.deactivation && rec.deactivation.reason === 'player') return true;
  return false;
}

function hasPermanentWorldMarkers(rec) {
  if (!rec) return false;
  if (rec.outcome === 'defeated' || rec.outcome === 'destroyed') return true;
  return hasPermanentMarkersBeyondOutcome(rec);
}

/**
 * Positional identities minted by the spawn machinery — `_assignDurableRecordId` writes
 * '<hint>:<seq>:<qx>:<qz>' and the capture fallback composes '<kind>:<type>:<qx>:<qz>:<tag>';
 * both end in an int:int tail. An authored lookup identity (worldOneOff:, factionBerth:,
 * claim-convoy:, activity slot ids, …) never does, so a tombstone carrying a positional key
 * is provably memorial-only: no authored anti-respawn gate can re-derive its recordId.
 */
const GENERATED_POSITIONAL_IDENTITY = /:-?\d+:-?\d+:[^:]*$/;

/**
 * A tombstone the ambient bound may evict: dead, an ordinary kill outcome, and PROVABLY
 * ephemeral — its identity is a positional mint. Authored identities, recipe tombstones,
 * bosses, and every mission/wreck/player/named marker stay protected: eviction can never
 * resurrect a death an authored gate was counting on. An identity-less tombstone stays
 * protected too — a legacy record that never carried the field is indistinguishable from
 * an authored latch, and the kill path's 'kill' stamp alone cannot tell them apart.
 */
export function isAmbientTombstoneWorldRecord(rec) {
  return !!(rec && rec.alive === false
    && (rec.outcome === 'destroyed' || rec.outcome === 'defeated')
    && rec.isBoss !== true
    && rec.recordSource !== 'sector_embodiment'
    && !hasPermanentMarkersBeyondOutcome(rec)
    && GENERATED_POSITIONAL_IDENTITY.test(String(rec.identityKey || '')));
}

/**
 * Derive a durable retention class from a record, including older saves which did not carry
 * the explicit class. Permanent identity markers always win over a stale/invalid class.
 */
export function deriveRetentionClass(raw, fallback = RETENTION_CLASS.RECENT) {
  const value = raw && typeof raw === 'object' ? raw : {};
  if (value.retentionClass === RETENTION_CLASS.PERMANENT || hasPermanentWorldMarkers(value)) {
    return RETENTION_CLASS.PERMANENT;
  }
  if (value.retentionClass === RETENTION_CLASS.RECENT
    || value.retentionClass === RETENTION_CLASS.AGGREGATE) {
    return value.retentionClass;
  }
  if (value.abstractTier === SIM_TIER.S4_AGGREGATE
    || value.retentionReason === RETENTION_CLASS.AGGREGATE
    || value.durableReason === RETENTION_CLASS.AGGREGATE) {
    return RETENTION_CLASS.AGGREGATE;
  }
  return RETENTION_CLASSES.has(fallback) && fallback !== RETENTION_CLASS.PERMANENT
    ? fallback
    : RETENTION_CLASS.RECENT;
}

/** Read the authoritative class while remaining compatible with pre-class records. */
export function retentionClassOf(rec) {
  if (!rec) return RETENTION_CLASS.RECENT;
  if (hasPermanentWorldMarkers(rec)) return RETENTION_CLASS.PERMANENT;
  if (RETENTION_CLASSES.has(rec.retentionClass)) return rec.retentionClass;
  return deriveRetentionClass(rec);
}

export function isPermanentWorldRecord(rec) {
  return retentionClassOf(rec) === RETENTION_CLASS.PERMANENT;
}

/** Only unprotected, expired recent memory may be reclaimed by a generic retention pass. */
export function isReclaimableRecentWorldRecord(rec) {
  if (!rec || retentionClassOf(rec) !== RETENTION_CLASS.RECENT) return false;
  // A sector's standing cast (world ambient slots) is the sector's population, not memory of a
  // sighting: forgetting it made the whole crowd re-roll brand new 180 s after the player left.
  if (isAmbientSlotRecord(rec)) return false;
  if (isPermanentWorldRecord(rec)) return false;
  if (rec.outcome === 'defeated' || rec.outcome === 'destroyed' || rec.alive === false) return false;
  return true;
}

/**
 * A world ambient-cast row: one standing member of a sector's population. It carries its slot
 * (home pose, archetype, squad) under extra.ambientSlot. Alive, it comes back at home on every
 * return; dead, its vacancy lives on world.ambientCast until a replacement arrives through a door.
 */
export function isAmbientSlotRecord(rec) {
  return !!(rec && rec.extra && rec.extra.ambientSlot && typeof rec.extra.ambientSlot === 'object');
}

export function gcExpiredRecentMemory(bag, simTime, windowS = RECENT_MEMORY_WINDOW_S) {
  if (!bag || !bag.byId) return 0;
  const now = Number.isFinite(simTime) ? simTime : 0;
  const window = Number.isFinite(windowS) && windowS > 0 ? windowS : RECENT_MEMORY_WINDOW_S;
  let dropped = 0;
  for (const id of Object.keys(bag.byId)) {
    const rec = bag.byId[id];
    if (!isReclaimableRecentWorldRecord(rec)) continue;
    const observed = Number.isFinite(rec.lastObservedT) ? rec.lastObservedT : rec.lastExactT;
    if (!Number.isFinite(observed)) continue;
    if (now - observed < window) continue;
    delete bag.byId[id];
    dropped++;
  }
  return dropped;
}

/** Empty durable bag (disk + runtime). */
export function createEmptyRecordsBag() {
  return {
    schemaId: WORLD_RECORDS_SCHEMA_ID,
    schemaVersion: WORLD_RECORDS_SCHEMA_VERSION,
    byId: {},
    hullLosses: [],
  };
}

/** Player hulls outlive the ambient-record caps, but not forever: the newest MAX_HULL_LOSSES stay. */
function normalizeHullLosses(input) {
  if (!Array.isArray(input)) return [];
  const seen = new Set();
  const rows = [];
  for (const row of input) {
    if (!row || typeof row.lossId !== 'string' || typeof row.name !== 'string'
        || typeof row.shipDefId !== 'string' || typeof row.shipClass !== 'string'
        || typeof row.sectorId !== 'string' || !Number.isFinite(row.lostAt)
        || seen.has(row.lossId)) continue;
    seen.add(row.lossId);
    rows.push(clonePlain(row));
  }
  return rows.length > MAX_HULL_LOSSES ? rows.slice(-MAX_HULL_LOSSES) : rows;
}

/** Called only by world's player:death listener, while the defeated hull still exists. */
export function recordPlayerHullLoss(state) {
  const entity = state.entities?.get(state.playerId);
  const data = entity?.data || {};
  const owned = state.player?.ownedShips?.[state.player.activeShipIndex || 0];
  const shipDefId = data.defId || owned?.defId;
  const def = SHIP_BY_ID.get(shipDefId);
  const sectorId = state.world?.currentSectorId;
  if (!entity || !def || !sectorId) return null;
  const bag = ensureWorldRecords(state.world);
  const lostAt = state.simTime || 0;
  const lossId = stableRecordId(state.meta?.seed, sectorId, 'hull_loss',
    `${state.playerId}:${shipDefId}:${lostAt}`);
  const existing = bag.hullLosses.find(row => row.lossId === lossId);
  if (existing) return existing;
  const name = [data.shipName, owned?.name, data.name, data.callsign, def.name]
    .find(value => typeof value === 'string' && value.trim());
  const row = {
    lossId, name: name.trim(), shipDefId, shipClass: def.name,
    sectorId, sectorName: state.world.sectors?.[sectorId]?.name
      || SECTORS.find(sector => sector.id === sectorId)?.name || sectorId,
    lostAt, rot: Number.isFinite(entity.rot) ? entity.rot : 0,
    radius: def.collisionRadius,
  };
  bag.hullLosses.push(row);
  if (bag.hullLosses.length > MAX_HULL_LOSSES) {
    bag.hullLosses.splice(0, bag.hullLosses.length - MAX_HULL_LOSSES);
  }
  return row;
}

function finiteXZ(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && Number.isFinite(value.x) && Number.isFinite(value.z);
}

function cloneXZ(value) {
  if (!finiteXZ(value)) return { x: 0, z: 0 };
  return { x: value.x, z: value.z };
}

/**
 * Normalize a disk/runtime bag. Absent / corrupt → empty. Idempotent.
 * Strips runtime-only liveEntityId from records.
 */
export function normalizeRecordsBag(input) {
  const it = normalizeRecordsBagChunked(input);
  let step = it.next();
  while (!step.done) step = it.next();
  return step.value;
}

/** Generator twin of the durable-records normalize: the async restore lane paints between
 * batches while the sorted iteration, sector-bound order, and output stay identical. */
export function* normalizeRecordsBagChunked(input) {
  const bag = createEmptyRecordsBag();
  if (!input || typeof input !== 'object' || Array.isArray(input)) return bag;
  bag.hullLosses = normalizeHullLosses(input.hullLosses);
  // Retention overflow is runtime telemetry, not save authority. Preserve it across the
  // normalize calls used by world.ensureWorldRecords so an operator can see protected pressure,
  // while serializeRecordsBag deliberately omits it.
  if (input.retentionReport && typeof input.retentionReport === 'object'
    && !Array.isArray(input.retentionReport)) {
    bag.retentionReport = clonePlain(input.retentionReport) || {};
  }
  if (Array.isArray(input.retentionReceipts)) {
    bag.retentionReceipts = input.retentionReceipts
      .map((entry) => clonePlain(entry))
      .filter((entry) => entry && typeof entry === 'object')
      .slice(-MAX_RETENTION_RECEIPTS);
  }
  const src = input.byId && typeof input.byId === 'object' && !Array.isArray(input.byId)
    ? input.byId
    : (typeof input === 'object' && !Array.isArray(input) && !input.schemaId ? input : null);
  if (!src) return bag;
  const ids = Object.keys(src).sort();
  let normalized = 0;
  for (const id of ids) {
    const raw = src[id];
    const rec = raw && raw[RECORD_NORMALIZED] === true && raw.recordId === id
      ? raw
      : normalizeRecord(raw, id);
    if (rec) bag.byId[rec.recordId] = rec;
    if (++normalized % 32 === 0) yield 'world-record';
  }
  const loads = sectorLoads(bag);
  for (const sectorId of [...loads.keys()].sort()) {
    enforceSectorBound(bag, sectorId, 'normalize', loads);
    yield 'world-records-bound';
  }
  return bag;
}

/**
 * @param {object} raw
 * @param {string} [fallbackId]
 * @returns {object|null}
 */
export function normalizeRecord(raw, fallbackId) {
  const fallbackIdentity = typeof fallbackId === 'string' && fallbackId.startsWith('lantern-ward:')
    ? { recordId: fallbackId } : null;
  const wardSlot = fallbackIdentity && (isLanternWardRecordIdentity(fallbackIdentity) || isLanternWardActorRecord(fallbackIdentity));
  const ninthSlot = typeof fallbackId === 'string' && isNinthMouthRecordIdentity({ recordId: fallbackId });
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    if (!wardSlot && !ninthSlot) return null;
    // The bag key still proves that this finite original existed. Retain an
    // unavailable row instead of letting a corrupt/null value mint it anew.
    raw = { recordId: fallbackId, extra: ninthSlot ? { ninthMouthInvalid: true } : { lanternWardInvalid: true } };
  } else if (wardSlot && raw.recordId != null && raw.recordId !== fallbackId) {
    // A contradictory value cannot erase the occupied finite slot and thereby
    // authorize another original. The slot remains unavailable, not rekeyed.
    raw = { ...raw, recordId: fallbackId, extra: { ...raw.extra, lanternWardInvalid: true } };
  } else if (ninthSlot && raw.recordId != null && raw.recordId !== fallbackId) {
    raw = { ...raw, recordId: fallbackId, extra: { ...raw.extra, ninthMouthInvalid: true } };
  }
  const recordId = typeof raw.recordId === 'string' && raw.recordId
    ? raw.recordId
    : (typeof fallbackId === 'string' && fallbackId ? fallbackId : null);
  if (!recordId) return null;
  const wardIdentity = raw.recordId === recordId ? raw : { ...raw, recordId };
  const wardHardware = isLanternWardRecordIdentity(wardIdentity), wardActor = isLanternWardActorRecord(wardIdentity);
  const wardOriginal = wardHardware || wardActor;
  const ninthOriginal = ninthSlot || isNinthMouthRecordIdentity({ recordId });
  const rawKind = DURABLE_KINDS.has(raw.kind) ? raw.kind : null;
  const kind = rawKind || (wardOriginal || ninthOriginal ? RECORD_KIND.NPC : null);
  if (!kind) return null;
  const rawSector = raw.sectorId || raw.homeSectorId;
  const sectorId = typeof rawSector === 'string' && rawSector ? rawSector
    : wardOriginal ? LANTERN_WARD_SECTOR : ninthOriginal ? 'sector_ceres_belt' : null;
  if (!sectorId) return null;
  const validPosition = finiteXZ(raw.pos);
  if (!validPosition && !wardOriginal && !ninthOriginal) return null;
  // missionTag is the v1 live-entity spelling of the same durable contract identity. Canonicalize
  // both fields so old saves cannot rematerialize an unowned target or miss kill attribution.
  const missionId = raw.missionId || raw.missionTag || null;
  const extra = preserveUnknownFields(raw);
  // Preserve corruption as an unavailable finite identity. Generic pose defaults must
  // not turn a malformed workpiece into a freshly valid lamp on the next normalize pass.
  if (wardOriginal && (!rawKind || !validPosition || typeof rawSector !== 'string' || !rawSector || raw.enemyTypeId != null
      || (wardHardware && !lanternWardHardwareRoleForRecord(wardIdentity))
      || (wardActor && !lanternWardActorRoleForRecord(wardIdentity)))) extra.lanternWardInvalid = true;
  if (ninthOriginal && (!rawKind || !validPosition || typeof rawSector !== 'string' || !rawSector || raw.enemyTypeId != null
      || !ninthMouthRoleForRecord({ ...raw, recordId }))) extra.ninthMouthInvalid = true;

  const rec = {
    recordId,
    kind,
    sectorId: String(sectorId),
    homeSectorId: String(raw.homeSectorId || sectorId),
    // A placeholder exists only on a permanently unavailable Ward row. It is
    // never a spawn position and does not repair the invalid original.
    pos: validPosition ? cloneXZ(raw.pos) : { x: 0, z: 0 },
    vel: finiteXZ(raw.vel) ? cloneXZ(raw.vel) : { x: 0, z: 0 },
    rot: Number.isFinite(raw.rot) ? raw.rot : 0,
    angVel: Number.isFinite(raw.angVel) ? raw.angVel : 0,
    // identity / spawn
    type: (ninthOriginal && raw.type === 'payload') || isStarterBuoyRecord(raw) || (raw.type === 'payload' && wardHardware) ? 'payload'
      : raw.type === 'wreck' || raw.type === 'fx' || raw.type === 'ship' ? raw.type : 'ship',
    enemyTypeId: raw.enemyTypeId || null,
    shipDefId: raw.shipDefId || raw.defId || null,
    factionId: raw.factionId || null,
    team: Number.isFinite(raw.team) ? raw.team : (kind === RECORD_KIND.CONVOY ? 2 : 1),
    level: Number.isFinite(raw.level) ? raw.level : 1,
    // vitals (outcome-preserving)
    hull: Number.isFinite(raw.hull) ? raw.hull : null,
    hullMax: Number.isFinite(raw.hullMax) ? raw.hullMax : null,
    shield: Number.isFinite(raw.shield) ? raw.shield : null,
    shieldMax: Number.isFinite(raw.shieldMax) ? raw.shieldMax : null,
    armorHp: Number.isFinite(raw.armorHp) ? raw.armorHp : null,
    armorMax: Number.isFinite(raw.armorMax) ? raw.armorMax : null,
    // outcome
    alive: raw.alive !== false,
    outcome: raw.outcome === 'defeated' || raw.outcome === 'destroyed' ? raw.outcome : 'active',
    // mission / convoy / wreck extras
    missionId,
    missionTag: missionId,
    jobId: raw.jobId || null,
    playerOwned: raw.playerOwned === true,
    playerCreated: raw.playerCreated === true,
    named: raw.named === true || (typeof raw.name === 'string' && raw.name.trim().length > 0),
    name: typeof raw.name === 'string' && raw.name ? raw.name : null,
    retentionClass: wardOriginal || ninthOriginal ? RETENTION_CLASS.PERMANENT : deriveRetentionClass(raw),
    trafficRole: raw.trafficRole || null,
    trafficLabel: raw.trafficLabel || null,
    itinerary: raw.itinerary && typeof raw.itinerary === 'object' ? clonePlain(raw.itinerary) : null,
    // A convoy's cargo is part of its durable identity: sector residency may replace the live
    // entity id, but it must never reroll what the player already scanned or reuse a delivered leg.
    cargoManifest: raw.cargoManifest && typeof raw.cargoManifest === 'object'
      && !Array.isArray(raw.cargoManifest)
      ? clonePlain(raw.cargoManifest)
      : null,
    freightDockSeq: Number.isFinite(raw.freightDockSeq)
      ? Math.max(0, Math.floor(raw.freightDockSeq))
      : null,
    wreckClass: raw.wreckClass || null,
    markerId: raw.markerId || null,
    victimClass: raw.victimClass || null,
    // ai / combat context (shallow)
    ai: raw.ai && typeof raw.ai === 'object' ? clonePlain(raw.ai) : null,
    isBoss: !!raw.isBoss,
    bossPoiId: raw.bossPoiId || null,
    bossSectorId: raw.bossSectorId || null,
    // bookkeeping
    epoch: Number.isFinite(raw.epoch) ? raw.epoch : 0,
    createdTick: Number.isFinite(raw.createdTick) ? raw.createdTick : 0,
    lastSeenTick: Number.isFinite(raw.lastSeenTick) ? raw.lastSeenTick : 0,
    durableReason: raw.durableReason || kind,
    // identity key used for re-derive (not live entity id)
    identityKey: raw.identityKey != null ? String(raw.identityKey) : null,
    // Optional provenance for bounded sectorSim recipe reconciliation.
    recordSource: raw.recordSource === 'sector_embodiment' ? 'sector_embodiment' : null,
    recipeKey: raw.recipeKey != null ? String(raw.recipeKey) : null,
    lastExactT: Number.isFinite(raw.lastExactT) ? raw.lastExactT : 0,
    lastObservedT: Number.isFinite(raw.lastObservedT) ? raw.lastObservedT : 0,
    abstractTier: Object.values(SIM_TIER).includes(raw.abstractTier) ? raw.abstractTier : SIM_TIER.S0_EXACT,
    intent: normalizeIntent(raw.intent),
    // -1 is the live activity sentinel for "no scheduled wake"; durable records use null.
    nextEventAtT: Number.isFinite(raw.nextEventAtT) && raw.nextEventAtT >= 0 ? raw.nextEventAtT : null,
    scheduledEventIds: Array.isArray(raw.scheduledEventIds)
      ? raw.scheduledEventIds.map((id) => String(id)).filter(Boolean)
      : [],
    regeneration: {
      hullRate: Number.isFinite(raw.regeneration && raw.regeneration.hullRate) ? raw.regeneration.hullRate : 0,
      shieldRate: Number.isFinite(raw.regeneration && raw.regeneration.shieldRate) ? raw.regeneration.shieldRate : 0,
      repairAtT: Number.isFinite(raw.regeneration && raw.regeneration.repairAtT) ? raw.regeneration.repairAtT : null,
    },
    deactivation: {
      reason: raw.deactivation && raw.deactivation.reason != null ? String(raw.deactivation.reason) : null,
      exactSnapshotHash: raw.deactivation && raw.deactivation.exactSnapshotHash != null
        ? String(raw.deactivation.exactSnapshotHash)
        : null,
      generation: Number.isFinite(raw.deactivation && raw.deactivation.generation)
        ? Math.max(0, Math.floor(raw.deactivation.generation))
        : 0,
    },
    extra,
  };
  rec[RECORD_NORMALIZED] = true;
  return rec;
}

const KNOWN_RECORD_FIELDS = new Set([
  'recordId', 'kind', 'sectorId', 'homeSectorId', 'pos', 'vel', 'rot', 'angVel',
  'type', 'enemyTypeId', 'shipDefId', 'defId', 'factionId', 'team', 'level',
  'hull', 'hullMax', 'shield', 'shieldMax', 'armorHp', 'armorMax', 'alive', 'outcome',
  'missionId', 'missionTag', 'jobId', 'playerOwned', 'playerCreated', 'named', 'name', 'retentionClass',
  'trafficRole', 'trafficLabel', 'itinerary', 'cargoManifest', 'freightDockSeq',
  'wreckClass', 'markerId', 'victimClass', 'ai', 'isBoss', 'bossPoiId', 'bossSectorId',
  'epoch', 'createdTick', 'lastSeenTick', 'durableReason', 'identityKey', 'recordSource',
  'recipeKey', 'liveEntityId', 'rematerializedTick', 'lastExactT', 'lastObservedT',
  'abstractTier', 'intent', 'nextEventAtT', 'scheduledEventIds', 'regeneration',
  'deactivation', 'extra',
]);

function preserveUnknownFields(raw) {
  const extra = {};
  if (raw.extra && typeof raw.extra === 'object' && !Array.isArray(raw.extra)) {
    const nested = clonePlain(raw.extra) || {};
    for (const key of Object.keys(nested)) extra[key] = nested[key];
  }
  for (const key of Object.keys(raw)) {
    if (KNOWN_RECORD_FIELDS.has(key)) continue;
    extra[key] = clonePlain(raw[key]);
  }
  return extra;
}

function positionFromItinerary(value) {
  if (!value || typeof value !== 'object') return null;
  const pos = value.pos || value.position || value.location || value.point || value;
  return finiteXZ(pos) ? cloneXZ(pos) : null;
}

function stationIdFromValue(value) {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (!value || typeof value !== 'object') return null;
  const id = value.stationId || value.id;
  return id == null || id === '' ? null : String(id);
}

function stationIdentity(station) {
  if (!station || typeof station !== 'object') return null;
  const data = station.data || {};
  const id = data.stationId || data.id || station.stationId || station.id;
  return id == null || id === '' ? null : String(id);
}

function stationPositionValue(value) {
  if (!value || typeof value !== 'object') return null;
  return positionFromItinerary(value.pos || value.position || value);
}

function stationPositionForId(stationId, opts = {}, entity = null) {
  const id = stationId == null || stationId === '' ? null : String(stationId);
  if (!id) return null;
  const supplied = opts.stationPositions;
  if (supplied instanceof Map) {
    const point = stationPositionValue(supplied.get(id));
    if (point) return point;
  } else if (supplied && typeof supplied === 'object') {
    const point = stationPositionValue(supplied[id]);
    if (point) return point;
  }

  const source = opts.stationSource || opts.state || null;
  const candidates = opts.stations
    || source && source.entityIndex && entityIndexMarked(source.entityIndex)
      && source.entityIndex.dockStations
    || source && source.entityList
    || null;
  if (candidates && typeof candidates[Symbol.iterator] === 'function') {
    for (const station of candidates) {
      if (stationIdentity(station) !== id) continue;
      const point = stationPositionValue(station);
      if (point) return point;
    }
  }

  const sectorHint = opts.sectorId
    || entity && (entity.homeSectorId || entity.data && (entity.data.homeSectorId || entity.data.sectorId));
  const sectors = source && source.world && source.world.sectors;
  if (sectors && typeof sectors === 'object') {
    const values = Array.isArray(sectors) ? sectors : Object.values(sectors);
    for (const sector of values) {
      if (!sector || sectorHint && sector.id !== sectorHint || !Array.isArray(sector.stations)) continue;
      const station = sector.stations.find((entry) => stationIdentity(entry) === id);
      if (station && finiteXZ(station.pos)) return sectorLocalToGlobalForSector(station.pos, sector.id);
    }
  }

  // The authored catalog is the deterministic fallback for a demote/capture that occurs after
  // the station owner has left the live entity index. Station coordinates are sector-local in the
  // catalog and must be composed into the same global XZ used by durable records.
  for (const sector of SECTORS) {
    if (!sector || sectorHint && sector.id !== sectorHint || !Array.isArray(sector.stations)) continue;
    const station = sector.stations.find((entry) => stationIdentity(entry) === id);
    if (station && finiteXZ(station.pos)) return sectorLocalToGlobalForSector(station.pos, sector.id);
  }
  if (sectorHint) {
    for (const sector of SECTORS) {
      if (!sector || !Array.isArray(sector.stations)) continue;
      const station = sector.stations.find((entry) => stationIdentity(entry) === id);
      if (station && finiteXZ(station.pos)) return sectorLocalToGlobalForSector(station.pos, sector.id);
    }
  }
  return null;
}

function itineraryStationId(itinerary, keys) {
  for (const key of keys) {
    const id = stationIdFromValue(itinerary && itinerary[key]);
    if (id) return id;
  }
  return null;
}

/** Convert supported traffic endpoint itineraries into the deterministic catch-up language. */
export function canonicalTrafficIntent(entity, opts = {}, previous = null) {
  const d = entity && entity.data || {};
  // The pocket's own custody itinerary is not traffic: never let the generic
  // endpoint parser abstract a finite original into a convoy intent.
  if (isNinthMouthBody(entity)) return null;
  const explicit = opts.intent !== undefined
    ? opts.intent
    : (d.abstractIntent || d.activityIntent || null);
  const normalized = normalizeIntent(explicit);
  if (normalized) return normalized;
  const prior = normalizeIntent(previous && previous.intent);
  if (!d.trafficRole && !d.itinerary && !opts.itinerary) return prior;
  const itinerary = d.itinerary || opts.itinerary || null;
  if (!itinerary || typeof itinerary !== 'object') return prior;
  const fromStationId = itineraryStationId(itinerary, [
    'fromStationId', 'originStationId', 'departureStationId', 'sourceStationId',
    'stationFromId', 'fromStation', 'originStation', 'from', 'origin',
  ]);
  const toStationId = itineraryStationId(itinerary, [
    'toStationId', 'destinationStationId', 'arrivalStationId', 'targetStationId',
    'stationToId', 'toStation', 'destinationStation', 'to', 'destination',
  ]);
  let from = positionFromItinerary(itinerary.from || itinerary.origin || itinerary.originPos)
    || stationPositionForId(fromStationId, opts, entity);
  let to = positionFromItinerary(itinerary.to || itinerary.destination || itinerary.destinationPos)
    || stationPositionForId(toStationId, opts, entity);
  const waypoints = Array.isArray(itinerary.waypoints)
    ? itinerary.waypoints
    : (Array.isArray(itinerary.route) ? itinerary.route : null);
  if ((!from || !to) && waypoints && waypoints.length >= 2) {
    from = from || positionFromItinerary(waypoints[0])
      || stationPositionForId(stationIdFromValue(waypoints[0]), opts, entity);
    to = to || positionFromItinerary(waypoints[1])
      || stationPositionForId(stationIdFromValue(waypoints[1]), opts, entity);
  }
  if (!from || !to) return prior;
  const authoredStart = Number.isFinite(itinerary.startT)
    ? itinerary.startT
    : (Number.isFinite(itinerary.departureAt) ? itinerary.departureAt : NaN);
  let startT = Number.isFinite(authoredStart) ? authoredStart : (opts.simTime || 0);
  const duration = Number.isFinite(itinerary.durationS) ? Math.max(0, itinerary.durationS) : 0;
  let endT = Number.isFinite(itinerary.endT)
    ? itinerary.endT
    : (Number.isFinite(itinerary.arrivalAt)
      ? itinerary.arrivalAt
      : (Number.isFinite(itinerary.dueAt) ? itinerary.dueAt : startT + duration));
  if (!(endT > startT)) {
    // No authored window (express_hitch_route carries none): derive the span from the route
    // length and the body's own cruise speed. When the capture happens mid-route and the
    // itinerary authored no departure time, anchor the window at the entity's progress —
    // u(now) then lands on its real leg position instead of rewinding to `from`. Bodies
    // too slow to fly the route keep the degenerate shape; callers guard endT<=startT
    // into ballistic drift.
    const velX = entity && entity.vel && Number.isFinite(entity.vel.x) ? entity.vel.x : 0;
    const velZ = entity && entity.vel && Number.isFinite(entity.vel.z) ? entity.vel.z : 0;
    const cruise = Math.hypot(velX, velZ);
    const total = Math.hypot(to.x - from.x, to.z - from.z);
    if (cruise > 0.5 && total > 0) {
      if (!Number.isFinite(authoredStart)) {
        const ex = entity && entity.pos && Number.isFinite(entity.pos.x) ? entity.pos.x : from.x;
        const ez = entity && entity.pos && Number.isFinite(entity.pos.z) ? entity.pos.z : from.z;
        const elapsed = Math.hypot(ex - from.x, ez - from.z) / cruise;
        startT = (opts.simTime || 0) - elapsed;
      }
      endT = startT + total / cruise;
    }
  }
  const kind = itinerary.intentKind === 'patrol' || itinerary.kind === 'patrol'
    ? 'patrol'
    : (itinerary.intentKind === 'escort' ? 'escort' : 'travel');
  const routeId = itinerary.routeId != null
    ? String(itinerary.routeId)
    : (itinerary.serviceId != null
      ? String(itinerary.serviceId)
      : `traffic:${String(d.trafficRole || 'route')}:${String(fromStationId || 'origin')}>${String(toStationId || 'destination')}`);
  const seed = opts.seed != null ? opts.seed : 1;
  const resultSeed = hash32(seed >>> 0 || 1, 'traffic-intent', routeId, d.worldRecordId || entity && entity.id || 'actor');
  return normalizeIntent({
    kind,
    routeId,
    segmentIndex: Number.isFinite(itinerary.segmentIndex) ? itinerary.segmentIndex : 0,
    startT,
    endT,
    parameters: { from, to },
    resultSeed,
  });
}

/**
 * Observe residents in membership order, then actor-lane order within each sector.
 * Upserts replace rows and may prune keys, so only the mutable containers need
 * forking. Bindings describe what to do with carriers, never change them here.
 */
export function projectSectorRecords(state, sectorIds, reason) {
  const source = state.world.records;
  const records = { ...source, byId: { ...source?.byId } };
  if (source?.retentionReceipts) records.retentionReceipts = source.retentionReceipts.slice();
  if (source?.retentionReport) {
    records.retentionReport = { ...source.retentionReport, sectors: { ...source.retentionReport.sectors } };
  }
  const bindings = [];
  const residents = new Map();
  for (const id of sectorIds) residents.set(id, []);
  const collect = entity => {
    const data = entity.data;
    // The entrance parcel and its escorts belong exclusively to their rumor.
    if (data?.tethysEntranceRunId === TETHYS_BLACK_MARKET_RUN.runId) return;
    const home = entity.homeSectorId || data?.homeSectorId;
    const sector = data?.sectorId;
    if (!residents.has(home) && !residents.has(sector)) return;
    if (!entityIsDurableCandidate(entity, state.playerId)) return;
    residents.get(home)?.push(entity);
    if (sector !== home) residents.get(sector)?.push(entity);
  };
  forEachLivingWorldActor(state, collect);
  // Only finite work payloads pass entityHasDurableMarkers. They are outside
  // the actor lanes and follow them in the original capture order.
  for (const entity of indexedTypeScan(state, 'payloads')) {
    if (entity?.type === 'payload') collect(entity);
  }

  const loads = sectorLoads(records);
  const tick = state.tick | 0;
  const seed = state.meta?.seed || 1;
  const simTime = Number.isFinite(state.simTime) ? state.simTime : tick;
  for (const [sectorId, entities] of residents) {
    const epoch = state.world.residentSectors?.[sectorId]?.epoch;
    let aliveConvoys;
    for (const entity of entities) {
      const data = entity.data;
      const record = captureEntityRecord(entity, {
        sectorId, seed, tick, simTime, epoch: Number.isFinite(epoch) ? epoch : 0,
        createdTick: data?.recordCreatedTick || tick, durableReason: reason,
        recordsBag: records, stationSource: state,
      });
      if (!record) continue;
      const { recordId } = record;
      // Refreshing an existing convoy never consumes another slot. Count the
      // ledger only on the first new convoy, including earlier projected rows.
      if (record.kind === RECORD_KIND.CONVOY && !records.byId[recordId]) {
        aliveConvoys ??= recordsForSector(records, sectorId).filter(row =>
          row.kind === RECORD_KIND.CONVOY && row.alive !== false
          && row.outcome !== 'destroyed' && row.outcome !== 'defeated').length;
        if (aliveConvoys >= MAX_ALIVE_CONVOY_RECORDS_PER_SECTOR) {
          bindings.push({ entity, recordId, refused: true });
          continue;
        }
        aliveConvoys++;
      }
      // A standing cast member returns to its berth, at rest.
      const slot = data?.ambientSlot;
      if (slot?.home) {
        record.extra = { ...record.extra, ambientSlot: clonePlain(slot) };
        record.pos = { x: slot.home.x, z: slot.home.z };
        record.vel = { x: 0, z: 0 };
        record.angVel = 0;
      }
      const stored = upsertRecord(records, record, loads);
      bindings.push({ entity, recordId, refused: !stored });
    }
  }
  return { records, bindings };
}

/** Disk serialization: durable only; sorted keys; no liveEntityId / frame / residency. */
export function serializeRecordsBag(bag) {
  const normalized = normalizeRecordsBag(bag);
  const byId = {};
  for (const id of Object.keys(normalized.byId).sort()) {
    const rec = normalized.byId[id];
    // Normalized rows can alias the live bag. Copy once, then remove the
    // two optional live bindings without first spreading every durable field.
    const durable = copyJsonTree(rec);
    delete durable.liveEntityId;
    delete durable.rematerializedTick;
    byId[id] = durable;
  }
  const serialized = {
    schemaId: WORLD_RECORDS_SCHEMA_ID,
    schemaVersion: WORLD_RECORDS_SCHEMA_VERSION,
    byId,
    hullLosses: normalized.hullLosses,
  };
  if (normalized.retentionReceipts && normalized.retentionReceipts.length > 0) {
    serialized.retentionReceipts = normalized.retentionReceipts.slice(-MAX_RETENTION_RECEIPTS);
  }
  return serialized;
}

/** Deserialize disk overlay → runtime bag. */
export function deserializeRecordsBag(data) {
  return normalizeRecordsBag(data);
}

/** List records for a sector, deterministic order by recordId. */
export function recordsForSector(bag, sectorId) {
  const byId = bag && bag.byId ? bag.byId : {};
  // Filter before sorting: the old order sorted the whole bag's keys — sorting only the
  // sector's subset is key-for-key identical (byId keys are recordIds) but scales with
  // the sector (~48 cap) instead of total save records.
  const ids = [];
  for (const id of Object.keys(byId)) {
    const rec = byId[id];
    if (!rec) continue;
    if (rec.sectorId === sectorId || rec.homeSectorId === sectorId) ids.push(id);
  }
  ids.sort();
  const out = new Array(ids.length);
  for (let i = 0; i < ids.length; i++) out[i] = byId[ids[i]];
  return out;
}

/** Whether a record should produce a live entity at FULL rematerialize. */
export function recordShouldRematerialize(rec, tier) {
  if (!rec || rec.alive === false) return false;
  if (rec.outcome === 'defeated' || rec.outcome === 'destroyed') return false;
  // Refuse malformed finite plate recipes before world's enemy-spawn shortcut.
  if (isCapitalPlateRecord(rec) && !capitalPlateSpecFromRecord(rec)) return false;
  if (isNinthMouthRecordIdentity(rec) && !ninthMouthRoleForRecord(rec)) return false;
  // These finite originals have exact native recipes. Refuse before world's
  // enemyTypeId shortcut can replace a corrupted civic body with an enemy ship.
  if (isLanternWardRecordIdentity(rec)
      && (rec.enemyTypeId != null || !lanternWardHardwareRoleForRecord(rec))) return false;
  if (isLanternWardActorRecord(rec)
      && (rec.enemyTypeId != null || !lanternWardActorRoleForRecord(rec))) return false;
  // REDUCED: only mission targets + wreck markers (structural anchors come from authored data).
  if (tier === 'REDUCED') {
    return rec.kind === RECORD_KIND.MISSION_TARGET
      || rec.kind === RECORD_KIND.WRECK
      || rec.kind === RECORD_KIND.AFTERMATH;
  }
  // FULL: all active durable kinds.
  return true;
}

/**
 * Mission identity on an entity: missions spawn with data.missionTag; rematerialize
 * also stamps data.missionId / missionPinned. Treat either as the same contract id.
 */
export function missionIdentityOf(entityOrData) {
  if (!entityOrData) return null;
  const d = entityOrData.data != null ? entityOrData.data : entityOrData;
  if (!d || typeof d !== 'object') return null;
  const id = d.missionId || d.missionTag;
  return id != null && id !== '' ? String(id) : null;
}

/**
 * True if entity data/flags mark durable ownership (ignores alive — used on kill path).
 */
export function entityHasDurableMarkers(entity, playerId) {
  if (!entity) return false;
  if (entity.isPlayer || entity.id === playerId) return false;
  const explicitOwner = entity.data && entity.data.persistenceOwner;
  if (explicitOwner != null && explicitOwner !== 'worldRecords') return false;
  if (entity.type === 'station' && entity.data && entity.data.isGate) return false;
  if (entity.type === 'station' && entity.data && entity.data.stationId) return false;
  if (isNinthMouthBody(entity)) return true;
  if (entity.type === 'asteroid') return false;
  if (entity.type === 'payload') {
    if (isLanternWardHardwareEntity(entity)
        && (entity.homeSectorId || entity.data.homeSectorId) === 'sector_helios_prime') return true;
    const missionId = missionIdentityOf(entity);
    return !!starterBuoyRecordMarker(entity) && !!missionId
      && entity.data.identityKey === `mission:${missionId}:0`
      && (entity.homeSectorId || entity.data.homeSectorId) === 'sector_helios_prime';
  }
  if (entity.type === 'projectile' || entity.type === 'pickup') return false;
  // Cosmetic dressing re-rolls with FULL extras.
  if (entity.type === 'fx' && entity.data && entity.data.worldDressing && !entity.data.poi) return false;

  const d = entity.data || {};
  const flags = entity.flags || {};
  if (flags.missionPinned || d.missionPinned || d.missionId || d.missionTag) return true;
  if (d.trafficRole || d.convoyId || d.itinerary) return true;
  if (entity.type === 'wreck' || d.wreckClass || d.markerId) return true;
  if (d.boss?.kind === 'sector' || d.worldRecordId) return true;
  // Ambient / zone combatants stamped with homeSectorId.
  if (entity.type === 'ship' && (entity.homeSectorId || d.homeSectorId)) return true;
  if (flags.durable || d.durable) return true;
  return false;
}

/**
 * Decide if a live entity is durable for world.records capture.
 * Structural stations/gates/asteroids re-derive from authored data — not recorded here.
 */
export function entityIsDurableCandidate(entity, playerId) {
  if (!entity || !entity.alive) return false;
  return entityHasDurableMarkers(entity, playerId);
}

/**
 * Classify durable kind for a live entity.
 */
export function classifyEntityKind(entity) {
  const d = entity && entity.data || {};
  // The pocket's bodies pin mission-adjacent flags for protection, not mission
  // ownership. Keep them finite NPC originals before the generic classifiers.
  if (isNinthMouthBody(entity)) return RECORD_KIND.NPC;
  if (entity.type === 'payload' && isLanternWardHardwareEntity(entity)) return RECORD_KIND.NPC;
  if (entity.type === 'wreck' || d.wreckClass || d.markerId) {
    return d.markerId ? RECORD_KIND.AFTERMATH : RECORD_KIND.WRECK;
  }
  if (
    d.missionPinned
    || d.missionId
    || d.missionTag
    || (entity.flags && entity.flags.missionPinned)
  ) {
    return RECORD_KIND.MISSION_TARGET;
  }
  if (d.trafficRole || d.convoyId || d.itinerary) return RECORD_KIND.CONVOY;
  return RECORD_KIND.NPC;
}

// A commissioned ordinary workpiece is finite cargo still attached to its original body.
// Keep only that source's identity, remaining pool and body recipe in the existing record;
// generic wrecks continue using their original compact representation.
const SALVOR_SOURCE_DATA_KEYS = [
  'salvagePool', 'salvageTimeLeft', 'parentType', 'parentDefId', 'defId', 'wreckClass',
  'salvorTargetKey', 'salvorClaimedBy', 'salvorNoticeAt',
];
const SALVOR_SOURCE_BODY_KEYS = ['radius', 'mass', 'collides', 'collisionProxy', 'physicsBody'];
function validSalvorSource(source, recordId) {
  if (!source || source.version !== 1 || source.recordId !== recordId
    || !/^salvor:\d+:\d+:\d+$/.test(source.data?.salvorTargetKey || '')
    || typeof source.data?.salvorClaimedBy !== 'string' || !source.data.salvorClaimedBy
    || !Number.isFinite(source.body?.radius) || source.body.radius <= 0
    || !Number.isFinite(source.body?.mass) || source.body.mass <= 0) return false;
  const pool = source.data.salvagePool;
  return !!pool && typeof pool === 'object' && !Array.isArray(pool)
    && Object.entries(pool).every(([id, qty]) => /^cmdty_[a-z0-9_]+$/.test(id)
      && Number.isSafeInteger(qty) && qty >= 0);
}
function captureSalvorSource(entity, recordId) {
  if (entity.type !== 'wreck' || entity.data?.persistenceOwner
    || entity.data?.markerId || entity.data?.missionId || entity.data?.missionTag) return null;
  const source = { version: 1, recordId, body: {}, data: {} };
  for (const key of SALVOR_SOURCE_BODY_KEYS) if (entity[key] !== undefined) source.body[key] = clonePlain(entity[key]);
  for (const key of SALVOR_SOURCE_DATA_KEYS) if (entity.data?.[key] !== undefined) source.data[key] = clonePlain(entity.data[key]);
  return validSalvorSource(source, recordId) ? source : null;
}

/**
 * Build a durable record snapshot from a live entity.
 * Preserves existing data.worldRecordId when present (identity stability).
 */
export function captureEntityRecord(entity, opts = {}) {
  if (!entity) return null;
  // Swarm salvage belongs to the run/arena, never to a campaign sector record.
  if (isDetachedCapitalPlate(entity) && entity.data.capitalPlate.mode === 'swarm') return null;
  if (entity.data && entity.data.persistenceOwner != null
    && entity.data.persistenceOwner !== 'worldRecords') return null;
  const sectorId = opts.sectorId
    || entity.homeSectorId
    || (entity.data && (entity.data.homeSectorId || entity.data.sectorId))
    || null;
  if (!sectorId) return null;
  const kind = opts.kind || classifyEntityKind(entity);
  // Marker-bound wrecks are persisted by state.aftermathWrecks — capture only produced a degraded
  // twin shell beside the marker's own rematerialized body (D89). The marker is the record.
  if (kind === RECORD_KIND.AFTERMATH) return null;
  const seed = opts.seed != null ? opts.seed : 1;
  const d = entity.data || {};
  const starterBuoy = kind === RECORD_KIND.MISSION_TARGET && sectorId === 'sector_helios_prime' ? starterBuoyRecordMarker(entity) : null;
  const lanternHardware = captureLanternWardHardware(entity);
  const ninthBody = captureNinthMouthBody(entity);
  const existingId = d.worldRecordId || opts.recordId || null;
  const previous = opts.previousRecord
    || opts.existingRecord
    || (opts.recordsBag && opts.recordsBag.byId && existingId ? opts.recordsBag.byId[existingId] : null)
    || null;
  const missionId = missionIdentityOf(d) || (previous && previous.missionId) || null;
  const missionTag = d.missionTag || (previous && previous.missionTag) || missionId || null;
  // Ceres' existing activity jobId is a same-life runtime lease; durable custody lives in its validated itinerary.
  const transientCeresJob=ceresWorkfleetRoleForEntity(entity)&&(!d.jobId||d.jobId==='job:ceres:second_measure:long_plate');
  const jobId = transientCeresJob ? null : d.jobId || (previous && previous.jobId) || null;
  const playerOwned = d.playerOwned === true || entity.playerOwned === true
    || previous && previous.playerOwned === true;
  const playerCreated = d.playerCreated === true || entity.playerCreated === true
    || previous && previous.playerCreated === true;
  const named = d.named === true || entity.named === true
    || typeof d.name === 'string' && d.name.trim().length > 0
    || typeof entity.name === 'string' && entity.name.trim().length > 0
    || previous && previous.named === true;
  // identityKey records the semantic spawn identity, not the stable recordId: an ambient mint
  // (`kill:*:<qx>:<qz>`) or an authored slot key must land here even when `d.worldRecordId` is
  // already stamped — the wr_* id stays the join key (recordId below), never the classifier.
  const identityKey = opts.identityKey
    || d.identityKey
    || existingId
    || [
      kind,
      d.lootTableId || d.enemyTypeId || d.defId || entity.type || 'x',
      quantizeGlobal(entity.pos && entity.pos.x),
      quantizeGlobal(entity.pos && entity.pos.z),
      missionId || d.trafficRole || d.markerId || '',
    ].join(':');
  const recordId = existingId || stableRecordId(seed, sectorId, kind, identityKey);
  const aiRecord = d.ai && typeof d.ai === 'object'
    ? d.ai
    : (entity.ai && typeof entity.ai === 'object' ? entity.ai : null);
  const activity = entity.activity && typeof entity.activity === 'object' ? entity.activity : null;
  const aiActivity = aiRecord && aiRecord.activity && typeof aiRecord.activity === 'object'
    ? aiRecord.activity
    : null;
  // Movement intent is an ephemeral per-tick control object. Only carry the normalized abstract
  // itinerary intent, so a demoted actor resumes the same deterministic route rather than a stale
  // steering bit. Likewise, a scheduled wake is durable even when no live worker is involved.
  const intent = canonicalTrafficIntent(entity, {
    ...opts,
    stationSource: opts.stationSource || opts.state,
    intent: opts.intent !== undefined
      ? opts.intent
      : (d.abstractIntent || d.activityIntent || activity && activity.intent || undefined),
  }, previous);
  const clearNextEvent = opts.nextEventAtT === CLEAR_NEXT_EVENT_AT_T
    || opts.clearNextEventAtT === true;
  const nextEventAtT = clearNextEvent
    ? null
    : (Number.isFinite(opts.nextEventAtT) && opts.nextEventAtT >= 0
      ? opts.nextEventAtT
      : (Number.isFinite(activity && activity.nextEventAtT) && activity.nextEventAtT >= 0
        ? activity.nextEventAtT
        : (Number.isFinite(d.nextEventAtT) && d.nextEventAtT >= 0
          ? d.nextEventAtT
          : (Number.isFinite(aiRecord && aiRecord.nextEventAtT) && aiRecord.nextEventAtT >= 0
            ? aiRecord.nextEventAtT
            : (Number.isFinite(aiActivity && aiActivity.nextEventAtT) && aiActivity.nextEventAtT >= 0
              ? aiActivity.nextEventAtT
              : (Number.isFinite(previous && previous.nextEventAtT) && previous.nextEventAtT >= 0
                ? previous.nextEventAtT
                : null))))));
  const retentionClass = deriveRetentionClass({
    ...(previous || {}),
    ...d,
    kind,
    missionId,
    missionTag,
    jobId,
    playerOwned,
    playerCreated,
    named,
    retentionClass: opts.retentionClass !== undefined
      ? opts.retentionClass
      : (d.retentionClass !== undefined ? d.retentionClass : previous && previous.retentionClass),
    abstractTier: opts.abstractTier || d.abstractTier || previous && previous.abstractTier,
    outcome: entity.alive === false ? 'destroyed' : 'active',
  });
  const scheduledEventIds = clearNextEvent
    ? []
    : (opts.scheduledEventIds !== undefined
      ? opts.scheduledEventIds
      : (d.scheduledEventIds !== undefined
        ? d.scheduledEventIds
        : (previous && previous.scheduledEventIds || [])));
  const regeneration = opts.regeneration !== undefined
    ? opts.regeneration
    : (d.regeneration !== undefined ? d.regeneration : (previous && previous.regeneration));
  const deactivation = opts.deactivation !== undefined
    ? opts.deactivation
    : (d.deactivation !== undefined ? d.deactivation : (previous && previous.deactivation));
  const priorExtra = opts.extra !== undefined ? opts.extra : previous?.extra || null;
  const salvorSource = captureSalvorSource(entity, recordId);
  const capitalPlateSource = captureCapitalPlateSource(entity, recordId);
  // Preserve a damaged versioned recipe as unavailable, never a plausible generic wreck.
  let extra = capitalPlateSource ? { ...priorExtra, capitalPlateSource } : priorExtra;
  // A loose quarry load can be below solid decking. Old records without a
  // vertical sample retain the normal at-rest lane.
  if (d.towLift) {
    extra = { ...extra };
    if (entity.pos?.y || entity.vel?.y) extra.towAltitude = { y: entity.pos.y, vy: entity.vel.y };
    else delete extra.towAltitude;
  }
  if (salvorSource || priorExtra?.salvorSource) {
    extra = { ...extra };
    if (salvorSource) extra.salvorSource = salvorSource;
    else delete extra.salvorSource;
  }
  const rec = normalizeRecord({
    recordId,
    kind,
    sectorId,
    homeSectorId: entity.homeSectorId || d.homeSectorId || sectorId,
    pos: entity.pos,
    vel: entity.vel,
    rot: entity.rot,
    angVel: entity.angVel,
    type: starterBuoy || lanternHardware || (ninthBody && entity.type === 'payload') ? 'payload' : entity.type === 'wreck' || entity.type === 'fx' ? entity.type : 'ship',
    enemyTypeId: d.lootTableId || d.enemyTypeId || null,
    shipDefId: d.defId || null,
    factionId: entity.factionId || d.factionId || null,
    team: entity.team,
    level: d.level,
    hull: entity.hull,
    hullMax: entity.hullMax,
    shield: entity.shield,
    shieldMax: entity.shieldMax,
    armorHp: entity.armorHp,
    armorMax: entity.armorMax,
    alive: entity.alive !== false,
    outcome: entity.alive === false ? 'destroyed' : 'active',
    missionId: missionId || null,
    missionTag,
    jobId,
    playerOwned,
    playerCreated,
    named,
    name: typeof d.name === 'string' ? d.name : (typeof entity.name === 'string' ? entity.name : null),
    retentionClass,
    trafficRole: d.trafficRole || null,
    trafficLabel: d.trafficLabel || null,
    itinerary: ninthBody || lanternHardware || d.itinerary || (opts.itinerary || null),
    cargoManifest: d.cargoManifest || null,
    freightDockSeq: Number.isFinite(d.freightDockSeq) ? d.freightDockSeq : null,
    wreckClass: d.wreckClass || null,
    markerId: d.markerId || null,
    victimClass: d.victimClass || null,
    ai: aiRecord,
    isBoss: d.boss?.kind === 'sector',
    bossPoiId: d.bossPoiId || null,
    bossSectorId: d.bossSectorId || null,
    epoch: opts.epoch || 0,
    createdTick: opts.createdTick != null ? opts.createdTick : (opts.tick || 0),
    lastSeenTick: opts.tick || 0,
    durableReason: opts.durableReason || kind,
    identityKey,
    recordSource: d.recordSource === 'sector_embodiment' ? 'sector_embodiment' : null,
    recipeKey: d.recipeKey != null ? String(d.recipeKey) : null,
    lastExactT: opts.simTime != null ? opts.simTime : opts.tick || 0,
    lastObservedT: opts.simTime != null ? opts.simTime : opts.tick || 0,
    abstractTier: opts.abstractTier || d.abstractTier || previous && previous.abstractTier || SIM_TIER.S0_EXACT,
    intent,
    nextEventAtT,
    scheduledEventIds,
    regeneration,
    deactivation,
    extra: starterBuoy ? { ...extra, starterWorkdayBuoy: starterBuoy }
      : claimsTallyAssessor(entity) ? {...extra,tallyThreeIdentityVersion:1,tallyThreeBody:entity.physicsBody==null?null:JSON.parse(JSON.stringify(entity.physicsBody)),tallyThree:d.tallyThree==null?null:JSON.parse(JSON.stringify(d.tallyThree))}
      : extra,
  });
  rec.extra = captureOrchardWorkDamage(opts.stationSource || opts.state, entity, rec.extra);
  return rec;
}

/**
 * Upsert into bag; enforce per-sector bound. Returns the stored record.
 */
export function upsertRecord(bag, record, loads = null) {
  const b = bag && bag.byId ? bag : createEmptyRecordsBag();
  if (!b.byId) b.byId = {};
  const prior = record && record.recordId ? b.byId[record.recordId] : null;
  const priorPermanent = isPermanentWorldRecord(prior);
  const priorTerminal = prior && (prior.outcome === 'defeated' || prior.outcome === 'destroyed');
  const releasedMission = record && record.missionId === null && record.kind !== RECORD_KIND.MISSION_TARGET;
  const merged = prior && record && typeof record === 'object'
    ? {
      ...prior,
      ...record,
      // Retention is a latch: a later observation cannot turn a named/mission/player or
      // terminal identity back into ordinary recent memory.
      kind: priorPermanent ? prior.kind : record.kind,
      retentionClass: priorPermanent ? RETENTION_CLASS.PERMANENT : record.retentionClass,
      missionId: releasedMission ? null : record.missionId || prior.missionId,
      missionTag: releasedMission ? null : record.missionTag || prior.missionTag,
      jobId: record.jobId || prior.jobId,
      playerOwned: prior.playerOwned === true || record.playerOwned === true,
      playerCreated: prior.playerCreated === true || record.playerCreated === true,
      named: prior.named === true || record.named === true,
      name: record.name || prior.name,
      // Identity provenance latches too: a normalized re-capture that never heard of the
      // recipe/boss/authored origin cannot downgrade it into an evictable ambient tombstone.
      recordSource: prior.recordSource || record.recordSource,
      recipeKey: prior.recipeKey || record.recipeKey,
      isBoss: prior.isBoss === true || record.isBoss === true,
      bossPoiId: prior.bossPoiId || record.bossPoiId,
      bossSectorId: prior.bossSectorId || record.bossSectorId,
      identityKey: prior.identityKey || record.identityKey,
      durableReason: prior.durableReason || record.durableReason,
      outcome: priorTerminal ? prior.outcome : record.outcome,
      alive: priorTerminal ? false : record.alive,
      scheduledEventIds: record.scheduledEventIds !== undefined
        ? record.scheduledEventIds : prior.scheduledEventIds,
      regeneration: record.regeneration !== undefined ? record.regeneration : prior.regeneration,
      deactivation: priorPermanent && prior.deactivation && prior.deactivation.reason === 'player'
        ? prior.deactivation
        : (record.deactivation !== undefined ? record.deactivation : prior.deactivation),
    }
    : record;
  const rec = normalizeRecord(merged);
  if (!rec) return null;
  if (loads) {
    const replaced = b.byId[rec.recordId];
    if (replaced) adjustLoad(loads, replaced, -1);
    adjustLoad(loads, rec, 1);
  }
  b.byId[rec.recordId] = rec;
  enforceSectorBound(b, rec.homeSectorId || rec.sectorId, 'upsert', loads);
  // The bound may have self-evicted this very row (all-protected sector):
  // a refused insert must not hand back a phantom record for callers to bind.
  return b.byId[rec.recordId] === rec ? rec : null;
}

function recordAgeRank(a, b) {
  if (a.lastSeenTick !== b.lastSeenTick) return a.lastSeenTick - b.lastSeenTick;
  if (a.lastObservedT !== b.lastObservedT) return a.lastObservedT - b.lastObservedT;
  return a.recordId < b.recordId ? -1 : (a.recordId > b.recordId ? 1 : 0);
}

// Local to one projection or restore. An eviction can lower a second sector's
// count, so these totals only prove a sector is safe. Overflow always consults
// the surviving rows in the original order before issuing a receipt.
function sectorLoads(bag) {
  const loads = new Map();
  for (const rec of Object.values(bag.byId)) if (rec) adjustLoad(loads, rec, 1);
  return loads;
}

function adjustLoad(loads, rec, delta) {
  const tombstones = isAmbientTombstoneWorldRecord(rec) ? delta : 0;
  const add = id => {
    let load = loads.get(id);
    if (!load) loads.set(id, load = { total: 0, tombstones: 0 });
    load.total += delta;
    load.tombstones += tombstones;
  };
  if (rec.sectorId) add(rec.sectorId);
  if (rec.homeSectorId && rec.homeSectorId !== rec.sectorId) add(rec.homeSectorId);
}

function enforceSectorBound(bag, sectorId, source, loads) {
  const load = loads?.get(sectorId);
  if (load && load.total <= MAX_RECORDS_PER_SECTOR
      && load.tombstones <= MAX_AMBIENT_TOMBSTONE_RECORDS_PER_SECTOR) return;
  let sectorCount = 0;
  let ambientTombstones = 0;
  for (const id of Object.keys(bag.byId)) {
    const rec = bag.byId[id];
    if (!rec || (rec.sectorId !== sectorId && rec.homeSectorId !== sectorId)) continue;
    sectorCount++;
    if (isAmbientTombstoneWorldRecord(rec)) ambientTombstones++;
  }
  const tombstoneOverflow = ambientTombstones - MAX_AMBIENT_TOMBSTONE_RECORDS_PER_SECTOR;
  if (sectorCount <= MAX_RECORDS_PER_SECTOR && tombstoneOverflow <= 0) return;
  let retiredTombstones = 0;
  let list = recordsForSector(bag, sectorId);
  if (tombstoneOverflow > 0) {
    const rankedTombstones = list.filter(isAmbientTombstoneWorldRecord).sort(recordAgeRank);
    const droppedIds = rankedTombstones.slice(0, tombstoneOverflow)
      .map((rec) => rec.recordId).sort();
    for (const recordId of droppedIds) delete bag.byId[recordId];
    retiredTombstones = droppedIds.length;
    const remaining = recordsForSector(bag, sectorId);
    const remainingIds = remaining.map((rec) => rec.recordId).sort();
    appendRetentionReceipt(bag, {
      receiptId: `wr-tomb:${sectorId}:${(hash32(1, 'wr-tomb', remainingIds.join(','), droppedIds.join(',')) >>> 0).toString(16)}`,
      event: 'world_records_tombstone_cap',
      source,
      sectorId: sectorId || null,
      limit: MAX_AMBIENT_TOMBSTONE_RECORDS_PER_SECTOR,
      before: ambientTombstones,
      retiredRecordIds: droppedIds,
      protectedOverflow: 0,
    });
    ensureRetentionReport(bag).sectors[String(sectorId || '')] = {
      sectorId: sectorId || null,
      total: remainingIds.length,
      limit: MAX_RECORDS_PER_SECTOR,
      reclaimable: 0,
      retiredRecent: 0,
      retiredTombstones,
      protectedOverflow: 0,
    };
    list = remaining;
    sectorCount = list.length;
    if (sectorCount <= MAX_RECORDS_PER_SECTOR) return;
  }
  const reclaimable = list.filter(isReclaimableRecentWorldRecord);
  const required = Math.max(0, list.length - MAX_RECORDS_PER_SECTOR);
  // Keep the ordinary under-cap runtime shape unchanged; reports are created only when a cap
  // transaction or protected overflow actually occurs.
  if (required === 0) return;
  const ranked = reclaimable.slice().sort(recordAgeRank);
  const dropCount = Math.min(required, ranked.length);
  for (let i = 0; i < dropCount; i++) {
    delete bag.byId[ranked[i].recordId];
  }
  const protectedOverflow = Math.max(0, required - ranked.length);
  const report = ensureRetentionReport(bag);
  report.sectors[String(sectorId || '')] = {
    sectorId: sectorId || null,
    total: list.length - dropCount,
    limit: MAX_RECORDS_PER_SECTOR,
    reclaimable: ranked.length - dropCount,
    retiredRecent: dropCount,
    retiredTombstones,
    protectedOverflow,
  };
  const droppedIds = ranked.slice(0, dropCount).map((rec) => rec.recordId).sort();
  const droppedIdSet = new Set(droppedIds);
  const remainingIds = list.filter((rec) => !droppedIdSet.has(rec.recordId)).map((rec) => rec.recordId).sort();
  appendRetentionReceipt(bag, {
    receiptId: `wr-cap:${sectorId}:${(hash32(1, 'wr-cap', remainingIds.join(','), droppedIds.join(','), protectedOverflow) >>> 0).toString(16)}`,
    event: 'world_records_cap',
    source,
    sectorId: sectorId || null,
    limit: MAX_RECORDS_PER_SECTOR,
    before: list.length,
    retiredRecordIds: droppedIds,
    protectedOverflow,
  });
}

function ensureRetentionReport(bag) {
  if (!bag.retentionReport || typeof bag.retentionReport !== 'object'
    || Array.isArray(bag.retentionReport)) {
    bag.retentionReport = { sectors: {} };
  } else if (!bag.retentionReport.sectors || typeof bag.retentionReport.sectors !== 'object'
    || Array.isArray(bag.retentionReport.sectors)) {
    bag.retentionReport.sectors = {};
  }
  return bag.retentionReport;
}

function appendRetentionReceipt(bag, receipt) {
  if (!receipt || !receipt.receiptId) return;
  if (!Array.isArray(bag.retentionReceipts)) bag.retentionReceipts = [];
  if (bag.retentionReceipts.some((entry) => entry && entry.receiptId === receipt.receiptId)) return;
  bag.retentionReceipts.push(receipt);
  if (bag.retentionReceipts.length > MAX_RETENTION_RECEIPTS) {
    bag.retentionReceipts.splice(0, bag.retentionReceipts.length - MAX_RETENTION_RECEIPTS);
  }
}

/**
 * Mark a record as destroyed/defeated without removing identity.
 * If the bag lacks the id but opts.stub is provided, upserts the stub first.
 */
export function markRecordDestroyed(bag, recordId, opts = {}) {
  if (!bag || !bag.byId || !recordId) return null;
  let rec = bag.byId[recordId];
  if (!rec && opts.stub && typeof opts.stub === 'object') {
    const stub = normalizeRecord({ ...opts.stub, recordId, alive: false, outcome: opts.outcome || 'destroyed' });
    if (stub) {
      bag.byId[recordId] = stub;
      rec = stub;
    }
  }
  if (!rec) return null;
  rec.alive = false;
  // Prefer defeated over destroyed when already marked (boss path).
  if (rec.outcome !== 'defeated') {
    rec.outcome = opts.outcome || 'destroyed';
  }
  rec.retentionClass = RETENTION_CLASS.PERMANENT;
  rec.lastSeenTick = opts.tick != null ? opts.tick : rec.lastSeenTick;
  if (finiteXZ(opts.pos)) rec.pos = cloneXZ(opts.pos);
  return rec;
}

/**
 * Build a minimal spawnEntity-compatible spec from a durable record.
 * World applies makeEnemySpawnSpec when enemyTypeId is present; this is the fallback path.
 */
export function spawnSpecFromRecord(record) {
  const rec = normalizeRecord(record);
  if (!rec || !recordShouldRematerialize(rec, 'FULL')) return null;
  // The pocket's eight originals have exact recipes; a corrupted row never
  // degrades into a generic ship or a second copy of a finite body.
  if (isNinthMouthRecordIdentity(record)) {
    const role = ninthMouthRoleForRecord(record);
    return role ? ninthMouthBodySpec(role, record) : null;
  }
  const starterBuoy = starterBuoyFromRecord(rec);
  if (starterBuoy) return starterBuoy;
  // A malformed versioned starter marker must not fall through into a generic ship.
  if (rec.extra?.starterWorkdayBuoy != null) return null;
  if (isCeresWorkfleetRecordIdentity(record)) {
    const role=ceresWorkfleetHardwareRoleForRecord(record);
    return role ? ceresWorkfleetHardwareSpec(role,record) : null;
  }
  // A finite household object never degrades into a generic ship after Continue.
  // Validate the supplied record before normalization can repair a malformed identity.
  if (isLanternWardRecordIdentity(record)) {
    if (record.extra?.lanternWardInvalid === true) return null;
    const role = lanternWardHardwareRoleForRecord(record);
    return role ? lanternWardHardwareSpec(role, record) : null;
  }
  if (isLanternWardActorRecord(record)) {
    const role = lanternWardActorRoleForRecord(record);
    return role ? lanternWardActorSpec(role, null, record) : null;
  }

  if (isCapitalPlateRecord(rec)) return capitalPlateSpecFromRecord(rec);

  if (rec.extra?.salvorSource) {
    const source = rec.extra.salvorSource;
    // A foreign/malformed source recipe never falls through to a plausible generic shell.
    if (rec.kind !== RECORD_KIND.WRECK || rec.type !== 'wreck' || rec.markerId || rec.missionId
      || !validSalvorSource(source, rec.recordId)) return null;
    return { ...clonePlain(source.body), type: 'wreck', factionId: rec.factionId, team: rec.team,
      pos: cloneXZ(rec.pos), vel: cloneXZ(rec.vel), rot: rec.rot, angVel: rec.angVel,
      hull: rec.hull, hullMax: rec.hullMax, flags: { noInterp: true },
      data: { ...clonePlain(source.data), worldRecordId: rec.recordId,
        homeSectorId: rec.homeSectorId, sectorId: rec.sectorId, durable: true } };
  }

  if (rec.type === 'wreck' || rec.kind === RECORD_KIND.WRECK || rec.kind === RECORD_KIND.AFTERMATH) {
    const sample = rec.identityKey?.startsWith('worldOneOff:') && rec.extra?.towAltitude;
    const lifted = Number.isFinite(sample?.y) && Math.abs(sample.y) <= 256
      && Number.isFinite(sample.vy) && Math.abs(sample.vy) <= 256;
    return {
      type: 'wreck',
      factionId: rec.factionId,
      team: rec.team,
      pos: lifted ? { ...rec.pos, y: sample.y } : { x: rec.pos.x, z: rec.pos.z },
      ...(lifted && { vel: { ...rec.vel, y: sample.vy } }),
      rot: rec.rot || 0,
      radius: 18,
      mass: 50,
      hull: 1,
      hullMax: 1,
      collides: false,
      flags: { noInterp: true },
      data: {
        worldRecordId: rec.recordId,
        ...(lifted && { towLift: true }),
        wreckClass: rec.wreckClass || 'battlefield',
        markerId: rec.markerId || null,
        victimClass: rec.victimClass || null,
        homeSectorId: rec.homeSectorId,
        sectorId: rec.sectorId,
        durable: true,
      },
    };
  }

  // Ship / NPC / convoy / mission target — world prefers makeEnemySpawnSpec; this is a shell.
  const spec = {
    type: 'ship',
    factionId: rec.factionId,
    team: rec.team,
    pos: { x: rec.pos.x, z: rec.pos.z },
    vel: { x: rec.vel.x, z: rec.vel.z },
    rot: rec.rot || 0,
    angVel: rec.angVel || 0,
    hull: rec.hull != null ? rec.hull : 100,
    hullMax: rec.hullMax != null ? rec.hullMax : 100,
    shield: rec.shield != null ? rec.shield : 0,
    shieldMax: rec.shieldMax != null ? rec.shieldMax : 0,
    armorHp: rec.armorHp != null ? rec.armorHp : 0,
    armorMax: rec.armorMax != null ? rec.armorMax : 0,
    radius: 8,
    mass: 20,
    collides: true,
    data: {
      worldRecordId: rec.recordId,
      defId: rec.shipDefId || 'ship_kestrel',
      enemyTypeId: rec.enemyTypeId,
      lootTableId: rec.enemyTypeId,
      level: rec.level,
      missionId: rec.missionId,
      missionTag: rec.missionId, // missions match kills / adopt via missionTag
      missionPinned: rec.kind === RECORD_KIND.MISSION_TARGET,
      trafficRole: rec.trafficRole,
      trafficLabel: rec.trafficLabel,
      itinerary: rec.itinerary,
      cargoManifest: rec.cargoManifest,
      freightDockSeq: rec.freightDockSeq,
      ai: rec.ai || { archetype: 'passive', passive: true },
      isBoss: rec.isBoss,
      bossPoiId: rec.bossPoiId,
      bossSectorId: rec.bossSectorId,
      homeSectorId: rec.homeSectorId,
      sectorId: rec.sectorId,
      durable: true,
      identityKey: rec.identityKey,
      recordSource: rec.recordSource,
      recipeKey: rec.recipeKey,
    },
    flags: rec.kind === RECORD_KIND.MISSION_TARGET
      ? { missionPinned: true }
      : {},
  };
  // Anvil's two workers start with canonical Mule hardware. A defId-only shell changes
  // their drive, mass and collision scale on Continue. Reconstruct hardware before
  // native admission; saved motion, damage, itinerary and cargo remain authoritative.
  // Salvor cutters likewise keep their public hardware across a mid-cut Continue.
  if (rec.kind === RECORD_KIND.CONVOY && rec.shipDefId
    && (rec.trafficRole === 'salvor' || (rec.shipDefId === 'ship_mule'
      && rec.sectorId === PLANET_SITE.sectorId && rec.itinerary?.kind === 'anvil_work'
      && ['collector', 'receiver'].includes(rec.itinerary.role)))) {
    const hardware = makeShipEntitySpec(rec.shipDefId, {
      team: rec.team, factionId: rec.factionId, pos: spec.pos, rot: spec.rot, ai: spec.data.ai,
    });
    return { ...hardware, ...spec, radius: hardware.radius, mass: hardware.mass,
      data: { ...hardware.data, ...spec.data } };
  }
  return spec;
}

/**
 * Apply saved vitals onto a freshly spawned entity from a record (outcome preserve).
 */
export function applyRecordVitals(entity, record) {
  if (!entity || !record) return entity;
  if (Number.isFinite(record.hullMax)) entity.hullMax = record.hullMax;
  if (Number.isFinite(record.hull)) entity.hull = Math.min(record.hull, entity.hullMax != null ? entity.hullMax : record.hull);
  if (Number.isFinite(record.shieldMax)) entity.shieldMax = record.shieldMax;
  if (Number.isFinite(record.shield)) entity.shield = Math.min(record.shield, entity.shieldMax != null ? entity.shieldMax : record.shield);
  if (Number.isFinite(record.armorMax)) entity.armorMax = record.armorMax;
  if (Number.isFinite(record.armorHp)) entity.armorHp = Math.min(record.armorHp, entity.armorMax != null ? entity.armorMax : record.armorHp);
  if (finiteXZ(record.vel)) {
    entity.vel = entity.vel || { x: 0, z: 0 };
    entity.vel.x = record.vel.x;
    entity.vel.z = record.vel.z;
  }
  if (Number.isFinite(record.rot)) entity.rot = record.rot;
  if (Number.isFinite(record.angVel)) entity.angVel = record.angVel;
  return entity;
}

/**
 * True if any live entity already carries this worldRecordId (idempotent rematerialize).
 */
export function findLiveEntityForRecord(entityList, recordId) {
  if (!recordId || !entityList) return null;
  for (const e of entityList) {
    if (!e || !e.alive) continue;
    if (e.data && e.data.worldRecordId === recordId) return e;
  }
  return null;
}

/**
 * Bind live entity ↔ durable record (runtime stamp only).
 */
export function bindEntityToRecord(entity, record) {
  if (!entity || !record) return;
  if (!entity.data) entity.data = {};
  entity.data.worldRecordId = record.recordId;
  entity.data.durable = true;
  // Rematerialized hosts keep the semantic spawn identity — a later kill re-captures
  // with the positional mint key instead of falling back to the stable wr_* id.
  if (record.identityKey) entity.data.identityKey = record.identityKey;
  if (record.homeSectorId) {
    entity.homeSectorId = record.homeSectorId;
    entity.data.homeSectorId = record.homeSectorId;
  }
  if (record.kind === RECORD_KIND.MISSION_TARGET) {
    entity.flags = entity.flags || {};
    entity.flags.missionPinned = true;
    entity.data.missionPinned = true;
    const missionId = record.missionId || record.missionTag;
    if (missionId) {
      entity.data.missionId = missionId;
      // Keep missionTag in sync so missions adoption + kill attribution see rematerialized hosts.
      entity.data.missionTag = missionId;
    }
  }
  if (record.trafficRole) {
    entity.data.trafficRole = record.trafficRole;
    if (record.trafficLabel) entity.data.trafficLabel = record.trafficLabel;
    if (record.cargoManifest) entity.data.cargoManifest = clonePlain(record.cargoManifest);
    if (Number.isFinite(record.freightDockSeq)) entity.data.freightDockSeq = record.freightDockSeq;
  }
  if (record.recordSource) entity.data.recordSource = record.recordSource;
  if (record.recipeKey) entity.data.recipeKey = record.recipeKey;
}

/**
 * Cheap shape check: every own record marked normalized and keyed by its own recordId.
 * A raw poke into bag.byId (tests, restores) leaves an unmarked or mis-keyed record and the
 * caller falls back to a full normalize, preserving the repair-corrupt-bag contract.
 */
function recordsBagIsNormalized(bag) {
  const byId = bag.byId;
  for (const id in byId) {
    const rec = byId[id];
    if (!rec || rec[RECORD_NORMALIZED] !== true || rec.recordId !== id) return false;
  }
  if (bag.retentionReport !== undefined
    && (typeof bag.retentionReport !== 'object' || bag.retentionReport === null
      || Array.isArray(bag.retentionReport))) return false;
  if (bag.retentionReceipts !== undefined && !Array.isArray(bag.retentionReceipts)) return false;
  return true;
}

/**
 * Ensure bag exists on state.world (mutates world root).
 * Fast path: a bag already produced by create/normalize/deserialize (every record marked) is
 * returned as-is instead of re-normalizing the whole bag — the old per-tick deep copy.
 */
export function ensureWorldRecords(world) {
  if (!world || typeof world !== 'object') return createEmptyRecordsBag();
  const existing = world.records;
  if (existing && typeof existing === 'object' && !Array.isArray(existing)
    && existing.schemaId === WORLD_RECORDS_SCHEMA_ID
    && existing.schemaVersion === WORLD_RECORDS_SCHEMA_VERSION
    && existing.byId && typeof existing.byId === 'object' && !Array.isArray(existing.byId)
    && Array.isArray(existing.hullLosses)
    && recordsBagIsNormalized(existing)) {
    return existing;
  }
  if (!existing || typeof existing !== 'object' || Array.isArray(existing)) {
    world.records = createEmptyRecordsBag();
  } else {
    world.records = normalizeRecordsBag(existing);
  }
  return world.records;
}
