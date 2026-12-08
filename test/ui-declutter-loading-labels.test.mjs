// UI-DECLUTTER-1: the loading shell says one thing per line.
// A finished system count is "All systems online", never "11 of 11" beside a bar that has not
// reached its band; an unnamed cook step prints no second stage label under the stage label.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { plainCookWords, plainWorkDetail, systemsOnlineDetail } from '../src/ui/loadingPresenter.js';

test('a finished system count is a verdict, not a fraction beside a 90 % bar', () => {
  assert.equal(systemsOnlineDetail(11, 11), 'All systems online');
  assert.equal(systemsOnlineDetail(12, 11), 'All systems online');
  assert.equal(systemsOnlineDetail(7, 11), '7 of 11 online');
  assert.equal(systemsOnlineDetail(0, 0), 'Starting flight systems');
});

test('an unnamed cook step adds no second stage label', () => {
  assert.equal(plainCookWords('unknown-step'), '');
  assert.equal(plainCookWords('mesh-stage'), 'Preparing ships');
  assert.equal(plainCookWords('pipeline-drain'), 'Lights nearly warm');
  assert.equal(plainWorkDetail({ kind: 'cook-step', step: 'mystery' }, { total: 0, milestones: 1 }), '');
  // POLISH-2: a finished pass reads as a verdict. "11 of 11" under a 90 % bar read as done-but-not,
  // on every load; the line must not quote a completed fraction beside the bar's own shortfall.
  assert.equal(plainWorkDetail({ kind: 'textures', completed: 11, total: 11 }, { total: 11, milestones: 0 }),
    'The floodlights are hung');
  assert.equal(plainWorkDetail({ kind: 'programs', completed: 40, total: 40 }, { total: 40, milestones: 0 }),
    'The lights are warm');
  assert.equal(plainWorkDetail({ kind: 'geometry', completed: 27, total: 27 }, { total: 27, milestones: 0 }),
    'Every piece is placed');
  // The live count keeps counting until the last unit lands.
  assert.equal(plainWorkDetail({ kind: 'textures', completed: 10, total: 11 }, { total: 11, milestones: 0 }),
    'Hanging the floodlights — 10 of 11');
  // A denominator that grew mid-pass is honest again (the pass is no longer finished).
  assert.equal(plainWorkDetail({ kind: 'textures', completed: 11, total: 17 }, { total: 17, milestones: 0 }),
    'Hanging the floodlights — 11 of 17');
});

test('a running pass names the line, and a finished set holds one verdict', () => {
  // FRAME-QA-4 row 12: two passes share the 90 % band, so the line flipped "The floodlights are hung"
  // -> "Every piece is placed" while the load was parked. The pass still landing owns the line.
  assert.equal(plainWorkDetail({ kind: 'textures', completed: 11, total: 11 }, {
    total: 38, milestones: 0, lastCompletedKind: 'textures',
    pending: { kind: 'geometry', completed: 20, total: 27 },
  }), 'Pieces placed — 20 of 27');
  // Once nothing remains, the last pass to finish is the verdict — a repeated complete report
  // from the other pass cannot alternate the words.
  assert.equal(plainWorkDetail({ kind: 'textures', completed: 11, total: 11 }, {
    total: 38, milestones: 0, lastCompletedKind: 'geometry', pending: null,
  }), 'Every piece is placed');
});

test('a count never goes backwards: one overall figure that rises, and a lower one is dropped (showframes-loading-alive)', () => {
  const floor = { max: 0 };
  const first = plainWorkDetail({ kind: 'textures', completed: 19, total: 35 }, {
    completed: 19, total: 35, milestones: 0, pending: { kind: 'textures', completed: 19, total: 35 } }, floor);
  assert.equal(first, 'Hanging the floodlights — 19 of 35');
  // The next pass starts at 1 of 2: the overall figure is what is shown, and it only rises.
  const next = plainWorkDetail({ kind: 'geometry', completed: 1, total: 2 }, {
    completed: 20, total: 37, milestones: 0, pending: { kind: 'geometry', completed: 1, total: 2 } }, floor);
  assert.equal(next, 'Pieces placed — 20 of 37');
  // A stage that restarts its own tally cannot print a smaller number: the words stay, the count goes.
  const reset = plainWorkDetail({ kind: 'programs', completed: 1, total: 2 }, {
    completed: 1, total: 2, milestones: 0, pending: { kind: 'programs', completed: 1, total: 2 } }, floor);
  assert.equal(reset, 'Lights warmed');
});
