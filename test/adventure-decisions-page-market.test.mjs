// The page Market must offer "sell now or hold for the forecast" and "haul this to <station>".
// Those decisions quote the mirrored economy. The bare economy export answers 'no_economy'
// on the page because economy.init (the worker) never runs in this process. The fixture builds
// the mirrored market rows with the real owner (no init) and reads them through the page path.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { economy, quote } from '../src/systems/economy.js';
import { addCargo } from '../src/systems/cargo.js';
import { installSimCommandSink, uninstallSimCommandSink } from '../src/core/simLaneCommands.js';
import { presentSurfaceDecisions, chooseAdventureDecision } from '../src/ui/adventureDecisions.js';

const HERE = 'station_helios';
const THERE = 'station_coalition';
const IRON = 'cmdty_ore_iron';
const FOOD = 'cmdty_food';

function page(seed = 4242) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.simTime = 600;
  state.player.credits = 100000;
  state.player.cargo.capVolume = 250;
  state.ui.docked = true;
  state.ui.dockedStationId = HERE;
  // The mirrored page carries the market rows the worker minted. ensureMarket on an
  // uninitialized owner builds exactly those rows without setting economy._instance.
  const owner = Object.create(economy);
  owner.state = state;
  owner.bus = null;
  owner.ctx = { state, bus: null };
  for (const stationId of [HERE, THERE]) owner.ensureMarket(stationId);
  return state;
}

// A live world event starting inside the forecast window: the curve's first point is
// quoted before it opens, the last point inside it, so the gap is a real forecast.
function forecastEvent(state, commodityId, levelMult = 1.8) {
  state.economy.econEvents = [{
    id: `page-market:${commodityId}`,
    type: 'shortage',
    stationId: HERE,
    goods: [commodityId],
    tStart: state.simTime + 90,
    tEnd: state.simTime + 900,
    levelMult,
    spreadMult: 1,
  }];
}

test('the page Market offers a forecast hold and a haul to a real station', () => {
  assert.equal(quote(HERE, IRON, 'buy', 1).reason, 'no_economy',
    'precondition: the bare export has no live economy in this process');
  const state = page();
  addCargo(state, FOOD, 20);
  forecastEvent(state, FOOD);
  state.player.marketMemory = {
    [THERE]: { [IRON]: { buy: 30, sell: 40, seenAt: state.simTime - 50 } },
  };

  const decisions = presentSurfaceDecisions(state, HERE, 'market');

  const forecast = decisions.find((row) => row.kind === 'forecast');
  assert.ok(forecast, 'a held good with a forecast gap offers sell-now-or-hold');
  assert.deepEqual(forecast.options.map((row) => row.id), ['sell_now', 'hold']);
  assert.match(forecast.situation, /Provisions/);

  const haul = decisions.find((row) => row.kind === 'haul');
  assert.ok(haul, 'a better paying berth offers a haul');
  const haulOption = haul.options.find((row) => row.id === 'haul');
  assert.match(haulOption.label, /Haul to Coalition HQ/);
  assert.equal(haulOption.effect.destStationId, THERE);
  assert.equal(haulOption.effect.sourceStationId, HERE);
});

test('the forecast quotes only free freight and never recommends liquidating the magazine', () => {
  const state = page();
  addCargo(state, FOOD, 20);
  state.missions.active = [{ status: 'active', preloadedCargo: true, params: { cmdtyId: FOOD, qty: 5 } }];
  forecastEvent(state, FOOD);
  const forecast = () => presentSurfaceDecisions(state, state.ui.dockedStationId, 'market').find(d => d.kind === 'forecast');
  assert.equal(forecast()?.options[0].effect.qty, 15);
  state.missions.active[0].params.qty = 20;
  assert.equal(forecast(), undefined);

  const station = 'station_customs';
  const owner = Object.assign(Object.create(economy), { state, bus: null, ctx: { state, bus: null } });
  owner.ensureMarket(station);
  state.ui.dockedStationId = station;
  addCargo(state, 'cmdty_munitions', 100);
  forecastEvent(state, 'cmdty_munitions');
  state.economy.econEvents[0].stationId = station;
  assert.ok(state.economy.markets[station].cmdty_munitions);
  assert.equal(forecast(), undefined);
});

test('a held good with no mirrored row at this berth does not drop the next forecast', () => {
  const state = page();
  // The cargo scan is alphabetical: cmdty_food first, cmdty_ore_iron second. Only the
  // second has a mirrored market row and a forecast, so a sticky mint signal from the
  // first must not poison it.
  delete state.economy.markets[HERE][FOOD];
  addCargo(state, FOOD, 1);
  addCargo(state, IRON, 20);
  forecastEvent(state, IRON);
  assert.deepEqual(Object.keys(state.player.cargo.items).sort(), [FOOD, IRON],
    'the scan visits the mirrored-missing good first');

  const decisions = presentSurfaceDecisions(state, HERE, 'market');
  const forecast = decisions.find((row) => row.kind === 'forecast');
  assert.ok(forecast, 'the later candidate still offers its forecast');
  assert.match(forecast.id, new RegExp(`^forecast:${HERE}:${IRON}:`));
});

test('choosing the haul without a live economy re-checks the mirrored price', async () => {
  const state = page();
  state.player.marketMemory = {
    [THERE]: { [IRON]: { buy: 30, sell: 40, seenAt: state.simTime - 50 } },
  };
  const haul = presentSurfaceDecisions(state, HERE, 'market').find((row) => row.kind === 'haul');
  assert.ok(haul, 'the haul is on the page');
  const calls = [];
  installSimCommandSink((descriptor) => {
    if (descriptor.kind !== 'rpc') return true;
    calls.push(descriptor);
    return Promise.resolve({ ok: true, result: { ok: true, result: { ok: true } } });
  });
  try {
    const bus = createBus();
    // The live Market screen passes exactly this context (market.js).
    const result = await chooseAdventureDecision(state, haul.id, 'haul', { bus, economy: null });
    assert.equal(result.ok, true, JSON.stringify(result));
    const trade = calls.find((row) => row.op === 'economyTrade');
    assert.ok(trade, 'the purchase still goes through the economy owner');
    assert.equal(trade.args.sourceStationId, HERE);
    assert.equal(trade.args.requireFullQuantity, true);
  } finally {
    uninstallSimCommandSink();
  }
});
