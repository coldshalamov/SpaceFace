// INF-057 — the chart is the one map: remember chart context (tab, layers, bookmarks, notes)
// via the real screenMemory bag across close/reopen and save/load round-trips, and reset cleanly
// to authored defaults when switching to a fresh save bag.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createScreenMemory } from '../src/ui/screenMemory.js';
import { chartScreen } from '../src/ui/chart/chartScreen.js';
import { setMapOpenIntent } from '../src/ui/mapAuthority.js';

function stateWith(sectorId) {
  return { ui: {}, world: { currentSectorId: sectorId }, simTime: 100 };
}

function makeChart(mem, state) {
  const screen = Object.create(chartScreen);
  screen._ctx = { state, screenMemory: mem };
  screen._layers = { ...chartScreen._layers };
  screen._activeTab = 'place';
  screen._selectedCommodity = 'cmdty_ore_iron';
  screen._bookmarks = [];
  screen._notes = new Map();
  screen._authoredDefaults = null;
  return screen;
}

test('chart: tab, layers, bookmarks and notes survive close/reopen via the real screenMemory bag (the chart is the one map)', () => {
  const state = stateWith('sector_helios_prime');
  const mem = createScreenMemory(state);
  const screen = makeChart(mem, state);
  screen._restoreScreenState();
  screen._activeTab = 'jobs';
  screen._layers.market = false;
  screen._bookmarks = [{ label: 'Helios Dock', focusGlobal: { x: 120, z: -40 }, spanWU: 600 }];
  screen._notes.set('station:station_helios', 'Iron buyer');
  screen._rememberScreenState();

  const reopened = makeChart(mem, state);
  reopened._restoreScreenState();
  assert.equal(reopened._activeTab, 'jobs', 'active tab remembered');
  assert.equal(reopened._layers.market, false, 'layer toggle remembered');
  assert.equal(reopened._bookmarks.length, 1, 'bookmark remembered');
  assert.equal(reopened._bookmarks[0].label, 'Helios Dock');
  assert.equal(reopened._notes.get('station:station_helios'), 'Iron buyer', 'chart note remembered');
});

test('chart: switching to an empty save resets singleton state back to authored defaults', () => {
  const state = stateWith('sector_helios_prime');
  const memA = createScreenMemory(state);
  const screen = makeChart(memA, state);
  screen._restoreScreenState();
  screen._activeTab = 'travel';
  screen._rememberScreenState();

  const memB = createScreenMemory(stateWith('sector_ceres_belt'));
  screen._ctx = { state: stateWith('sector_ceres_belt'), screenMemory: memB };
  screen._restoreScreenState();
  assert.equal(screen._activeTab, 'place', 'fresh save restores authored default tab');
});

test('chart: a bookmark belongs only to the save where the player made it', () => {
  const a = stateWith('sector_helios_prime');
  const b = stateWith('sector_ceres_waypoint');
  const saveA = { state: a, screenMemory: createScreenMemory(a) };
  const saveB = { state: b, screenMemory: createScreenMemory(b) };

  setMapOpenIntent(a, { focus: 'system', sectorId: a.world.currentSectorId, stationId: 'station_helios' });
  chartScreen.onShow(saveA);
  assert.equal(chartScreen._activatePlaceAction('bookmark'), true);
  const [bookmark] = chartScreen._bookmarks;
  assert.ok(bookmark);
  chartScreen.onHide();

  chartScreen.onShow(saveB);
  assert.deepEqual(chartScreen._bookmarks, [], 'a fresh save starts with an empty rail');
  chartScreen.onHide();
  assert.deepEqual(saveB.screenMemory.get('galaxyMap').bookmarks, [], 'closing cannot copy A into B');

  chartScreen.onShow(saveA);
  assert.deepEqual(chartScreen._bookmarks, [bookmark], 'opening A restores its own view');
  chartScreen.onHide();
});

test('chart: remembered context rides the save round-trip like the rest of screenMemory', () => {
  const state = stateWith('sector_helios_prime');
  const mem = createScreenMemory(state);
  const screen = makeChart(mem, state);
  screen._restoreScreenState();
  screen._activeTab = 'jobs';
  screen._bookmarks = [{ label: 'Ceres Seam', focusGlobal: { x: 9, z: -9 }, spanWU: 400 }];
  screen._rememberScreenState();

  const revived = createScreenMemory(stateWith('sector_helios_prime'));
  revived.deserialize(JSON.parse(JSON.stringify(mem.serialize())));

  const restored = makeChart(revived, stateWith('sector_helios_prime'));
  restored._restoreScreenState();
  assert.equal(restored._activeTab, 'jobs', 'chart tab survives save/load');
  assert.equal(restored._bookmarks.length, 1, 'chart bookmark survives save/load');
  assert.deepEqual(restored._bookmarks[0].focusGlobal, { x: 9, z: -9 });
});
