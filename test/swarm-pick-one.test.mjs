import assert from 'node:assert/strict';
import { test } from 'node:test';

import { offerDraft } from '../src/data/survivalDraft.js';
const SEED = 7;
const swarmArgs = {
  seed: SEED, wave: 2, pickCount: 0, rerollCount: 0, count: 8,
  hullId: 'ship_hornet', fittings: [null, null, null], ruleset: 'swarm',
};

test('pool authored deals only written cards; the plain draw is unchanged', () => {
  const authored = offerDraft({ ...swarmArgs, pool: 'authored' });
  assert.equal(authored.ok, true);
  assert.ok(authored.offers.length > 0);
  for (const offer of authored.offers) {
    assert.equal(offer.catalog, false, `${offer.id} is an authored card, not a catalog row`);
  }
  const shelf = offerDraft(swarmArgs);
  assert.ok(shelf.offers.some((offer) => offer.catalog === true), 'the shelf still stocks catalog rows');
  // `count` bounds the DRAW, not the pool: authored keeps every legal row it can offer.
  assert.ok(authored.eligibleCount < shelf.eligibleCount, 'the authored pool is the smaller one');
});
