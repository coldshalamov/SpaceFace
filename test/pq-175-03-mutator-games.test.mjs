// PQ-175.03 — Mutators are games.
//
// Seed family 17530. Five weekly Crucible twists, five distinct wave plans.
// The compile-time "best build" solver is deleted; the run itself is the game.
import assert from 'node:assert/strict';
import test from 'node:test';

import { CRUCIBLE_WEEKLY_ROTATION } from '../src/data/survivalMutators.js';
import {
  compileChallenge,
  weeklyGameSignature,
} from '../src/systems/survivalMutators.js';

const SEEDS = Object.freeze(Array.from({ length: 10 }, (_, i) => 17530 + i));
const WAVE = 1;

test('five weekly mutators compile to five distinct rule sets', () => {
  assert.deepEqual(CRUCIBLE_WEEKLY_ROTATION.slice(), [
    'gravity_slalom',
    'heavies_only',
    'weapons_cold',
    'reef',
    'hull_accretion',
  ]);

  const slalom = compileChallenge(17530, ['gravity_slalom'], 'swarm');
  assert.equal(slalom.wellCount, 3);

  const heavies = compileChallenge(17530, ['heavies_only'], 'swarm');
  assert.ok(heavies.plannerMutators.includes('heavies_only'));

  const cold = compileChallenge(17530, ['weapons_cold'], 'swarm');
  assert.equal(cold.physicsOnly, true);
  assert.equal(cold.skipDraft, true);

  const reef = compileChallenge(17530, ['reef'], 'swarm');
  assert.equal(reef.reefLayoutId, 'crucible_reef');

  const accretion = compileChallenge(17530, ['hull_accretion'], 'swarm');
  assert.equal(accretion.hullAccretion, true);
  assert.equal(accretion.accretionMaxBodies, 12);
  assert.equal(accretion.accretionMaxMass, 240);
});

test('five weekly games keep distinct telemetry over 10 seeds', () => {
  const games = {};
  for (const id of CRUCIBLE_WEEKLY_ROTATION) {
    const rows = SEEDS.map((seed) => weeklyGameSignature(id, seed, WAVE));
    const signatures = new Set(rows.map((row) => row.game));
    assert.equal(signatures.size, 1, `${id} must be one game across 17530..17539`);
    games[id] = rows[0];
  }
  assert.equal(games.gravity_slalom.wellCount, 3);
  assert.equal(games.heavies_only.heavyCount, 10);
  assert.equal(games.heavies_only.fodder, 0);
  assert.equal(games.weapons_cold.physicsOnly, true);
  assert.equal(games.reef.reefLayoutId, 'crucible_reef');
  assert.equal(games.hull_accretion.hullAccretion, true);
  const unique = new Set(CRUCIBLE_WEEKLY_ROTATION.map((id) => games[id].game));
  assert.equal(unique.size, 5, JSON.stringify(games, null, 2));
  console.log(
    `GAMES_17530 `
    + CRUCIBLE_WEEKLY_ROTATION.map((id) => `${id}=${games[id].game}`).join(' | '),
  );
});
