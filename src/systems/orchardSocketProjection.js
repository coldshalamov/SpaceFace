import { ANVIL_ORCHARD, normalizeOrchardRecord, orchardPhase } from '../data/anvilOrchard.js';
import { isOrchardFrame } from '../data/anvilOrchardIdentity.js';
import { worldSiteManifestById } from '../data/worldSiteManifests.js';

import { PLANET_SITE } from '../data/planets.js';
import { beamRangeFor, isBeamTargetEligible } from './miningBeamTargetingRead.js';

// Public, bounded facts for the socket UI and the simulation gate. Native frame/body authority
// remains with environmentalMachinery; this readout never grants a pod by itself.
export function readPlayerOrchardFeed(state, frame, socket) {
  const row = normalizeOrchardRecord(state?.sites?.anvilOrchard);
  const slot = row?.sockets?.[socket], lot = slot?.lotId && row.lots.find(l => l.id === slot.lotId);
  if (!row || !isOrchardFrame(frame) || row.frameStatus !== 'intact' || !slot) return { eligible: false, reason: 'frame-unavailable' };
  if (row.sourceRemaining <= 0) return { eligible: false, reason: 'reserve-empty' };
  const available = ['empty', 'delivered', 'lost'].includes(slot.status) && slot.operation === 'closed' && slot.progress === 0 && slot.cycle < ANVIL_ORCHARD.cyclesPerSocket;
  const partial = slot.status === 'stowed' && slot.operation === 'closed' && slot.progress === 0 && slot.handoff === 'fixed' && lot?.contributor === 'player' && lot.units < ANVIL_ORCHARD.unitsPerPod;
  if (!available && !partial) return { eligible: false, reason: slot.status === 'stowed' && lot?.contributor !== 'player' ? 'worker-pod' : 'socket-unavailable' };
  if (orchardPhase(row, state.tick)?.phase !== 'calm') return { eligible: false, reason: 'wait-calm' };
  const rt = state.planet, player = state.entities?.get?.(state.playerId);
  if (state.mode !== 'flight' || state.world?.currentSectorId !== ANVIL_ORCHARD.sectorId
    || state.entities?.get?.(frame.id) !== frame || !rt?.active || rt.siteId !== ANVIL_ORCHARD.planetId || !rt.center || !player || !player.pos || player.alive === false) return { eligible: false, reason: 'site-unavailable' };
  if (!rt.player?.collectorOn) return { eligible: false, reason: 'open-scoop' };
  const radius = Math.hypot(player.pos.x - rt.center.x, player.pos.z - rt.center.z);
  if (!Number.isFinite(radius) || radius < PLANET_SITE.bands.danger || radius >= PLANET_SITE.bands.skim) return { eligible: false, reason: 'enter-skim' };
  if (Math.hypot(player.vel?.x || 0, player.vel?.z || 0) < PLANET_SITE.harvest.minSpeed) return { eligible: false, reason: 'increase-speed' };
  const range = beamRangeFor(player, state);
  if (!Number.isFinite(range) || !isBeamTargetEligible(frame, state) || Math.hypot(player.pos.x-frame.pos.x, player.pos.z-frame.pos.z) > range + (frame.radius || 0)) return { eligible: false, reason: 'beam-reach' };
  return { eligible: true, reason: null };
}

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
