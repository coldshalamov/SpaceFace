import { entityIndexObject } from '../core/entityIndexRead.js';
import { combatEventPosition } from './combatEventPosition.js';
import { entityIndexFresh } from '../core/entityQuery.js';
import { isFurnaceOwnedLot } from '../missions/furnaceWorksite.js';
// src/combat/industrialBeam.js — PQ-016 Contextual Industrial Beam Verb Resolver & Handlers
// Pure module & single-writer helper for industrial beam verbs (cut, extract, repair, transfer) and payload lifecycle.

import { removeCargo, addCargo } from '../systems/cargo.js';
import { allocateEntityId, makeEntity, clearEntityRuntime, occupantGenerationOf } from '../core/entity.js';

export function resolveBeamVerb(descriptor, toolState = {}) {
  const mode = toolState.mode || 'auto';
  
  if (!descriptor || descriptor.alive === false) {
    return { verb: mode === 'auto' ? 'extract' : mode, ok: false, reason: 'not-alive', receiverHints: null };
  }

  // 1. Determine target verb
  let verb = mode;
  if (mode === 'auto') {
    if (toolState.receiver && toolState.receiver.type) {
      verb = 'transfer';
    } else if (isRepairOnlyTarget(descriptor)) {
      verb = 'repair';
    } else if (hasCuttableComponent(descriptor, toolState.selectedComponentId)) {
      verb = 'cut';
    } else {
      verb = 'extract';
    }
  }

  // 2. Validate targeted verb
  switch (verb) {
    case 'cut': {
      const compId = toolState.selectedComponentId;
      const isCuttable = hasCuttableComponent(descriptor, compId);
      if (!isCuttable) {
        return { verb: 'cut', ok: false, reason: 'no-cuttable-component', receiverHints: null };
      }
      return { verb: 'cut', ok: true, reason: null, componentId: compId || null, receiverHints: null };
    }

    case 'extract': {
      // CRITICAL: No silent extract on repair-only target
      if (isRepairOnlyTarget(descriptor)) {
        return { verb: 'extract', ok: false, reason: 'wrong-type', receiverHints: null };
      }
      const caps = descriptor.capabilities || {};
      const type = descriptor.type;
      const isExtractableType = type === 'asteroid' || type === 'wreck' || caps.mineable || caps.beamExtractable;
      if (!isExtractableType) {
        return { verb: 'extract', ok: false, reason: 'wrong-type', receiverHints: null };
      }
      
      const d = descriptor.data || {};
      if (d.respawnAt != null || descriptor.minedOut) {
        return { verb: 'extract', ok: false, reason: 'mined-out', receiverHints: null };
      }
      if (d.siteAnchored || descriptor.siteAnchored) {
        return { verb: 'extract', ok: false, reason: 'beam-locked', receiverHints: null };
      }
      return { verb: 'extract', ok: true, reason: null, receiverHints: null };
    }

    case 'repair': {
      if (descriptor.type === 'asteroid' || descriptor.wreckLike) {
        return { verb: 'repair', ok: false, reason: 'wrong-type', receiverHints: null };
      }
      const isDamaged = checkIsDamaged(descriptor);
      if (!isDamaged) {
        return { verb: 'repair', ok: false, reason: 'hull-intact', receiverHints: null };
      }
      const credits = typeof toolState.credits === 'number' ? toolState.credits : 0;
      const cargo = toolState.cargo || {};
      const hasScrap = (toolState.repairScrapUnits ?? cargo.cmdty_scrap_metal ?? 0) >= 1;
      const reserve = toolState.repairReserveHp;
      const hasReserve = Number.isFinite(reserve) && reserve > 0 && reserve <= 20;
      if (credits <= 0 && !hasScrap && !hasReserve) {
        return { verb: 'repair', ok: false, reason: 'insufficient-resources', receiverHints: null };
      }
      return {
        verb: 'repair',
        ok: true,
        reason: null,
        componentId: selectedDamagedSubsystemId(descriptor, toolState.selectedComponentId),
        receiverHints: null,
      };
    }

    case 'transfer': {
      const rx = toolState.receiver;
      if (!rx || !rx.type || rx.type === 'wingman' || (descriptor && descriptor.data && descriptor.data.isWingman)) {
        return { verb: 'transfer', ok: false, reason: 'invalid-receiver', receiverHints: null };
      }
      const cargo = toolState.cargo || {};
      const totalQty = Object.values(cargo).reduce((a, b) => a + (Number(b) || 0), 0);
      if (totalQty <= 0) {
        return { verb: 'transfer', ok: false, reason: 'no-cargo', receiverHints: null };
      }
      return {
        verb: 'transfer',
        ok: true,
        reason: null,
        receiverHints: {
          type: rx.type,
          siteId: rx.siteId || null,
          machineId: rx.machineId || null,
          bodyId: rx.bodyId || null
        }
      };
    }

    default:
      return { verb, ok: false, reason: 'wrong-type', receiverHints: null };
  }
}

