// fh2-sector-listing-recipes-built-once-per-board — station listings must not
// rebuild the regional recipe list per commodity, and the producedHere
// tier exception must behave exactly as before.
//
// Run: node --test test/sector-listing-recipes-built-once-per-board.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';

import { SECTORS } from '../src/data/sectors.js';
import { COMMODITIES } from '../src/data/commodities.js';
import { listingDefFor, marketRowsFor, sectorEventContext } from '../src/economy/marketModel.js';
import { pressureRecipesForRegion, primaryStationId } from '../src/economy/regionalSupply.js';
import { stationInfo } from '../src/economy/stationMarketProfile.js';

const SECTOR = 'sector_helios_prime';
const STATION = 'station_helios'; // primary (anchor) station of the sector

// The pre-change producedAtStation rule, restated as the expected-listing oracle.
function expectedListed(state, stationId) {
  const info = stationInfo(state, stationId);
  return COMMODITIES.filter((def) => {
    let producedHere = false;
    if (info && info.sectorId && (Number(def.marketTier) || 0) <= 2) {
      for (const r of pressureRecipesForRegion(info.sectorId)) {
        if (r.role === 'produce' && r.stationId === stationId && r.commodityId === def.id) {
          producedHere = true;
          break;
        }
      }
    }
    return listingDefFor(def, info, stationId, { producedHere }) !== null;
  }).map((def) => def.id);
}

test('regional recipes are built once per region and anchor station', () => {
  assert.equal(primaryStationId(SECTOR), STATION);
  const recipes = pressureRecipesForRegion(SECTOR);
  assert.ok(recipes.length > 0 && Object.isFrozen(recipes));
  assert.equal(pressureRecipesForRegion(SECTOR), recipes, 'same region reuses the one array');
  assert.equal(pressureRecipesForRegion(SECTOR, { stationId: STATION }), recipes,
    'the default anchor is the primary station, so it hits the same entry');
  assert.notEqual(pressureRecipesForRegion(SECTOR, { stationId: 'station_elsewhere' }), recipes,
    'a different anchor builds its own array');
});

test('market board and sector buckets match the old per-commodity rule exactly', () => {
  const state = {};
  const rows = marketRowsFor(state, STATION);
  assert.deepEqual(Object.keys(rows), expectedListed(state, STATION));

  // Tier-2 luxury goods at a tier-0 berth: listed only via the producedHere exception.
  assert.ok(rows.cmdty_luxury_goods?.transient === true,
    'producedHere still lifts the tier gate for a tier-2 produced good');
  // cmdty_art is also a helios produce recipe, but tier 3 — the exception never lifts it.
  assert.equal(rows.cmdty_art, undefined, 'tier-3 produced goods stay gated');

  const ctx = sectorEventContext(state, SECTOR);
  assert.deepEqual(ctx.stationGoods[STATION].listed, expectedListed(state, STATION));
  assert.ok(ctx.stationGoods[STATION].listed.includes('cmdty_luxury_goods'));
  assert.ok(!ctx.stationGoods[STATION].listed.includes('cmdty_art'));

  // A non-anchor berth in the same sector gets no exception (recipes anchor at the primary).
  const other = SECTORS.find((s) => s.id === SECTOR).stations.map((s) => s.id)
    .find((id) => id !== STATION);
  assert.ok(other, 'sector has a second station');
  const otherRows = marketRowsFor(state, other);
  assert.deepEqual(Object.keys(otherRows), expectedListed(state, other));
  assert.equal(otherRows.cmdty_luxury_goods, undefined,
    'producedHere does not leak to non-anchor stations');
});
