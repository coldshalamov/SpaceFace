import assert from 'node:assert/strict';
import test from 'node:test';
import { swarmBench } from './helpers/swarm-bench.mjs';

test('the first Bench uses current repair prices without a second deal', t => {
  const { state, offers, pick } = swarmBench(t, { wounded: true, clear: true });
  const repair = offers().find(row => row.service === 'hull_patch');
  assert.equal(repair.price, 30);
  assert.ok(offers().every(row => row.kind === 'hull' || row.kind === 'service'));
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

test('a boss clear leads to the ordinary Bench without a second reward for the wreck', t => {
  for (const wave of [5, 10, 15, 20, 25]) {
    const { offers } = swarmBench(t, { wave, clear: true });
    const rows = offers();
    assert.ok(rows.length, 'round ' + wave + ' opens the Bench');
    assert.ok(rows.every(row => !/BOSS SPOILS/i.test(row.name)), 'round ' + wave);
  }
});
