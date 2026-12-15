import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { campaignFlight } from './helpers/campaignStore.mjs';

async function torn(t, backup) {
  const h = await campaignFlight(t);
  const { save, state, root, store } = h;
  state.meta.playtimeS = 300;
  state.player.credits = 777;
  assert.ok(await save.saveAsync('auto'));
  if (backup) {
    // Exercise the full ring so the oldest file obtains a previous generation.
    for (let i = 0; i < 3; i++) {
      state.meta.playtimeS += 100;
      state.player.credits = 555;
      assert.ok(await save.saveAsync('auto'));
    }
  }
  const [id] = await store.campaignIds();
  await writeFile(join(root, 'campaigns', id, 'auto.sfs'), 'torn');
  h.events.length = 0;
  return h;
}

test('damaged newest autosave loads the previous generation and announces the repair', async t => {
  const { save, state, events } = await torn(t, true);
  assert.ok(await save.load('auto'));
  assert.equal(state.meta.playtimeS, 300);
  assert.equal(state.player.credits, 777);
  assert.ok(!events.some(e => e.name === 'save:error'));
  const receipt = events.find(e => e.name === 'save:recovered').payload;
  assert.equal(receipt.source, 'previous_generation');
  assert.equal(receipt.promoted, false);
  assert.equal(new TextDecoder().decode(await save.exportBrokenSlot('auto')), 'torn');
});

test('corrupt only-save leaves the live world byte-identical', async t => {
  const { save, state, events, bus } = await torn(t, false);
  const restoring = t.mock.fn();
  bus.on('save:restoring', restoring);
  const before = JSON.stringify(state);
  assert.equal(await save.load('auto'), false);
  assert.equal(restoring.mock.callCount(), 0);
  assert.equal(JSON.stringify(state), before);
  assert.ok(!events.some(e => e.name === 'save:recovered'));
  assert.equal(events.find(e => e.name === 'save:error').payload.reason, 'checksum');
});