function isRepairOnlyTarget(descriptor) {
  if (!descriptor) return false;
  const type = descriptor.type;
  if (type === 'asteroid' || descriptor.wreckLike || type === 'wreck') return false;
  return type === 'ship' || type === 'drone' || type === 'station';
}

function hasCuttableComponent(descriptor, selectedComponentId) {
  if (!descriptor) return false;
  const comps = descriptor.components || [];
  if (selectedComponentId) {
    const matched = comps.find((c) => c.componentId === selectedComponentId);
    if (matched) return true;
  }
  if (descriptor.wreckLike || descriptor.type === 'wreck') return true;
  return comps.some((c) => c.kind === 'weakpoint' || c.kind === 'subsystem');
}

function checkIsDamaged(descriptor) {
  if (!descriptor) return false;
  const comps = descriptor.components || [];
  let checkedAny = false;
  for (const c of comps) {
    if (c.kind === 'subsystem') {
      checkedAny = true;
      if (c.destroyed || c.damaged) return true;
    }
  }
  let hasHullOrArmor = false;
  if (typeof descriptor.hull === 'number' && typeof descriptor.hullMax === 'number') {
    hasHullOrArmor = true;
    if (descriptor.hull < descriptor.hullMax) return true;
  }
  if (typeof descriptor.armorHp === 'number' && typeof descriptor.armorMax === 'number') {
    hasHullOrArmor = true;
    if (descriptor.armorHp < descriptor.armorMax) return true;
  }
  if (checkedAny || hasHullOrArmor) return false;
  return false;
}

function selectedDamagedSubsystemId(descriptor, selectedComponentId) {
  if (!selectedComponentId) return null;
  const components = descriptor && Array.isArray(descriptor.components) ? descriptor.components : [];
  const selected = components.find((component) => component && component.componentId === selectedComponentId);
  if (!selected || selected.kind !== 'subsystem') return null;
  const healthDamaged = Number.isFinite(selected.health) && Number.isFinite(selected.maxHealth)
    && selected.health < selected.maxHealth;
  return selected.destroyed || selected.damaged || healthDamaged ? selected.componentId : null;
}

// -----------------------------------------------------------------------------
// Payload Entity Factory (Ruling 2 & 6)
// Physical entity class 'payload' with stamped ownership & contents metadata.
// -----------------------------------------------------------------------------
export function spawnPayloadEntity(state, spec = {}, helpers = null) {
  if (hasCanonicalEntityLifecycle(state)
    && (!helpers || typeof helpers.spawnEntity !== 'function')) {
    throw new Error('industrial payload spawn requires canonical helpers.spawnEntity');
  }
  const radius = Math.max(3, Math.min(25, Number(spec.radius) || 8)); // host-relative radius
  const mass = Math.max(20, Number(spec.mass) || radius * 12);
  const ownerId = spec.ownerId != null ? spec.ownerId : (state.playerId || null);
  const factionId = spec.factionId || 'player';

  const payloadSpec = {
    type: 'payload',
    alive: true,
    collides: true,
    radius,
    mass,
    pos: spec.pos ? combatEventPosition(spec.pos) : { x: 0, z: 0 },
    vel: spec.vel ? combatEventPosition(spec.vel) : { x: 0, z: 0 },
    // Authored physicsBody (e.g. contents-derived mass for jettisoned cargo) is adopted
    // verbatim by ensurePhysicsBodySpec; unspecified payload classes keep volumetric mass.
    physicsBody: spec.physicsBody && typeof spec.physicsBody === 'object' ? { ...spec.physicsBody } : undefined,
    hull: Number.isFinite(spec.hull) ? spec.hull : 100,
    hullMax: Number.isFinite(spec.hullMax) ? spec.hullMax : 100,
    // D207: sector ownership rides the body when the caller names one — unstamped payloads
    // survive residency teardown invisible to the scoped despawn/durable-capture readers.
    ...(spec.homeSectorId != null ? { homeSectorId: spec.homeSectorId } : {}),
    data: {
      kind: 'payload',
      payloadType: spec.payloadType || 'cut_panel',
      salvagePool: spec.salvagePool ? { ...spec.salvagePool } : { cmdty_scrap_metal: 4 },
      ownerId,
      factionId,
      ownership: { ownerId, factionId },
      worldRecordId: spec.worldRecordId || null,
      transientSector: spec.transientSector !== false, // despawns on sector transition if transient
      ...(spec.homeSectorId != null
        ? { homeSectorId: spec.homeSectorId, sectorId: spec.sectorId != null ? spec.sectorId : spec.homeSectorId }
        : {}),
    },
  };

  // Live systems pass the core helper explicitly so spawn admission, indexing, presentation, and
  // the entity:spawned event remain one canonical lifecycle transaction. Minimal compatibility
  // harnesses without a runtime context retain the historical map/list-only fallback below.
  if (helpers && typeof helpers.spawnEntity === 'function') {
    return helpers.spawnEntity(payloadSpec);
  }

  const nextId = allocateEntityId(state);
  const payloadEntity = makeEntity({ id: nextId, ...payloadSpec }, state.transforms);

  if (state.entities && typeof state.entities.set === 'function') {
    state.entities.set(payloadEntity.id, payloadEntity);
  }
  if (Array.isArray(state.entityList)) {
    state.entityList.push(payloadEntity);
  }

  return payloadEntity;
}

