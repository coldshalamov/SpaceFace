import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { world } from '../src/systems/world.js';
import { insertDressingRow } from '../src/world/dressingTable.js';
import { createSectorArchetypeBank, collectSectorCastSpecs } from '../src/render/sectorArchetypeBank.js';
import { createAssetResidencyRegistry } from '../src/render/residencyManager.js';
import { departureReach } from '../src/render/runtime/residencyAdmissionQueries.js';
import { levelStackFor } from '../src/render/contentManifest.js';

const sectorId = 'sector_helios_prime';

test('Helios loads the selected berth, approaching bodies and raid without the unchosen inventory', async t => {
  const sim = createSimulation({ seed: 4242, systems: [world], updateOrder: [] });
  t.after(() => sim.dispose());
  sim.registry.get('world').enterSector(sectorId);
  const state = sim.state;
  const pilot = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, data: { defId: 'ship_hornet' } });
  state.playerId = pilot.id;
  const place = (id, x) => insertDressingRow(state, { pos: { x, z: 0 }, data: { placeId: id } });
  place('place_welding_drone', 30);
  place('place_power_skid_patched', 100000);
  const pinned = place('place_solar_array', 100000);
  const arrival = sim.spawn({ type: 'ship', pos: { x: 12000, z: 0 }, vel: { x: -1800, z: 0 } });
  const approach = departureReach(state, new Set([pinned.id]));
  assert.ok(approach(arrival));
  const bank = createSectorArchetypeBank();
  const loaded = [];
  await bank.prepareSectorCast({ sectorId, state, approach, loadItem: async item => { loaded.push(item); return {}; } });
  const files = new Set(loaded.map(i => i.ref));
  assert.ok(loaded.some(i => i.sources.includes('entity') && /hornet/.test(i.ref)));
  assert.ok(loaded.some(i => i.sources.includes('dressing') && /welding_drone/.test(i.ref)));
  assert.ok(loaded.some(i => /solar_array/.test(i.ref)));
  assert.ok(!loaded.some(i => /power_skid_patched/.test(i.ref)));
  assert.ok(!loaded.some(i => i.sources.includes('dock-preview')));
  for (const level of levelStackFor({ mode: 'adventure', sectorId })) {
    if (level.tier === 'pack') for (const file of level.files) assert.ok(files.has(file), file);
  }
  const closed = collectSectorCastSpecs(state, sectorId);
  assert.ok(closed.items.some(i => i.sources.includes('dock-preview')));
  assert.ok(closed.items.length > files.size);
  bank.dispose();
});

test('an abandoned same-sector load cannot repin its assets or block a new pilot', async () => {
  const residency = createAssetResidencyRegistry();
  const bank = createSectorArchetypeBank({ residency });
  let release;
  const pending = new Promise(done => { release = done; });
  const start = (id, loadItem) => bank.prepareSectorCast({
    sectorId, state: { entityList: [{ id: 1, type: 'ship', isPlayer: true, data: { defId: id } }] },
    approach: () => true, concurrency: 1, loadItem,
  });
  const old = start('ship_hornet', () => pending);
  bank.releaseAll();
  assert.deepEqual(residency.pinnedSectorIds(), []);
  const next = start('ship_mule', async () => ({}));
  const receipt = await next;
  assert.ok(receipt.completed > 0 && !receipt.aborted);
  release({});
  assert.equal((await old).aborted, true);
  assert.equal(bank.stats().residentArchetypes, receipt.residentCount);
  bank.dispose();
  assert.deepEqual(residency.pinnedSectorIds(), []);
});
