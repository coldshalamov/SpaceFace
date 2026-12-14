import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { missions } from '../src/systems/missions.js';

test('a bulk haul keeps its advertised duration from the moment the pilot accepts it', () => {
  const state = createGameState(47), bus = createBus();
  state.world.currentSectorId = 'sector_ceres_belt';
  state.player.credits = 10000;
  state.factions.faction_dmc = { rep: 60 };
  const jobs = Object.create(missions);
  jobs.init({ state, bus, helpers: {}, registry: new Map() });
  const board = jobs.ensureBoard('station_beltout');
  const offer = board.slots.find(row => row.type === 'bulk_haul');
  assert.ok(offer?.time_limit_s > 0, 'Belt Outpost posted a timed bulk haul');
  const duration = offer.time_limit_s;
  state.simTime = 37;
  state.tick = 37 * 60;
  bus.emit('ui:acceptMission', { missionId: offer.id });
  const job = state.missions.active.find(row => row.type === 'bulk_haul');
  assert.equal(job?.acceptedAt_s, 37);
  assert.equal(job.deadline_s, 37 + duration);
});
