import { makeShipEntitySpec } from '../systems/ships.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { lineRelationWord, linePlayerMassT, lineHandlingAdvice } from '../ui/lineRelation.js';
// A finite Ceres worksite owned by missions, using existing massline bodies and visuals.
// No ecology AI, inventory, rewards, or second world-record writer.
export const MAW_WORKSITE_VERSION = 1;
const OWNER = 'missionMawWorksite';
const TAG = 'campaign47a:b3:maw';
const SECTOR = 'sector_ceres_belt';
// Continue the existing infested-hauler worksite: furnaceWorksite.js places its hauler
// at (1880,1810). The Maw sits 330 WU farther out; the throw bank is 170 WU west.
// All four bodies stay outside the refinery's 150-WU growth ring and CR-FEED's 90-WU lip.
const LOCAL = Object.freeze([
  Object.freeze({ x: 1880, z: 2140 }),
  Object.freeze({ x: 1710, z: 2090 }),
  Object.freeze({ x: 1710, z: 2140 }),
  Object.freeze({ x: 1710, z: 2190 }),
]);
export function hasMawReceiving(m) {
  return isMawWorksite(m) && m.params.mawRecoveryVersion === 1;
}
export function mawReceivingLayout() {
  return { receiver: sectorLocalToGlobalForSector({ x: 2100, z: 2140 }, SECTOR), radius: 80, maxSpeed: 18 };
}
export function mawHandlingRead(state, mass = 40) {
  // R12: the read comes from the hull-to-load relationship (TOW / TUG / ANCHOR), not from line class.
  const word = lineRelationWord({ mass }, linePlayerMassT(state));
  return word ? `${mass}t load · ${word}. ${lineHandlingAdvice(word)}` : `${mass}t load. Build speed slowly, then release.`;
}
export function isMawWorksite(m) {
  return m?.storyTag === TAG && m.type === 'tow_recovery' && m.destSectorId === SECTOR
    && m.params?.mawWorksiteVersion === MAW_WORKSITE_VERSION;
}
export function isMawWorksiteBody(e) {
  // Non-ore lineage includes material fragments; objective identity below is narrower.
  return e?.type === 'asteroid' && e.data?.persistenceOwner === OWNER
    && e.data.mawWorksiteVersion === MAW_WORKSITE_VERSION && e.data.mawSlot === 0
    && e.data.missionStoryTag === TAG && typeof e.data.mawMissionId === 'string'
    && e.data.mawMissionId.length > 0 && e.data.furnaceMaw === true;
}
export function isIntactMawWorksiteBody(e) {
  return isMawWorksiteBody(e) && e.data.materialFragment !== true;
}
function belongs(e, m, slot) {
  return e?.data?.persistenceOwner === OWNER && e.data.mawWorksiteVersion === 1
    && e.data.mawMissionId === m.id && e.data.missionStoryTag === TAG
    && e.data.mawSlot === slot && (slot === 0 ? isIntactMawWorksiteBody(e)
      : e.type === 'payload' && e.data.materialFragment !== true);
}
const finitePoint = p => Number.isFinite(p?.x) && Number.isFinite(p?.z);
export function restoreMawWorksite(m) {
  if (!isMawWorksite(m)) return;
  // deserialize spreads the mission row, not its params. Detach before normalization
  // or later sync writes so loading never changes the caller's saved payload.
  m.params = { ...m.params };
  if (m.params.mawBodies == null) {
    if (m.status === 'completed') m.params.mawLedgerInvalid = true;
    // No saved inventory may be reconstructed after a recorded stun.
    if (m.params.mawStuns != null && m.params.mawStuns !== 0) m.params.mawLedgerInvalid = true;
    return;
  }
  const rows = m.params.mawBodies;
  const valid = Array.isArray(rows) && rows.length === 4 && rows.every((row, slot) =>
    row?.slot === slot && finitePoint(row.pos) && finitePoint(row.vel)
    && Number.isFinite(row.hull) && row.hull >= 0 && row.hull <= 220
    && Number.isFinite(row.rot) && Number.isFinite(row.angVel)
    && typeof row.spent === 'boolean' && typeof row.lost === 'boolean'
    && !(row.spent && row.lost) && !(slot === 0 && row.spent));
  if (!valid) { m.params.mawLedgerInvalid = true; return; }
  m.params.mawBodies = rows.map(({ entityId, ...row }) => ({ ...row,
    pos: { ...row.pos }, vel: { ...row.vel }, lost: row.lost || (!row.spent && row.hull === 0) }));
  m.params.mawStuns = rows.slice(1).filter(row => row.spent).length;
}
export function snapshotMawWorksite(owner, m) {
  if (!isMawWorksite(m) || m.params.mawLedgerInvalid || !Array.isArray(m.params.mawBodies)) return;
  for (const row of m.params.mawBodies) {
    const e = owner.state.entities.get(row.entityId);
    if (row.spent || row.lost || row.entityId == null) continue;
    // Save may precede the deferred destroy event. Preserve that loss, never refill the slot.
    if (!belongs(e, m, row.slot) || e.alive === false || e.hull <= 0) { row.lost = true; continue; }
    row.pos = { x: e.pos.x, z: e.pos.z };
    row.vel = { x: e.vel?.x || 0, z: e.vel?.z || 0 };
    row.rot = e.rot || 0; row.angVel = e.angVel || 0; row.hull = e.hull;
  }
}
function specFor(m, row) {
  const maw = row.slot === 0;
  const radius = maw ? 24 : 12;
  return {
    type: maw ? 'asteroid' : 'payload', team: 2, homeSectorId: SECTOR, ttl: Infinity,
    pos: { ...row.pos }, vel: { ...row.vel }, rot: row.rot, angVel: row.angVel,
    radius, mass: maw ? 120 : 40, hull: row.hull, hullMax: 220, collides: true,
    physicsBody: { radius: maw ? radius * 1.16 : radius, mass: maw ? 120 : 40, dynamic: true, ccd: true },
    flags: { missionPinned: true },
    data: { persistenceOwner: OWNER, mawWorksiteVersion: 1, mawMissionId: m.id,
      mawSlot: row.slot, missionTag: m.id, missionId: m.id, missionStoryTag: TAG,
      missionPinned: true, homeSectorId: SECTOR, tetherable: true,
      physicalRole: maw ? 'slag_core' : 'maw_slag',
      scanLabel: maw ? 'FURNACE MAW' : `CERES TRAFFIC — hot slag ${row.slot}/3`,
      ...(maw ? { furnaceMaw: true, ecology: { speciesId: 'furnace_maw', driveState: 'drift' } }
        : { payloadType: 'furnace_ore_pod', tetherPayload: true }),
    },
  };
}
export function syncMawWorksite(owner, m, toGlobal) {
  if (!isMawWorksite(m)) return false;
  if (m.status === 'completed' && !validMawAftermath(m)) return true;
  // Reconciliation may run before the deferred destruction receipt. Record the
  // issued body's loss before considering any surviving same-lineage bodies.
  snapshotMawWorksite(owner, m);
  const rows = Array.isArray(m.params.mawBodies) ? m.params.mawBodies : [];
  if (owner.state.world?.currentSectorId !== SECTOR && !m.params.mawLedgerInvalid
    && !rows.some(row => row?.lost || row?.spent)) return true;
  // Group all four lots and the berth in scene order, even on a terminal pass.
  const bySlot = [[], [], [], []], receivers = [];
  let collector;
  for (const e of owner.state.entityList || []) {
    if (e?.alive === false) continue;
    const slot = e?.data?.mawSlot;
    if (Number.isInteger(slot) && bySlot[slot] && belongs(e, m, slot)) bySlot[slot].push(e);
    if (receiverOwned(e, m)) receivers.push(e);
    else if (slot === 'collector' && collectorFor(e, m)) collector = e;
  }
  // A terminal issued slot cannot leave an already-live stale twin behind. Retire only
  // intact exact-owned bodies; material fragments retain their independent lifecycle.
  for (const row of rows) {
    if (!Number.isInteger(row?.slot) || row.slot < 0 || row.slot > 3 || !(row.spent || row.lost)) continue;
    for (const e of bySlot[row.slot]) if (e.alive !== false) {
      e.alive = false; owner.helpers?.spawnBudget?.releaseEntity?.(e.id);
    }
  }
  if (m.params.mawLedgerInvalid || m.params.mawBodies?.some?.(row => row.lost)) {
    owner._sayStoryLine?.('Ceres traffic: the worksite cannot settle. This detail is void; return to the board for a fresh attempt.', 7);
    const index = owner.state.missions.active.indexOf(m);
    if (index >= 0) owner._failMission(m, index, m.params.mawLedgerInvalid ? 'maw_record_invalid' : 'maw_slag_lost');
    return true;
  }
  if (owner.state.world?.currentSectorId !== SECTOR) return true;
  if (!Array.isArray(m.params.mawBodies)) {
    // Versioned new offers have no earlier stuns. Never convert a malformed ledger into fresh supply.
    m.params.mawBodies = LOCAL.map((pos, slot) => ({ slot, pos: toGlobal(pos, SECTOR),
      vel: { x: 0, z: 0 }, rot: 0, angVel: 0, hull: 220, spent: false, lost: false }));
    m.params.mawStuns = 0;
  }
  const ids = [];
  for (const row of m.params.mawBodies) {
    const matches = bySlot[row.slot].filter(e => e.alive !== false);
    const live = matches.find(e => e.id === row.entityId) || matches[0];
    for (const duplicate of matches) if (duplicate !== live || row.spent || row.lost) duplicate.alive = false;
    if (row.spent || row.lost) continue;
    // An issued slot may be awaiting its destruction receipt. Only an explicit exit/load
    // clears runtime ids; absence during an active visit never licenses another body.
    if (!live && row.entityId != null) continue;
    const e = live || owner.helpers?.spawnEntity?.(specFor(m, row));
    if (!e) continue;
    row.entityId = e.id;
    ids.push(e.id);
  }
  m.targetEntityIds = [...new Set([...ids, ...(m.targetEntityIds || []).filter(id =>
    m.params.mawBodies.some(row => row.entityId === id && !row.spent && !row.lost))])];
  snapshotMawWorksite(owner, m);
  if (hasMawReceiving(m)) {
    syncMawReceiver(owner, m, receivers);
    const body = owner.state.entities.get(m.params.mawBodies[0]?.entityId);
    if (collector && collector.id !== owner.state.playerId && body?.alive
      && owner.state.tick > collector.data.mawLaunchTick) {
      // The physics owner admits the new tug on the next fixed step. Use the
      // existing mission sync after admission and never re-hook a severed line.
      delete collector.data.mawLaunchTick;
      const service = owner.registry?.get('combat')?.kernel?.attachments;
      const link = service?.create({ defId: 'tether_standard', ownerId: collector.id, targetId: body.id,
        controlMode: 'npc_tow', sourceWorld: { ...collector.pos }, targetWorld: { ...body.pos } });
      if (link?.ok) service.reel(link.attachment.id, -42, 90);
      else owner.helpers.removeEntity(collector.id);
    }
    if (m.status === 'active' && mawAtReceiver(owner, m, body)) {
      const tether = owner.state.player?.tether;
      owner._completePhysical?.(m, owner.state.missions.active.indexOf(m),
        tether?.active && tether.targetId === body.id ? 'tow_in' : 'sling_in');
    }
  }
  return true;
}
// The Foreman sends a stripped, unarmed yard tug on the third impact only.
// The shared socket still takes the pilot's line. Both hauls move real mass.
// This is an encounter, never a fifth ledger lot or a respawn on Continue.
const collectorFor = (e, m) => e?.data?.persistenceOwner === OWNER
  && e.data.mawMissionId === m.id && e.data.mawSlot === 'collector';
