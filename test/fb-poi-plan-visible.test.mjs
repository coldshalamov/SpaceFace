// FB-035 — a living POI's plan, progress and guidance reach the local map.
// The system publishes readouts on state.world.poiReadouts (single reader path, quiet when
// absent); the local map carries mapLabel + progress on the zone marker's landmark metadata.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { livingPoiBehaviors } from '../src/systems/livingPoiBehaviors.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';

const SEED = 4242;
const DAY_INDEX = 0; // "within the first cycle" — the plan must be visible the day it is cut.

// Two candidate mining_belt zones and one mining_field family: exactly one plans, the other is
// the dormant control — it must publish and carry nothing.
const ZONES = Object.freeze([
  { id: 'seam-a', name: 'North Seam', type: 'mining_belt', factionId: 'faction_dmc', center: { x: 0, z: 0 }, radius: 500, threat: 1 },
  { id: 'seam-b', name: 'South Seam', type: 'mining_belt', factionId: 'faction_dmc', center: { x: 0, z: 6000 }, radius: 500, threat: 1 },
]);

const SECTOR = Object.freeze({
  id: 'sector_fb035',
  security: 0.5,
  stations: Object.freeze([
    Object.freeze({ id: 'st_seam', factionId: 'faction_dmc', type: 'mining' }),
  ]),
});

function stationEntity(id, zoneCenterLocal, name) {
  const pos = sectorLocalToGlobalForSector(zoneCenterLocal, SECTOR.id);
  return {
    id, type: 'station', alive: true, team: 0, factionId: 'faction_dmc',
    pos: { x: pos.x, z: pos.z }, vel: { x: 0, z: 0 }, rot: 0, radius: 30,
    data: { name },
  };
}

function makeState() {
  const player = {
    id: 1, type: 'ship', alive: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, data: {},
  };
  const stationA = stationEntity(7, ZONES[0].center, 'Berth A');
  const stationB = stationEntity(8, ZONES[1].center, 'Berth B');
  return {
    meta: { seed: SEED },
    simTime: 0,
    mode: 'flight',
    playerId: 1,
    player: { cargo: { items: {} } },
    entities: new Map([[player.id, player], [stationA.id, stationA], [stationB.id, stationB]]),
    entityList: [player, stationA, stationB],
    world: {
      currentSectorId: SECTOR.id,
      sectors: { [SECTOR.id]: SECTOR },
      activeSector: {
        stations: [
          { id: stationA.id, pos: stationA.pos, stationId: 'st_seam' },
          { id: stationB.id, pos: stationB.pos },
        ],
        fields: [], pois: [], gates: [],
      },
    },
  };
}

function makeSystem() {
  const state = makeState();
  const bus = createBus();
  const system = Object.create(livingPoiBehaviors);
  system.init({ state, bus, helpers: { voice: { say: () => true } } });
  system.newGame();
  return { system, state, bus };
}

function liveAndDormant(state) {
  const rows = state.livingPoiBehaviors.activeByZone;
  const liveIds = Object.keys(rows);
  assert.equal(liveIds.length, 1, 'exactly one family plans on the two candidate seams');
  const liveZoneId = liveIds[0];
  const dormantZoneId = ZONES.map((z) => z.id).find((id) => id !== liveZoneId);
  return { row: rows[liveZoneId], liveZoneId, dormantZoneId };
}

test('seed-4242 mining-field plan publishes a readout on state.world in the first cycle; dormant seam stays silent', () => {
  const { system, state } = makeSystem();
  system.planSector(SECTOR.id, { zones: ZONES, sector: SECTOR, dayIndex: DAY_INDEX });
  const { row, liveZoneId, dormantZoneId } = liveAndDormant(state);

  assert.equal(row.familyId, 'mining_field');
  const published = state.world.poiReadouts;
  assert.ok(published && typeof published === 'object', 'state.world.poiReadouts exists');
  const readout = published[liveZoneId];
  assert.ok(readout, 'the live zone publishes its readout');
  assert.equal(readout.familyId, 'mining_field');
  assert.equal(readout.mapLabel, 'WORKING SEAM');
  assert.equal(readout.radarKind, 'mining-field');
  assert.equal(readout.progress, 0);
  assert.equal(readout.required, 3);
  assert.equal(readout.status, 'available');
  assert.equal(readout.zoneName, row.zoneName);
  assert.ok(readout.anchorEntityId === 7 || readout.anchorEntityId === 8,
    'the readout names its visible anchor entity');
  assert.equal(published[dormantZoneId], undefined, 'the dormant seam publishes nothing');
});

test('progress and resolution resync the published readout (fresh rows, not a stale stamp)', () => {
  const { system, state } = makeSystem();
  system.planSector(SECTOR.id, { zones: ZONES, sector: SECTOR, dayIndex: DAY_INDEX });
  const { row, liveZoneId } = liveAndDormant(state);
  const firstReadout = state.world.poiReadouts[liveZoneId];

  const minePos = { x: row.zoneCenter.x, z: row.zoneCenter.z };
  system._interact(liveZoneId, 'mine', { pos: minePos });
  const progressed = state.world.poiReadouts[liveZoneId];
  assert.notEqual(progressed, firstReadout, 'the bag republishes a fresh readout, not a mutation in place');
  assert.equal(progressed.progress, 1);
  assert.equal(progressed.status, 'engaged');

  system._interact(liveZoneId, 'mine', { pos: minePos });
  system._interact(liveZoneId, 'mine', { pos: minePos });
  const resolved = state.world.poiReadouts[liveZoneId];
  assert.equal(resolved.progress, 3);
  assert.equal(resolved.status, 'resolved');
});
