import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import { readCookedPlace as room } from '../scripts/lib/cookedPlaces.mjs';
import { assertPlaceBudget, assertSectorClosure, assertSwarmClosure } from '../scripts/build-archetype-table.mjs';
import { COMBAT_LAB_ARENAS } from '../src/data/combatLabSetups.js';
import { SECTORS } from '../src/data/sectors.js';
import { SWARM_CHARACTER_SHEET, SWARM_BROOD_CHARACTER } from '../src/data/swarmCharacter.js';
import { SWARM_ROSTER } from '../src/data/swarmMode.js';
import { SHIPS } from '../src/data/ships.js';
import { archetypeKeyOf } from '../src/data/archetypeKeys.js';
import { draftCatalogFor } from '../src/data/survivalDraft.js';
import { lookupAsset } from '../src/render/assetIndex.js';
import { effects } from '../src/render/flightPrograms.generated.js';
import { PRESET_NEED_SETS, levelStackFor, swarmRunEnemyIds } from '../src/render/contentManifest.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { createTitleContentLeg } from '../src/ui/titleEntry.js';

const read = file => JSON.parse(readFileSync(new URL('../assets/cooked/' + file, import.meta.url)));

test('each arena includes the full mode, its own set, all boss packs and live spawn keys', () => {
  const enemies = swarmRunEnemyIds().map(id => makeEnemySpawnSpec(id, 1, { x: 0, z: 0 }));
  const players = SHIPS.map(ship => makeShipEntitySpec(ship.id, { isPlayer: true, pos: { x: 0, z: 0 } }));
  for (const { id } of COMBAT_LAB_ARENAS) {
    const place = room(id);
    assert.equal(place.id, id);
    for (const level of levelStackFor({ mode: 'swarm', arenaId: id })) {
      assert.ok(place.levels.includes(level.levelId));
      for (const row of level.rows) {
        const record = place.records[row.key];
        assert.ok(record, id + ' missing ' + row.key);
        if (level.tier === 'pack') assert.ok(place.packs[level.levelId].includes(row.key));
        for (const file of row.files) assert.ok(record.packages.includes(lookupAsset(file).key), file);
        if (row.family === 'debris-rock') {
          const key = archetypeKeyOf({ type: 'asteroid', data: { typeId: row.id } });
          assert.ok(place.records[key], key);
        }
      }
    }
    for (const spec of [...enemies, ...players]) {
      const key = archetypeKeyOf(spec);
      assert.ok(place.records[key], id + ' missing ' + key);
    }
    for (const card of draftCatalogFor()) assert.ok(place.records['refit|' + card.defId]);
    for (const row of [...SWARM_CHARACTER_SHEET, ...SWARM_BROOD_CHARACTER]) {
      if (row.tellId) assert.ok(place.records['tell|' + row.tellId]);
    }
    for (const effect of effects) assert.ok(place.records['effect|' + effect.name]);
  }
});

test('each Swarm arena admits distance tiers once and retains true external families', () => {
  for (const { id } of COMBAT_LAB_ARENAS) {
    const place = room(id);
    for (const hull of ['ashline-dart', 'ashline-rig']) {
      assert.ok(place.packages[hull], id + ' needs ' + hull);
      for (const tier of ['-lod1', '-lod2']) {
        assert.ok(!place.packages[hull + tier], id + ' already ships ' + hull + tier + ' in-file');
      }
    }
    const external = ['kestrel', 'kestrel-lod1', 'kestrel-lod2'];
    for (const key of external) assert.ok(place.packages[key], id + ' needs ' + key);
  }
});

test('removing a live roster hull fails the spawn walk in its own room', () => {
  const place = room('helios_core');
  const key = archetypeKeyOf(makeEnemySpawnSpec(SWARM_ROSTER[0].enemyId, 1, { x: 0, z: 0 }));
  assert.ok(place.records[key]);
  delete place.records[key];
  assert.throws(() => assertSwarmClosure(place), error => error.message.includes(place.id + ': missing spawnable ' + key));
});

test('a shared dreadnought cannot stand in for the dedicated arena boss', () => {
  const place = room('lagrange_crucible');
  const key = 'enemy-hull|tidal_engine';
  assert.ok(place.records[key]);
  delete place.records[key];
  assert.throws(() => assertSwarmClosure(place), /missing spawnable enemy-hull[|]tidal_engine/);
});

