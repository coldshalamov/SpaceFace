import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGameState } from '../src/core/gameState.js';
import { departureChipIntent } from '../src/ui/station/stationApp.js';
import { departureReadinessChips } from '../src/ui/station/stationDepartureModel.js';
import { marketResumeSelection } from '../src/ui/station/screens/market.js';

test('Departure links the quoted, unsealed lot to Selling. Fuel in the item name cannot order service', () => {
  const state = createGameState(42);
  state.ui.dockedStationId = 'station_helios';
  state.economy.markets = { station_helios: { cmdty_ore_iron: {}, cmdty_fuel_cells: {} } };
  state.player.cargo = { capVolume: 20, usedVolume: 20, items: { cmdty_ore_iron: 16, cmdty_fuel_cells: 4 } };
  state.missions.active = [{ status: 'active', preloadedCargo: true,
    params: { cmdtyId: 'cmdty_fuel_cells', sealAccounted: true, sealedRemaining: 4 } }];
  const row = departureReadinessChips(state).find(c => c.label === 'Hold');
  assert.match(row.text, /Fuel Cells held/);
  assert.equal(row.verb, 'Sell Iron Ore');
  const intent = departureChipIntent(row);
  assert.equal(intent.destination, 'market');
  const initial = marketResumeSelection({ requestedMode: intent.options.tradeMode,
    requestedCommodityId: intent.options.commodityId, listedIds: Object.keys(state.economy.markets.station_helios) });
  assert.equal(initial.selectedId, 'cmdty_ore_iron');
  assert.equal(initial.applyMode, 'sell');
});

test('a warning takes the pilot to a quote, a wanted notice has no action, and a trade route names the Buy lot', () => {
  const state = createGameState(2);
  state.playerId = 1;
  state.entities.set(1, { hull: 18, hullMax: 100 });
  state.fuel = { current: 8, max: 100 };
  state.player.heat = 1;
  state.nav = { waypoint: { kind: 'trade', commodityId: 'cmdty_fuel_cells', label: 'Helios' } };
  const chips = departureReadinessChips(state);
  const remedy = label => departureChipIntent(chips.find(c => c.label === label));
  assert.equal(remedy('Hull').service, 'repair');
  assert.equal(remedy('Fuel').service, 'refuel');
  assert.equal(remedy('Fuel').destination, 'concourse');
  assert.equal(remedy('Fuel').action, undefined);
  assert.ok(chips.some(c => c.label === 'Heat'));
  assert.equal(remedy('Heat'), null);
  assert.deepEqual(remedy('Route').options, { commodityId: 'cmdty_fuel_cells', tradeMode: 'buy' });
});
