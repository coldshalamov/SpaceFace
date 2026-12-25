import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { createCareerOriginsSystem, CAREER_ORIGINS_EVENTS } from '../src/careers/origins/careerOrigins.js';
import { cargo, addCargo } from '../src/systems/cargo.js';
import { isHaulerSideLot } from '../src/systems/cargoCustody.js';
import { economy } from '../src/systems/economy.js';
import { factions } from '../src/systems/factions.js';
import { heat } from '../src/systems/heat.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { missions } from '../src/systems/missions.js';
import { acceptMissionOnLane } from '../src/ui/adventureDecisions.js';
import { createLawfulInspectionPrompt } from '../src/ui/lawfulInspectionPrompt.js';
import { setPromptDeck } from '../src/ui/promptDeck.js';

const sectorId = 'sector_helios_prime';
const factionId = 'faction_scn';

function haul(t) {
  const sim = createSimulation({
    seed: 4806,
    systems: [lawSecurity, cargo, economy, factions, heat, missions, createCareerOriginsSystem()],
  });
  t.after(() => sim.dispose?.());
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = sectorId;
  state.world.sectors[sectorId] = { id: sectorId, factionId, security: 0.98, tier: 0 };
  state.player.credits = 5000;
  state.player.heat = 0;
  state.player.cargo.capVolume = state.player.cargo.capMass = 80;
  state.playerId = sim.spawn({
    type: 'ship', team: 0, factionId: null, pos: { x: 0, z: 0 }, hull: 200, hullMax: 200,
    radius: 8, data: { intent: {}, combat: {} },
  }).id;
  bus.emit('game:started', {});
  state.economy.markets = {
    station_helios: { cmdty_food: { stock: 80, lastMid: 18, lastBuy: 20, lastSell: 16, role: 'produce' } },
    station_coalition: { cmdty_food: { stock: 20, lastMid: 26, lastBuy: 28, lastSell: 24, role: 'consume' } },
  };
  // 5c5db013b7 [FND:PLAY-ONE-OPENER] gates career origins while the storyInstalled 47-A
  // ticket is the pilot's one live job (careerOriginsUnlocked); this fixture starts past it.
  state.story.beatIndex = 1;
  sim.registry.get('careerOrigins').offerInFlight({ source: 'fixture' });
  bus.emit(CAREER_ORIGINS_EVENTS.ACCEPT, { careerId: 'hauler' });
  assert.equal(state.player.cargo.items.cmdty_food, 8);
  state.ui.docked = true;
  state.ui.dockedStationId = 'station_coalition';
  bus.emit('dock:docked', { stationId: state.ui.dockedStationId });
  assert.equal(state.player.cargo.items.cmdty_food, undefined);
  assert.equal(state.player.credits, 6120, 'legal wage is already in the bank');
  assert.equal(state.careers.origins.hauler.stepIndex, 1);
  const board = state.missions.boards.station_coalition;
  const lot = board.slots.find(isHaulerSideLot);
  assert.ok(lot, 'the completed manifest puts one separate job on the local board');
  return { sim, state, bus, board, lot };
}

async function takeLot(t) {
  const h = haul(t);
  const { bus, state, lot } = h;
  await acceptMissionOnLane(bus, lot.id);
  assert.equal(state.player.cargo.items.cmdty_stolen_goods, 1);
  assert.ok(state.missions.active.some(isHaulerSideLot));
  assert.equal(state.player.credits, 6120);
  state.ui.docked = false;
  state.ui.dockedStationId = null;
  return h;
}

