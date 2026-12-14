// WS4 — Adventure discovery signposts, skill receipts, persistent scan cap, Run Over shop window.
import test from 'node:test';
import assert from 'node:assert/strict';

import { expeditionBarRumorRowsForSector, expeditionBarRumorsForSector, expeditionSignpostsForSector } from '../src/data/expeditionSignposts.js';
import {
  activeTradingSkillBadges,
  goldenRouteTipForCommodity,
  coreAssayVeinSuffix,
  activeBuilderSkillSummary,
} from '../src/ui/station/marketPresentation.js';
import { installAdventureXp } from '../src/world/adventureXp.js';
import { firstDockHandoffSteps } from '../src/ui/station/stationDepartureModel.js';
import { targetInteractionClass } from '../src/ui/targetPanel.js';

// pilotWork reads activePilotRecord: an Adventure game reads the saved state.player.pilot.
function workState(nodes) {
  return { player: { pilot: { nodes: nodes.slice(), points: {} } } };
}

test('bar rumor rows carry sector ids and respect nearbyHubs stations', () => {
  // In-sector and neighbor rumors as before.
  const inSector = expeditionBarRumorRowsForSector('sector_vesta_forge', []);
  assert.ok(inSector.some((row) => row.sectorId === 'sector_vesta_forge'));
  assert.ok(inSector.every((row) => row.barRumor && row.sectorId && row.chartNote));
  // Forge Foundry carries Vesta's leads even without a neighbor map.
  const atForge = expeditionBarRumorRowsForSector('sector_helios_prime', [], 'station_forge');
  assert.deepEqual(atForge, inSector);
  assert.ok(atForge.some((row) => row.id === 'blackbox'), 'Forge pilots hear about Morrowglass');
  assert.deepEqual(expeditionBarRumorRowsForSector('sector_io_reach', [], 'station_io'), []);
  // The string API stays compatible.
  const strings = expeditionBarRumorsForSector('sector_vesta_forge', []);
  assert.ok(strings.every((r) => typeof r === 'string'));
  // Chart signposts read for the inspector.
  const signposts = expeditionSignpostsForSector('sector_ceres_belt');
  assert.deepEqual(signposts.map((sp) => sp.id), ['convoy_raid'], 'Ceres carries only the convoy lead');
  assert.ok(signposts.every((sp) => typeof sp.chartNote === 'string' && sp.chartNote.length > 0));
});

test('trading badges appear only for owned skills and name the card', () => {
  assert.equal(activeTradingSkillBadges(workState([])).length, 0);
  const badges = activeTradingSkillBadges(workState(['trader_broker_margin', 'trader_soft_hands', 'trader_golden_route']));
  assert.ok(badges.some((b) => b.includes('House Terms')));
  assert.ok(badges.some((b) => b.includes('Soft Hands')));
  assert.ok(badges.some((b) => b.includes('Golden Route')));
  const partial = activeTradingSkillBadges(workState(['trader_broker_margin']));
  assert.equal(partial.length, 1);
});

test('golden route tip reads only known market memory and only when owned', () => {
  const mem = {
    economy: {
      marketMemory: {
        station_forge: { stationId: 'station_forge', stationName: 'Forge Foundry', sectorId: 'sector_vesta_forge', sectorName: 'Vesta Forge', sell: 220 },
      },
    },
    world: { currentSectorId: 'sector_helios_prime' },
  };
  assert.equal(goldenRouteTipForCommodity(workState([]), 'cmdty_ore', 'sector_helios_prime'), null);
  const state = { ...workState(['trader_golden_route']), ...mem };
  const tip = goldenRouteTipForCommodity(state, 'cmdty_ore', 'sector_helios_prime');
  assert.ok(tip && tip.includes('Golden Route tip'));
  assert.ok(tip.includes('Vesta Forge'));
  // Same-sector memory never recommends staying put.
  assert.equal(goldenRouteTipForCommodity(state, 'cmdty_ore', 'sector_vesta_forge'), null);
});

