import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createBus } from '../src/core/eventBus.js';
import { SECTORS } from '../src/data/sectors.js';
import { getRegionalEcologyProfile } from '../src/data/regionalEcology.js';
import { trafficRoleMixForSector } from '../src/data/trafficPresentationReads.js';
import {
  regionalEcology,
  regionalEcologyReadout,
  regionalEncounterWeight,
  regionalTrafficRoleWeights,
} from '../src/systems/regionalEcology.js';

const SECTOR_ID = 'sector_ceres_belt';
const OTHER_SECTOR_ID = 'sector_io_reach';

function makeHarness() {
  const state = {
    meta: { seed: 4242 },
    simTime: 240,
    mode: 'flight',
    playerId: 1,
    player: { heat: 0 },
    entities: new Map([[1, { id: 1, type: 'ship', isPlayer: true, pos: { x: 0, z: 0 } }]]),
    world: {
      currentSectorId: SECTOR_ID,
      sectors: Object.fromEntries(SECTORS.map((s) => [s.id, s])),
      activeSector: { stations: [], fields: [], hazards: [], pois: [], gates: [] },
    },
  };
  const bus = createBus();
  const system = Object.create(regionalEcology);
  system.init({ state, bus, helpers: {} });
  system.newGame();
  return { state, bus, system };
}

function enter(state, bus, sectorId) {
  bus.emit('sector:enter', { sectorId, sector: SECTORS.find((s) => s.id === sectorId) });
}

function sourceSlice(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.ok(start >= 0, `missing ${startMarker}`);
  const end = endMarker ? source.indexOf(endMarker, start + startMarker.length) : source.length;
  assert.ok(end > start, `missing end after ${startMarker}`);
  return source.slice(start, end);
}

