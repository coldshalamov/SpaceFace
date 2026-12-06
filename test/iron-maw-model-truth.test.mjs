// A capital hull's body id wins the model-truth lookup: its defId is the stock hull it was minted from.
import test from 'node:test';
import assert from 'node:assert/strict';
import { modelTruthRowForEntity, modelTruthRow } from '../src/data/modelTruth.js';
import { isCompoundSkinDynamicEligible } from '../src/data/collisionProxyManifests.js';

test('a Maw spec resolves the iron_maw row even though defId is ship_leviathan', () => {
  const row = modelTruthRowForEntity({ type: 'ship', data: { defId: 'ship_leviathan', lootTableId: 'dreadnought_boss', capitalBodyId: 'iron_maw' } });
  assert.ok(row, 'iron_maw row exists');
  assert.equal(row.id, 'iron_maw');
  assert.equal(row.gameplay.entityRadius, 28);
  assert.equal(modelTruthRow('iron_maw'), row);
});

test('every other Leviathan-minted entity keeps its old row', () => {
  const leviathan = modelTruthRowForEntity({ type: 'ship', data: { defId: 'ship_leviathan' } });
  assert.equal(leviathan.id, 'ship_leviathan');
  for (const data of [{ defId: 'ship_leviathan', lootTableId: 'dreadnought_boss' }, { defId: 'ship_leviathan', lootTableId: 'the_anvil' }]) {
    assert.notEqual(modelTruthRowForEntity({ type: 'ship', data }).id, 'iron_maw');
  }
});

test('the Maw hull is compound-skin eligible like the other capital bodies', () => {
  assert.equal(isCompoundSkinDynamicEligible({ type: 'ship', data: { capitalBodyId: 'iron_maw' } }), true);
});
