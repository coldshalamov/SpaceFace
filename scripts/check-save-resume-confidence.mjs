#!/usr/bin/env node
// Follow an Adventure save from its file header through Continue and into the loaded flight.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { slotCardFromEnvelopeData } from '../src/save/slotCard.js';
import { saveErrorText } from '../src/ui/saveFeedback.js';
import { latestContinueSave, mainMenuScreen, saveSummaryText } from '../src/ui/screens/mainMenu.js';
import {
  fmtCredits, fmtPlaytime, latestOccupiedSlot, loadRowIds, loadSlotIntent,
  slotBadges, slotConfirmSummary, slotObjectiveSummary, slotRowSubLine, slotSummaryLines,
} from '../src/ui/screens/saveLoad.js';
import { campaignFlight } from '../test/helpers/campaignStore.mjs';
import { makeHarness } from './lib/saveReloadHarness.mjs';

test('Continue names and opens the exact card shown in Load, including its saved trade route', async t => {
  const { save, state, events, bus } = await campaignFlight(t, [
    { name: 'world', serialize() { return { currentSectorId: state.world.currentSectorId }; } },
  ]);
  state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: [] }];
  state.player.activeShipIndex = 0;
  state.player.credits = 12345;
  state.meta.playtimeS = 3660;
  state.entities.get(state.playerId).flags.docked = true;
  state.nav.waypoint = {
    kind: 'trade', label: 'Probe Buyer', sectorId: 'sector_helios_prime', commodityId: 'cmdty_food',
  };
  assert.ok(await save.saveAsync('quick'));
  assert.ok(events.some(row => row.name === 'save:completed'));
  state.player.credits = 9;
  state.nav.waypoint = null;
  const cards = await save.listSlots();
  const latest = latestContinueSave(cards);
  assert.ok(latest);
  const { slot, meta } = latest;
  assert.match(slot, /:quick$/);
  assert.equal(slot, latestOccupiedSlot(cards));
  assert.ok(loadRowIds(cards).includes(slot));
  assert.equal(meta.version, CURRENT_VERSION);
  assert.equal(meta.credits, 12345);
  assert.equal(meta.objectiveSummary, 'Route: Probe Buyer');
  for (const text of [saveSummaryText(slot, meta), slotConfirmSummary(meta)]) {
    for (const part of ['Helios Prime', 'Hitch', meta.objectiveSummary, '12,345 cr', '1h 1m played']) {
      assert.ok(text.includes(part), 'missing ' + part + ' in ' + text);
    }
  }
  const menu = Object.create(mainMenuScreen);
  menu._latestSave = latest;
  menu._render = () => {};
  menu._showContinueFade = () => {};
  const intents = [];
  menu._pick({ bus: { emit: (...args) => intents.push(args) } }, 'continue');
  const press = { ...loadSlotIntent(slot, meta), continued: true };
  assert.deepEqual(intents, [['game:load', press]]);
  let waypoint;
  bus.on('save:loaded', () => { waypoint = state.nav.waypoint; });
  assert.ok(await save.load(press.slot, { savedAt: press.savedAt }));
  assert.equal(state.player.credits, 12345);
  assert.equal(waypoint?.commodityId, 'cmdty_food', 'the trade destination is ready before the load receipt');
  assert.equal(state.entities.get(state.playerId).flags.docked, false);
});

test('a forced departure checkpoint survives the autosave debounce', t => {
  const flight = makeHarness(4242);
  t.after(() => flight.dispose());
  const { save, bus } = flight;
  save._saveStepOpen = true;
  save._lastAutosaveAt = Infinity;
  bus.emit('dock:docked', {});
  assert.ok(!save._autosavePending);
  bus.emit('dock:undocked', {});
  assert.equal(save._autosavePending.reason, 'undock');
  assert.equal(save._autosavePending.force, true);
  const requests = [];
  save.requestAutosave = (reason, options) => requests.push([reason, !!options?.force]);
  for (const event of ['dock:docked', 'jump:arrive', 'story:beatAdvanced', 'player:respawn']) bus.emit(event, {});
  bus.emit('economy:tradeCompleted', { total: 5000 });
  assert.deepEqual(requests, [['dock', false], ['jump', true], ['story', false], ['respawn', true], ['payment', false]]);
});

test('the header, Load row and title agree even when old metadata disagrees', () => {
  const card = {
    savedAt: '2026-06-27T12:00:00Z', credits: 1, summary: { minutes: 42, credits: 12345 },
    sectorName: 'Helios Prime', shipName: 'ship_kestrel', version: CURRENT_VERSION,
  };
  assert.equal(fmtPlaytime(3660), '1h 1m played');
  assert.equal(fmtCredits(12345.4), '12,345 cr');
  for (const text of [slotSummaryLines(card).detail, saveSummaryText('quick', card)]) {
    assert.match(text, /42m played/);
    assert.match(text, /12,345 cr/);
  }
  assert.ok(slotRowSubLine(card).includes('42m\u00a0played'));
  assert.deepEqual(slotBadges('quick', card, 'quick', 'auto'), ['Current', 'v' + CURRENT_VERSION]);
  assert.deepEqual(slotBadges('auto', card, 'quick', 'auto'), ['Latest', 'v' + CURRENT_VERSION]);
  const cards = { quick: { playtimeS: 120 }, auto: { playtimeS: 420 } };
  assert.equal(latestOccupiedSlot(cards), 'auto');
  cards.quick.savedAt = '2026-06-27T12:05:00Z';
  cards.auto.lastSavedAt = '2026-06-27T12:00:00Z';
  assert.equal(latestContinueSave(cards).slot, 'quick');
  cards.quick.reason = 'damaged';
  assert.equal(latestContinueSave(cards).slot, 'auto');
  assert.equal(latestContinueSave({}), null);
});

test('resume copy follows the saved objective and names an unreadable slot', () => {
  const data = { missions: { active: [{ title: 'Supply Run', status: 'active' }] }, story: { beatIndex: 0 } };
  const read = () => slotCardFromEnvelopeData('quick', { fmt: 'spaceface-save', version: CURRENT_VERSION, data });
  assert.match(slotObjectiveSummary(read()), /^Mission: /);
  data.missions.active.length = 0;
  assert.match(slotObjectiveSummary(read()), /^Story: /);
  assert.equal(slotObjectiveSummary({ missionSummary: 'Job', storySummary: 'Story' }), 'Job');
  assert.equal(slotObjectiveSummary({ navObjectiveSummary: 'Route', missionSummary: 'Job' }), 'Route');
  assert.match(saveErrorText({ reason: 'no_save', slot: 'campaign-a:2' }), /No save found for Slot 2/);
  assert.match(saveErrorText({ reason: 'no_player', trigger: 'manual' }), /Start or load a game before saving/);
});
