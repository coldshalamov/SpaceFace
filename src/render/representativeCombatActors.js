// Packet membership and structural births can arrive in either order. Keep retired
// packet lives masked until the same numeric ID appears with a newer occupant.
import { representativeCombatRecipeForEntity } from '../runtime/representativeCombatActors.js';
import { RESIDENCY_HELD } from './residencyManager.js';
import { clearEntityMeshReference } from './entityMeshReference.js';
import { applyPlanarBodyTurn } from './snapshotFence.js';

const ledgers = new WeakMap();
// Recipe membership per structural life: the recipe selector reads only spawn-time identity
// (hull, roster id, cohort, stowaway flag), so one answer per entity object and occupant life.
const recipeMembership = new WeakMap();

function swarmShipHasRecipe(entity) {
  const cached = recipeMembership.get(entity);
  if (cached && cached.generation === entity.occupantGeneration) return cached.has;
  const has = representativeCombatRecipeForEntity(entity) != null;
  recipeMembership.set(entity, { generation: entity.occupantGeneration, has });
  return has;
}

function structuralHandbackTarget(state, actor) {
  const structural = state.entities?.get(actor.id);
  if (!structural || structural.alive === false) return null;
  if (structural.occupantGeneration > actor.occupantGeneration) return structural;
  if (structural.occupantGeneration !== actor.occupantGeneration) return null;
  const view = state.render.combatActors;
  const marker = view.handbackPoses?.get(actor.id);
  if (Number.isSafeInteger(marker?.handbackVisualRevision)) {
    return view.coversStructuralHandback?.(structural, marker.handbackVisualRevision) ? structural : null;
  }
  if (!representativeCombatRecipeForEntity(structural)) return structural;
  return null;
}

export function representativeActorForId(state, id) {
  const view = state?.render?.combatActors;
  if (view?.active !== true) return null;
  const actor = view.entities.get(id);
  if (actor && view.owns(id, actor.occupantGeneration)) return actor;
  const ledger = ledgers.get(state);
  const previous = ledger?.epoch === view?.epoch ? ledger?.bound.get(id) : null;
  if (previous && view.handedBack?.(id, previous.occupantGeneration, previous.birthTick)
      && !structuralHandbackTarget(state, previous)) return previous;
  return null;
}

export function representativePlayer(state) {
  const view = state?.render?.combatActors;
  if (view?.active !== true) return null;
  const player = representativeActorForId(state, state.playerId);
  if (player?.isPlayer) return player;
  for (const actor of view.entities.values()) {
    if (actor.isPlayer && view.owns(actor.id, actor.occupantGeneration)) return actor;
  }
  const ledger = ledgers.get(state);
  if (ledger) {
    for (const actor of ledger.bound.values()) {
      if (actor.isPlayer && representativeActorForId(state, actor.id) === actor) return actor;
    }
  }
  return null;
}

export function structuralActorIsSuperseded(state, entity) {
  if (!entity || state?.render?.combatActors?.active !== true) return false;
  if (representativeActorForId(state, entity.id)) return true;
  // In a Swarm run every ship that has a representative recipe is packet-owned from birth (the
  // worker fills a packet row for each one, src/runtime/representativeCombatActors.js). Treat the
  // structural mirror as superseded before its first row lands too; otherwise the legacy mesh
  // queue races the packet and spends the pop-in window composing a direct hull the packet owner
  // immediately replaces. That race is what drew freight stowaways (team 2, not hostiles) late.
  if (state?.run?.kind === 'survival' && entity.type === 'ship' && entity.isPlayer !== true
      && swarmShipHasRecipe(entity)) return true;
  const ledger = ledgers.get(state);
  const retiredLife = ledger && ledger.admission === state.render.admissionRunGeneration
    ? ledger.retired.get(entity.id) : null;
  return retiredLife != null && Number.isSafeInteger(entity.occupantGeneration)
    && entity.occupantGeneration <= retiredLife;
}