function contestMaw(owner, m, maw) {
  const service = owner.registry?.get('combat')?.kernel?.attachments;
  if (!service || owner.state.world?.currentSectorId !== SECTOR || m.status !== 'active') return;
  const pos = { x: maw.pos.x - 160, z: maw.pos.z };
  // Keep the west pull but clear the pilot and the original throw bank.
  for (const dz of [-94, 94, -180, 180]) {
    pos.z = maw.pos.z + dz;
    if (owner.state.entityList.some(e => e.alive && e.collides !== false && e.pos
      && Math.hypot(e.pos.x - pos.x, e.pos.z - pos.z) < 38 + (e.radius || 0))) continue;
    const spec = makeShipEntitySpec('ship_hawser', { team: 1, pos, rot: Math.PI,
      legacyWeaponFallback: false, ai: { passive: true, allowPassiveManeuver: false, roe: 'hold_fire' } });
    spec.vel = { x: -26, z: 0 };
    spec.shield = spec.shieldMax = spec.shieldRegenRate = 0;
    spec.hull = 86;
    Object.assign(spec.data, { persistenceOwner: OWNER, mawMissionId: m.id, mawSlot: 'collector',
      missionPinned: true, scanLabel: 'FOREMAN  •  Repossession tug', name: 'Repo No. 9' });
    spec.data.mawLaunchTick = owner.state.tick;
    owner.helpers.spawnEntity(spec);
    return;
  }
}

