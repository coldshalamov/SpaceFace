import { isDynamicPhysicsBodyEntity } from '../core/physicsAuthority.js';
import { isSurfaceContactReceipt } from '../core/surfaceContact.js';
import { PASSAGE_BY_SECTOR } from '../data/flightPassages.js';
import { worldLoadRecovery } from '../data/worldOneOffs.js';
import { getDressingRow, isSolidDressingRow } from './dressingTable.js';
import { mountedPassageRows } from './flightPassageRun.js';

// Passage structures are resident dressing, never damageable entities. Resolve
// only the authored face in the current sector's mounted set, at contact time.
function bankFace(state, id, kind) {
  const world = state.world;
  const site = PASSAGE_BY_SECTOR[world?.currentSectorId];
  if (site?.bank?.kind !== kind) return null;
  const row = getDressingRow(state, id);
  if (!isSolidDressingRow(row) || row.physicsBody?.dynamic !== false || row.homeSectorId !== site.sectorId
    || row.data?.passageBank !== kind || row.data.passageId !== site.id
    || row.data.worldRecordId !== site.id + '/structure/' + site.bank.index
    || !mountedPassageRows(state)?.some(d => d.id === id && d.passageId === site.id)) return null;
  return row;
}

export function passageShotSurface(state, hit) {
  const r = hit.receipt;
  if (!isSurfaceContactReceipt(r) || r.material !== 'plate' || r.tick !== state.tick
    || r.surfaceId !== hit.targetId || r.projectileId !== hit.projectileId) return null;
  const face = bankFace(state, hit.targetId, 'shot');
  return face?.data.surfaceMaterial === r.material ? face : null;
}

export function passageLoadSurface(state, body, hit) {
  if (body?.type !== 'wreck' || !body.alive || !body.data?.worldOneOff
    || hit.contactAdmitted !== true || hit.backend !== 'rapier-dynamic' || hit.tick !== state.tick
    || !(hit.impulse > 0) || body.data.lastThrowerId !== state.playerId) return null;
  const first = hit.aId === body.id;
  if ((first ? hit.aGeneration : hit.bGeneration) !== body.occupantGeneration
    || !isDynamicPhysicsBodyEntity(body) || !worldLoadRecovery(body)) return null;
  const face = bankFace(state, first ? hit.bId : hit.aId, 'load');
  return face && body.data.oneOffId === face.data.passageId + '_load' ? face : null;
}
