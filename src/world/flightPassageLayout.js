import {
  DEG, PASSAGE_BY_SECTOR, PASSAGE_MODELS, PASSAGE_APPROACH, passagePoint,
} from '../data/flightPassages.js';
import { modelTruthRow } from '../data/modelTruth.js';
import { VAULT_BY_SECTOR, vaultBulkhead } from '../data/wreckVaults.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { insertDressingRow } from './dressingTable.js';
import { stampSolidDressing } from './solidDressing.js';
import { isRacingCorridorSession } from './racingCorridor.js';
import { openPassage } from './flightPassageRun.js';

// Defer the dressing IDs as well as the loose piece. Even a static beam
// consumes a world ID and can change which personality a later pilot rolls.
// FULL sector activation registers a survey only. The actual first approach
// has room for asset admission before the lamps appear at 1050 WU.
const surveys = new WeakMap();
const ADMIT_RANGE = 1150;

export function surveyPassage(owner, sector, active) {
  const site = forFlight(owner.state, sector.id);
  if (!site || active.dressing.some(row => row.passageId === site.id)) return;
  const vault = VAULT_BY_SECTOR[sector.id];
  const center = s => sectorLocalToGlobalForSector(passagePoint(s, 0, 0), sector.id);
  surveys.set(active, { sector, main: center(site), side: vault && center(vault) });
}

function closeTo(pos, center) {
  return (pos.x - center.x) ** 2 + (pos.z - center.z) ** 2 <= ADMIT_RANGE ** 2;
}

export function approachPassage(owner) {
  const { state } = owner, { activeSector: active, currentSectorId } = state.world;
  const survey = surveys.get(active);
  if (!survey || survey.sector.id !== currentSectorId || state.mode !== 'flight') return;
  const pilot = state.entities.get(state.playerId);
  if (!pilot?.alive || !pilot.pos || pilot.flags?.docked
    || (!closeTo(pilot.pos, survey.main) && !(survey.side && closeTo(pilot.pos, survey.side)))) return;
  if (!forFlight(state, currentSectorId)) return;
  materializePassage(owner, survey.sector, active);
}

// Race sessions own their corridor and all its obstacles. A live Adventure
// pursuit can cross a passage with a job still on the board.
function forFlight(state, id) {
  if (state.run?.kind === 'survival' && state.run.phase !== 'inactive') return null;
  return PASSAGE_BY_SECTOR[id] && !isRacingCorridorSession(state) ? PASSAGE_BY_SECTOR[id] : null;
}

export function passageReservation(state, id, list) {
  const site = forFlight(state, id);
  if (!site) return;
  list.push({
    pos: sectorLocalToGlobalForSector(passagePoint(site, 0, 0), id),
    radius: PASSAGE_APPROACH,
  });
  const vault = VAULT_BY_SECTOR[id];
  if (vault) list.push({
    pos: sectorLocalToGlobalForSector(passagePoint(vault, 0, 0), id),
    radius: PASSAGE_APPROACH,
  });
}

// A measured planar hull may be extruded as deep as its longest dimension
// to keep 2D contacts lateral. For a flying underpass that would seal the gap.
// Use the actual span and beam, with rounded ends so glancing hits slide off.
export function passageBarSpec(site, i) {
  const [key, x, z, length, yaw, underpass = x === 0] = site.bars[i];
  const placeId = PASSAGE_MODELS[key];
  const model = modelTruthRow(placeId);
  const scale = length / model.bounds.size[0];
  const drawRadius = model.gameplay.entityRadius * scale;
  // Rail kits size their art from a smaller reference than their actual
  // half-width. Projectile broadphase must still visit both physical tips.
  const wall = site.walls && vaultBulkhead(site.bars[i], model);
  const radius = wall ? Math.max(drawRadius, Math.hypot(wall.hx, wall.hz))
    : underpass ? Math.max(drawRadius, length / 2) : drawRadius;
  const pos = sectorLocalToGlobalForSector(passagePoint(site, x, z), site.sectorId);
  const data = {
    name: site.name, placeId, placeRadius: drawRadius, visualRadius: drawRadius, placeScale: 1,
    sectorId: site.sectorId, homeSectorId: site.sectorId, worldDressing: true,
    worldOneOff: true, worldRecordId: site.id + '/structure/' + i,
  };
  // Procedural places take scale in tens of WU. The kit's two gantry legs
  // span 15.5 at its reference size and the solid slab (without lugs) 33.6.
  if (key === 'gantry') data.scale = drawRadius / 10 * 17 / 15.5;
  else if (key === 'baffle') data.scale = drawRadius / 10 * 32.4 / 33.6;
  else if (radius !== drawRadius) data.scale = drawRadius / 10;
  if (site.walls) data.vaultId = site.id;
  else data.passageId = site.id;
  if (site.swingArm === i) data.passageArm = true;
  if (site.bank?.index === i) {
    data.passageBank = site.bank.kind;
    if (site.bank.kind === 'shot') data.surfaceMaterial = 'plate';
  }
  const physicsBody = { dynamic: false, material: 'prop', radius, revision: 0 };
  if (wall) {
    data.vaultBulkhead = wall;
    physicsBody.collisionProxyManifest = {
      schemaVersion: 1, id: data.worldRecordId, referenceRadius: 'radius',
      primitives: [{ id: 'rack', kind: 'obb', x: 0, z: 0, hx: wall.hx / radius, hz: wall.hz / radius, angleDeg: 0 }],
    };
  } else if (underpass || data.passageBank) {
    const half = Math.min(26, model.bounds.size[2] * scale / 2);
    const arm = (length / 2 - half) / radius;
    if (underpass) data.passageKeel = Math.max(half, -model.bounds.min[1] * scale);
    physicsBody.collisionProxyManifest = {
      schemaVersion: 1, id: data.worldRecordId, referenceRadius: 'radius',
      primitives: [{ id: 'span', kind: 'capsule', ax: -arm, az: 0, bx: arm, bz: 0, r: half / radius }],
    };
  } else {
    stampSolidDressing(data, { radius });
    if (key === 'stone' || key === 'ice' || key === 'slag') data.passageStoneScale = scale;
  }
  return { pos, radius, rot: site.rot + yaw * DEG, homeSectorId: site.sectorId,
    collides: true, physicsBody, data };
}

export function passageLoad(site) {
  const [key, x, z, mass, name] = site.load;
  return {
    id: site.id + '_load', name, sectorId: site.sectorId,
    placeId: PASSAGE_MODELS[key], physicalBody: { mass, towLift: true }, rot: site.rot, radius: 12,
    offsetLocal: passagePoint(site, x, z), materialRecovery: site.recovery,
  };
}

// FULL residency owns the structure. REDUCED removes the ordinary dressing
// rows. The loose piece alone follows the existing durable wreck lifecycle.
export function materializePassage(owner, sector, active) {
  const site = forFlight(owner.state, sector.id);
  if (!site || active.dressing.some(row => row.passageId === site.id)) return;
  surveys.delete(active);
  const vault = VAULT_BY_SECTOR[sector.id];
  const first = mount(owner, sector, active, site);
  if (vault) mount(owner, sector, active, vault);
  openPassage(active, site, first, vault);
}

function mount(owner, sector, active, site) {
  let first;
  for (let i = 0; i < site.bars.length; i++) {
    const spec = passageBarSpec(site, i);
    const row = insertDressingRow(owner.state, spec);
    if (i === 0) first = row;
    active.dressing.push({ id: row.id, placeId: spec.data.placeId, pos: { ...row.pos }, passageId: site.id });
  }
  owner._spawnWorldOneOffs(sector, active, passageLoad(site));
  return first;
}
