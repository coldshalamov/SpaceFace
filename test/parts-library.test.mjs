// partsLibrary imports BOSS_HULL_BY_DRESSING_KIND from wholeShipVisualIdentity.
// When that export was absent from HEAD, the named import made the whole module
// fail to load, so every boss ship part behind it failed with it. Pin the load
// seam here: importing partsLibrary (above) must succeed and the boss hull it
// names must reach the live catalog, prewarm list and entity selection.
import assert from 'node:assert/strict';
import test from 'node:test';

import { BOSS_HULL_BY_DRESSING_KIND } from '../src/data/wholeShipVisualIdentity.js';
import { liveSolidGlbCatalog } from '../scripts/lib/liveSolidGlbCatalog.mjs';
import {
  spawnableShipArchetypePrewarmUrls,
  wholeShipHullPlacement,
  wholeShipVisualForEntity,
} from '../src/render/partsLibrary.js';

test('the boss hull export exists and partsLibrary loads with it', () => {
  const hull = BOSS_HULL_BY_DRESSING_KIND.tidal_engine;
  assert.ok(hull, 'BOSS_HULL_BY_DRESSING_KIND.tidal_engine is exported');
  assert.equal(hull.file, 'wholeships/tidal_engine.glb');
  assert.equal(hull.assetId, 'SF_WHOLESHIP_TIDAL_ENGINE');
});

test('the boss hull reaches the live catalog, prewarm list and placement', () => {
  const row = liveSolidGlbCatalog().find((entry) => entry.id === 'tidal_engine');
  assert.ok(row, 'the solid GLB catalog carries the tidal_engine boss hull');
  assert.equal(row.family, 'enemy-hull');
  assert.deepEqual(row.lodFamily, {
    lod0: 'wholeships/tidal_engine.glb',
    lod1: 'wholeships/tidal_engine_lod1.glb',
    lod2: 'wholeships/tidal_engine_lod2.glb',
  });
  assert.equal(row.entityRadius, 60);
  assert.equal(wholeShipHullPlacement({ assetId: BOSS_HULL_BY_DRESSING_KIND.tidal_engine.assetId }).targetLength, 2);

  const prewarm = spawnableShipArchetypePrewarmUrls();
  for (const file of Object.values(row.lodFamily)) {
    assert.ok(prewarm.includes(file), `${file} is prewarmed`);
  }
});

test('a boss entity carrying the tidal dressing kind selects the ring hull', () => {
  // The shape waveMaterialization stamps on the champion (spec.data.bossDressing).
  const selection = wholeShipVisualForEntity({
    type: 'ship', alive: true, id: 'tidal_champion',
    data: { bossDressing: { kind: 'tidal_engine' } },
  });
  assert.equal(selection.file, 'wholeships/tidal_engine.glb');
  assert.equal(selection.assetId, 'SF_WHOLESHIP_TIDAL_ENGINE');
  assert.equal(selection.roleId, 'tidal_engine');
});
