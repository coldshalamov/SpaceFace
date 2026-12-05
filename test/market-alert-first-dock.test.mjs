// Row 3 phone evidence (12-05): minute one of a fresh game on a phone profile showed
// "MARKET ALERT: Phosphor Crystal SHORTAGE at Echo Shrine" over the rope lesson. A pilot
// who has never docked has no market context and no way to act on a shortage: the alert is
// noise over the opening. The toast now waits for the career's first dock.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import { shouldToastMarketAlert } from '../src/ui/floatingText.js';

test('no market alert toast before the first dock', () => {
  assert.equal(shouldToastMarketAlert({}), false, 'no careers blob at all: fresh game or swarm');
  assert.equal(shouldToastMarketAlert({ careers: { origins: {} } }), false, 'blob without meta');
  assert.equal(
    shouldToastMarketAlert({ careers: { origins: { __meta: { firstDockAt: null } } } }),
    false,
    'career started but never docked',
  );
});

test('market alerts resume once the pilot has docked', () => {
  assert.equal(
    shouldToastMarketAlert({ careers: { origins: { __meta: { firstDockAt: 120 } } } }),
    true,
  );
});

test('the economy:eventStarted toast handler consults the gate', () => {
  const src = readFileSync(new URL('../src/ui/floatingText.js', import.meta.url), 'utf8');
  const handler = src.slice(src.indexOf("on('economy:eventStarted'"));
  assert.ok(handler.indexOf('shouldToastMarketAlert(state)') < handler.indexOf('CMDTY_BY_ID'),
    'the gate runs before the toast is composed');
});
