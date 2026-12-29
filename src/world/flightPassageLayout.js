import {
  DEG, PASSAGE_BY_SECTOR, PASSAGE_MODELS, PASSAGE_APPROACH, passagePoint,
} from '../data/flightPassages.js';
import { modelTruthRow } from '../data/modelTruth.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { insertDressingRow } from './dressingTable.js';
import { stampSolidDressing } from './solidDressing.js';
import { isRacingCorridorSession } from './racingCorridor.js';
import { openPassage } from './flightPassageRun.js';

// Race sessions own their corridor and all its obstacles. A live Adventure
// pursuit can cross a passage with a job still on the board.
function forFlight(state, id) {
  if (state.run?.kind === 'survival' && state.run.phase !== 'inactive') return null;
  return PASSAGE_BY_SECTOR[id] && !isRacingCorridorSession(state) ? PASSAGE_BY_SECTOR[id] : null;
}

export function passageReservation(state, id, list) {
  const site = forFlight(state, id);
  if (site) list.push({
    pos: sectorLocalToGlobalForSector(passagePoint(site, 0, 0), id),
    radius: PASSAGE_APPROACH,
  });
}

// A measured planar hull may be extruded as deep as its longest dimension
// to keep 2D contacts lateral. For a flying underpass that would seal the gap.
// Use the actual span and beam, with rounded ends so glancing hits slide off.
export function passageBarSpec(site, i) {
  const [key, x, z, length, yaw] = site.bars[i];
  const placeId = PASSAGE_MODELS[key];
  const model = modelTruthRow(placeId);
  const scale = length / model.bounds.size[0];
  const radius = model.gameplay.entityRadius * scale;
  const pos = sectorLocalToGlobalForSector(passagePoint(site, x, z), site.sectorId);
  const data = {
    name: site.name, placeId, placeRadius: radius, visualRadius: radius, placeScale: 1,
    sectorId: site.sectorId, homeSectorId: site.sectorId, worldDressing: true,
    passageId: site.id, worldRecordId: site.id + '/structure/' + i,
  };
  const physicsBody = { dynamic: false, material: 'prop', radius, revision: 0 };
  if (x === 0) {
    const half = Math.min(26, model.bounds.size[2] * scale / 2);
    const arm = (length / 2 - half) / radius;
    data.passageKeel = Math.max(half, -model.bounds.min[1] * scale);
    physicsBody.collisionProxyManifest = {
      schemaVersion: 1, id: data.worldRecordId, referenceRadius: 'radius',
      primitives: [{ id: 'span', kind: 'capsule', ax: -arm, az: 0, bx: arm, bz: 0, r: half / radius }],
    };
  } else {
    stampSolidDressing(data, { radius });
  }
  return { pos, radius, rot: site.rot + yaw * DEG, homeSectorId: site.sectorId,
    collides: true, physicsBody, data };
}

export function passageLoad(site) {
  const [key, x, z, mass, name] = site.load;
  return {
    id: site.id + '_load', name, sectorId: site.sectorId,
    placeId: PASSAGE_MODELS[key], physicalBody: { mass }, rot: site.rot, radius: 12,
    offsetLocal: passagePoint(site, x, z), materialRecovery: site.recovery,
  };
}

// FULL residency owns the structure. REDUCED removes the ordinary dressing
// rows. The loose piece alone follows the existing durable wreck lifecycle.
export function materializePassage(owner, sector, active) {
  const site = forFlight(owner.state, sector.id);
  if (!site || active.dressing.some(row => row.passageId === site.id)) return;
  for (let i = 0; i < site.bars.length; i++) {
    const spec = passageBarSpec(site, i);
    const row = insertDressingRow(owner.state, spec);
    if (i === 0) openPassage(active, site, row);
    active.dressing.push({ id: row.id, placeId: spec.data.placeId, pos: { ...row.pos }, passageId: site.id });
  }
  owner._spawnWorldOneOffs(sector, active, passageLoad(site));
}
