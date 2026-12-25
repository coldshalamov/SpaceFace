import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignFlight } from './helpers/campaignStore.mjs';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';

// f736857731 (SAVE-S2) moved slot writes off localStorage onto the campaign file
// store: the old localStorage.checkSaveCommit interrupt hook no longer exists.
// The same guarantee is now proved at the store lane instead — a write whose
// host acknowledgement is lost must publish neither a newer title card nor a
// newer playable slot.
test('interrupted final read-back cannot give the title a newer card than the playable slot', async t => {
  const { state, sim, save, request } = await campaignFlight(t);
  assert.ok(await save.saveAsync('a'));
  const previousCards = await save.listSlots();
  assert.ok(Object.values(previousCards).some(card => card.slot?.endsWith(':a')), 'first save publishes its title card');
  const errors = [];
  sim.bus.on('save:error', failure => errors.push(failure));
  const realStore = save.helpers.saveFileStore;
  save.helpers.saveFileStore = createSaveFileStore(async req => {
    if (req.op === 'write') throw new Error('relay interrupted');
    return request(req);
  });
  state.player.credits = state.economy.credits = 8300;
  state.meta.playtimeS += 20;
  assert.equal(await save.saveAsync('a'), false);
  assert.equal(errors.at(-1)?.reason, 'write_failed');
  save.helpers.saveFileStore = realStore;
  assert.deepEqual(await save.listSlots(), previousCards, 'interrupted write publishes no newer card');
  for (const which of ['latest', 'a']) {
    state.player.credits = state.economy.credits = 9999;
    assert.ok(await save.load(which));
    assert.equal(state.player.credits, 2000);
  }
});