// -----------------------------------------------------------------------------
// Sector Transition Despawn Policy for Payloads (Ruling 6)
// Despawns un-anchored transient payloads on sector transition while preserving
// anchored/saved payloads.
// -----------------------------------------------------------------------------
// An omitted boundary preserves immediate legacy/helper cleanup. Production event
// consumers always pass their event: missing or invalid proof must not delete bodies.
export function handlePayloadSectorTransition(state, helpers = null, boundary = undefined) {
  if (!state || !state.entities || !state.entities.values) return 0;
  const scoped = boundary !== undefined;
  const cutoff = boundary?.payloadGenerationCutoff;
  if (scoped && (!Number.isSafeInteger(boundary?.enterEpoch) || boundary.enterEpoch < 1
    || boundary.enterEpoch !== state.world?.enterSerial
    || !Number.isSafeInteger(cutoff) || cutoff < 1
    || !Number.isSafeInteger(state.nextOccupantGeneration)
    || cutoff > state.nextOccupantGeneration)) return 0;
  if (hasCanonicalEntityLifecycle(state)
    && (!helpers || typeof helpers.removeEntity !== 'function')) {
    throw new Error('industrial payload cleanup requires canonical helpers.removeEntity');
  }
  let removed = 0;
  const removeEntity = helpers && typeof helpers.removeEntity === 'function'
    ? helpers.removeEntity
    : null;
  // Canonical removal mutates the Map, so walk a snapshot. When the payload lane provably
  // covers the Map, copy that lane (dead rows stay in it until core sweeps/removes them);
  // otherwise fall back to the exact Map snapshot, which also keeps any unindexed row.
  const index = state.entityIndex;
  const snapshot = entityIndexFresh(state) && Array.isArray(index.payloads)
    && state.entities instanceof Map && index._indexedIds instanceof Set
    && state.entities.size === index._indexedIds.size
    ? index.payloads.slice()
    : Array.from(state.entities.values());
  for (const entity of snapshot) {
    // Canonical removal can synchronously re-enter a reset or recycle another row.
    // Revalidate ownership against the live map before acting on the snapshot.
    if (scoped && boundary.enterEpoch !== state.world?.enterSerial) break;
    if (scoped && state.entities.get(entity.id) !== entity) continue;
    if (entity.type === 'payload' && entity.data) {
      if (scoped) {
        const generation = occupantGenerationOf(entity);
        if (!Number.isSafeInteger(generation) || generation < 1 || generation >= cutoff) continue;
      }
      // Respect authored durable payload lifetime markers; saved persistent bodies
      // must not lose custody to a late sector-enter listener.
      // Default industrial scraps remain transient; malformed truthy strings do not
      // opt in. This does not scope delayed cleanup of newly spawned transient bodies.
      if (entity.flags?.persistent === true || entity.flags?.missionPinned === true
        || entity.data.persistent === true || entity.data.missionPinned === true
        || entity.data.transientSector === false) continue;
      // Anchored or worldRecord payloads survive sector transition
      if (entity.data.anchored || entity.data.worldRecordId != null) continue;
      // Active tethered payload survives sector transition if tethered by player
      if (state.player && state.player.tether && state.player.tether.targetId === entity.id) continue;

      if (removeEntity) {
        if (removeEntity(entity.id, {
          immediate: true,
          reason: 'payload_sector_transition',
        })) removed++;
        continue;
      }

      // Minimal compatibility harnesses without a runtime context retain the historical
      // map/list-only cleanup; the live path above always uses core's canonical removal helper.
      entity.alive = false;
      clearEntityRuntime(entity);
      if (typeof state.entities.delete === 'function') state.entities.delete(entity.id);
      if (Array.isArray(state.entityList)) {
        const idx = state.entityList.findIndex((row) => row && row.id === entity.id);
        if (idx >= 0) state.entityList.splice(idx, 1);
      }
      removed++;
    }
  }
  return removed;
}

function hasCanonicalEntityLifecycle(state) {
  return !!entityIndexObject(state);
}

// Presentation cue IDs mapping per verb (Ruling 7)
export const BEAM_CUE_IDS = Object.freeze({
  cut: 'industrial.beam.cut',
  extract: 'industrial.beam.extract',
  repair: 'industrial.beam.repair',
  transfer: 'industrial.beam.transfer',
});

export default {
  resolveBeamVerb,
  spawnPayloadEntity,
  handlePayloadSectorTransition,
  BEAM_CUE_IDS,
};
