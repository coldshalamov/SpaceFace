// Shared component lookup for the input fold, targeting and HUD. No action dispatch or scanner state.
import { COMBAT_PROFILE_BY_ID, SUBSYSTEM_BY_ID, DEFAULT_COMBAT_PROFILE_BY_TYPE } from '../data/combatDefs.js';
import { actionForWreck } from '../data/salvageActions.js';
import { projectOrchardSockets, readAuthoredSiteComponentBinding, readPlayerOrchardFeed } from './orchardSocketProjection.js';
import { worldSiteOperationReadiness } from './worldSiteReadiness.js';
import { ANVIL_ORCHARD } from '../data/anvilOrchard.js';
import { COMPONENT_KINDS, COMPONENT_KIND_VERB, stableEntityKey } from '../data/interactionDescriptorCatalog.js';

// ---- wreck-like predicate (mirrors scanner isWreckLike so 'contact'/'salvage' agree with the HUD)
export function isWreckLikeEntity(entity) {
  if (!entity) return false;
  const data = entity.data || {};
  return entity.type === 'wreck'
    || data.poiType === 'wreck' || data.kind === 'wreck' || data.kind === 'derelict' || data.salvage === true;
}

// ---------------------------------------------------------------------------------------------
// Component enumeration. Components are catalogued from EXISTING truth and keyed as
// (stableEntityKey, componentId). Combat subsystems are serviced by DAMAGE; a wreck's salvage
// weak-point/action is serviced by SALVAGE. Site machines are reflect-only (owned by asteroidSites).
// ---------------------------------------------------------------------------------------------
function profileForEntity(entity) {
  if (!entity) return null;
  const id = (entity.data && entity.data.combatProfileId) || DEFAULT_COMBAT_PROFILE_BY_TYPE[entity.type];
  return id ? COMBAT_PROFILE_BY_ID.get(id) || null : null;
}

function subsystemLabel(def, id) {
  const tag = def && Array.isArray(def.tags) && def.tags[0];
  const base = tag || String(id || '').replace(/^subsystem_/, '');
  return String(base).replace(/_/g, ' ').toUpperCase();
}

/**
 * List the components a player can sub-select on this entity, in a STABLE deterministic order.
 * @returns {Array<{componentId, kind, verb, label, key, live?}>}
 */
export function listComponents(state, entity) {
  return componentsFor(state, entity, null);
}

// The input fold revalidates a selected part on each turn. Project only that
// part, keeping the same precedence as the ordered list the HUD displays.
export function describeComponent(state, entity, id) {
  return id == null ? null : componentsFor(state, entity, id);
}

function componentsFor(state, entity, id) {
  const all = id === null;
  if (!entity) return all ? [] : null;
  const key = stableEntityKey(entity);

  const authoredSiteComponent = siteComponentForEntity(state, entity, key);
  if (authoredSiteComponent) return all ? [authoredSiteComponent]
    : authoredSiteComponent.componentId === id ? authoredSiteComponent : null;

  const sockets = projectOrchardSockets(state, entity);
  if (sockets) {
    if (all) return sockets.map(row => orchardComponent(state, entity, key, row));
    const row = sockets.find(socket => socket.componentId === id);
    return row ? orchardComponent(state, entity, key, row) : null;
  }

  const out = all ? [] : null;

  // Combat subsystems (ship / drone / station) — the DAMAGE-serviced components.
  const profile = profileForEntity(entity);
  const subsystemIds = (profile && Array.isArray(profile.subsystemIds)) ? profile.subsystemIds : [];
  const runtime = liveCombatRuntime(state, entity);
  for (const sid of subsystemIds) {
    if (!all && sid !== id) continue;
    const def = SUBSYSTEM_BY_ID.get(sid);
    const liveSub = runtime && runtime.subsystems ? runtime.subsystems[sid] : null;
    const part = {
      componentId: sid,
      kind: COMPONENT_KINDS.SUBSYSTEM,
      verb: COMPONENT_KIND_VERB.subsystem, // 'damage'
      label: subsystemLabel(def, sid),
      key: `${key}::${sid}`,
      destroyed: !!(liveSub && liveSub.destroyed),
      live: !!liveSub,
    };
    if (!all) return part;
    out.push(part);
  }

  // Wreck salvage weak-point / action — the SALVAGE-serviced component.
  if (isWreckLikeEntity(entity)) {
    const action = actionForWreck(entity);
    if (action && (all || id === action.id)) {
      const part = {
        componentId: action.id,
        kind: COMPONENT_KINDS.WEAKPOINT,
        verb: COMPONENT_KIND_VERB.weakpoint, // 'salvage'
        label: action.label || action.verb || 'Salvage Point',
        key: `${key}::${action.id}`,
        unstable: !!action.unstable,
        live: true,
      };
      if (!all) return part;
      out.push(part);
    }
  }

  return out;
}

