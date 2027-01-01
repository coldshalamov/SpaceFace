// entities save section, moved out of saveSystem.js (STRUCT-SPLIT-SAVE-SECTIONS).
// Zero behaviour change: bodies are the host methods verbatim with this. -> save.;
// saveSystem.js keeps one-line delegates.

import { bindRestoredCatalogStation, hasCatalogWitness, isRestoredCatalogStation, restoredCatalogStation, stampCatalogWitness } from '../catalogStationRestore.js';
import { dropAsteroidFieldStableKeys } from '../../world/asteroidField.js';
import { indexedWorldRecordEntity } from '../../world/livingWorldViews.js';
import { wallNowMs as nowMs } from '../../core/wallNow.js';
import { starterBuoySavedMass } from '../../missions/starterWorkday.js';
export const RESTORE_YIELD_SLICE_MS = 16;
import { isUnsafePlainKey } from '../saveSlotIdentity.js';
import { isHostileToPlayer } from '../../systems/scannerReadModel.js';
import { cinderglassJobFlagsForSave } from '../../features/cinderglassJob/physical.js';
import { SAVE_IMPORT_MAX_PERSISTENT_ENTITIES } from '../saveWorker.js';
import { ceresWorkfleetEntityRef, ceresWorkfleetHostileAttachmentOwners, ceresWorkfleetIncomingSavedOwnerIds, ceresWorkfleetRefKey, resolveCeresWorkfleetEntityRef } from '../../combat/persistence.js';
import { clonePlain, finiteY, sanitizeBoostForSave, sanitizeEntityFlagsForSave, TRANSIENT_ENTITY_SAVE_KEYS } from '../sanitize.js';
import { lentSpeedOf } from '../../core/flight/lentSpeed.js';
import { haulOwnBody } from '../../combat/haulState.js';
import { isDetachedCapitalPlate } from '../../combat/capitalPlatePersistence.js';
import { isLaneInfrastructureBody } from '../../systems/travelLanes.js';
import { pendingProjectileBodyIds } from '../../combat/stuntProjectileEvidence.js';
import { pendingStuntBodyIds } from '../../combat/stuntEvidence.js';
import { stableEntityKeyOf, legacyStableEntityKeyOf } from '../../core/stableEntityIdentity.js';
import { worldLedgerHoldsId, scrubRestoredNumericFields } from '../../core/entity.js';
export function serializeEntities(save, links) {
    const state = save.state;
    let player = null;
    const persistent = [];
    const ceresWorkfleetRefs = new Map();
    const stuntBodies = pendingStuntBodyIds(state);
    const ceresHostileOwners = ceresWorkfleetHostileAttachmentOwners(state);
    for(const id of pendingProjectileBodyIds(state))stuntBodies.add(id);
    const keepHeight = state.depthBoxes?.length > 0;
    for (const live of state.entityList) {
      const e = links?.carriers.get(live.id) || live;
      const isPlayer = e.id === state.playerId;
      // A defeated wreck must still serialize. Skipping it writes player:null and poisons the slot.
      if (!isPlayer && !e.alive && !stuntBodies.has(e.id)) continue;
      // A grabbed row's body is never saved: the table it belongs to is not.
      if (e.data?.lightRow) continue;
      const finiteRef = !isPlayer && ceresWorkfleetEntityRef(e);
      if (finiteRef) {
        ceresWorkfleetRefs.set(ceresWorkfleetRefKey(finiteRef), { saveId: String(e.id),
          saveEntityId: e.id, occupantGeneration: e.occupantGeneration ?? null, ref: finiteRef });
        continue;
      }
      // Live projectiles ride the persistent list without being flagged persistent: the
      // ballistic flight budget keeps a round collidable for many seconds, so a save/continue
      // that dropped every in-flight shot would silently lose real combat state. Restore keeps
      // their finite ttl and leaves them transient.
      const liveProjectile = e.type === 'projectile';
      // A live gyre ball is the same class: a player-launched in-flight damage dealer
      // carrying its own data.despawnAt deadline (plus gyreLaunchMeta kill credit) — a
      // continue that dropped it would silently lose a 2400t bowling ball mid-flight.
      // (Held/mid-hold clumps are intentionally NOT serialized: a save is allowed to
      // interrupt the beam — the snagged body resumes its authored life on continue.)
      const gyreBall = !!(e.data && e.data.gyreLaunched);
      // A torn plate is finite physical salvage. Save its current body, not a fresh
      // recipe from the score's attached:false receipt; keep sector retirement intact.
      const capitalPlate = isDetachedCapitalPlate(e);
      // The Helios–Tethys chain's beacons and haulers are live lane furniture the sector
      // rebuild never regenerates, and their owner only runs on the calendar clock. Without a
      // row they vanish on Continue and return one beacon per 30-tick run under new ids.
      const laneBody = !isPlayer && isLaneInfrastructureBody(e);
      // Even an untouched belt rock must return with its planted charge. The
      // ordinary persistent row supplies the saved-id bridge on load.
      // A half-crushed rock must resume its accumulated time in the Mill.
      const deltaActor = !isPlayer && (e.id === links?.drillAsteroidId
        || (e.type === 'asteroid' && Number(e.data?.millPinchS) > 0)
        || adventureDeltaEntityPersistent(state, e));
      // Finite world-owned actors (missions, onboarding cast, pickups, plant story props,
      // optic cells, ecology/machine props, reactive/spectrum bodies) carry live state the
      // sector rebuild cannot regenerate byte-identically. Save them as transient rows so
      // Continue reclaims their ids and their owners adopt rather than respawn them.
      const transientWorldBody = !isPlayer && persistent.length < SAVE_IMPORT_MAX_PERSISTENT_ENTITIES
        && isTransientSavedEntity(e);
      if (!isPlayer && !liveProjectile && !gyreBall && !capitalPlate && !laneBody && !deltaActor && !transientWorldBody && !(e.flags && e.flags.persistent) && !stuntBodies.has(e.id) && !ceresHostileOwners.has(e.id)) continue;
      // Validation metadata for dependent saved cognition, never authority to reuse a live life.
      const row = plainEntity(e, isPlayer, keepHeight);
      row.occupantGeneration = e.occupantGeneration ?? null;
      if (isPlayer && e._flightFrame && typeof e._flightFrame === 'object') {
        const frameTravel = {};
        if (Number.isFinite(e._flightFrame.travelCap)) frameTravel.travelCap = e._flightFrame.travelCap;
        if (Number.isFinite(e._flightFrame.travelCeiling)) frameTravel.travelCeiling = e._flightFrame.travelCeiling;
        if (Object.keys(frameTravel).length) row._flightFrameTravel = frameTravel;
      }
      const own = haulOwnBody(state, live);
      if (own) {
        const { despawnAt, ...body } = own;
        Object.assign(row, clonePlain(body));
        if (row.data) row.data.despawnAt = despawnAt;
      }
      const stableEntityKey = stableEntityKeyOf(e);
      if (stableEntityKey) row.stableEntityKey = stableEntityKey;
      if (isPlayer) player ??= row;
      else persistent.push(row);
    }
    for (const entry of save._ceresEntityReferenceRestore?.pending?.values() || []) {
      const key = ceresWorkfleetRefKey(entry.ref);
      if (!ceresWorkfleetRefs.has(key)) ceresWorkfleetRefs.set(key, { saveId: entry.alias, ref: clonePlain(entry.ref) });
    }
    return {
      player,
      persistent,
      ceresWorkfleetRefs: [...ceresWorkfleetRefs.values()],
      simTime: state.simTime,
      tick: state.tick,
      // Entity-id allocator state. freeIds order is load-bearing: allocateEntityId pops from
      // the tail, so a save/continue that resumes with a different recycle list assigns
      // different ids to the same post-load spawns and the sim hash diverges.
      freeIds: Array.isArray(state.freeIds) ? state.freeIds.slice() : [],
      nextEntityId: Number.isSafeInteger(state.nextEntityId) ? state.nextEntityId : null,
      nextOccupantGeneration: Number.isSafeInteger(state.nextOccupantGeneration) ? state.nextOccupantGeneration : null,
    };
  }

