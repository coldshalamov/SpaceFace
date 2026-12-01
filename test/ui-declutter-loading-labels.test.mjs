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
  assert.equal(plainWorkDetail({ kind: 'textures', completed: 11, total: 11 }, { total: 11, milestones: 0 }),
    'Uploading the textures — 11 of 11');
});