function siteComponentForEntity(state, entity, stableKey) {
  const binding = readAuthoredSiteComponentBinding(state, entity);
  if (!binding) return null;
  const { data, siteId, componentId, record, manifest, def, live } = binding;
  const readiness = worldSiteOperationReadiness(manifest, record, componentId);
  const operation = readiness.operation;
  const inactiveReason = operation ? null : readiness.reason;
  const workApplied = operation ? Math.max(0, Number(live.progress && live.progress[operation.id]) || 0) : 0;
  const workThreshold = operation && Number.isFinite(operation.threshold) ? operation.threshold : null;
  return {
    componentId,
    kind: def.kind || COMPONENT_KINDS.MACHINE,
    verb: operation && operation.verb || null,
    operationId: operation && operation.id || null,
    label: def.label || componentId,
    key: `${stableKey}::${componentId}`,
    status: live.status,
    siteId,
    payloadId: operation && operation.payloadId || null,
    receiverId: operation && operation.receiverId || null,
    active: !!operation,
    inactiveReason,
    workApplied,
    workThreshold,
    workRemaining: workThreshold == null ? null : Math.max(0, workThreshold - workApplied),
    presentationOwnerWorldRecordId: data.presentationOwnerWorldRecordId || `${manifest.worldObjectId}/root`,
    live: true,
  };
}

// The Orchard's three physical pod sockets are ordinary selectable components on the admitted
// authored frame. Their display is a pure projection of the saveable finite ledger; neither
// enumeration nor selection writes a motor request, changes weather, or reserves the pod.
function orchardComponent(state, entity, stableKey, { componentId, socket, slot, lot, phase, active, inactiveReason }) {
  const feed = readPlayerOrchardFeed(state, entity, socket);
  const statusLabel = inactiveReason === 'phase-ineligible'
    ? `${slot.status} · ${phase || 'unavailable'}`
    : slot.status;
  return {
    componentId,
    kind: COMPONENT_KINDS.MACHINE,
    verb: COMPONENT_KIND_VERB.machine,
    operationId: 'release',
    label: `POD SOCKET ${socket + 1} · ${String(statusLabel).toUpperCase()}`,
    key: `${stableKey}::${componentId}`,
    socket,
    siteId: ANVIL_ORCHARD.id,
    status: slot.status,
    cycle: slot.cycle,
    lotId: slot.lotId,
    units: lot ? lot.units : 0,
    operation: slot.operation,
    workApplied: slot.progress,
    workThreshold: ANVIL_ORCHARD.openingSteps,
    workRemaining: Math.max(0, ANVIL_ORCHARD.openingSteps - slot.progress),
    handoff: slot.handoff,
    phase,
    active,
    inactiveReason,
    feedEligible: feed.eligible,
    feedReason: feed.reason,
    feedMode: state.planet?.player?.collectorOn === true,
    contributor: lot?.contributor || 'worker',
    live: true,
  };
}

function liveCombatRuntime(state, entity) {
  const combat = state && state.combat;
  if (!combat || !combat.entities || entity == null || entity.id == null) return null;
  return combat.entities[String(entity.id)] || null;
}
