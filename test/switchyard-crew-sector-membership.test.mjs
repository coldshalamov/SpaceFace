import test from 'node:test';
import assert from 'node:assert/strict';

// The Tethys switchyard crew and tugs are homed to their sector after the core spawner has
// already indexed them. The stamp and the index must agree, or sector-scoped rosters answer
// stale membership for a ship the yard keeps. Spawned through the real core spawner and
// indexed by the real index — nothing here is placed by hand.

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { environmentalMachinery } from '../src/systems/environmentalMachinery.js';
import {
  SWITCHYARD_CREW, SWITCHYARD_TUGS, TETHYS_SWITCHYARD_SECTOR_ID,
} from '../src/data/environmentalMachinery.js';

test('a switchyard crew ship is indexed under the yard sector it is homed to', () => {
  const state = createGameState(4242), bus = createBus(), helpers = {};
  state.mode = 'flight';
  Object.create(core).init({ state, bus, helpers, registry: { get: () => null } });

  const machinery = Object.create(environmentalMachinery);
  machinery._weatherHelpers = helpers;
  machinery._switchyardCrew = new Map();

  const record = machinery._switchyardRecord(state);
  for (const spec of SWITCHYARD_CREW) {
    const crew = machinery._ensureSwitchyardCrew(state, record, spec);
    assert.ok(crew, `${spec.id}: the yard spawns its crew ship through the core spawner`);
    assert.equal(crew.homeSectorId, TETHYS_SWITCHYARD_SECTOR_ID, `${spec.id}: the stamp`);
    assert.equal(crew._indexSectorKey, TETHYS_SWITCHYARD_SECTOR_ID, `${spec.id}: the index agrees with the stamp`);
    assert.ok(state.entityIndex.bySectorId.get(TETHYS_SWITCHYARD_SECTOR_ID)?.has(crew),
      `${spec.id}: the crew ship sits in the yard sector bucket`);
    assert.equal(state.entityIndex.bySectorId.get(null)?.has(crew) || false, false,
      `${spec.id}: the crew ship is no longer a global-bucket row`);
  }
});

test('a switchyard tug ship is indexed under the yard sector it is homed to', () => {
  const state = createGameState(4242), bus = createBus(), helpers = {};
  state.mode = 'flight';
  Object.create(core).init({ state, bus, helpers, registry: { get: () => null } });

  const machinery = Object.create(environmentalMachinery);
  machinery._weatherHelpers = helpers;
  machinery._switchyardTugs = new Map();

  for (const spec of SWITCHYARD_TUGS) {
    const tug = machinery._ensureSwitchyardTug(state, spec);
    assert.ok(tug, `${spec.id}: the yard spawns its tug ship through the core spawner`);
    assert.equal(tug.homeSectorId, TETHYS_SWITCHYARD_SECTOR_ID, `${spec.id}: the stamp`);
    assert.equal(tug._indexSectorKey, TETHYS_SWITCHYARD_SECTOR_ID, `${spec.id}: the index agrees with the stamp`);
    assert.ok(state.entityIndex.bySectorId.get(TETHYS_SWITCHYARD_SECTOR_ID)?.has(tug),
      `${spec.id}: the tug ship sits in the yard sector bucket`);
    assert.equal(state.entityIndex.bySectorId.get(null)?.has(tug) || false, false,
      `${spec.id}: the tug ship is no longer a global-bucket row`);
  }
});

test('the yard tugs keep to their own tracks, clear of each other and of the parked crew ships', () => {
  const state = createGameState(4242), bus = createBus(), helpers = {};
  state.mode = 'flight';
  Object.create(core).init({ state, bus, helpers, registry: { get: () => null } });
  const machinery = Object.create(environmentalMachinery);
  machinery._weatherHelpers = helpers;
  machinery._switchyardTugs = new Map();
  machinery._switchyardCrew = new Map();
  const record = machinery._switchyardRecord(state);
  const tugs = SWITCHYARD_TUGS.map(spec => ({ spec, hull: machinery._ensureSwitchyardTug(state, spec) }));
  const crew = SWITCHYARD_CREW.map(spec => machinery._ensureSwitchyardCrew(state, record, spec));
  const [a, b] = tugs;
  assert.ok(Math.abs(a.spec.trackZ - b.spec.trackZ) >= a.hull.radius + b.hull.radius,
    'two tugs running opposite ways must not meet head on');
  for (const tug of tugs) for (const ship of crew)
    assert.ok(Math.abs(ship.pos.z - tug.spec.trackZ) > ship.radius + tug.hull.radius,
      `${tug.spec.id} rammed the crew ship parked on its track`);
});
