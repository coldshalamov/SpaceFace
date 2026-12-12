import assert from 'node:assert/strict';
import test from 'node:test';
import { swarmPurchasePrice } from '../src/data/survivalDraft.js';
import { swarmBench } from './helpers/swarm-bench.mjs';

test('the first Bench uses real stock, current repair prices and earned Corsair spoils', t => {
  const { state, offers, pick } = swarmBench(t, { wounded: true, clear: true });
  const shelf = offers().filter(row => row.dealt);
  assert.equal(shelf.length, 4);
  assert.equal(new Set(shelf.map(row => row.id)).size, 4);
  const repair = shelf.find(row => row.service === 'hull_patch');
  assert.equal(repair.price, 30);
  const winch = shelf.find(row => row.defId === 'mod_winch_hd');
  assert.equal(winch.price, swarmPurchasePrice(winch.defId));
  assert.ok(shelf.some(row => row.name.includes('BOSS SPOILS') && row.available));
  const player = state.entities.get(state.playerId);
  const before = state.run.credits;
  pick(repair.id);
  assert.equal(player.hull, 80);
  assert.equal(state.run.credits, before - repair.price);
});

test('jumping to the Bench without a clear grants no spoils or free credit', t => {
  const { offers, state } = swarmBench(t, { credits: 0 });
  assert.equal(state.run.credits, 0);
  assert.ok(!offers().some(row => row.name.includes('BOSS SPOILS')));
  assert.ok(!offers().some(row => row.dealt && row.available));
});
