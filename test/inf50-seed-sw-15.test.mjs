// SEED-SW-15 — the named-synthesis shelf. fh2-feel-swarm-curve-09b retired the recipes: the
// law this seed used to pin ("at least ten named trades") inverts — the Bench stocks gear only,
// and no seed deals a synthesis row.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { offerDraft } from '../src/data/survivalDraft.js';

const SEED = 4242;

test('seed 4242 still deals a stock shelf, and no row on it is a named synthesis', () => {
  const state = createGameState(SEED);
  assert.equal(state.meta.seed, SEED);
  state.simTime = 0;
  assert.equal(typeof state.rng(), 'number');

  const shelf = offerDraft({
    seed: SEED, wave: 30, ruleset: 'swarm', hullId: 'ship_hawser',
    fittings: ['wpn_pulse_laser_m', null, null, null, null, null, null, null], count: 100,
  });
  assert.equal(shelf.ok, true, 'the seeded draft still deals');
  assert.ok(shelf.offers.length > 0, 'the shelf holds stock rows');
  for (const offer of shelf.offers) {
    assert.notEqual(offer.kind, 'evolution', `${offer.id} is stock, not a synthesis row`);
    assert.equal(offer.consumes, undefined, `${offer.id} consumes nothing — gear only`);
  }
});