export function restoreEntityIdAllocator(save, entities) {
    const state = save.state;
    if (!entities || typeof entities !== 'object') return;
    const live = state.entities instanceof Map ? state.entities : null;
    const savedFree = Array.isArray(entities.freeIds) ? entities.freeIds : [];
    const free = [];
    const seen = new Set();
    for (const id of savedFree) {
      // < MAX_SAFE_INTEGER: allocation sets nextEntityId = id + 1, which must stay safe or
      // the next allocateEntityId throws.
      if (!Number.isSafeInteger(id) || id < 1 || id >= Number.MAX_SAFE_INTEGER || seen.has(id)) continue;
      if (live && live.has(id)) continue;
      if (worldLedgerHoldsId(state.world, id)) continue;
      seen.add(id);
      free.push(id);
    }
    state.freeIds.length = 0;
    state.freeIds.push(...free);
    if (Number.isSafeInteger(entities.nextEntityId) && entities.nextEntityId > 0
        && entities.nextEntityId < Number.MAX_SAFE_INTEGER) {
      state.nextEntityId = entities.nextEntityId;
    }
    if (Number.isSafeInteger(entities.nextOccupantGeneration) && entities.nextOccupantGeneration > 0
        && entities.nextOccupantGeneration < Number.MAX_SAFE_INTEGER) {
      // Continue may reuse numeric entity IDs, but every newly constructed occupant
      // needs a fresh lifetime. Replaying an older save must not rewind the fence.
      const liveGeneration = Number.isSafeInteger(state.nextOccupantGeneration)
        && state.nextOccupantGeneration > 0 ? state.nextOccupantGeneration : 1;
      state.nextOccupantGeneration = Math.max(liveGeneration, entities.nextOccupantGeneration);
    }
  }

