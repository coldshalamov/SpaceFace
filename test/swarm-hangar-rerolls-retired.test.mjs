// fh2-converge-rerolls-track-retired — the Swarm Hangar never sells a Rerolls rank a run
// ignores. The track stays in HANGAR_TRACKS for the save shape and legacy service marks;
// activeHangarTracks/buyTrack leave it off the shop.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  activeHangarTracks,
  buyTrack,
  emptyHangar,
  isRetiredHangarTrack,
  migrateHangar,
} from '../src/data/swarmHangar.js';

test('the Hangar never lists a Rerolls rank for sale', () => {
  const ids = activeHangarTracks().map((track) => track.id);
  assert.equal(ids.includes('rerolls'), false, 'no Rerolls row reaches the Swarm door');
});

test('rerolls is a retired track, refused like the five stat tracks', () => {
  assert.equal(isRetiredHangarTrack('rerolls'), true);
  const refused = buyTrack({ ...emptyHangar(), bounty: 1000 }, 'rerolls');
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'retired');
  assert.equal(refused.hangar.bounty, 1000, 'no bounty buys a dead rank');
});

test('a saved Rerolls rank migrates untouched as a service mark', () => {
  const hangar = migrateHangar({ ranks: { rerolls: 3 } });
  assert.equal(hangar.ranks.rerolls, 3,
    'rerolls are retired: the run never reads them, the saved rank is a service mark');
});
