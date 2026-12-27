// SCREENS-1-STATION Part A — station arrival concourse model tests.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { serviceQuote } from '../src/ui/station/serviceQuotes.js';
import { AMMO_BATCH } from '../src/systems/economy.js';
import {
  munitionsService,
  resolveStationIdentity,
  buildServiceBundle,
  buildConcourseNews,
  hasWorksAtStation,
  buildConcourseDoors,
  jobsDoorSummary,
} from '../src/ui/station/concourseModel.js';
import { missionDockAttention, MISSION_ATTENTION_KIND } from '../src/missions/missionAttention.js';

function makeDockedState(stationId = 'station_helios') {
  const state = createGameState(4242);
  const ship = {
    id: 1, type: 'ship', alive: true,
    hull: 86, hullMax: 100, armorHp: 0, armorMax: 0,
  };
  state.playerId = ship.id;
  state.entities = new Map([[ship.id, ship]]);
  state.entityList = [ship];
  state.fuel = { current: 80, max: 100 };
  state.player.credits = 5000;
  state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 40, capMass: 40 };
  state.ui = { ...(state.ui || {}), docked: true, dockedStationId: stationId };
  return { state, ship };
}

test('the market door counts only locally listed goods with free units', () => {
  const { state } = makeDockedState();
  const id = 'station_helios';
  const summary = () => buildConcourseDoors(state, id, {}).find(d => d.id === 'market').summary;
  state.economy = { markets: { [id]: { cmdty_ore_iron: { lastSell: 14 } } } };
  state.player.cargo.items = { cmdty_ore_iron: 3, cmdty_filament_sample: 1, cmdty_munitions: 60 };
  state.missions.active.push({ id: 'delivery', status: 'active', preloadedCargo: true,
    params: { cmdtyId: 'cmdty_ore_iron', qty: 3 } });
  assert.match(summary(), /Nothing to sell here/);
  state.player.cargo.items.cmdty_ore_iron++;
  assert.match(summary(), /1 good available to sell/);
  state.economy.markets[id].cmdty_munitions = { lastSell: 20 };
  assert.match(summary(), /2 goods available to sell/);
});

test('resolveStationIdentity returns station name, authority, and character chartNote', () => {
  const { state } = makeDockedState('station_helios');
  const id = resolveStationIdentity(state, 'station_helios');
  assert.equal(id.name, 'Helios Station');
  assert.match(id.factionName, /Concord/i);
  assert.match(id.chartNote, /Everything in stock/i);
});

test('buildServiceBundle combines repair and refuel into one button and flips to Ship is ready when topped off', () => {
  const { state, ship } = makeDockedState('station_helios');
  const first = buildServiceBundle(state, ship, serviceQuote);
  assert.equal(first.ready, false);
  assert.match(first.primaryLabel, /^Service ship · [\d,]+ cr$/);
  // No shipped weapon draws munitions from the hold, so the hub offers no Rearm and says nothing
  // about munitions (the station vitals hide the Munitions tile on the same rule).
  assert.deepEqual(first.items.map((i) => i.id), ['repair', 'refuel']);
  assert.equal(first.actionableItems.length, 2);
  assert.equal(first.summaryLine, '');

  // After services complete, the button reads "Ship is ready".
  ship.hull = ship.hullMax;
  state.fuel.current = state.fuel.max;
  const ready = buildServiceBundle(state, ship, serviceQuote);
  assert.equal(ready.ready, true);
  assert.equal(ready.primaryLabel, 'Ship is ready');
  assert.equal(ready.actionableItems.length, 0);
});

test('munitions have one source: a full load is the economy batch, Rearm tops up to it at the quoted price', () => {
  const { state, ship } = makeDockedState('station_helios');
  state.player.cargo.capVolume = 400;
  state.player.cargo.items.cmdty_munitions = 40;
  const muni = munitionsService(state, ship, serviceQuote);
  assert.equal(muni.shown, false, 'no fitted weapon draws munitions');
  assert.equal(muni.target, AMMO_BATCH, 'the hub and the vitals read the same full load');
  assert.equal(muni.aboard, 40);
  assert.equal(muni.need, AMMO_BATCH - 40);
  assert.equal(muni.item.amount, AMMO_BATCH - 40, 'Rearm sells the top-up, not a second batch');
  assert.equal(muni.item.priceText, `${(muni.item.amount * 12).toLocaleString('en-US')} cr`);

  state.player.cargo.items.cmdty_munitions = AMMO_BATCH;
  assert.equal(munitionsService(state, ship, serviceQuote).item.done, true);
});

