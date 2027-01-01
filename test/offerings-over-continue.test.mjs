// The crates at a find are still there, each in its own place, when the game is saved and continued beside them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { WORLD_ONE_OFFS } from '../src/data/worldOneOffs.js';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';

test('a Continue beside a find keeps every crate that was not taken', async () => {
  const h = await bootSimHost({ seed: 4242 });
  try {
    await h.enterFlight({ steps: 30 });
    for (const sector of ['sector_tethys_junction', 'sector_triton_wake']) {
      const find = WORLD_ONE_OFFS.find(o => o.sectorId === sector && o.offerings?.length > 1);
      const crates = () => new Map(h.state.entityList.filter(e => e.alive && e.data?.offeringFor === find.id)
        .map(e => [e.data.offeringSlot, { what: e.data.commodityId, x: e.pos.x, z: e.pos.z }]));
      h.registry.get('world').enterSector(sector);
      await h.step(30);
      const before = crates();
      assert.equal(before.size, find.offerings.length, sector);
      const taken = h.state.entityList.find(e => e.alive && e.data?.offeringFor === find.id && e.data.offeringSlot === 0);
      h.runtime.getHelpers().removeEntity(taken.id);
      await h.step(5);
      const held = crates();
      assert.equal(held.size, before.size - 1);
      assert.equal((await h.reload()).ok, true);
      await h.step(30);
      const after = crates();
      for (const [slot, crate] of held) {
        const now = after.get(slot);
        assert.equal(now?.what, crate.what, `${sector} slot ${slot}`);
        // A crate knocked by its neighbour is still settling.
        assert.ok(Math.hypot(now.x - crate.x, now.z - crate.z) < 12, `${sector} slot ${slot} stays put`);
      }
      const all = h.state.entityList.filter(e => e.alive && e.data?.offeringFor === find.id);
      assert.equal(all.length, after.size, 'and none of them twice');
    }
  } finally { await h.dispose(); }
});
