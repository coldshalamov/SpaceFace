import { getDressingRow, markDressingRowYawDirty } from './dressingTable.js';
import { markAuxRowDirty } from './auxRowJournal.js';

// Solid spinners already have physics records. Decorative ones turn only
// while their sector is active, so global sim time cannot recover their yaw.
function decorativeOneOff(row) {
  return row?.dressingResident && row.alive !== false && row.data?.worldOneOff
    && !row.collides && !row.physicsBody;
}

export function saveOneOffYaw(state, sectorId) {
  const spins = state.world.activeSector?.worldOneOffSpins;
  if (!spins?.length) return null;
  let yaw = null;
  for (const spin of spins) {
    const row = getDressingRow(state, spin.id);
    if (spin.oneOffId && decorativeOneOff(row) && row.data.sectorId === sectorId && Number.isFinite(row.rot)) {
      (yaw ??= {})[spin.oneOffId] = row.rot;
    }
  }
  return yaw;
}

export function trackOneOffSpin(state, active, entityId, spin, oneOffId, yaw) {
  if (Number.isFinite(yaw)) {
    const row = getDressingRow(state, entityId);
    if (decorativeOneOff(row)) {
      row.rot = yaw;
      markDressingRowYawDirty(state, entityId);
    }
  }
  (active.worldOneOffSpins ??= []).push({ id: entityId, spin, oneOffId });
}

// This small list belongs to the active sector and resets when dressing is stripped.
export function tickOneOffSpin(state, active, dt) {
  const spins = active?.worldOneOffSpins;
  if (!spins?.length) return;
  const entities = state.entities;
  for (const row of spins) {
    const live = entities && entities.get && entities.get(row.id);
    const ent = live || getDressingRow(state, row.id);
    if (ent) ent.rot += row.spin * dt;
    // Dormant rows need the renderer's pose journal, or the prop freezes at insert yaw.
    if (!markDressingRowYawDirty(state, row.id) && !live) markAuxRowDirty(state.world.dressing, row.id);
  }
}