export function* restoreEntitySteps(save, entities, { data, entityIdRemap }) {
    // 10. restore persistent saved actors after sector regeneration, which despawns non-player
    // entities from the previous live sector. Spawn order (and therefore ids/entityList order)
    // is identical to the monolithic call — the batch window only inserts presentation
    // yields so a mature save's respawn does not freeze the loading bar in one chunk.
    const rawPersistent = entities && entities.persistent;
    const transientCeresOwners=ceresWorkfleetIncomingSavedOwnerIds(data.combat);
    // Older stunt saves carried finite owner bodies in the generic list. Treat those exact
    // rows as references too; the incoming site/world records still own their body state.
    const legacyFinite = Array.isArray(rawPersistent) ? rawPersistent.filter(e => ceresWorkfleetEntityRef(e)) : [];
    const savedPersistent = Array.isArray(rawPersistent)
      ? rawPersistent.filter(e => !ceresWorkfleetEntityRef(e)) : rawPersistent;
    if (Array.isArray(savedPersistent)) {
      let nextSpawnIndex = 0;
      do {
        nextSpawnIndex = save._spawnPersistentEntities(savedPersistent, entityIdRemap, {
          startIndex: nextSpawnIndex,
          limit: RESTORE_PERSISTENT_SPAWN_BATCH,
          clearStale: nextSpawnIndex === 0,
          transientCeresOwners,
        });
        save._reportRestoreProgress(0.20, 'Restoring traffic and contacts');
        yield 'persistent-spawned';
      } while (nextSpawnIndex < savedPersistent.length);
    } else {
      save._spawnPersistentEntities(savedPersistent, entityIdRemap);
      save._reportRestoreProgress(0.20, 'Restoring traffic and contacts');
      yield 'persistent-spawned';
    }
    save._restoreEntityIdAllocator(entities);

    save._restoreCeresEntityReferences(entities?.ceresWorkfleetRefs, legacyFinite, entityIdRemap);
    yield 'entity-refs-restored';
  }