function inspection({ sim, bus }) {
  sim.spawn({
    type: 'station', team: 2, factionId, pos: { x: 0, z: 0 }, radius: 42,
    data: { stationId: 'station_helios', factionId, dockRadius: 72 },
  });
  sim.spawn({
    type: 'ship', team: 2, factionId, pos: { x: 180, z: 0 }, hull: 140, hullMax: 140, radius: 7,
    data: {
      trafficRole: 'patrol', worldRecordId: 'world:convoy:helios:patrol:01',
      homeSectorId: sectorId, sectorId, durable: true,
      ai: { lawful: true, spawnContext: 'patrol', passive: false }, intent: {}, combat: {},
    },
  });
  let prompt;
  bus.on('lawfulInspection:offered', event => { prompt = event; });
  sim.step();
  assert.ok(prompt?.sideLotId, 'a real patrol offers to take the specific crate');
  return { caseId: prompt.id, sideLotId: prompt.sideLotId };
}

test('leave the crate withdraws only the posted lot, at its own dock, without declining the career', t => {
  const { state, bus, board, lot } = haul(t);
  const decline = () => bus.emit(CAREER_ORIGINS_EVENTS.DECLINE, { careerId: 'hauler', sideLotOfferId: lot.id });
  state.ui.dockedStationId = 'station_helios';
  decline();
  assert.ok(board.slots.includes(lot));
  state.ui.dockedStationId = 'station_coalition';
  const others = board.slots.filter(row => row !== lot);
  decline();
  decline();
  assert.deepEqual(board.slots, others);
  assert.equal(state.careers.origins.hauler.status, 'offered');
  assert.equal(state.careers.origins.hauler.stepIndex, 1);
  assert.equal(state.player.credits, 6120);
});

test('deliver the sealed side lot for the quoted 480 cr exactly once', async t => {
  const { state, bus } = await takeLot(t);
  state.ui.docked = true;
  state.ui.dockedStationId = 'station_helios';
  bus.emit('dock:docked', { stationId: 'station_helios' });
  bus.emit('dock:docked', { stationId: 'station_helios' });
  assert.equal(state.player.cargo.items.cmdty_stolen_goods, undefined);
  assert.equal(state.missions.active.some(isHaulerSideLot), false);
  assert.equal(state.player.credits, 6600);
});

test('surrender the sealed crate, keep legal freight and pay, complete the ordinary scan', async t => {
  const h = await takeLot(t);
  const { state, bus } = h;
  addCargo(state, 'cmdty_food', 2);
  let decision;
  setPromptDeck({
    offerDecision(spec) { decision = spec; return true; },
    updateDecision() { return true; },
    resolveDecision() { return true; },
  });
  const prompt = createLawfulInspectionPrompt({ bus, state });
  t.after(() => { prompt.destroy(); setPromptDeck(null); });
  const choice = { ...inspection(h), choice: 'surrender_lot' };
  const action = decision.choices.find(row => row.id === choice.choice);
  assert.match(action.label, /480 cr/);
  decision.onChoose(action.id, 'keyboard');
  bus.emit('lawfulInspection:choose', choice);
  assert.equal(state.player.cargo.items.cmdty_stolen_goods, undefined);
  assert.equal(state.player.cargo.items.cmdty_food, 2);
  assert.equal(state.missions.active.some(isHaulerSideLot), false);
  assert.equal(state.player.credits, 6120);
  assert.equal(state.player.heat, 0);
  assert.equal(state.player.lawfulInspection.last.outcome, 'cleared');
});

test('risking a scan and getting caught uses normal fines and heat while preserving the legal job', async t => {
  const h = await takeLot(t);
  const { state, bus, sim } = h;
  const choice = inspection(h);
  sim.registry.get('economy')._rng = () => 0;
  bus.emit('lawfulInspection:choose', { ...choice, choice: 'comply' });
  assert.equal(state.player.lawfulInspection.last.outcome, 'contraband_discovered');
  assert.equal(state.player.cargo.items.cmdty_stolen_goods, undefined);
  assert.equal(state.missions.active.some(isHaulerSideLot), false);
  assert.ok(state.player.credits < 6120);
  assert.ok(state.player.heat > 0);
  assert.equal(state.careers.origins.hauler.stepIndex, 1);
});
