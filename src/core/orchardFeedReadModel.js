// Read-only player feed eligibility for an Anvil Orchard socket.
import { ANVIL_ORCHARD, normalizeOrchardRecord, orchardPhase } from '../data/anvilOrchard.js';
import { isOrchardFrame } from '../data/anvilOrchardIdentity.js';
import { PLANET_SITE } from '../data/planets.js';
import { beamRangeFor, isBeamTargetEligible } from './miningBeamTargetingRead.js';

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