export function syncRepresentativeCombatActors(state, owner) {
  const view = state?.render?.combatActors;
  let ledger = ledgers.get(state);
  if (view?.active !== true) {
    if (ledger) {
      const finished = ledger.admission !== state.render.admissionRunGeneration;
      for (const actor of ledger.bound.values()) owner._retireRepresentativeActor(actor, finished);
      ledgers.delete(state);
    }
    return;
  }
  if (ledger && (ledger.epoch !== view.epoch || ledger.admission !== state.render.admissionRunGeneration)) {
    ledger.retired.clear();
    const sameAdmission = ledger.view === view
      && ledger.admission === state.render.admissionRunGeneration
      && ledger.context === state.contextRestoreSeq
      && owner._contextLost !== true && owner._contextRecovery?.pending !== true;
    for (const actor of ledger.bound.values()) {
      const id = actor.id;
      const next = sameAdmission ? view.entities.get(id) : null;
      const mesh = actor.mesh;
      const data = mesh?.userData;
      if (next?.visualRecipe && data && view.owns(id, next.occupantGeneration)
          && next.occupantGeneration === actor.occupantGeneration && next.birthTick === actor.birthTick
          && next.visualRecipe === actor.visualRecipe && next.appearanceRevision === actor.appearanceRevision
          && next.radius === actor.radius
          && mesh.parent === owner.scene && owner._meshes.get(id) === mesh
          && data.combatActorEpoch === ledger.epoch && data.boundCombatActorRecipeKey === next.visualRecipe.key
          && data.authoredAssetState === 'authored' && data.geometryPending !== true
          && data.pipelinesPending !== true && data.authoredPending !== true && data[RESIDENCY_HELD] !== true) {
        // A sector change can rotate the packet while this exact authored body
        // stays live. Hand the slot to the incoming row without removing its root.
        owner._presentationWorld.unbindMesh(id, mesh);
        clearEntityMeshReference(actor, mesh);
        continue;
      }
      if (sameAdmission) ledger.retired.set(id, actor.occupantGeneration);
      owner._retireRepresentativeActor(actor, true);
    }
    ledger.bound.clear();
    ledger.rosterRevision = null;
    ledger.epoch = view.epoch;
    ledger.view = view;
    ledger.admission = state.render.admissionRunGeneration;
    ledger.context = state.contextRestoreSeq;
  }
  if (!ledger) {
    ledger = { epoch: view.epoch, view, admission: state.render.admissionRunGeneration,
      context: state.contextRestoreSeq, bound: new Map(), retired: new Map() };
    ledgers.set(state, ledger);
  }
  // Pose-only commits retain the exact actor objects. Mesh readiness, visibility
  // and position can still change every frame, so only skip membership reconciliation.
  const revision = view.rosterRevision;
  if (revision != null && ledger.view === view && ledger.rosterRevision === revision
      && ledger.bound.size === view.entities.size && !view.handbackPoses?.size) {
    for (const actor of view.entities.values()) owner._ensureRepresentativeActor(actor);
    return;
  }
  // The facade already chose between this marker and any strictly newer legacy
  // pose. Reassert that choice after the renderer applies the legacy table.
  const world = owner._presentationWorld;
  if (world && view.handbackPoses?.size) {
    for (const actor of view.handbackPoses.values()) {
      const structural = state.entities?.get(actor.id);
      if (structural?.occupantGeneration !== actor.occupantGeneration || structural.alive === false) continue;
      const slot = world.getSlotForEntityId(actor.id);
      if (slot !== undefined && world.entityRefs[slot] === structural) {
        world.refreshVisibleEntity(slot, structural);
      }
    }
  }
  for (const actor of ledger.bound.values()) {
    const id = actor.id;
    if (view.owns(id, actor.occupantGeneration)) continue;
    if (view.handedBack?.(id, actor.occupantGeneration, actor.birthTick)) {
      const structural = structuralHandbackTarget(state, actor);
      if (!structural) {
        owner._ensureRepresentativeActor(actor);
        continue;
      }
      ledger.bound.delete(id);
      owner._handBackRepresentativeActor(actor, structural);
      continue;
    }
    ledger.bound.delete(id);
    ledger.retired.set(id, actor.occupantGeneration);
    owner._retireRepresentativeActor(actor, true);
  }
  for (const actor of view.entities.values()) {
    const id = actor.id;
    if (!view.owns(id, actor.occupantGeneration)) continue;
    ledger.bound.set(id, actor);
    owner._ensureRepresentativeActor(actor);
  }
  ledger.rosterRevision = revision;
}

export function applyRepresentativeActorPose(mesh, actor, origin) {
  if (!mesh || !actor?.pos || !origin) return false;
  mesh.position.set(actor.pos.x - origin.x, (actor.pos.y || 0) - (origin.y || 0), actor.pos.z - origin.z);
  if (actor.type === 'asteroid' && actor.data?.swarmArenaDebris && actor.data.substance === 'ice'
      && mesh.userData.authoredGeologySkin === true && mesh.userData.placeTargetRadius > 0
      && actor.radius > 0 && Number.isFinite(actor.radius)) {
    const seatingScale = mesh.userData.swarmIceSeatingScale ??= mesh.scale.clone();
    mesh.scale.copy(seatingScale).multiplyScalar(actor.radius / mesh.userData.placeTargetRadius);
  }
  // A thrown ship's picture carries the integrated spin and its recovery.
  // Keep the actor samples intact for interpolation and the return to flight.
  const tilt = actor.presentation?.tumble;
  const falling = tilt && (tilt.mode === 'tumbling' || tilt.mode === 'drifting' || tilt.recovering)
    && !actor.isPlayer && !actor.flags?.docked && actor.alive !== false;
  applyPlanarBodyTurn(mesh, actor.rot || 0,
    falling && Number.isFinite(tilt.bank) ? tilt.bank : actor.bank || 0,
    falling && Number.isFinite(tilt.pitch) ? tilt.pitch : actor.pitch || 0);
  return true;
}
