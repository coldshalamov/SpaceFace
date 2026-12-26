import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { tickLivedVignettes } from '../src/systems/livedWorldDirector.js';
import { npcJobsRuntime } from '../src/systems/npcJobsRuntime.js';
import { ENCOUNTERS } from '../src/data/encounters.js';

// Since 163250ceca [FND:SIM-STRANGER-LANE] a stranger still waiting in the
// sector holds rolled scenes ("a rolled scene no longer takes their place").
// These checks are about the scan deadline across a rewind, so stamp the
// sector's strangers as already met and let the rolled scene fire.
function directorWithStrangersMet(sectorId) {
  const livedSeen = {};
  for (const enc of Object.values(ENCOUNTERS)) {
    if (enc && enc.livedVignette === true && enc.stranger && enc.stranger.sectorId === sectorId) {
      livedSeen[enc.id] = 1;
    }
  }
  return { live: {}, stats: { livedSeen } };
}

function scanAt500() {
  const state = createGameState(4151827082);
  const sectorId = 'sector_ceres_belt';
  const pos = sectorLocalToGlobalForSector({ x: -840, z: -1180 }, sectorId);
  const ship = { id: 1, alive: true, type: 'ship', pos };
  state.mode = 'flight';
  state.simTime = 500;
  state.world.currentSectorId = sectorId;
  state.playerId = ship.id;
  state.entities.set(ship.id, ship);
  state.entityList.push(ship);
  state.encounterDirector = directorWithStrangersMet(sectorId);
  const requests = [];
  const director = { requestAuthoredEncounter(p) { requests.push(p); return { ok: true }; } };
  const runtime = Object.create(npcJobsRuntime);
  runtime.init({ state, bus: createBus(), helpers: {}, registry: new Map([['encounterDirector', director]]) });
  tickLivedVignettes(runtime);
  assert.equal(runtime._livedScanAt, 506);
  assert.equal(requests.length, 1);
  return { runtime, state, requests };
}

for (const reset of ['New Game', 'save:restoring']) {
  test(`lived scenes scan on the first eligible tick after ${reset}`, () => {
    const { runtime, state, requests } = scanAt500();
    if (reset === 'save:restoring') runtime.bus.emit(reset, { slot: 'quick', source: 'save:restore:1' });
    state.simTime = 0;
    if (reset === 'New Game') runtime.newGame();
    assert.equal(runtime._livedScanAt, null, 'the runtime drops the old deadline at the boundary');
    // The incoming campaign has its own scene history and encounter cooldown.
    state.encounterDirector = directorWithStrangersMet(state.world.currentSectorId);
    tickLivedVignettes(runtime);
    assert.equal(runtime._livedScanAt, 6);
    assert.equal(requests.length, 2);
    assert.equal(requests[1].zoneType, 'derelict_field');
  });
}

test('the six-second scan throttle ignores a distant future deadline even without a reset', () => {
  const { runtime, state } = scanAt500();
  state.simTime = 505;
  tickLivedVignettes(runtime);
  assert.equal(runtime._livedScanAt, 506, 'ordinary ticks do not slide the deadline');
  state.simTime = 0;
  tickLivedVignettes(runtime);
  assert.equal(runtime._livedScanAt, 6);
});