function dismissCollector(owner, m) {
  for (const e of owner.state.entityList) {
    if (!e.alive || !collectorFor(e, m)) continue;
    const service = owner.registry?.get('combat')?.kernel?.attachments;
    for (const line of Object.values(owner.state.combat?.attachments?.byId || {})) {
      if (line.state === 'active' && line.ownerId === e.id && line.controlMode === 'npc_tow')
        service?.cut(line.id, e.id, 'maw_settled');
    }
    if (!e.isPlayer && e.id !== owner.state.playerId) owner.helpers.removeEntity(e.id);
    return;
  }
}

export function acceptMawImpact(owner, m, p) {
  if (!isMawWorksite(m) || m.params.mawLedgerInvalid) return false;
  if (p?.rating !== 'solid' && p?.rating !== 'crushing') return false;
  const rows = m.params.mawBodies;
  const maw = owner.state.entities.get(p.victimId);
  const mass = owner.state.entities.get(p.targetId);
  if (!rows || !belongs(maw, m, 0) || maw.alive === false || rows[0].entityId !== maw.id) return false;
  const slot = mass?.data?.mawSlot;
  if (!Number.isInteger(slot) || slot < 1 || slot > 3 || !belongs(mass, m, slot)
    || mass.alive === false || rows[slot].entityId !== mass.id || rows[slot].spent || rows[slot].lost) return false;
  rows[slot].spent = true;
  m.params.mawStuns = rows.slice(1).filter(row => row.spent).length;
  // The actual impact spends the supplied hot lot, not a cargo receipt or an ore reward.
  mass.alive = false;
  m.targetEntityIds = m.targetEntityIds.filter(id => id !== mass.id);
  if (hasMawReceiving(m) && m.params.mawStuns === 3) contestMaw(owner, m, maw);
  return true;
}
export function loseMawBody(owner, m, p) {
  if (!isMawWorksite(m) || !Array.isArray(m.params.mawBodies)) return false;
  const row = m.params.mawBodies.find(row => row.entityId === p?.id);
  if (!row || row.spent) return false;
  const e = p.entity || owner.state.entities.get(p.id);
  if (!belongs(e, m, row.slot)) return false;
  row.lost = true;
  // Three supplied lots, three stuns: a lost round cannot be manufactured by leaving/loading.
  return true;
}

