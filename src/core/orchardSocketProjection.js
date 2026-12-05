import { ANVIL_ORCHARD, normalizeOrchardRecord, orchardPhase } from '../data/anvilOrchard.js';
import { isOrchardFrame } from '../data/anvilOrchardIdentity.js';
import { worldSiteManifestById } from '../data/worldSiteManifests.js';

// A valid authored site component takes precedence over Orchard sockets.
export function readAuthoredSiteComponentBinding(state, entity) {
  const data = entity && entity.data || {};
  const siteId = data.worldSiteId;
  const componentId = data.worldSiteComponentId;
  if (!siteId || !componentId) return null;
  const record = state && state.sites && state.sites.worldById && state.sites.worldById[siteId];
  if (!record || record.worldObjectId !== siteId && record.manifestId !== siteId) return null;
  const manifest = worldSiteManifestById(record.manifestId || siteId);
  if (!manifest) return null;
  const def = manifest.components.find((component) => component.id === componentId);
  const live = record.components && record.components[componentId];
  if (!def || !live) return null;
  return { data, siteId, componentId, record, manifest, def, live };
}

// Project the finite Orchard ledger without querying player-specific feed eligibility.
export function projectOrchardSockets(state, entity) {
  if (!isOrchardFrame(entity)) return null;
  const row = normalizeOrchardRecord(state && state.sites && state.sites.anvilOrchard);
  if (!row) return [];
  const phase = orchardPhase(row, state && state.tick);
  return row.sockets.map((slot, socket) => {
    const lot = slot.lotId && row.lots.find((candidate) => candidate.id === slot.lotId);
    const opening = slot.status === 'releasing'
      && slot.handoff === 'fixed'
      && ['opening', 'open'].includes(slot.operation);
    const stowed = slot.status === 'stowed'
      && slot.operation === 'closed'
      && slot.progress === 0
      && slot.handoff === 'fixed'
      && !!lot;
    const phaseReady = phase && phase.phase === 'calm';
    let inactiveReason = null;
    if (row.frameStatus !== 'intact') inactiveReason = 'frame-destroyed';
    else if (!phaseReady) inactiveReason = 'phase-ineligible';
    else if (!stowed && !opening) inactiveReason = slot.status === 'empty' ? 'empty-socket' : 'already-released';
    return {
      componentId: `orchard_socket_${socket}`,
      socket,
      slot,
      lot,
      phase: phase && phase.phase || null,
      active: !!(phaseReady && row.frameStatus === 'intact' && (stowed || opening)),
      inactiveReason,
    };
  });
}
