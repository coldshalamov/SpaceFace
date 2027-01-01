// "Sell salvage and take the job" must check first: when selling the salvage lots would still
// leave the job refused (the hold stays too full for the contract's load), the board must not
// offer the sale at all — selling first and failing after spends the pilot's cargo for nothing.
import assert from 'node:assert/strict';
import test from 'node:test';
import { slotCountForCargoCap } from '../src/data/cargoSlots.js';
import { missionDossierHtml } from '../src/ui/station/screens/contracts.js';

function makeState() {
  // Eight slots, all full: seven Provisions stacks and one Iron Ore unit. The ore is the only
  // opening salvage aboard, so selling it frees exactly one slot.
  const slots = [
    ...Array.from({ length: 7 }, () => ({ commodityId: 'cmdty_food', qty: 20 })),
    { commodityId: 'cmdty_ore_iron', qty: 1 },
  ];
  return {
    simTime: 0,
    playerId: 1,
    player: {
      credits: 10_000,
      cargo: {
        items: { cmdty_food: 140, cmdty_ore_iron: 1 },
        usedVolume: 141, usedMass: 0, capVolume: 8, capMass: 100,
        slots, slotCount: slotCountForCargoCap(8),
      },
    },
    missions: { active: [], config: { maxActive: 8, cruiseSpeedRef: 140 } },
    world: { currentSectorId: 'sector_helios_prime', sectors: {} },
    ui: { dockedStationId: 'station_helios' },
    entities: new Map(),
    economy: {
      markets: {
        station_helios: {
          cmdty_ore_iron: { stock: 20, buy: 20, sell: 10, lastBuy: 20, lastSell: 10, baseEq: 20 },
        },
      },
    },
  };
}

function makeOffer(qty) {
  return {
    id: 'sell_salvage_check',
    type: 'cargo_delivery',
    params: { cmdtyId: 'cmdty_gas_hydrogen', qty },
    reward_cr: 900,
    collateral_cr: 400,
    riskTier: 1,
    destStationId: 'station_beltout',
    destSectorId: 'sector_ceres_belt',
    distance: 1200,
    title: 'Gas to Beltout',
  };
}

test('a salvage sale that still leaves the hold too full is not offered', () => {
  const state = makeState();
  // Selling the one ore unit frees one slot: 10 gas units fit, this load needs 12.
  const html = missionDossierHtml(makeOffer(12), state, { openingSell: true });
  assert.doesNotMatch(html, /Sell salvage and take the job/, 'the board must not promise a sale it cannot spend');
  assert.match(html, /Not ready yet/, 'the blocked word stands instead');
  assert.match(html, /hold space/, 'and the reason is still on the dossier');
  assert.equal(state.player.cargo.items.cmdty_ore_iron, 1, 'nothing was sold');
});

test('a salvage sale that frees the whole load is still offered', () => {
  const state = makeState();
  // Same hold, smaller load: the one freed slot takes 10 units, this load needs 2.
  const html = missionDossierHtml(makeOffer(2), state, { openingSell: true });
  assert.match(html, /Sell salvage and take the job/, 'the honest sale stays on the board');
});
