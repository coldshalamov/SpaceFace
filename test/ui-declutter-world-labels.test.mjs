// UI-DECLUTTER-1: world pickup cards coalesce, and the station nameplate is a seat they avoid.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createFloatLedger, FT_MERGE_WINDOW_S } from '../src/ui/floatingTextRules.js';
import { AVOID_SELECTORS } from '../src/ui/hudAvoidRects.js';

function ledgerAt(now) {
  let t = now;
  const ledger = createFloatLedger({ now: () => t });
  return { ledger, at(next) { t = next; } };
}

test('a coin pickup and its pair 4 s later are one world receipt', () => {
  const { ledger, at } = ledgerAt(100);
  const first = ledger.admit({
    text: '+1 Salvage Electronics', x: 1200, y: 240, priority: 2,
    mergeable: true, mergeWindowS: 6, mergeRadiusPx: 340,
  });
  assert.equal(first.action, 'new');

  at(100 + 4); // four seconds later: past the default 1.5 s window, inside the world-receipt 6 s
  const second = ledger.admit({
    text: '+1 Salvage Electronics', x: 1250, y: 260, priority: 2,
    mergeable: true, mergeWindowS: 6, mergeRadiusPx: 340,
  });
  assert.equal(second.action, 'merged', 'the pair folds into the live card');
  assert.equal(second.entry.text, '+2 Salvage Electronics', 'the card counts both pickups');
  assert.equal(ledger.live.length, 1, 'one card, not two stacked over the nameplate');
});

test('the default combat window still lets distant-in-time words stand apart', () => {
  const { ledger, at } = ledgerAt(0);
  ledger.admit({ text: '+1 Salvage Electronics', x: 100, y: 100, priority: 2 });
  at(FT_MERGE_WINDOW_S + 0.1);
  const next = ledger.admit({ text: '+1 Salvage Electronics', x: 100, y: 100, priority: 2 });
  assert.equal(next.action, 'new', 'outside the ordinary window a separate word is its own card');
});

test('a world receipt seats clear of the station nameplate', () => {
  assert.ok(AVOID_SELECTORS.includes('.sf-discovery-plate'),
    'the discovery plate is a reserved seat for world labels');
});

test('world labels reserve the flight vitals legend overflow', () => {
  assert.ok(AVOID_SELECTORS.includes('#hud .orr-cluster__legend'));
});
