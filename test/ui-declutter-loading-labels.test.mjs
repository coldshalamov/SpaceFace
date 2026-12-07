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
  assert.equal(plainCookWords('pipeline-drain'), 'Lighting the arena');
  assert.equal(plainWorkDetail({ kind: 'cook-step', step: 'mystery' }, { total: 0, milestones: 1 }), '');
  // POLISH-2: a finished pass reads as a verdict. "11 of 11" under a 90 % bar read as done-but-not,
  // on every load; the line must not quote a completed fraction beside the bar's own shortfall.
  assert.equal(plainWorkDetail({ kind: 'textures', completed: 11, total: 11 }, { total: 11, milestones: 0 }),
    'The pictures are ready');
  assert.equal(plainWorkDetail({ kind: 'programs', completed: 40, total: 40 }, { total: 40, milestones: 0 }),
    'The shaders are compiled');
  assert.equal(plainWorkDetail({ kind: 'geometry', completed: 27, total: 27 }, { total: 27, milestones: 0 }),
    'The scenery is placed');
  // The live count keeps counting until the last unit lands.
  assert.equal(plainWorkDetail({ kind: 'textures', completed: 10, total: 11 }, { total: 11, milestones: 0 }),
    'Getting the pictures ready — 10 of 11');
  // A denominator that grew mid-pass is honest again (the pass is no longer finished).
  assert.equal(plainWorkDetail({ kind: 'textures', completed: 11, total: 17 }, { total: 17, milestones: 0 }),
    'Getting the pictures ready — 11 of 17');
});

test('a running pass names the line, and a finished set holds one verdict', () => {
  // FRAME-QA-4 row 12: two passes share the 90 % band, so the line flipped "The pictures are ready"
  // -> "The scenery is placed" while the load was parked. The pass still landing owns the line.
  assert.equal(plainWorkDetail({ kind: 'textures', completed: 11, total: 11 }, {
    total: 38, milestones: 0, lastCompletedKind: 'textures',
    pending: { kind: 'geometry', completed: 20, total: 27 },
  }), 'Placing the scenery — 20 of 27');
  // Once nothing remains, the last pass to finish is the verdict — a repeated complete report
  // from the other pass cannot alternate the words.
  assert.equal(plainWorkDetail({ kind: 'textures', completed: 11, total: 11 }, {
    total: 38, milestones: 0, lastCompletedKind: 'geometry', pending: null,
  }), 'The scenery is placed');
});
