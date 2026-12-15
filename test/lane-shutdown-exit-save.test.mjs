import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignHost } from './helpers/campaignStore.mjs';

test('a prepared quit writes the current Adventure flight exactly once before shutdown', async t => {
  const { h, save, calls, store, host } = await campaignHost(t);
  await h.step();
  assert.equal(h.state.mode, 'flight');
  const { tick, meta: { seed } } = h.state;
  assert.equal((await save.prepareForQuit()).ok, true);
  const writes = calls.filter(call => call.op === 'write');
  assert.equal(writes.length, 1);
  const [{ campaignId, slot }] = writes;
  const row = await store.campaign(campaignId).read(slot);
  const saved = JSON.parse(new TextDecoder().decode(row.payload));
  assert.equal(saved.slot, 'auto');
  assert.equal(saved.data.meta.seed, seed);
  assert.equal(saved.data.entities.tick, tick);
  h.dispose();
  await host.drain();
  assert.equal(calls.filter(call => call.op === 'write').length, 1);
});

test('replacing a worker is teardown, never an implicit exit save of the old run', async t => {
  const { h, calls, host } = await campaignHost(t);
  await h.step();
  h.dispose();
  await host.drain();
  assert.equal(calls.some(call => call.op === 'write'), false);
});