test('title covers the plate, both doors, spray mark and the actual dwell fetches', async () => {
  const title = room('title');
  const requested = [];
  const win = {
    navigator: {}, location: { protocol: 'https:' },
    async fetch(url) { requested.push(url); return new Response('model'); },
  };
  await createTitleContentLeg({ win, doc: { hidden: false } }).start();
  assert.equal(requested.length, 2);
  assert.deepEqual(Object.values(title.packages).map(pkg => pkg.releaseGlb).sort(), requested.sort());
  for (const id of ['hangar', 'swarm', 'adventure', 'mark']) {
    const [ref] = title.records['title-plate|' + id].textures;
    assert.ok(title.textures[ref] > 0);
  }
  assert.equal(title.textures['assets/ui/generated/title/hangar-x3.webp'], 1920 * 1080 * 4);
});

test('each Adventure sector has a closed place built from its own level stack and preset budget', () => {
  const index = read('archetypes.index.json');
  for (const sector of SECTORS) {
    const entry = index.places.find(p => p.id === sector.id);
    assert.ok(entry, `${sector.id}: the index must list the sector place`);
    assert.equal(entry.file, `places/${sector.id}.json`);
    const place = room(sector.id);
    assert.equal(place.id, sector.id);
    const stack = levelStackFor({ mode: 'adventure', sectorId: sector.id });
    assert.deepEqual(place.levels, stack.map(level => level.levelId),
      `${sector.id}: the place names its full level stack`);
    for (const level of stack) {
      for (const row of level.rows) {
        const record = place.records[row.key];
        assert.ok(record, `${sector.id} missing ${row.key}`);
        if (level.tier === 'pack') assert.ok(place.packs[level.levelId].includes(row.key));
        for (const file of row.files) assert.ok(record.packages.includes(lookupAsset(file).key), file);
      }
    }
    for (const preset of Object.keys(PRESET_NEED_SETS)) {
      assert.equal(place.bytesByPreset[preset], entry.bytesByPreset[preset]);
      assert.ok(place.bytesByPreset[preset] <= PRESET_NEED_SETS[preset].byteBudgetMB * 1048576,
        `${sector.id} fits the ${preset} preset budget`);
    }
    assertSectorClosure(place);
  }
  const broken = room('sector_tethys_junction');
  const removed = Object.keys(broken.records).find(key => key.startsWith('sector-place|place_station_'));
  assert.ok(removed, 'Tethys place names a station row');
  delete broken.records[removed];
  assert.throws(() => assertSectorClosure(broken), /missing sector row/);
});

test('each preset budgets unique geometry and texture bytes and rejects an overrun', () => {
  const index = read('archetypes.index.json');
  assert.deepEqual(index.places.map(p => p.id).sort(),
    ['title', ...COMBAT_LAB_ARENAS.map(a => a.id), ...SECTORS.map(s => s.id)].sort());
  for (const entry of index.places) {
    const place = room(entry.id);
    assert.deepEqual(place.bytesByPreset, entry.bytesByPreset);
    const sum = values => values.reduce((a, b) => a + b, 0);
    const total = sum(Object.values(place.packages).map(p => p.geometryBytes)) + sum(Object.values(place.textures));
    for (const [key, pkg] of Object.entries(place.packages)) {
      assert.equal(pkg.assetId, lookupAsset(key).assetId);
      assert.ok(pkg.parts.length && pkg.geometryBytes > 0, key);
      for (const tex of pkg.textures) assert.equal(place.textures[tex.hash], tex.gpuBytes);
    }
    for (const record of Object.values(place.records)) {
      assert.ok(record.budget > 0);
      const bytes = sum(record.packages.map(key => place.packages[key].geometryBytes))
        + sum(record.textures.map(ref => place.textures[ref]));
      for (const id of Object.keys(PRESET_NEED_SETS)) assert.equal(record.bytesByPreset[id], bytes);
    }
    for (const id of Object.keys(PRESET_NEED_SETS)) assert.equal(place.bytesByPreset[id], total);
    assertPlaceBudget(place);
  }
  const place = room('helios_core');
  place.bytesByPreset.phone = PRESET_NEED_SETS.phone.byteBudgetMB * 1048576 + 1;
  assert.throws(() => assertPlaceBudget(place), /helios_core exceeds phone budget/);
});
