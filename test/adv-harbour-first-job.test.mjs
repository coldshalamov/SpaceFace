import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { economy } from '../src/systems/economy.js';
import { missions } from '../src/systems/missions.js';
import { fragileCargo } from '../src/systems/fragileCargo.js';
import { WARM_CARGO_CONTRACT as C } from '../src/data/economyContractTemplates.js';

test('the recommended Ice Volatiles run accepts at Helios and completes once at Ceres', () => {
  const sim = createSimulation({ seed: 47, systems: [economy, missions, fragileCargo] });
  const { state, bus } = sim;
  const desk = sim.registry.get('missions');
  try {
    state.mode = 'flight';
    state.simTime = 100;
    state.world.currentSectorId = 'sector_helios_prime';
    state.onboarding = { active: false, finished: true };
    state.player.credits = 5000;
    state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 80, capMass: 120 };
    state.playerId = sim.spawn({
      type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
      hull: 100, hullMax: 100, radius: 12, data: {},
    }).id;
    state.ui.docked = true;
    state.ui.dockedStationId = C.stationId;
    bus.emit('dock:docked', { stationId: C.stationId });

    const rows = desk.ensureBoard(C.stationId).slots.filter((offer) => offer.source === C.source);
    assert.equal(rows.length, 1, 'the ordinary Helios board posts the Ice Volatiles run');
    assert.equal(rows[0].preloadedCargo, true);
    assert.equal(rows[0].riskTier, 0);
    assert.equal(desk.acceptMission(rows[0].id), true, 'the posted run accepts from Helios');
    const active = state.missions.active.find((mission) => mission.source === C.source);
    assert.ok(active, 'the run is active after acceptance');
    assert.equal(state.player.cargo.items[C.cmdtyId], C.qty, 'the volatile mass is really aboard');

    state.world.currentSectorId = C.destSectorId;
    state.ui.dockedStationId = C.destStationId;
    bus.emit('dock:docked', { stationId: C.destStationId });
    assert.equal(active.status, 'completed', 'docking at Ceres completes the run');
    assert.equal(state.player.credits, 5000 + C.paysCr, 'the posted price pays in full when handled gently');
    assert.equal(state.player.cargo.items[C.cmdtyId] || 0, 0, 'delivered mass leaves the hold');

    bus.emit('dock:docked', { stationId: C.destStationId });
    assert.equal(state.player.credits, 5000 + C.paysCr, 'redocking cannot complete or pay the job twice');
  } finally {
    sim.dispose();
  }
});