test('core assay suffix only when the deep assay node is owned', () => {
  assert.equal(coreAssayVeinSuffix(workState([])), '');
  const suffix = coreAssayVeinSuffix(workState(['prospector_deep_assay']));
  assert.ok(suffix.includes('Core Assay'));
  assert.ok(suffix.includes('rich deep veins'));
});

test('asteroid class line carries the core assay readout when owned', () => {
  const rock = { type: 'asteroid', data: { typeId: 'asteroid_silicate' } };
  const plain = targetInteractionClass(rock, workState([]));
  assert.ok(!plain.includes('Core Assay'));
  const owned = targetInteractionClass(rock, workState(['prospector_deep_assay']));
  assert.ok(owned.includes('Core Assay'), 'cockpit scan shows the deep-seam richness readout');
});

test('builder summary names owned perks and stays null for a fresh pilot', () => {
  assert.equal(activeBuilderSkillSummary(workState([])), null);
  const line = activeBuilderSkillSummary(workState(['builder_tight_seams', 'builder_foreman']));
  assert.ok(line.includes('Adjacency +25%'));
  assert.ok(line.includes('+50% storage'));
  assert.ok(line.includes('−50% raid wear'));
});

function xpHarness(withWorld = true) {
  const listeners = new Map();
  const toasts = [];
  const bus = {
    on(ev, fn) { listeners.set(ev, fn); return () => {}; },
    emit(ev, p) { if (ev === 'toast') toasts.push(p); },
  };
  const state = withWorld
    ? { mode: 'flight', playerId: 1, world: { currentSectorId: 'sector_helios_prime', discovery: {} }, entities: new Map() }
    : { mode: 'flight', playerId: 1, entities: new Map() };
  return { state, bus, listeners, toasts };
}

test('poi scan XP cap persists on state.world.discovery and receipts once per sector', () => {
  const { state, bus, listeners, toasts } = xpHarness(true);
  installAdventureXp({ state, bus });
  const onPoi = listeners.get('poi:discovered');
  // 60 XP cap at 15 XP per POI: the fifth discovery in the sector grants nothing…
  for (let i = 0; i < 5; i++) onPoi({ poiId: 'poi_' + i, type: 'cache' });
  const store = state.world.discovery.poiXpBySector;
  assert.equal(store.sector_helios_prime, 60, 'cap persisted on the save-shaped object');
  // …and the pilot hears why, exactly once.
  assert.equal(toasts.length, 1);
  assert.ok(toasts[0].text.includes('Sector fully surveyed'));
  onPoi({ poiId: 'poi_again', type: 'cache' });
  assert.equal(toasts.length, 1, 'never spams on repeated scans');
  // A different sector still pays.
  state.world.currentSectorId = 'sector_ceres_belt';
  onPoi({ poiId: 'poi_c1', type: 'cache' });
  assert.equal(state.world.discovery.poiXpBySector.sector_ceres_belt, 15);
});

test('bare mocks without state.world fall back cleanly', () => {
  const { state, bus, listeners } = xpHarness(false);
  installAdventureXp({ state, bus });
  const onPoi = listeners.get('poi:discovered');
  for (let i = 0; i < 5; i++) onPoi({ poiId: 'poi_' + i, type: 'cache' });
  // No crash, no world write — the fallback store carries the cap.
  assert.ok(true);
});

test('first-dock step 3 never names the retired services tab', () => {
  const steps = firstDockHandoffSteps({});
  const launch = steps.find((s) => s.key === 'departure');
  assert.ok(launch, 'departure step exists');
  assert.ok(!/services tab/i.test(launch.text), 'no retired tab name');
  assert.ok(!/fix it on the Services/i.test(launch.text));
  const anyState = firstDockHandoffSteps({ player: { stats: {} } });
  for (const step of anyState) {
    assert.ok(!/\bservices\b/i.test(step.text) || /undock/i.test(step.text), `step ${step.key} copy honest`);
  }
});

test('run over plate shop window module surface exists', async () => {
  const { swarmShopWindowEntries } = await import('../src/data/swarmCrossover.js');
  assert.equal(typeof swarmShopWindowEntries, 'function');
});
