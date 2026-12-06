import test from 'node:test';
import assert from 'node:assert/strict';
import { isIronMawEntity } from '../src/data/ironMawIdentity.js';
import { requireCapitalBossEncounter } from '../src/data/encounters/capital-boss.js';
import { IRON_MAW } from '../src/data/encounters/capital-boss/iron-maw.js';
import { decorateCapitalBossSpawnSpec, stampCapitalHullStats } from '../src/missions/capitalBossSpawn.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';

const hullOf = (encounter) => encounter.actors.find((a) => a.role === 'capital_hull');

test('Adventure and Swarm Maw specs both carry capitalBodyId iron_maw and satisfy the one predicate', () => {
  const adventure = makeEnemySpawnSpec('bruiser_brawler', 4, { x: 0, z: 0 });
  decorateCapitalBossSpawnSpec(adventure, hullOf(IRON_MAW), IRON_MAW, { missionId: 'm1' });
  assert.equal(adventure.data.capitalBodyId, 'iron_maw');
  assert.ok(isIronMawEntity(adventure));

  const swarm = makeEnemySpawnSpec('bruiser_brawler', 4, { x: 0, z: 0 });
  stampCapitalHullStats(swarm, hullOf(requireCapitalBossEncounter(IRON_MAW.id)));
  assert.equal(swarm.data.capitalBodyId, 'iron_maw');
  assert.ok(isIronMawEntity(swarm));
});

test('either key alone counts; an arena dreadnought_boss and a plain Leviathan do not', () => {
  assert.ok(isIronMawEntity({ data: { capitalBossEncounterId: IRON_MAW.id } }));
  assert.ok(isIronMawEntity({ data: { capitalBodyId: 'iron_maw' } }));
  assert.equal(isIronMawEntity({ data: { lootTableId: 'dreadnought_boss', defId: 'ship_leviathan' } }), false);
  assert.equal(isIronMawEntity({ data: { capitalBossEncounterId: 'something_else' } }), false);
  assert.equal(isIronMawEntity(null), false);
  assert.equal(isIronMawEntity({}), false);
});
