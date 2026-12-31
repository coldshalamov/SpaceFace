import { playerBearingLetter } from '../core/playerCompass.js';
import { promptDeviceOf, resolveActionLabel } from '../data/inputBindingLabels.js';
import { SECTOR_WONDER_BY_ID } from '../data/sectorWonders.js';
import { indexedWorldRecordEntity } from '../world/livingWorldViews.js';

function beam(state) {
  const direct = resolveActionLabel(state, 'siteBeam');
  if (direct) return 'Hold ' + direct;
  if (promptDeviceOf(state) !== 'kbm') return 'Site Beam';
  return resolveActionLabel(state, 'contextWheel', { empty: 'Wheel' }) + ' → Site Beam';
}

// The amber dial always points to the next gap in the work sequence.
// Read this again on return. A pilot may have left a step or core in tow.
export function wonderStatus(state, record) {
  const wonder = SECTOR_WONDER_BY_ID[record?.manifestId];
  if (!wonder) return null;
  const next = wonder.operations.find(op => !record.completedOperations?.[op.id]);
  if (!next) return 'Secured · approach quiet';
  const label = wonder.components.find(c => c.id === next.componentId)?.label;
  const task = next.receiverId ? `${resolveActionLabel(state, 'tether', { empty: 'Line' })} tow to ${label}` : label;
  return `${task} · Shift+Tab on amber · ${beam(state)}`;
}

export function wonderWork(state, record, operation, target, word, progress, denial) {
  const wonder = SECTOR_WONDER_BY_ID[record?.manifestId];
  if (!wonder) return null;
  if (!operation) return wonderStatus(state, record);
  if (!operation.receiverId) return denial || `${beam(state)} · ${word}${progress}`;
  const part = wonder.payloads.find(load => load.id === operation.payloadId);
  const load = part && indexedWorldRecordEntity(state, part.worldObjectId);
  if (!load?.alive || load.data?.worldSiteId !== wonder.id || load.data.worldSitePayloadId !== part.id) {
    return 'Waiting for the matching load';
  }
  const dx = target.pos.x - load.pos.x, dz = target.pos.z - load.pos.z;
  const gap = Math.hypot(dx, dz) - target.radius - load.radius;
  const line = resolveActionLabel(state, 'tether', { empty: 'Line' });
  if (gap > 0) return `${line} tow ${part.label} ${playerBearingLetter(dx, dz)} · ${Math.ceil(gap)} m to socket`;
  if (denial) return denial;
  const held = state.player?.tether?.active && state.player.tether.targetId === load.id;
  return `${held ? line + ' release · ' : ''}${beam(state)} · seat load`;
}
