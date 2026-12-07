import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { titleSaveHasRealProgress } from '../src/ui/screens/mainMenu.js';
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
  assert.match(MENU, /titleSaveHasRealProgress\(scannedLatest\.meta\) \? scannedLatest : null/,
    'the render path filters the latest slot before enabling Continue or choosing the primary verb');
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