export function restoreCeresEntityReferences(save, savedRefs, legacyBodies, remap) {
    save._cancelCeresEntityReferenceRestore();
    if (savedRefs != null && (!Array.isArray(savedRefs) || savedRefs.length > 4)) {
      throw new Error('invalid_ceres_reference_table');
    }
    const reject = saveId => {
      if (saveId && !remap.has(saveId)) remap.set(saveId, `ceres-ref:rejected:${saveId}`);
    };
    const rows = [...(savedRefs || []),
      ...legacyBodies.map(entity => ({ saveId: String(entity.id), ref: ceresWorkfleetEntityRef(entity) }))];
    const ids = new Map(), keys = new Map(), candidates = new Map();
    for (const row of rows) {
      const key = ceresWorkfleetRefKey(row?.ref), saveId = String(row?.saveId ?? '');
      const alias = `ceres-ref:${key}`;
      if (!key || !(saveId === alias || /^[1-9]\d*$/.test(saveId) && Number.isSafeInteger(Number(saveId)))) {
        reject(saveId); continue;
      }
      const pair = `${saveId}|${key}`;
      if (candidates.has(pair)) continue;
      ids.set(saveId, (ids.get(saveId) || 0) + 1); keys.set(key, (keys.get(key) || 0) + 1);
      const ref = row.ref.kind === 'worldRecord' ? { kind: 'worldRecord', recordId: row.ref.recordId }
        : { kind: 'worldSite', siteId: row.ref.siteId, payloadId: row.ref.payloadId, worldObjectId: row.ref.worldObjectId };
      candidates.set(pair, { saveId, alias, ref });
    }
    const pending = new Map();
    for (const entry of candidates.values()) {
      const key = ceresWorkfleetRefKey(entry.ref);
      if (ids.get(entry.saveId) !== 1 || keys.get(key) !== 1) { reject(entry.saveId); continue; }
      if (remap.has(entry.saveId)) continue;
      remap.set(entry.saveId, entry.alias);
      pending.set(key, entry);
    }
    if (!pending.size) return;
    const token = { state: save.state, sequence: save._restoreSequence, runEpoch: save._runEpoch,
      pending, remap, ready: false, observersReady: false, off: [] };
    save._ceresEntityReferenceRestore = token;
    token.resume = () => {
      if (save._ceresEntityReferenceRestore !== token || save.state !== token.state
          || save._restoreSequence !== token.sequence || save._runEpoch !== token.runEpoch || !token.ready) return;
      const rebound = new Map(), dropped = [];
      for (const [key, entry] of pending) {
        const entity = resolveCeresWorkfleetEntityRef(token.state, entry.ref);
        if (entity == null) continue;
        pending.delete(key);
        if (entity === false) { dropped.push(entry.alias); continue; }
        remap.set(entry.saveId, entity.id); remap.set(entry.alias, entity.id);
        rebound.set(entry.alias, entity.id);
      }
      if (token.observersReady && (rebound.size || dropped.length)) {
        save.registry?.get?.('stuntGrammar')?.resumeBodyReferences?.(rebound, dropped);
      }
      if (!pending.size) save._cancelCeresEntityReferenceRestore();
    };
    for (const event of ['entity:spawned', 'entity:destroyed', 'entity:killed', 'save:loaded']) {
      const off = save.bus?.on?.(event, token.resume);
      if (typeof off === 'function') token.off.push(off);
    }
  }

// Restore-route persistent respawn batch: spawn order is unchanged; the window only bounds
// how much spawn work runs between presentation yields inside the chunked restore.
const RESTORE_PERSISTENT_SPAWN_BATCH = 16;

function isTransientSavedEntity(entity) {
  const d = entity && entity.data;
  const type = entity && entity.type;
  if (!d || typeof d !== 'object') return type === 'pickup';
  if (type === 'pickup') return true;
  if (d.contract47aSample === true) return true;
  if (d.hourRole && (type === 'wreck' || type === 'ship')) return true;
  if (d.rescue === true || d.onboarding === true) return true;
  if (isPlantStoryPropEntity(entity)) return true;
  // A detached, timed fragment and a sector resident can both be moving under tow.
  // Active event casts restart and must not acquire a second, saved copy.
  if (type === 'wreck' && d.physicalBreakup === true && d.fractureOf != null
    && Number.isFinite(entity.ttl) && entity.ttl > 0) return true;
  if ((type === 'wreck' || type === 'ship') && d.transientSector === true
    && typeof d.worldEvent === 'string' && d.worldEvent.startsWith('resident:')) return true;
  if (d.persistenceOwner === 'reactiveMatter' || d.persistenceOwner === 'spectrum') return true;
  if (type === 'asteroid' && typeof d.opticStructureId === 'string') return true;
  if (type === 'drone' && typeof d.identityKey === 'string' && d.identityKey.startsWith('character_')) return true;
  if (d.storyPropKind === 'portrait_buoy' || d.portraitBuoy === true) return true;
  if (type === 'ship' && (d.trafficRole != null || d.worldRecordId != null)) return !isRestagedRoadsideShip(d);
  if (type === 'fauna' && d.ecology && d.ecology.faunaKey != null && d.ecology.faunaKey === d.ecology.siteId) return true;
  if (type === 'machine' && d.machine && d.machine.siteId != null) return true;
  if (type === 'station') return true;
  // POI-owned cargo (memorial freight) regenerates at the restore tick unless its row
  // rides the envelope; the respawn payload-occupant collapse adopts the rebuilt twin.
  if (type === 'payload' && typeof d.ownerId === 'string') return true;
  // The pilot signed for this pod; the Meridian desk rebinds it and its buoy after a load.
  if (type === 'payload' && (d.meridianConsignment != null || d.meridianDropBuoy != null)) return true;
  if (type === 'asteroid' && d.asteroidSlotId != null) return true;
  if (d.killMachineAnvilId != null) return true;
  return false;
}

