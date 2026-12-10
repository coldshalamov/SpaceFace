import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { latestContinueSave, titleLoadAvailable, titleSaveHasRealProgress } from '../src/ui/screens/mainMenu.js';
import { TACTICAL_SYMBOLS } from '../src/ui/map/tacticalMapGrammar.js';
import { boardLeadOfferId, firstHourBoardOfferPresentation } from '../src/ui/station/screens/contracts.js';

const ALERTS = readFileSync(new URL('../src/ui/alerts.js', import.meta.url), 'utf8');
const MENU = readFileSync(new URL('../src/ui/screens/mainMenu.js', import.meta.url), 'utf8');

test('a zero-minute save shell is not offered as Continue, while an older or played save is', () => {
  assert.equal(titleSaveHasRealProgress(null), false);
  assert.equal(titleSaveHasRealProgress({ playtimeS: 0 }), false);
  assert.equal(titleSaveHasRealProgress({ playtimeS: 4 }), false);
  assert.equal(titleSaveHasRealProgress({ playtimeS: 50 }), true, 'a real short session still offers Continue');
  assert.equal(titleSaveHasRealProgress({ playtimeS: 5 }), true);
  assert.equal(titleSaveHasRealProgress({ savedAt: '2026-01-01T00:00:00.000Z' }), true,
    'older saves without a playtime meter still count as real saves');
  assert.match(MENU, /const latest = latestContinueSave\(slots\);/,
    'the render path picks the newest slot with real progress before enabling Continue');
});

test('Continue resumes the older real campaign when the newest save is only a shell', () => {
  const slots = {
    quick: { slot: 'quick', savedAt: '2026-12-10T12:00:00.000Z', playtimeS: 2 },
    slot2: { slot: 'slot2', savedAt: '2026-12-10T11:00:00.000Z', playtimeS: 1200 },
  };
  const picked = latestContinueSave(slots);
  assert.equal(picked && picked.slot, 'slot2',
    'the 2 s newest slot does not hide the older 1200 s campaign');
  assert.equal(latestContinueSave({ quick: slots.quick }), null,
    'with only a shell on disk there is still nothing to Continue');
  assert.equal(titleLoadAvailable({ slot: 'quick', meta: slots.quick }), true,
    'Load availability still follows any save, however young');
  assert.equal(titleLoadAvailable(null), false);
});

test('the gate key and the in-range prompt teach the chart jump rule in one wording (the chart is the one map)', () => {
  assert.match(TACTICAL_SYMBOLS.gate.meaning, /^Open the star map to jump/);
  assert.doesNotMatch(TACTICAL_SYMBOLS.gate.meaning, /Fly in to jump/i);
  assert.match(ALERTS, /open\. Press \$\{BINDINGS\.starmap\.label\} to open the chart\./);
});

test('the posted Ice Volatiles mass-handling run is the first recommendation over the hold-count haul', () => {
  const warm = { id: 'warm_cargo_station_helios', source: 'warmCargoContract', stationId: 'station_helios' };
  const haul = { id: 'first_trade_1_0', source: 'firstTradeContract', stationId: 'station_helios' };
  const state = {
    onboarding: { active: true, finished: false, choiceOfferIds: [] },
    missions: { boards: { station_helios: { slots: [haul, warm] } } },
  };
  assert.deepEqual(firstHourBoardOfferPresentation(state, warm), {
    label: 'RECOMMENDED', rank: -2, kind: 'recommended',
  });
  assert.equal(firstHourBoardOfferPresentation(state, haul), null,
    'the hold-count haul yields the badge while the working mass job is posted');
  assert.equal(boardLeadOfferId([haul, warm], state), warm.id);
});