// Hard sector retirement is not a kill. Snapshot before removing exact-owned bodies, and
// detach runtime ids before the deferred destroyed lane observes their retirement.
export function parkMawWorksite(owner, m) {
  if (!isMawWorksite(m)) return false;
  dismissCollector(owner, m);
  snapshotMawWorksite(owner, m);
  for (const row of m.params.mawBodies || []) {
    const e = owner.state.entities.get(row.entityId);
    if (belongs(e, m, row.slot)) {
      e.alive = false;
      owner.helpers?.spawnBudget?.releaseEntity?.(e.id);
    }
    delete row.entityId;
  }
  for (const e of owner.state.entityList || []) if (receiverOwned(e, m)) {
    e.alive = false; owner.helpers?.spawnBudget?.releaseEntity?.(e.id);
  }
  m.targetEntityIds = [];
  return true;
}
export function mawWorksiteFocus(m, state, toGlobal) {
  if (!isMawWorksite(m)) return null;
  const at = slot => {
    const row = m.params.mawBodies?.[slot];
    const body = state.entities?.get(row?.entityId);
    return body?.alive !== false && belongs(body, m, slot) ? body : null;
  };
  const maw = at(0);
  const tether = state.player?.tether;
  const held = slot => tether?.active && at(slot)?.id === tether.targetId;
  if (m.params.mawLedgerInvalid) return { stationId: null, pos: toGlobal(LOCAL[0], SECTOR),
    label: 'Ceres worksite record unavailable', reason: 'The saved material record is invalid; no replacement supply or payment has been created.' };
  const stuns = m.params.mawStuns || 0;
  const opposed = stuns === 3 && maw && Object.values(state.combat?.attachments?.byId || {}).some(line =>
    line.state === 'active' && line.targetId === maw.id && collectorFor(state.entities.get(line.ownerId), m));
  if (hasMawReceiving(m) && stuns >= 3 && (held(0) || m.params.mawHandledAfterStun)) {
    const layout = mawReceivingLayout();
    return { stationId: null, pos: layout.receiver, label: 'Ceres traffic — exterior Maw receiving beacon',
      reason: `${opposed ? 'Tow against the repo tug or disable it. ' : ''}Settle the 120t Maw within ${layout.radius} WU below ${layout.maxSpeed} WU/s. ${mawHandlingRead(state, 120)} Payment does not stop its drift.` };
  }
  if (stuns >= 3 && held(0)) return { stationId: m.destStationId,
    label: 'Ceres yard — stunned Maw receiving berth', reason: 'Tow the stunned Maw to the yard, or sling it into the berth.' };
  const pending = m.params.mawBodies?.slice(1).filter(row => !row.spent && !row.lost) || [];
  const carryingSlag = pending.some(row => held(row.slot));
  const slot = stuns < 3 && !carryingSlag ? (pending[0]?.slot || 1) : 0;
  const body = at(slot);
  return { stationId: null, pos: body?.pos ? { x: body.pos.x, z: body.pos.z }
    : m.params.mawBodies?.[slot]?.pos || toGlobal(LOCAL[slot], SECTOR),
    presentationEntityId: body?.id || null,
    label: slot ? 'Ceres traffic — hot-slag staging' : 'Furnace Maw — refinery approach',
    reason: opposed ? 'The Foreman hooked your catch. Latch the Maw and pull east or disable the repo tug.'
      : stuns >= 3 ? (hasMawReceiving(m) ? `Three hits logged. Latch the 120t Maw, then move it east to the nearby receiving beacon. ${mawHandlingRead(state, 120)}` : 'The Maw is stunned. Latch its body; Ceres yard will receive it.')
      : `${stuns}/3 stuns. ${hasMawReceiving(m) ? mawHandlingRead(state) + ' ' : ''}${carryingSlag ? 'Swing or sling the held hot-slag pod into the Maw for a solid hit.' : 'Latch a marked hot-slag pod. Swing or sling each of the three into the Maw; a lost pod voids the detail.'}` };
}

