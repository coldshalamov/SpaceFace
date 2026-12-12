import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { SECTORS } from '../src/data/sectors.js';
import { regionalEcology, regionalEcologyReadout } from '../src/systems/regionalEcology.js';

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

const cause = (fingerprint, motiveId, consequenceKind, sectorId = SECTOR_ID) =>
  ({ fingerprint, sectorId, motiveId, consequenceKind, status: 'open' });

test('readout scans open causes once and feeds bias, wound and unresolved counts', () => {
  const { state, bus } = makeHarness();
  const sector = SECTORS.find((s) => s.id === SECTOR_ID);
  bus.emit('sector:enter', { sectorId: SECTOR_ID, sector });

  const baseline = regionalEcologyReadout(state, SECTOR_ID);
  assert.deepEqual(baseline.wound, { danger: 0, law: 0, causes: 0 });
  assert.equal(baseline.encounters.unresolvedCauses, 0);
  assert.deepEqual(baseline.encounters.counterShapeBias, {});

  bus.emit('aftermath:causeRecorded', cause('fp_scan_security', 'predation', 'security'));
  bus.emit('aftermath:causeRecorded', cause('fp_scan_wreck', 'wreck_recovery', 'wreck'));
  bus.emit('aftermath:causeRecorded', cause('fp_scan_other', 'predation', 'security', OTHER_SECTOR_ID));

  const wounded = regionalEcologyReadout(state, SECTOR_ID);
  assert.equal(wounded.wound.causes, 2);
  assert.ok(Math.abs(wounded.wound.danger - 0.057) < 1e-9);
  assert.ok(Math.abs(wounded.wound.law - 0.04) < 1e-9);
  assert.equal(wounded.encounters.unresolvedCauses, 2);
  assert.equal(wounded.encounters.counterShapeBias.patrol_beat, 1.55);
  assert.equal(wounded.encounters.counterShapeBias.salvage_signal, 1.5);
  assert.ok(Math.abs(wounded.danger.effective - (baseline.danger.effective + 0.057)) < 1e-9);
  assert.ok(Math.abs(wounded.law.effective - (baseline.law.effective - 0.04)) < 1e-9);

  // Count Object.values scans of the cause store through the live readout.
  let scans = 0;
  const store = state.regionalEcology.causes;
  state.regionalEcology.causes = new Proxy(store, {
    ownKeys(target) { scans++; return Reflect.ownKeys(target); },
  });
  assert.deepEqual(regionalEcologyReadout(state, SECTOR_ID), wounded);
  assert.equal(scans, 1, 'one cause scan per readout');

  // A resolved cause drops out of every derived field, still in one scan.
  bus.emit('aftermath:remedied', { fingerprint: 'fp_scan_wreck' });
  scans = 0;
  const healed = regionalEcologyReadout(state, SECTOR_ID);
  assert.equal(scans, 1);
  assert.deepEqual(healed.wound, { danger: 0.045, law: 0.035, causes: 1 });
  assert.equal(healed.encounters.unresolvedCauses, 1);
  assert.equal(healed.encounters.counterShapeBias.salvage_signal, undefined);
  assert.ok(Math.abs(healed.danger.effective - (baseline.danger.effective + 0.045)) < 1e-9);

  // Missing profile still short-circuits before any scan.
  scans = 0;
  assert.equal(regionalEcologyReadout(state, 'sector_does_not_exist'), null);
  assert.equal(scans, 0);
});
