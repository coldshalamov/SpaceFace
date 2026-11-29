import assert from 'node:assert/strict';
import test from 'node:test';

import { ENEMY_TYPES } from '../src/data/enemies.js';
import { swarmCharacterFor } from '../src/data/swarmCharacter.js';

const enemy = (id) => ENEMY_TYPES.find((row) => row.id === id);

test('SWARM-TUNE-1 Swarm enemy movement outliers own their mass bands', () => {
  assert.equal(enemy('wasp_swarmer').turnRate, 2.35, 'wasp movement was already in band; only its HP was audited');
  assert.equal(enemy('choir_zealot').turnRate, 2.1);
  assert.equal(enemy('detonator_dart').turnRate, 1.7);
  assert.equal(swarmCharacterFor('detonator_dart').speed, 140);
  assert.equal(enemy('bruiser_brawler').turnRate, 0.95);
  assert.equal(enemy('bruiser_brawler').accel, 52);
  assert.equal(enemy('patrol_lawman').turnRate, 1.15);
  assert.equal(enemy('patrol_lawman').accel, 65);
  assert.equal(enemy('brood_tendril').turnRate, 0.65);
  assert.equal(enemy('brood_tendril').accel, 35);
  assert.equal(enemy('casket_worm').turnRate, 0.55);
  assert.equal(enemy('casket_worm').accel, 32);
});
