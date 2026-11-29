import test from 'node:test';
import assert from 'node:assert/strict';

import {
  HUD_RATES,
  HUD_RATE_GROUPS,
  createHudRateTable,
  hudRatePhase,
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

test('a 5 Hz group paints five times in a second of 60 Hz frames, never every frame', () => {
  const table = createHudRateTable();
  let paints = 0;
  for (let i = 0; i < 60; i++) {
    table.beginFrame(1 / 60);
    if (table.due('readouts')) paints += 1;
  }
  assert.ok(paints >= 5 && paints <= 6,
    `a 5 Hz readout must paint 5-6 times in 60 frames, painted ${paints}`);
});

test('a 5 Hz group paints five times a second at 30 fps too (the rate does not collapse)', () => {
  const table = createHudRateTable();
  let paints = 0;
  for (let i = 0; i < 30; i++) {
    table.beginFrame(1 / 30);
    if (table.due('readouts')) paints += 1;
  }
  assert.ok(paints >= 5 && paints <= 6,
    `a 5 Hz readout must still paint 5 times in 30 frames, painted ${paints}`);
});

test('the every-frame groups are due on every frame', () => {
  const table = createHudRateTable();
  for (let i = 0; i < 12; i++) {
    table.beginFrame(1 / 60);
    for (const group of ['speedGauge', 'reticle', 'lock', 'lineState', 'hitFlash']) {
      assert.equal(table.due(group), true, `${group} must be due every frame`);
    }
  }
});

test('the slow groups are staggered: the 5 Hz families never share a frame', () => {
  const table = createHudRateTable();
  const FIVE = ['readouts', 'tetherBlock', 'counters', 'objectiveText',
    'missionTracker', 'contextRow', 'contactRoster'];
  const seen = new Map();
  // Skip the first arm frame: every group is deliberately due there to build a complete HUD.
  for (let i = 0; i < 180; i++) {
    table.beginFrame(1 / 60);
    for (const group of FIVE) {
      if (table.due(group) && i > 0) {
        if (!seen.has(group)) seen.set(group, new Set());
        seen.get(group).add(i);
      }
    }
  }
  assert.equal(seen.size, FIVE.length, 'every 5 Hz family must actually paint');
  let collisions = 0;
  const groups = [...seen.keys()];
  for (let a = 0; a < groups.length; a++) {
    for (let b = a + 1; b < groups.length; b++) {
      const left = seen.get(groups[a]);
      const right = seen.get(groups[b]);
      for (const frame of left) if (right.has(frame)) collisions += 1;
    }
  }
  assert.equal(collisions, 0, `5 Hz families landed on ${collisions} shared frames`);
});

test('no settled frame carries more than two slow families', () => {
  const table = createHudRateTable();
  const SLOW = ['readouts', 'tetherBlock', 'counters', 'objectiveText',
    'missionTracker', 'contextRow', 'targetCard', 'contactRoster'];
  const perFrame = [];
  for (let i = 0; i < 600; i++) {
    table.beginFrame(1 / 60);
    let n = 0;
    for (const group of SLOW) if (table.due(group)) n += 1;
    if (i > 0) perFrame.push(n);
  }
  const worst = Math.max(...perFrame);
  assert.ok(worst <= 2, `a settled frame carried ${worst} slow families; the stagger is broken`);
  assert.ok(perFrame.filter((n) => n === 0).length > 100,
    'most frames must carry no slow family at all');
});

test('the phase helper spreads groups inside one interval', () => {
  const phases = HUD_RATE_GROUPS.map((group, index) => hudRatePhase(group, index));
  const unique = new Set(phases.map((value) => value.toFixed(3)));
  assert.equal(unique.size, phases.length, 'every group gets its own phase');
  for (const value of phases) assert.ok(value >= 0 && value < 1);
});

test('request() makes a changed value paint on the very next frame', () => {
  const table = createHudRateTable({ ...HUD_RATES }, { startReady: false });
  for (let i = 0; i < 6; i++) { table.beginFrame(1 / 60); table.due('readouts'); }
  table.request('readouts');
  assert.equal(table.due('readouts'), true, 'an urgent change must not wait for the clock');
});

test('a long frame does not repay a stall with a burst of catch-up paints', () => {
  const table = createHudRateTable();
  table.beginFrame(1 / 60);
  table.due('readouts');
  let paints = 0;
  for (let i = 0; i < 3; i++) {
    table.beginFrame(0.2);
    if (table.due('readouts')) paints += 1;
  }
  assert.equal(paints, 3, 'three huge frames are three paint opportunities, not nine');
});

test('an unknown group fails open to every frame instead of silently dropping a readout', () => {
  const table = createHudRateTable();
  table.beginFrame(1 / 60);
  assert.equal(table.due('a-group-a-later-pass-added'), true);
  assert.equal(table.hz('a-group-a-later-pass-added'), 0);
});

test('reset() re-arms every group for a forced refresh', () => {
  const table = createHudRateTable();
  for (let i = 0; i < 6; i++) { table.beginFrame(1 / 60); table.due('readouts'); }
  table.reset();
  table.beginFrame(1 / 60);
  assert.equal(table.due('readouts'), true, 'a reset frame paints everything once');
});
