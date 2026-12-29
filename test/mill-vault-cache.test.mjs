import test from 'node:test';
import assert from 'node:assert/strict';

import { SECTORS } from '../src/data/sectors.js';
import { THE_MILL_LOCAL_POS } from '../src/data/environmentalMachinery.js';

test('the first vault cache sits at the Mill mouth with its platinoid stack', () => {
  const ceres = SECTORS.find((s) => s.id === 'sector_ceres_belt');
  assert.ok(ceres, 'Ceres Belt sector exists');
  const vaults = ceres.pois.filter((p) => p.id === 'poi_ceres_mill_vault');
  assert.equal(vaults.length, 1, 'exactly one poi_ceres_mill_vault row');
  const vault = vaults[0];
  assert.deepEqual(vault.pos, { x: 300, z: 2150 });
  assert.equal(vault.type, 'cache');
  assert.deepEqual(vault.contents, { commodityId: 'cmdty_ore_platinoid', amount: 6 });
  assert.deepEqual(vault.pos, { x: THE_MILL_LOCAL_POS.x, z: THE_MILL_LOCAL_POS.z },
    'the vault stands where the Mill stands');
});

test('no other placed Ceres poi crowds the vault', () => {
  const ceres = SECTORS.find((s) => s.id === 'sector_ceres_belt');
  for (const poi of ceres.pois) {
    if (poi.id === 'poi_ceres_mill_vault' || !poi.pos) continue;
    const d = Math.hypot(poi.pos.x - 300, poi.pos.z - 2150);
    assert.ok(d > 300, `${poi.id} sits ${Math.round(d)} wu from the vault, inside the 300 wu pocket`);
  }
});