test('concourse shows 4 doors at Helios without player industry and 5 doors when Works applies', () => {
  const { state } = makeDockedState('station_helios');
  const helios = resolveStationIdentity(state, 'station_helios');
  assert.equal(hasWorksAtStation(state, 'station_helios', helios), false);
  const doors4 = buildConcourseDoors(state, 'station_helios', helios);
  // Tests follow f791a472da: the station is four places in one order everywhere — the hub's
  // doors and the bar inside every door both read 1 Jobs, 2 Market, 3 Shipyard, 4 People.
  assert.deepEqual(doors4.map((d) => d.label), ['Jobs', 'Market', 'Shipyard', 'People']);
  for (const d of doors4) {
    assert.ok(d.summary && d.summary.length > 5, `${d.label} has a live one-line summary`);
  }

  // Docking at a refinery or owning a claimed base adds Door 5: Works.
  const ceres = resolveStationIdentity(state, 'station_ceres');
  assert.equal(hasWorksAtStation(state, 'station_ceres', ceres), true);
  state.player.cargo.items.cmdty_ore_iron = 40;
  const doors5 = buildConcourseDoors(state, 'station_ceres', ceres);
  assert.deepEqual(doors5.map((d) => d.label), ['Jobs', 'Market', 'Shipyard', 'People', 'Works']);
  assert.match(doors5[4].summary, /40 ore waiting/i);
});

test('buildConcourseNews returns one prioritized line and elevates Law Desk fines', () => {
  const { state } = makeDockedState('station_helios');
  const helios = resolveStationIdentity(state, 'station_helios');
  const calm = buildConcourseNews(state, 'station_helios', helios);
  assert.ok(calm.tag && calm.text, 'calm arrival still carries one news or wire line');

  state.player.heat = 0.25;
  state.lawSecurity = {
    fineOffer: { stationId: 'station_helios', status: 'offered', amount: 350, causeId: 'test', wantedTier: 'scan', offerSerial: 1 },
  };
  const urgent = buildConcourseNews(state, 'station_helios', helios);
  assert.equal(urgent.priority, 'urgent');
  assert.match(urgent.text, /350 cr/);
});

test('Jobs door reads the shared turn-in attention kind and falls back when cargo is missing', () => {
  const { state } = makeDockedState('station_helios');
  const mission = {
    id: 'job-helios-turn-in', status: 'active', type: 'cargo_delivery',
    stationId: 'station_tethys', destStationId: 'station_helios', destSectorId: 'sector_helios_prime',
    title: 'Haul repair plate', reward_cr: 300,
    params: { cmdtyId: 'cmdty_ore_iron', qty: 2 },
  };
  const offer = {
    id: 'board-open-1', status: 'offered', type: 'cargo_delivery', stationId: 'station_helios',
    destStationId: 'station_tethys', title: 'Open freight', reward_cr: 250, params: {},
  };
  state.missions.active = [mission];
  state.missions.boards = { station_helios: { slots: [offer] } };
  state.player.cargo.items.cmdty_ore_iron = 2;

  const attention = missionDockAttention(state, 'station_helios');
  assert.equal(attention.kind, MISSION_ATTENTION_KIND.TURN_IN);
  assert.equal(jobsDoorSummary(state, 'station_helios', attention), '1 job ready to turn in · 1 open');
  const doors = buildConcourseDoors(state, 'station_helios', resolveStationIdentity(state, 'station_helios'));
  assert.equal(doors.find((door) => door.id === 'contracts').summary, '1 job ready to turn in · 1 open');

  state.player.cargo.items.cmdty_ore_iron = 0;
  const missing = missionDockAttention(state, 'station_helios');
  assert.equal(missing.kind, MISSION_ATTENTION_KIND.ACTIVE);
  const summary = jobsDoorSummary(state, 'station_helios', missing);
  assert.ok(summary.startsWith('Haul repair plate'));
  assert.ok(!summary.includes('ready to turn in'));
});

test('Jobs door counts every job ready to turn in here, ahead of the held job, even with a stale attention', () => {
  const { state } = makeDockedState('station_helios');
  const delivery = (id, title, cmdtyId) => ({
    id, status: 'active', type: 'cargo_delivery', stationId: 'station_tethys', destStationId: 'station_helios',
    destSectorId: 'sector_helios_prime', title, reward_cr: 300, params: { cmdtyId, qty: 2 },
  });
  state.missions.active = [delivery('job-a', 'Haul repair plate', 'cmdty_ore_iron'), delivery('job-b', 'Haul copper', 'cmdty_ore_copper')];
  state.missions.boards = { station_helios: { slots: [] } };
  state.player.cargo.items.cmdty_ore_iron = 2;
  state.player.cargo.items.cmdty_ore_copper = 2;
  const stale = { kind: MISSION_ATTENTION_KIND.ACTIVE, focusMissionId: 'job-a', title: 'Haul repair plate' };
  assert.equal(jobsDoorSummary(state, 'station_helios', stale), '2 jobs ready to turn in');
  state.player.cargo.items.cmdty_ore_copper = 0;
  assert.equal(jobsDoorSummary(state, 'station_helios', null), '1 job ready to turn in');
});
