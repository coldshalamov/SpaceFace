// Frontier palette identity: every frontier sector carries the one live colour-class
// object for its key, and the aggregation boundary loads without a module cycle.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SECTOR_PALETTE_CLASSES, SECTORS } from '../src/data/sectors.js';

test('frontierRegions/index.js loads first, without a palette cycle', async () => {
  const frontier = await import('../src/data/frontierRegions/index.js');
  assert.ok(frontier.FRONTIER_SECTORS, 'aggregation boundary loaded');
  assert.equal(frontier.FRONTIER_SECTORS.length, 14);
});

test('every frontier sector palette is the live SECTOR_PALETTE_CLASSES object', async () => {
  const { FRONTIER_SECTOR_IDS, FRONTIER_SECTORS } = await import('../src/data/frontierRegions/index.js');
  const live = new Set(SECTORS.map((s) => s.id));
  for (const sector of FRONTIER_SECTORS) {
    const key = sector.paletteKey || sector.paletteClass;
    assert.ok(SECTOR_PALETTE_CLASSES[key], `${sector.id}: unknown palette key ${key}`);
    assert.equal(
      sector.palette,
      SECTOR_PALETTE_CLASSES[key],
      `${sector.id}: palette must be the shared class object for ${key}`,
    );
    assert.ok(live.has(sector.id), `${sector.id}: frontier sector is wired into live SECTORS`);
  }
  assert.equal(FRONTIER_SECTOR_IDS.length, 14);
});