function adventureDeltaEntityPersistent(state, entity) {
  if (!entity || !stableEntityKeyOf(entity)) return false;
  const data = entity.data || {};
  const flags = entity.flags || {};
  if (data.worldRecordId != null || data.jobId != null || data.missionId != null
    || flags.persistent === true || flags.missionPinned === true || flags.spawnedOnce === true
    || data.spawnedOnce === true) return true;
  if (entity.type === 'asteroid' && (data.resourceBodyId != null || data.authoredBoulderId != null
    || data.tethered === true || data.displaced === true || data.tracked === true
    || data.playerModified === true || data.missionOwned === true)) return true;
  if ((entity.type === 'ship' || entity.type === 'drone') && entity.alive !== false) {
    const player = state.entities && state.entities.get(state.playerId);
    if (player && player.pos && entity.pos && isHostileToPlayer(entity, player.team, state)) {
      const combat = data.combat || {};
      const dx = entity.pos.x - player.pos.x;
      const dz = entity.pos.z - player.pos.z;
      if (combat.targetId === state.playerId || combat.lockTarget === state.playerId
        || dx * dx + dz * dz <= 1000 * 1000) return true;
    }
  }
  return false;
}

function plainEntity(e, isPlayer, keepHeight = false) {
  const out = {};
  for (const k in e) {
    if (shouldSkipEntitySaveKey(k)) continue;
    const v = e[k];
    if ((k === 'pos' || k === 'vel') && v) {
      out[k] = { x: v.x, z: v.z };
    } else if (k === 'flags') {
      const flags = sanitizeEntityFlagsForSave(cinderglassJobFlagsForSave(e), isPlayer);
      if (Object.keys(flags).length) out.flags = flags;
    } else if (k === 'boost') {
      const boost = sanitizeBoostForSave(v), lent = isPlayer ? lentSpeedOf(e) : 0;
      if (lent > 0) boost._lent = lent; // or saving while it fades would make it his for good
      if (boost !== undefined) out.boost = boost;
    } else if (v && typeof v === 'object' && typeof v.x === 'number' && typeof v.z === 'number' && v.isVector3) {
      out[k] = { x: v.x, z: v.z };
    } else if (k === 'ttl' && !Number.isFinite(v)) {
      continue;
    } else if (typeof v === 'function') {
      continue;
    } else {
      out[k] = clonePlain(v);
    }
  }
  // Flights use the existing optional depth coordinates. Ordinary rows keep the
  // compact XZ vectors. The Foundry floor restores loose bodies natively.
  if ((isPlayer && e._chaseFlight) || e.data?.towLift) keepHeight = true;
  if (!out.pos && e.pos) out.pos = { x: e.pos.x, z: e.pos.z };
  if (!out.vel && e.vel) out.vel = { x: e.vel.x, z: e.vel.z };
  const y = keepHeight ? finiteY(e.pos) : 0, vy = keepHeight ? finiteY(e.vel) : 0;
  if (y || vy) {
    if (out.pos) out.pos.y = y;
    if (out.vel) out.vel.y = vy;
  }
  // The residency stamp is attached non-enumerable (activityRuntime.attachStamp), so the for..in
  // above never sees it — yet its tier hysteresis decides physics-body membership on the first
  // post-load classification. Persist it explicitly; restore re-attaches the live shape.
  if (e.activity && typeof e.activity === 'object') {
    const savedActivity = clonePlain(e.activity);
    if (savedActivity && Object.keys(savedActivity).length) out.activity = savedActivity;
  }
  out._isPlayer = !!isPlayer;
  return out;
}

function isPlantStoryPropEntity(entity) {
  const d = entity && entity.data;
  if (!d) return false;
  // Only owners that adopt restored prop rows on Continue. Other plants restage.
  return d.plantsPl195X === true || d.plantsPl274Hatch === true || d.plantsPl274Mug === true
    || d.plantsPl205Hull === true || d.plantsPl230Window === true
    || d.plantsPl273Sill === true || d.plantsPl273Bell === true || d.plantsPl273Dish === true
    || d.plantsPl264Light === true || d.plantsPl180Board === true || d.pl16Mark === true
    || d.plantsPl360Chalk === true;
}

