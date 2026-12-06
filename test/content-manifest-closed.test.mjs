// The closed content manifest. Step 2 oracle: the registry-backed readers must return exactly the
// entries the pre-registry builders did (their bodies are kept here, and only here, as the oracle).
import assert from 'node:assert/strict';
import test from 'node:test';
import { ENEMY_TYPES } from '../src/data/enemies.js';
import { SECTORS } from '../src/data/sectors.js';
import { SWARM_DROP_DEFS } from '../src/data/swarmDrops.js';
import { SWARM_ARENA_LADDER } from '../src/data/swarmArenaLadder.js';
import { COMBAT_LAB_ARENAS } from '../src/data/combatLabSetups.js';
import {
  swarmContentManifest, adventureSectorManifest, swarmRunEnemyIds, adventureEnemyPoolForSector,
  adventureTrafficShipIds, WRECK_FAMILY_CLASSES,
} from '../src/render/contentManifest.js';

const ENEMY_BY_ID = new Map(ENEMY_TYPES.map((row) => [row.id, row]));

// ---- ORACLE: the old function bodies, verbatim in behaviour -----------------------------------
function oHull(enemyId) {
  const def = ENEMY_BY_ID.get(enemyId);
  if (!def) return { family: 'enemy-hull', id: enemyId, key: `enemy-hull|${enemyId}|unknown`, unknown: true };
  const shape = def.silhouette || 'base';
  return {
    family: 'enemy-hull', id: enemyId, shipId: def.shipId || null, silhouette: def.silhouette || null,
    key: `enemy-hull|${enemyId}|${def.shipId || ''}|${shape}`,
  };
}
function oWeapons(enemyIds) {
  const weapons = new Set();
  for (const id of enemyIds) {
    const def = ENEMY_BY_ID.get(id);
    for (const weapon of (def && def.weapons) || []) if (weapon && weapon.id) weapons.add(weapon.id);
  }
  return [...weapons].sort().map((id) => ({ family: 'weapon-projectile', id, key: `weapon-projectile|${id}` }));
}
function oSort(entries) {
  const byKey = new Map();
  for (const entry of entries) if (!byKey.has(entry.key)) byKey.set(entry.key, entry);
  return [...byKey.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}
function oSwarm({ maxWave = 150, arenaId = null, playerShipId = null } = {}) {
  const enemyIds = swarmRunEnemyIds(maxWave);
  const entries = [];
  for (const id of enemyIds) entries.push(oHull(id));
  for (const id of enemyIds) entries.push({ family: 'enemy-wreck', id, key: `enemy-wreck|${id}` });
  entries.push(...oWeapons(enemyIds));
  for (const drop of SWARM_DROP_DEFS) entries.push({ family: 'pickup', id: drop.id, key: `pickup|${drop.id}` });
  for (const cls of WRECK_FAMILY_CLASSES) entries.push({ family: 'wreck-class', id: cls, key: `wreck-class|${cls}` });
  for (const tier of SWARM_ARENA_LADDER) {
    for (const id of tier.rockTypeIds || []) entries.push({ family: 'debris-rock', id, key: `debris-rock|${id}` });
    for (const id of tier.bodyIds || []) entries.push({ family: 'debris-body', id, key: `debris-body|${id}` });
    for (const id of tier.placeIds || []) entries.push({ family: 'arena-prop', id, key: `arena-prop|${id}` });
  }
  const arenas = arenaId ? [arenaId] : COMBAT_LAB_ARENAS.map((arena) => arena.id);
  for (const id of arenas) entries.push({ family: 'arena-set', id, key: `arena-set|${id}` });
  if (playerShipId) entries.push({ family: 'player-hull', id: playerShipId, key: `player-hull|${playerShipId}` });
  return oSort(entries);
}
function oAdventure(sector) {
  const law = ['patrol_lawman', 'customs_cutter'];
  const opening = ['reaver_pirate', 'patrol_lawman', 'wasp_swarmer'];
  const enemyIds = new Set([...law, ...opening]);
  const density = Number(sector && sector.enemyDensity) || 0;
  if (density > 0) {
    for (const id of adventureEnemyPoolForSector(sector)) enemyIds.add(id);
    if (Number(sector && sector.security) < 0.6) enemyIds.add('patrol_lawman');
  }
  if (((sector && sector.pois) || []).some((poi) => poi && poi.type === 'anomaly' && poi.id === 'poi_boss')) {
    enemyIds.add('dreadnought_boss');
  }
  const sorted = [...enemyIds].sort();
  const entries = [];
  for (const id of sorted) entries.push(oHull(id));
  for (const id of sorted) entries.push({ family: 'enemy-wreck', id, key: `enemy-wreck|${id}` });
  entries.push(...oWeapons(sorted));
  const trafficPerMin = sector && sector.trafficPerMin;
  const traffic = typeof trafficPerMin === 'number' ? Math.min(6, Math.round(trafficPerMin / 4)) : 3;
  if (traffic > 0) for (const id of adventureTrafficShipIds()) entries.push({ family: 'traffic-hull', id, key: `traffic-hull|${id}` });
  for (const cls of WRECK_FAMILY_CLASSES) entries.push({ family: 'wreck-class', id: cls, key: `wreck-class|${cls}` });
  return { enemyIds: sorted, entries: oSort(entries) };
}

test('swarm entries are byte-identical to the pre-registry builder (every option shape)', () => {
  const shapes = [
    {}, { maxWave: 30 }, { maxWave: 30, playerShipId: 'ship_kestrel' },
    { arenaId: COMBAT_LAB_ARENAS[0].id }, { arenaId: 'arena_not_in_the_lab', playerShipId: 'ship_wasp' },
  ];
  for (const opts of shapes) {
    const now = swarmContentManifest(opts);
    assert.deepEqual([...now.entries], oSwarm(opts), `swarm entries moved for ${JSON.stringify(opts)}`);
    assert.deepEqual([...now.enemyIds], swarmRunEnemyIds(opts.maxWave ?? 150));
  }
});

test('adventure entries are byte-identical to the pre-registry builder for every sector, null and a synthetic one', () => {
  const synthetic = { id: 'sector_synthetic', security: 0.2, tier: 3, enemyDensity: 0.5, trafficPerMin: 1, pois: [{ type: 'anomaly', id: 'poi_boss' }] };
  for (const sector of [...SECTORS, null, synthetic]) {
    const now = adventureSectorManifest(sector);
    const old = oAdventure(sector);
    assert.deepEqual([...now.entries], old.entries, `adventure entries moved for ${sector ? sector.id : 'null'}`);
    assert.deepEqual([...now.enemyIds], old.enemyIds);
  }
});
