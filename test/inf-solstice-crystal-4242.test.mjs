// Seed 4242. Keep the scoop on the same real Massline route that earns the bloom.
import assert from 'node:assert/strict';
import test from 'node:test';
import { COMMODITIES } from '../src/data/commodities.js';
import { lantern } from './helpers/solsticeEncounter.mjs';

test('scooping a Solstice bloom crystal puts two Phosphor Crystals in the hold', async t => {
  const { sim, state, hail, tow, crystals, seat } = await lantern(t);
  hail();
  for (let i = 0; i < 3; i++) tow(i);
  for (let i = 0; i < 600 && !state.solstice.bloomed; i++) sim.step();
  const [crystal] = crystals();
  assert.ok(crystal, 'the bloom dropped a light crystal');
  assert.equal(crystal.data.amount, 2);
  assert.equal(state.player.cargo.items.cmdty_crystal_lumin || 0, 0);

  seat(crystal.pos.x, crystal.pos.z);
  sim.step();
  const phosphor = COMMODITIES.find((row) => row.id === 'cmdty_crystal_lumin');
  assert.equal(phosphor.name, 'Phosphor Crystal');
  assert.equal(state.player.cargo.items.cmdty_crystal_lumin, 2);
  assert.equal(crystal.alive, false);
});
