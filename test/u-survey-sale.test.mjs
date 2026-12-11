import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { economy } from '../src/systems/economy.js';
import { recordContaminationKnowledge, contaminationSurveyOffer, DOMAIN_THRESHOLD } from '../src/data/alienEcology.js';
import { serializeAlienEcologyState, deserializeAlienEcologyState } from '../src/systems/alienEcology.js';

const sectorId = 'sector_charon_expanse';
function setup() {
  const state = createGameState(47), bus = createBus(), helpers = {};
  const ctx = { state, bus, helpers, registry: { get: () => null } };
  Object.create(core).init(ctx);
  const econ = Object.create(economy); econ.init(ctx);
  state.ui.docked = true; state.ui.dockedStationId = 'station_helios';
  state.player.credits = 100; state.simTime = 100;
  return { state, bus, econ };
}

test('station buys the recorded survey once per faction and preserves it across a save', () => {
  const { state, bus, econ } = setup();
  recordContaminationKnowledge(state, sectorId, DOMAIN_THRESHOLD.knowledge);
  const note = state.world.alienEcology.mapKnowledge[sectorId].notes.slice();
  const price = contaminationSurveyOffer(state, sectorId, 'faction_scn').price;
  bus.emit('ui:service', { type: 'sell_contamination_survey', sectorId });
  assert.equal(state.player.credits, 100 + price);
  assert.deepEqual(state.world.alienEcology.mapKnowledge[sectorId].notes, note);
  assert.deepEqual(state.world.alienEcology.mapKnowledge[sectorId].informedFactions.faction_scn.notes, note);
  bus.emit('ui:service', { type: 'sell_contamination_survey', sectorId });
  assert.equal(state.player.credits, 100 + price);
  const saved = serializeAlienEcologyState(state);
  delete state.world.alienEcology;
  deserializeAlienEcologyState(state, saved);
  bus.emit('ui:service', { type: 'sell_contamination_survey', sectorId });
  assert.equal(state.player.credits, 100 + price);
  state.ui.dockedStationId = 'station_ceres';
  bus.emit('ui:service', { type: 'sell_contamination_survey', sectorId });
  assert.equal(state.player.credits, 100 + price * 2);
  econ.destroy();
});

test('old survey saves remain sellable and older notes pay less', () => {
  const { state, bus, econ } = setup();
  recordContaminationKnowledge(state, sectorId, DOMAIN_THRESHOLD.knowledge);
  const oldSave = serializeAlienEcologyState(state);
  delete state.world.alienEcology;
  deserializeAlienEcologyState(state, oldSave);
  const fresh = contaminationSurveyOffer(state, sectorId, 'faction_scn').price;
  state.simTime += 3600;
  const stale = contaminationSurveyOffer(state, sectorId, 'faction_scn').price;
  assert.ok(stale < fresh);
  bus.emit('ui:service', { type: 'sell_contamination_survey', sectorId });
  assert.equal(state.player.credits, 100 + stale);
  econ.destroy();
});