test('weight loops use the light core: exact seeded roster, one cause scan per call, no display readout', () => {
  const { state, bus } = makeHarness();
  const sector = SECTORS.find((s) => s.id === SECTOR_ID);
  enter(state, bus, SECTOR_ID);
  const profile = getRegionalEcologyProfile(SECTOR_ID);

  const baselineReadout = regionalEcologyReadout(state, SECTOR_ID);
  assert.equal(typeof baselineReadout.summary, 'string');

  const roster = [
    { id: 'patrol_beat', weight: 5 },
    { id: 'convoy_departure', weight: 3 },
    { shapeId: 'patrol_scan', weight: 4 },
    { id: 'unknown_shape', weight: 2 },
    { id: 'patrol_beat', weight: 0 },
    { id: 'ambush_snare', weight: -3 },
  ];
  const encounterWeights = () => roster.map((encounter) => regionalEncounterWeight(state, SECTOR_ID, encounter));
  const expectedEncounter = (counterBias) => roster.map((encounter) => {
    const base = Math.max(0, Number(encounter.weight) || 1);
    const shapeId = encounter.id || encounter.shapeId;
    const authored = Number(profile.encounters.shapeBias[shapeId]) || 1;
    const counter = Number(counterBias[shapeId]) || 1;
    return base * authored * counter;
  });

  const baseRoleWeights = {
    hauler: 10, courier: 10, miner: 10, patrol: 10, escort: 10,
    smuggler: 10, pirate: 10, rescue: -5, unknown_role: 10,
  };
  const expectedTraffic = (securityNeed) => {
    const out = {};
    for (const [role, weight] of Object.entries(baseRoleWeights)) {
      let multiplier = Number(profile.traffic.roleBias[role]) || 1;
      if (['hauler', 'courier', 'miner'].includes(role)) multiplier *= 1;
      if (role === 'patrol' || role === 'escort') multiplier *= securityNeed;
      out[role] = Math.max(0, weight * multiplier);
    }
    return out;
  };

  // Baseline seeded roster through the live producers, repeated identically.
  const baselineEncounter = encounterWeights();
  assert.deepEqual(baselineEncounter, expectedEncounter({}));
  assert.deepEqual(encounterWeights(), baselineEncounter);
  assert.deepEqual(regionalTrafficRoleWeights(state, SECTOR_ID, baseRoleWeights), expectedTraffic(1));
  const baselineMix = trafficRoleMixForSector(sector, state);
  assert.deepEqual(trafficRoleMixForSector(sector, state), baselineMix);

  // One open predation/security cause, recorded twice under the same fingerprint.
  const cause = {
    fingerprint: 'fp_light_security', sectorId: SECTOR_ID,
    motiveId: 'predation', consequenceKind: 'security', status: 'open',
  };
  bus.emit('aftermath:causeRecorded', cause);
  bus.emit('aftermath:causeRecorded', cause);
  assert.equal(Object.keys(state.regionalEcology.causes).length, 1, 'duplicate cause id must not double-count');

  const predationBias = { patrol_beat: 1.55, patrol_scan: 1.30, convoy_departure: 1.18 };
  assert.deepEqual(encounterWeights(), expectedEncounter(predationBias));
  assert.deepEqual(regionalTrafficRoleWeights(state, SECTOR_ID, baseRoleWeights), expectedTraffic(1.25));
  const woundedMix = trafficRoleMixForSector(sector, state);
  assert.deepEqual(trafficRoleMixForSector(sector, state), woundedMix);
  assert.ok(woundedMix.patrol > baselineMix.patrol, 'security cause should lift patrol in the generated traffic roster');

  // Stale-id removal: remedying returns every weight and the public readout to baseline exactly.
  bus.emit('aftermath:remedied', { fingerprint: 'fp_light_security' });
  assert.deepEqual(encounterWeights(), baselineEncounter);
  assert.deepEqual(regionalTrafficRoleWeights(state, SECTOR_ID, baseRoleWeights), expectedTraffic(1));
  assert.deepEqual(trafficRoleMixForSector(sector, state), baselineMix);
  assert.deepEqual(regionalEcologyReadout(state, SECTOR_ID), baselineReadout);

  // Count cause-store scans through the live producers: one per weight call, none for unknown sectors.
  let scans = 0;
  const store = state.regionalEcology.causes;
  state.regionalEcology.causes = new Proxy(store, {
    ownKeys(target) { scans++; return Reflect.ownKeys(target); },
  });
  regionalEncounterWeight(state, SECTOR_ID, roster[0]);
  regionalEncounterWeight(state, SECTOR_ID, roster[1]);
  regionalEncounterWeight(state, SECTOR_ID, roster[2]);
  assert.equal(scans, 3, 'one cause scan per encounter weight');
  scans = 0;
  regionalTrafficRoleWeights(state, SECTOR_ID, baseRoleWeights);
  assert.equal(scans, 1, 'traffic weights must not rescan causes after the readout scan');
  scans = 0;
  regionalEcologyReadout(state, SECTOR_ID);
  assert.equal(scans, 1, 'public readout still scans once');
  scans = 0;
  assert.equal(regionalEncounterWeight(state, 'sector_does_not_exist', roster[0]), 5);
  assert.deepEqual(regionalTrafficRoleWeights(state, 'sector_does_not_exist', { hauler: 10 }), { hauler: 10 });
  assert.equal(scans, 0, 'missing profile short-circuits before any scan');

  // Structural fixture: the weight loops no longer build the display card.
  const source = readFileSync(new URL('../src/systems/regionalEcology.js', import.meta.url), 'utf8');
  const trafficBody = sourceSlice(source, 'export function regionalTrafficRoleWeights', 'export function regionalEncounterWeight');
  const encounterBody = sourceSlice(source, 'export function regionalEncounterWeight', 'export const regionalEcology');
  for (const [label, body] of [['traffic', trafficBody], ['encounter', encounterBody]]) {
    assert.equal(body.includes('regionalEcologyReadout'), false, `${label} weights must not call the display readout`);
    assert.equal(body.includes('summary'), false, `${label} weights must not build a display summary`);
  }
  const coreBody = sourceSlice(source, 'function regionalEcologyLightCore', 'export function regionalEcologyReadout');
  assert.equal(coreBody.split('openCausesFor').length - 1, 1, 'light core scans open causes once');
  assert.equal(coreBody.includes('summary'), false);
  assert.ok(sourceSlice(source, 'export function regionalEcologyReadout', 'export function regionalResourceYieldMultiplier').includes('summary,'));
});

