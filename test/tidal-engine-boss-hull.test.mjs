// Tidal Engine follows the ordinary planner and materializer into the same hull path the renderer uses.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Group } from 'three';

import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { resolveCollisionProxyManifest } from '../src/data/collisionProxyManifests.js';
import { loadModelTruthCensus, modelTruthPlanarRadius } from '../src/data/modelTruth.js';
import { createLawArenaDressing } from '../src/render/lawArenaDressing.js';
import { authoredPreloadPlanForEntity } from '../src/render/partsLibrary.js';
import { CINDER_ARENA_ID } from '../src/systems/cinderSluiceArena.js';
import { LAGRANGE_ARENA_ID } from '../src/systems/lagrangeCrucible.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { materializeWaveBatch } from '../src/systems/waveMaterialization.js';

const seed = 7;
const wave = 5;

function spawnChampion(arenaId) {
  const plan = planWave({ seed, arenaId, wave, ruleset: 'swarm' });
  const champion = plan.packages.find((entry) => entry.champion);
  assert.ok(champion, 'the ordinary round planner fields a champion');

  const state = createGameState(seed);
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed });
  state.run.phase = 'wave_intro';
  state.run.wave = wave;
  state.run.arenaId = arenaId;
  const helpers = {
    spawnBudget: {
      request: (count) => count,
      bindEntity: () => true,
      releaseSome() {},
    },
    spawnEntity(spec) {
      const entity = { ...spec, id: state.nextEntityId++, alive: true };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const scoreId = plan.swarm.bossScoreId;
  const receipt = materializeWaveBatch({ state, helpers }, {
    ...champion, ownerId: `champion:${arenaId}`, level: plan.level,
    seed, wave, arenaId, swarm: true, bossName: plan.swarm.bossLabel,
    capitalBoss: Boolean(scoreId), capitalEncounterId: scoreId,
  });
  assert.equal(receipt.admitted, 1);
  return state.entities.get(receipt.spawnedIds[0]);
}

test('the Lagrange champion loads its ring at every LOD and uses its measured footprint', async () => {
  await loadModelTruthCensus();
  const boss = spawnChampion(LAGRANGE_ARENA_ID);
  assert.equal(boss.data.boss.name, 'Tidal Engine');
  assert.deepEqual(authoredPreloadPlanForEntity(boss).hull, ['wholeships/tidal_engine.glb']);
  assert.deepEqual(authoredPreloadPlanForEntity(boss, { lodLevel: 'lod1' }).hull, ['wholeships/tidal_engine_lod1.glb']);
  assert.deepEqual(authoredPreloadPlanForEntity(boss, { lodLevel: 'lod2' }).hull, ['wholeships/tidal_engine_lod2.glb']);
  assert.equal(boss.radius, 60);
  assert.match(resolveCollisionProxyManifest(boss).id, /^skin:tidal_engine(?:$|:)/);
  assert.ok(Math.abs(modelTruthPlanarRadius(boss) - 60) < 1);

  const mesh = new Group();
  const hull = new Group();
  mesh.add(hull);
  mesh.userData.hull = hull;
  const dressing = createLawArenaDressing();
  dressing.updateBossDressing(boss, mesh, 1, 1 / 60, { arenaId: LAGRANGE_ARENA_ID });
  assert.equal(hull.children.length, 0, 'the old vane assembly never mounts on the ring');
  dressing.prune(new Set());
});

test('the Cinder champion keeps the score-selected Iron Maw hull and its own dressing', () => {
  const boss = spawnChampion(CINDER_ARENA_ID);
  assert.equal(boss.data.bossDressing.kind, 'chain_tug');
  assert.deepEqual(authoredPreloadPlanForEntity(boss).hull, ['wholeships/iron_maw.glb']);
  assert.equal(boss.radius, 28);
  assert.doesNotMatch(resolveCollisionProxyManifest(boss).id, /tidal_engine/);
});