function isRestagedRoadsideShip(d) {
  return d.plantsPl103Bus === true || d.plantsFarBerthTug === true || d.plantsWreckTug === true
    || d.plantsWorseOne === true || d.plantsWrongWayTug === true;
}

function shouldSkipEntitySaveKey(key) {
  return isUnsafePlainKey(key) || key.charAt(0) === '_' || TRANSIENT_ENTITY_SAVE_KEYS.has(key);
}



export function spawnPersistentEntities(save, savedList, entityIdRemap = null, batch = null) {
    if (!Array.isArray(savedList)) return 0;
    if (savedList.length > SAVE_IMPORT_MAX_PERSISTENT_ENTITIES) {
      throw new Error('persistent_entity_limit');
    }
    const state = save.state;
    const startIndex = batch && Number.isSafeInteger(batch.startIndex) && batch.startIndex > 0
      ? Math.min(batch.startIndex, savedList.length)
      : 0;
    const limit = batch && Number.isFinite(batch.limit) ? Math.max(0, batch.limit) : Infinity;
    // Sector regen deliberately keeps flags.persistent actors alive, so on load they are still
    // standing when the saved copies arrive. The envelope is authoritative: clear the survivors
    // first or every save→load roundtrip spawns a duplicate generation (save size grew ~+40KB
    // per quick-load in the release soak until the 5MB localStorage quota refused writes).
    if (!batch || batch.clearStale !== false) {
      const removeEntity = save.helpers && save.helpers.removeEntity;
      if (typeof removeEntity === 'function') {
        // The envelope is authoritative even when regeneration has not stamped its durable
        // shells persistent yet. Match the incoming stable identities directly; flag timing
        // otherwise leaves a regenerated twin beside the saved carrier.
        const incomingRecordIds = new Set();
        const incomingStableKeys = new Set();
        for (const saved of savedList) {
          if (!saved || typeof saved !== 'object') continue;
          const recordId = saved.data && saved.data.worldRecordId;
          if (recordId != null) incomingRecordIds.add(recordId);
          // Derive the key from the row's own data: rows written before shard keys split
          // carry one shared boulder key for every shard of a fractured boulder.
          const stableKey = stableEntityKeyOf(saved) || saved.stableEntityKey;
          if (stableKey) incomingStableKeys.add(stableKey);
          // A broken boulder's shards stand for it: the saved world has no whole boulder, so its
          // regenerated twin and dormant field row are consumed here, never respawned beside them.
          // This only sweeps; it never names a carrier for the collapse below.
          const parentKey = legacyStableEntityKeyOf(saved);
          if (parentKey) incomingStableKeys.add(parentKey);
        }
        const staleIds = [];
        if (!save._restoreStableEntityCarriers) save._restoreStableEntityCarriers = new Map();
        for (const e of state.entityList) {
          if (!e || e.id === state.playerId || e.isPlayer) continue;
          if (isRestoredCatalogStation(state, e)) continue;
          const persistent = (e.flags && e.flags.persistent) || (e.data && e.data.persistent) || hasCatalogWitness(e);
          const recordId = e.data && e.data.worldRecordId;
          const stableKey = stableEntityKeyOf(e);
          // The saved row is the truth for anything the player could have moved, damaged or
          // bound: a regenerated twin (flagged or not) is removed here and the envelope row
          // respawns the carrier with its saved body. Adopting the twin instead would skip the
          // saved row and reset a towed wreck or a convoy to its regenerated state on Continue.
          if (persistent || (recordId != null && incomingRecordIds.has(recordId))
            || (stableKey && incomingStableKeys.has(stableKey))) staleIds.push(e.id);
        }
        for (const id of staleIds) removeEntity(id, { immediate: true, reason: 'save_restore' });
        // Restored persistent asteroids do not arrive through promoteAsteroidFieldRock, so the
        // regenerated dormant field row would otherwise survive beside the envelope body and
        // promote a twin on a later approach. The envelope is authoritative: consume those rows
        // once, keyed by the same stable identity the live stale sweep uses.
        dropAsteroidFieldStableKeys(state, incomingStableKeys);
      }
    }
    const end = Math.min(savedList.length, startIndex + limit);
    // The batch is slice-bounded as well as count-bounded: each spawn pays clonePlain +
    // spawnEntity + the synchronous entity:spawned fan-out, so 16 station-size records can
    // exceed the restore driver's frame gate as one indivisible stretch. Always run at
    // least one spawn per call so the batch loop cannot spin.
    const sliceStart = nowMs();
    let spawnIndex = startIndex;
    for (; spawnIndex < end; spawnIndex++) {
      if (spawnIndex > startIndex && nowMs() - sliceStart >= RESTORE_YIELD_SLICE_MS) break;
      const saved = savedList[spawnIndex];
      if (!saved || typeof saved !== 'object') continue;
      const restoredStation = restoredCatalogStation(state, saved);
      if (restoredStation) {
        save._stampSavedRuntimeKeys?.(restoredStation, saved);
        // The restore stamp is load scaffolding: the saved row wins for the flag too.
        if (!restoredStation.flags || typeof restoredStation.flags !== 'object') restoredStation.flags = {};
        if (saved.flags?.persistent === true) restoredStation.flags.persistent = true;
        else if (saved.flags?.persistent === false) restoredStation.flags.persistent = false;
        else delete restoredStation.flags.persistent; stampCatalogWitness(restoredStation);
        if (entityIdRemap && saved.id != null) entityIdRemap.set(String(saved.id), restoredStation.id);
        continue;
      }
      const spec = clonePlain(saved);
      delete spec._isPlayer; delete spec.projectedWorldRecordId;
      // Wrong-typed numerics survive clonePlain — makeEntity copies spec fields verbatim.
      scrubRestoredNumericFields(spec);
      const starterRecordId = spec.data?.worldRecordId;
      const starterRecord = starterRecordId == null ? null : state.world?.records?.byId?.[starterRecordId];
      const starterMass = starterBuoySavedMass(spec, starterRecord);
      if (starterMass != null) {
        spec.mass = starterMass;
        spec.physicsBody.mass = starterMass;
      }
      // One live hull per worldRecordId: an envelope written by a leaking build can hold
      // several saved copies for one durable record — later copies collapse onto the first
      // respawned carrier and their saved ids still remap for referents (combat targets,
      // deployable owner/host refs). The record rematerialize is deferred separately via
      // state.restoreEnvelopeRecordIds, so the only carrier met here is an earlier copy.
      const recordId = spec.data && spec.data.worldRecordId;
      if (recordId != null) {
        const carrier = indexedWorldRecordEntity(state, recordId);
        if (carrier && carrier.id !== state.playerId) {
          if (!carrier.flags || typeof carrier.flags !== 'object') carrier.flags = {};
          // Persistent latches across copies: a later transient duplicate
          // must not downgrade the first carrier's durable mark (W5).
          if (saved.flags?.persistent === true) carrier.flags.persistent = true;
          save._stampSavedRuntimeKeys?.(carrier, saved);
          if (entityIdRemap && saved.id != null) entityIdRemap.set(String(saved.id), carrier.id);
          continue;
        }
      }
      // A payload the chunked rebuild already spawned sits at its saved id (POI cargo):
      // adopt that body instead of minting a second one at a fresh id.
      if (saved.type === 'payload' && Number.isSafeInteger(saved.id)) {
        const occupant = state.entities && state.entities.get(saved.id);
        // Never another saved crate that merely took this number earlier in the same pass:
        // adopting that one would overwrite it and lose this one.
        if (occupant && occupant.alive !== false && occupant.type === 'payload'
          && !save._restoredBodies?.has(occupant)
          && stableEntityKeyOf(occupant) === stableEntityKeyOf(saved)) {
          if (saved.pos && occupant.pos) {
            occupant.pos.set(saved.pos.x || 0, finiteY(saved.pos), saved.pos.z || 0);
            if (occupant.prevPos) occupant.prevPos.copy(occupant.pos);
          }
          if (saved.vel && occupant.vel) occupant.vel.set(saved.vel.x || 0, finiteY(saved.vel), saved.vel.z || 0);
          save._stampSavedRuntimeKeys?.(occupant, saved);
          if (entityIdRemap) entityIdRemap.set(String(saved.id), occupant.id);
          continue;
        }
      }
      // Reclaim the saved id when it is still free. entityList order at save time is not id
      // order (dead bodies leave swap-removed holes), so sequential re-allocation silently
      // permutes survivor ids and breaks save→load→continue state parity. The spawn helper
      // treats a positive spec.id as a reservation and falls back when it is taken.
      // A ledger placeholder row restored from the envelope is not a live occupant:
      // the saved row reclaims its id and later materialization overwrites the row.
      const reclaimableLedger = state.restoreReservedEntityIds instanceof Set
        && state.restoreReservedEntityIds.has(spec.id);
      if (!(Number.isSafeInteger(spec.id) && spec.id > 0 && spec.id < Number.MAX_SAFE_INTEGER
          && !(state.entities && state.entities.has(spec.id))
          && (!worldLedgerHoldsId(state.world, spec.id) || reclaimableLedger))) {
        delete spec.id;
      }
      const isProjectile = spec.type === 'projectile';
      // A restored gyre ball is transient too — it's a different type but the same
      // class of in-flight damage dealer, and the whole sim (snag/pull/suck guards,
      // sector regen wipe) relies on live bodies never carrying flags.persistent.
      const isGyreBall = !!(spec.data && spec.data.gyreLaunched);
      const isCapitalPlate = isDetachedCapitalPlate(spec);
      // A saved lane beacon or hauler is live lane furniture, not a durable actor.
      const isLaneBody = isLaneInfrastructureBody(spec);
      if (!isProjectile && !isGyreBall && (!Number.isFinite(spec.ttl) || spec.ttl <= 0)) spec.ttl = Infinity;
      // Transient bodies qualify afresh on every save without becoming permanent.
      const keepPersistent = saved.flags?.persistent === true && !isProjectile && !isGyreBall
        && !isCapitalPlate && !isLaneBody;
      spec.flags = Object.assign({}, spec.flags, { noInterp: true });
      if (keepPersistent) spec.flags.persistent = true;
      else if (saved.flags?.persistent === false) spec.flags.persistent = false;
      else delete spec.flags.persistent;
      // A saved hostile constraint owner is included by its live attachment, not promoted to a durable actor.
      if(batch?.transientCeresOwners?.has(String(saved.id))&&saved.flags?.persistent!==true)delete spec.flags.persistent;
      if (isProjectile && entityIdRemap) {
        const mappedOwner = spec.ownerId != null ? entityIdRemap.get(String(spec.ownerId)) : null;
        if (mappedOwner != null) spec.ownerId = mappedOwner;
        const target = spec.data && spec.data.targetId;
        if (target != null) {
          const mappedTarget = entityIdRemap.get(String(target));
          if (mappedTarget != null) spec.data.targetId = mappedTarget;
        }
      }
      // Stable identity names one world thing, not a generation of copies. Envelopes written
      // before the dormant-row consume fix can already carry duplicate generations; collapse
      // them onto the first restored carrier while preserving their id remap for references.
      const stableKey = stableEntityKeyOf(spec) || spec.stableEntityKey;
      if (stableKey) {
        if (!save._restoreStableEntityCarriers) save._restoreStableEntityCarriers = new Map();
        const carrier = save._restoreStableEntityCarriers.get(stableKey);
        if (carrier && state.entities.get(carrier.id) === carrier) {
          save._stampSavedRuntimeKeys?.(carrier, saved);
          if (entityIdRemap && saved.id != null) entityIdRemap.set(String(saved.id), carrier.id);
          continue;
        }
      }
      const savedActivity = spec.activity;
      delete spec.activity;
      const e = save.helpers.spawnEntity(spec);
      (save._restoredBodies ||= new WeakSet()).add(e);
      // Ordinary spawns construct planar vectors. Restore the saved vertical
      // components before the first native sync, including interpolation history.
      if (Number.isFinite(spec.pos?.y)) e.prevPos.y = e.pos.y = spec.pos.y;
      if (Number.isFinite(spec.vel?.y)) e.vel.y = spec.vel.y;
      attachSavedActivity(e, savedActivity);
      bindRestoredCatalogStation(state, saved, e); if (isRestoredCatalogStation(state, e)) stampCatalogWitness(e);
      save._stampSavedRuntimeKeys?.(e, saved);
      state.nextEntityId = Math.max(state.nextEntityId, e.id + 1);
      if (stableKey) {
        if (!save._restoreStableEntityCarriers) save._restoreStableEntityCarriers = new Map();
        save._restoreStableEntityCarriers.set(stableKey, e);
      }
      if (entityIdRemap && saved.id != null) entityIdRemap.set(String(saved.id), e.id);
    }
    return spawnIndex;
  }

export function attachSavedActivity(entity, savedActivity) {
  if (!entity || !savedActivity || typeof savedActivity !== 'object') return;
  Object.defineProperty(entity, 'activity', {
    value: savedActivity,
    writable: true,
    configurable: true,
    enumerable: false,
  });
}
