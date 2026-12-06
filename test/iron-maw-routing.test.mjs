// The Iron Maw wears its own authored body in Swarm and in Adventure. Selected by the capitalBodyId stamp
// both capital-hull paths write, not by the stock hull (ship_leviathan / bruiser) the spec was minted from.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { wholeShipVisualForEntity } from '../src/render/partsLibrary.js';
import { requireCapitalBossEncounter } from '../src/data/encounters/capital-boss.js';
import { IRON_MAW } from '../src/data/encounters/capital-boss/iron-maw.js';
import { decorateCapitalBossSpawnSpec, stampCapitalHullStats } from '../src/missions/capitalBossSpawn.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { SWARM_BOSS_ENEMY_ID } from '../src/data/swarmMode.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const hullOf = (encounter) => encounter.actors.find((a) => a.role === 'capital_hull');
const select = (spec) => wholeShipVisualForEntity({ type: 'ship', alive: true, id: 1, ...spec },
  { requiredWholeShip: true });

test('the Swarm stamp and the Adventure decorate path both select the Maw body', () => {
  const swarm = makeEnemySpawnSpec(SWARM_BOSS_ENEMY_ID, 4, { x: 0, z: 0 });
  assert.equal(swarm.data.defId, 'ship_leviathan', 'the Swarm Maw is minted from the Leviathan row; that defId must not win');
  stampCapitalHullStats(swarm, hullOf(requireCapitalBossEncounter(IRON_MAW.id)));
  const adventure = makeEnemySpawnSpec('bruiser_brawler', 4, { x: 0, z: 0 });
  decorateCapitalBossSpawnSpec(adventure, hullOf(IRON_MAW), IRON_MAW, { missionId: 'm1' });
  for (const [label, spec] of [['swarm', swarm], ['adventure', adventure]]) {
    const visual = select(spec);
    assert.equal(visual.file, 'wholeships/iron_maw.glb', `${label} file`);
    assert.equal(visual.assetId, 'SF_SHIP_IRON_MAW', `${label} asset id`);
  }
  assert.ok(existsSync(resolve(ROOT, 'assets/ships/parts/wholeships/iron_maw.glb')), 'the body ships on disk');
});

test('stock Leviathan and bruiser bodies keep their old files', () => {
  const anvil = makeEnemySpawnSpec('the_anvil', 4, { x: 0, z: 0 });
  const arena = makeEnemySpawnSpec(SWARM_BOSS_ENEMY_ID, 4, { x: 0, z: 0 });   // arena boss: never stamped
  const bruiser = makeEnemySpawnSpec('bruiser_brawler', 4, { x: 0, z: 0 });
  for (const spec of [anvil, arena, bruiser]) {
    assert.notEqual(select(spec).file, 'wholeships/iron_maw.glb');
  }
  assert.equal(select(bruiser).file, 'wholeships/ashline_lode.glb', 'bruiser_brawler is unchanged');
  assert.equal(select(arena).file, select({ data: { defId: 'ship_leviathan', lootTableId: 'dreadnought_boss' } }).file);
});

test('the Maw\'s chunks, halves, slugs and scrap carry the encounter id but never draw as the hull', () => {
  const half = { type: 'wreck', alive: true, id: 2, data: { capitalBossEncounterId: IRON_MAW.id, mawHalf: true } };
  const visual = wholeShipVisualForEntity(half, {});
  assert.notEqual(visual && visual.file, 'wholeships/iron_maw.glb');
});