test('bounds, duplicate and stale ids, and null inputs keep the prior weight contract', () => {
  const { state, bus } = makeHarness();
  enter(state, bus, SECTOR_ID);
  const profile = getRegionalEcologyProfile(SECTOR_ID);
  const shape = { id: 'patrol_beat', weight: 5 };

  // Duplicate cause ids settle once; remedying a stale id changes nothing.
  const cause = {
    fingerprint: 'fp_bounds_security', sectorId: SECTOR_ID,
    motiveId: 'predation', consequenceKind: 'security', status: 'open',
  };
  bus.emit('aftermath:causeRecorded', cause);
  const during = regionalEncounterWeight(state, SECTOR_ID, shape);
  bus.emit('aftermath:causeRecorded', cause);
  assert.equal(Object.keys(state.regionalEcology.causes).length, 1);
  assert.equal(regionalEncounterWeight(state, SECTOR_ID, shape), during);
  bus.emit('aftermath:remedied', { fingerprint: 'fp_stale_missing' });
  assert.equal(regionalEncounterWeight(state, SECTOR_ID, shape), during);

  // Saved row bounds still clamp the traffic flow the weights read.
  const row = state.regionalEcology.sectors[SECTOR_ID];
  row.trafficDelta = 99;
  let multiplier = Number(profile.traffic.roleBias.hauler) || 1;
  multiplier *= 1.40;
  assert.equal(regionalTrafficRoleWeights(state, SECTOR_ID, { hauler: 10 }).hauler, Math.max(0, 10 * multiplier));
  assert.equal(row.trafficDelta, 0.40);
  row.trafficDelta = -99;
  multiplier = Number(profile.traffic.roleBias.hauler) || 1;
  multiplier *= 0.60;
  assert.equal(regionalTrafficRoleWeights(state, SECTOR_ID, { hauler: 10 }).hauler, Math.max(0, 10 * multiplier));
  row.trafficDelta = 0;

  // Negative inputs floor at zero; unknown shapes/roles keep a bias of one.
  assert.equal(regionalEncounterWeight(state, SECTOR_ID, { id: 'patrol_beat', weight: -3 }), 0);
  assert.equal(regionalTrafficRoleWeights(state, SECTOR_ID, { hauler: -4 }).hauler, 0);
  assert.equal(regionalEncounterWeight(state, OTHER_SECTOR_ID, shape), 5, 'inactive sector keeps base weight');
  assert.equal(regionalEncounterWeight(state, SECTOR_ID, { id: 'unknown_shape', weight: 2 }), 2);

  // Null inputs follow the pre-existing fallbacks.
  assert.equal(regionalEncounterWeight(null, SECTOR_ID, shape), 5);
  assert.equal(regionalEncounterWeight(state, SECTOR_ID, null), 1);
  assert.deepEqual(regionalTrafficRoleWeights(state, SECTOR_ID, null), {});
  assert.deepEqual(regionalTrafficRoleWeights(null, null, { hauler: 10 }), { hauler: 10 });
  assert.equal(regionalEcologyReadout(state, 'sector_does_not_exist'), null);
  assert.equal(regionalEcologyReadout(null, null), null);

  const baseWeights = { hauler: 10 };
  const copied = regionalTrafficRoleWeights(state, 'sector_does_not_exist', baseWeights);
  assert.deepEqual(copied, baseWeights);
  assert.notStrictEqual(copied, baseWeights);
  copied.hauler = 999;
  assert.equal(baseWeights.hauler, 10);
});
