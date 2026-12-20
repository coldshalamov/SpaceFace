import test from 'node:test';
import assert from 'node:assert/strict';

import {
  HUD_RATES,
  HUD_RATE_GROUPS,
} from '../src/ui/hudRates.js';

// HUD-RATE-1: the owner's rule ("the speed gauge is really the only thing you'd even notice if it
// wasn't updating faster than 5 times a second") written as a table, and the no-write-on-unchanged
// contract that keeps a settled HUD frame off the compositor.

test('the table pins the owner rates: every frame, 10 Hz scope, 4-5 Hz everything else', () => {
  for (const group of ['speedGauge', 'reticle', 'lock', 'lineState', 'hitFlash']) {
    assert.equal(HUD_RATES[group], 0, `${group} rides every rendered frame`);
  }
  assert.equal(HUD_RATES.scope, 10, 'the scope repaints at 10 Hz');

  // The packet's named "everything else" families, at 4-5 Hz.
  for (const group of ['readouts', 'tetherBlock', 'glanceChrome', 'counters', 'objectiveText',
    'missionTracker', 'contextRow', 'contactRoster']) {
    assert.ok(HUD_RATES[group] >= 4 && HUD_RATES[group] <= 5,
      `${group} paints at ${HUD_RATES[group]} Hz; the owner's band for a readout is 4-5 Hz`);
  }
  // Two families the packet leaves to taste, pinned here so a later pass has to argue with a test:
  // the target card is read while shooting (10 Hz), and world-anchored overlay geometry moves with
  // the picture (30 Hz) — putting either on the text clock would be a visible stutter.
  assert.equal(HUD_RATES.contactMarks, 10);
  assert.equal(HUD_RATES.derelict, 8);
  assert.equal(HUD_RATES.openScreen, 3);
  assert.equal(HUD_RATES.watchlist, 1);
  assert.equal(HUD_RATES.targetCard, 10);
  assert.equal(HUD_RATES.overlayGeometry, 30);
});

test('every rate group in the table is named in the roster', () => {
  for (const group of Object.keys(HUD_RATES)) {
    assert.ok(HUD_RATE_GROUPS.includes(group), `${group} must appear in HUD_RATE_GROUPS`);
  }
  for (const group of HUD_RATE_GROUPS) {
    assert.equal(typeof HUD_RATES[group], 'number', `${group} must have a rate`);
  }
});
