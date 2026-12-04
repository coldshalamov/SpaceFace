// FB-125 — the singleton place types have company, and each new place resolves a family verb.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { SECTORS } from '../src/data/sectors.js';
import { resolvePlaceFileForEntity } from '../src/render/partsLibrary.js';
import { world } from '../src/systems/world.js';
import {
  authoredPlacePlansForSector,
  resolveAuthoredPlacePlan,
} from '../src/data/poiBehaviorFamilies.js';

const SEED = 4242;

function countTypes() {
  const counts = new Map();
  for (const sector of SECTORS) {
    for (const list of [sector.stations, sector.pois, sector.hazards]) {
      if (!Array.isArray(list)) continue;
      for (const row of list) {
        if (!row || !row.type) continue;
        counts.set(row.type, (counts.get(row.type) || 0) + 1);
      }
    }
  }
  return counts;
}

test('fab, wormhole, debris and research each exist more than once on seed 4242', () => {
  const counts = countTypes();
  const singles = [...counts.entries()].filter(([, n]) => n === 1).map(([type]) => type);
  for (const type of ['fab', 'wormhole', 'debris', 'research']) {
    assert.ok((counts.get(type) || 0) >= 2, `${type} count ${counts.get(type) || 0}`);
  }
  assert.deepEqual(singles.filter((type) => ['fab', 'wormhole', 'debris', 'research'].includes(type)), []);
});

test('the four new places resolve family verbs without a new poi type', () => {
  const expected = [
    ['poi_triton_field_lab', 'anomaly_research', 'triangulate'],
    ['station_vesta_outlying_yard', 'lawful_station_yard', 'dock'],
    ['hazard_ashfall_slag_yard', 'derelict_salvage', 'salvage'],
    ['poi_veil_far_sounding', 'gravity_well_sounding', 'sound'],
  ];
  for (const [id, familyId, verb] of expected) {
    const plan = resolveAuthoredPlacePlan(id, SEED);
    assert.equal(plan.familyId, familyId);
    assert.equal(plan.verb, verb);
    assert.equal(plan.seed, SEED);
  }
  const veil = SECTORS.find((sector) => sector.id === 'sector_veil_nebula');
  const far = veil.pois.find((poi) => poi.id === 'poi_veil_far_sounding');
  assert.equal(far.machineGate, undefined);
  assert.equal(far.gatedBy, undefined);
  const wormhole = veil.pois.find((poi) => poi.id === 'poi_wormhole');
  assert.equal(wormhole.machineGate, 'route_veil_ashfall');
  const vesta = SECTORS.find((sector) => sector.stations.some((station) => station.id === 'station_vesta_outlying_yard'));
  const plans = authoredPlacePlansForSector(vesta, SEED);
  assert.ok(plans.some((plan) => plan.placeId === 'station_vesta_outlying_yard'));
});

test('the Veil POI scans at the Ashfall gate while only the gate resolves a ring model', () => {
  const veil = SECTORS.find(sector => sector.id === 'sector_veil_nebula');
  const sim = createSimulation({ seed: SEED, systems: [world] });
  try {
    const { state, bus } = sim;
    state.mode = 'flight';
    const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 },
      radius: 8, mass: 100, hull: 100, hullMax: 100, data: { isPlayer: true } });
    state.playerId = player.id;
    const owner = sim.registry.get('world');
    owner.enterSector(veil.id, { continuous: false, noTeleport: true, placePlayer: false });

    const gate = state.entityList.find(entity => entity.data?.isWormhole);
    const marker = state.entityList.find(entity => entity.data?.poiId === 'poi_wormhole');
    assert.ok(gate && marker);
    assert.deepEqual(marker.pos, gate.pos);
    assert.equal(marker.collides, false);
    assert.equal(resolvePlaceFileForEntity(marker), null);
    assert.equal(resolvePlaceFileForEntity(gate), 'places/place_gate_jump_ring.glb');
    assert.equal(gate.data.gateTo, 'sector_ashfall_reach');
    assert.equal(gate.data.machineGate, 'route_veil_ashfall');

    let plate;
    bus.on('discovery:plateUnlocked', payload => {
      if (payload.poiId === 'poi_wormhole') plate = payload;
    });
    assert(owner.relocatePlayerInSector({ x: gate.pos.x + 125, z: gate.pos.z }, { reason: 'test:veil-wormhole' }));
    owner._tickPOIScan(state);
    assert.equal(state.world.discovery[veil.id].pois.poi_wormhole.identified, true);
    assert.equal(plate?.sectorId, veil.id);
    assert.equal(owner._wormholeUnlocked(veil), false);
    state.player.researchedNodes.push('tech_long_range_survey');
    assert.equal(owner._wormholeUnlocked(veil), true);
  } finally {
    sim.dispose();
  }
});
