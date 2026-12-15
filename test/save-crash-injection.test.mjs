import test from 'node:test';
import assert from 'node:assert/strict';
import { createSaveFileHost } from '../scripts/lib/saveFileHost.cjs';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';
import { campaignFlight } from './helpers/campaignStore.mjs';

for (const slot of ['quick', 'auto']) {
  test('a fault at each SFS commit step leaves a complete flight for ' + slot, async t => {
    for (const cut of ['write', 'sync', 'verify', 'backup', 'rename', 'directory']) {
      const { save, state, root, store } = await campaignFlight(t);
      // Fill the auto ring so this is a replacement, just like Quick.
      for (let i = 0; i < (slot === 'auto' ? 3 : 1); ++i) assert.ok(await save.saveAsync(slot));
      const [id] = await store.campaignIds();
      let interrupted;
      const host = createSaveFileHost(root, { afterStep(step) {
        if (step !== cut) return;
        interrupted = step;
        throw new Error('injected interruption');
      } });
      save.helpers.saveFileStore = createSaveFileStore(host.request);
      state.player.credits = 9001;
      assert.equal(await save.saveAsync(slot), false, cut);
      assert.equal(interrupted, cut);
      save.helpers.saveFileStore = store;
      state.player.credits = 0;
      for (const row of await store.campaign(id).list()) {
        assert.ok(await save.load(row.slot), cut);
        assert.ok([2000, 9001].includes(state.player.credits), cut);
      }
    }
  });
}
