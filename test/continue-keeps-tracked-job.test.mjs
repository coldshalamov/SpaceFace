import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { buildFirstTradeOffer } from '../src/data/economyContractTemplates.js';
import { save } from '../src/save/saveSystem.js';
import { economy } from '../src/systems/economy.js';
import { onboarding } from '../src/systems/onboarding.js';
import { missions as missionsProto } from '../src/systems/missions.js';

const HELIOS = 'sector_helios_prime';

function boot(t) {
  const bytes = new Map();
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = {
    get length() { return bytes.size; },
    key: index => [...bytes.keys()][index] ?? null,
    getItem: key => bytes.get(key) ?? null,
    setItem: (key, value) => bytes.set(key, String(value)),
    removeItem: key => bytes.delete(key),
  };
  const sim = createSimulation({ seed: 471, systems: [economy, missionsProto, onboarding, save], updateOrder: [] });
  t.after(() => {
    sim.dispose();
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
  });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.simTime = 40;
  state.settings.gameplay.tutorialHints = false;
  state.world.currentSectorId = HELIOS;
  state.playerId = sim.spawn({ type: 'ship', hull: 100, radius: 8, pos: { x: 1280, z: -420 } }).id;
  sim.spawn({ type: 'station', pos: { x: 1280, z: -420 }, data: { stationId: 'station_helios', name: 'Helios Station' } });
  state.player.credits = 5000;
  Object.assign(state.player.cargo, { capVolume: 100, capMass: 100 });
  const missions = sim.registry.get('missions');
  missions.newGame();
  return { sim, state, bus, missions, save: sim.registry.get('save') };
}

test('Continue keeps the job the player tracked, not the first active job (the 47-A)', t => {
  const h = boot(t);
  const offer = buildFirstTradeOffer(h.state.meta.seed, { nonce: 'helios' });
  const board = h.missions.ensureBoard(offer.stationId);
  board.slots = board.slots.filter(row => row.id !== offer.id);
  board.slots.push(offer);
  h.bus.emit('ui:acceptMission', { missionId: offer.id });
  const active = h.state.missions.active;
  const chosen = active.find(row => row.sourceOfferId === offer.id);
  assert.ok(chosen, 'the freight job was accepted');
  assert.ok(active.length >= 2 && active[0].id !== chosen.id, 'the tracked job is not active[0]');
  assert.equal(h.state.ui.trackedMissionId, chosen.id, 'accepting tracks the job');
  assert.equal(h.state.nav.waypoint?.missionId, chosen.id);

  const envelope = JSON.parse(JSON.stringify(h.save.serialize('tracked-job')));
  assert.equal(h.save.loadEnvelope(envelope, 'tracked-job'), true);

  assert.equal(h.state.ui.trackedMissionId, chosen.id, 'Continue tracks the same job, not active[0]');
  assert.equal(h.state.nav.waypoint?.missionId, chosen.id, 'the course after Continue points at the tracked job');
});
