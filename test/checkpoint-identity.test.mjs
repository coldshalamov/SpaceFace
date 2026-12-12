import assert from 'node:assert/strict';
import test from 'node:test';
import { checkpointFlight } from './helpers/checkpoint-flight.mjs';

test('interrupted final read-back cannot give the title a newer card than the playable slot', async t => {
  const { state, slots, sim, save } = checkpointFlight(t);
  assert.ok(await save.saveAsync('a'));
  const previous = slots.get('sf.save.a');
  const card = save.listSlots().a;
  const errors = [];
  sim.bus.on('save:error', failure => errors.push(failure));
  // The lane loses its final acknowledgement, including the read-back snapshot.
  globalThis.localStorage.checkSaveCommit = async () => { throw Error('relay interrupted'); };
  globalThis.localStorage.restoreSaveSnapshot = snapshot => {
    for (const [key, value] of Object.entries(snapshot)) if (value == null) slots.delete(key); else slots.set(key, value);
  };
  state.player.credits = state.economy.credits = 8300;
  state.meta.playtimeS += 20;
  assert.equal(await save.saveAsync('a'), false);
  assert.equal(errors.at(-1)?.reason, 'local_storage_write_failed');
  assert.equal(slots.get('sf.save.a'), previous);
  assert.deepEqual(save.listSlots().a, card);
  for (const which of ['latest', 'a']) {
    state.player.credits = state.economy.credits = 9999;
    assert.ok(await save.load(which));
    assert.equal(state.player.credits, 2000);
  }
});