// The exterior receiving detail is opt-in for fresh offers. Accepted older work keeps
// the original station gate and body ledger. No money, line class or force is written here.
const receiverOwned = (e, m) => e?.data?.persistenceOwner === OWNER
  && e.data.mawMissionId === m.id && e.data.mawSlot === 'receiver' && e.data.materialFragment !== true;
function syncMawReceiver(owner, m, existing = []) {
  const matches = existing.filter(e => e.alive !== false);
  for (const e of matches.slice(1)) owner.helpers.removeEntity?.(e.id);
  if (matches.length) return;
  const layout = mawReceivingLayout();
  owner.helpers.spawnEntity?.({ type: 'payload', team: 2, pos: layout.receiver, vel: { x: 0, z: 0 },
    radius: 8, mass: 1, hull: 1, hullMax: 1, collides: false, ttl: Infinity, homeSectorId: SECTOR,
    data: { persistenceOwner: OWNER, mawMissionId: m.id, mawSlot: 'receiver', tetherable: false,
      scanLabel: 'MAW RECEIVING — within 80 WU, below 18 WU/s' } });
}
export function mawAtReceiver(owner, m, e) {
  if (!hasMawReceiving(m) || m.params.mawLedgerInvalid || m.params.mawHandledAfterStun !== true
      || m.params.mawStuns !== 3 || !Array.isArray(m.params.mawBodies)
      || m.params.mawBodies.length !== 4 || !m.params.mawBodies.slice(1).every(row => row.spent && !row.lost)
      || m.params.mawBodies[0].lost || !belongs(e, m, 0) || e.alive === false || !(e.hull > 0)
      || e.mass !== 120 || e.physicsBody?.mass !== 120
      || e.id !== m.params.mawBodies[0].entityId || owner.state.world?.currentSectorId !== SECTOR) return false;
  const l = mawReceivingLayout();
  return finitePoint(e.pos) && finitePoint(e.vel) && Math.hypot(e.pos.x-l.receiver.x, e.pos.z-l.receiver.z) <= l.radius
    && Math.hypot(e.vel.x, e.vel.z) <= l.maxSpeed;
}
export function prepareMawReceipt(owner, m, method) {
  if (!hasMawReceiving(m)) return true;
  const body = owner.state.entities.get(m.params.mawBodies?.[0]?.entityId);
  if (!['tow_in', 'sling_in'].includes(method) || !mawAtReceiver(owner, m, body)) return false;
  snapshotMawWorksite(owner, m);
  m.params.mawReceipt = { version: 1, missionId: m.id, mass: 120, method, sectorId: SECTOR,
    receiver: { ...mawReceivingLayout().receiver }, pos: { x: body.pos.x, z: body.pos.z },
    speed: Math.hypot(body.vel.x, body.vel.z), atS: owner.state.simTime || 0 };
  return true;
}
export function validMawAftermath(m) {
  const p = m?.params, receipt = p?.mawReceipt, rows = p?.mawBodies, l = mawReceivingLayout();
  return hasMawReceiving(m) && m.status === 'completed' && !p.mawLedgerInvalid
    && p.mawHandledAfterStun === true && p.mawStuns === 3 && Array.isArray(rows) && rows.length === 4
    && rows.every((row, slot) => row?.slot === slot && finitePoint(row.pos) && finitePoint(row.vel)
      && Number.isFinite(row.hull) && row.hull >= 0 && row.hull <= 220
      && Number.isFinite(row.rot) && Number.isFinite(row.angVel)
      && typeof row.spent === 'boolean' && typeof row.lost === 'boolean'
      && (slot === 0 ? !row.spent : row.spent && !row.lost))
    && receipt?.version === 1 && receipt.missionId === m.id && receipt.mass === 120 && receipt.sectorId === SECTOR
    && ['tow_in', 'sling_in'].includes(receipt.method) && finitePoint(receipt.pos) && finitePoint(receipt.receiver)
    && receipt.receiver.x === l.receiver.x && receipt.receiver.z === l.receiver.z
    && Number.isFinite(receipt.speed) && receipt.speed >= 0 && receipt.speed <= l.maxSpeed && Number.isFinite(receipt.atS)
    && Math.hypot(receipt.pos.x-l.receiver.x, receipt.pos.z-l.receiver.z) <= l.radius;
}
export function retireMawWorksite(owner, m) {
  if (!hasMawReceiving(m)) return false;
  dismissCollector(owner, m);
  if (m.status !== 'completed' || !validMawAftermath(m)) {
    for (const e of owner.state.entityList || []) if (receiverOwned(e, m)) owner.helpers.removeEntity?.(e.id);
    return false;
  }
  snapshotMawWorksite(owner, m);
  owner.state.missions.mawWorksiteAftermath = { id: m.id, type: m.type, storyTag: TAG, destSectorId: SECTOR,
    status: 'completed', params: JSON.parse(JSON.stringify(m.params)) };
  m.targetEntityIds = [];
  return true;
}
export function materializeMawAftermath(owner) {
  const m = owner.state.missions.mawWorksiteAftermath;
  if (m) syncMawWorksite(owner, m, sectorLocalToGlobalForSector);
}
