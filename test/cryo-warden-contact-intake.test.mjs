import assert from 'node:assert/strict';
import test from 'node:test';

import { readIronMawMouth } from '../src/combat/capitalBossGeometry.js';
import { createRunState } from '../src/core/runState.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { resolveCollisionProxyManifest } from '../src/data/collisionProxyManifests.js';
import { IRON_MAW } from '../src/data/encounters/capital-boss/iron-maw.js';
import { loadModelTruthCensus, modelTruthRowForEntity } from '../src/data/modelTruth.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { createProductionCapitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import { combat } from '../src/systems/combat.js';
import { CRYO_ARENA_ID } from '../src/systems/cryoDriftArena.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';

function spawnCryoRound(t) {
  const seed = 4242;
  const wave = 5;
  const sim = createSimulation({ seed, systems: [
    spawnBudget, combat, survivalWave, createProductionCapitalBossEncounters(),
  ] });
  t.after(() => sim.dispose());
  const { state, bus, registry } = sim;
  state.mode = 'flight';
  state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed });
  Object.assign(state.run, { arenaId: CRYO_ARENA_ID, wave, phase: 'active' });
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, hull: 200, radius: 8 });
  state.playerId = player.id;
  noteSwarmPilotAction(state);

  const waveSystem = registry.get('survivalWave');
  const scores = registry.get('capitalBossEncounters');
  const kernel = registry.get('combat').kernel;
  const step = () => {
    state.tick += 1;
    state.simTime += SIM_DT;
    kernel.prePhysics(SIM_DT);
    waveSystem.update(SIM_DT, state);
    scores.update(SIM_DT, state);
    bus.flush();
  };
  const plan = planWave({ seed, arenaId: CRYO_ARENA_ID, wave, ruleset: SWARM_RULESET });
  bus.emit('run:wavePlanned', { wave, plan });
  bus.emit('run:waveStarted', { wave });
  step();
  step();

  const boss = state.entityList.find(entity => entity.data?.bossDressing?.kind === 'manifold_warden');
  assert.ok(boss, 'Cryo wave five spawns the Warden');
  const fight = state.capitalBossEncounters.fights[boss.data.boss.fightId];
  assert.equal(fight?.encounterId, IRON_MAW.id, 'the Warden still runs the shared score');
  return { sim, boss, player, fight, scores, step };
}

function rotate(x, z, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: x * c - z * s, z: x * s + z * c };
}

function localPoint(boss, x, z) {
  const offset = rotate(x, z, boss.rot);
  return { x: boss.pos.x + offset.x, z: boss.pos.z + offset.z };
}

function spawnRock(sim, pos, vel) {
  return sim.spawn({ type: 'asteroid', pos, vel, radius: 1, mass: 20, hull: 40, collides: true });
}

test('real Rapier contacts reach the Cryo Warden at its visible bow and flank', async (t) => {
  await loadModelTruthCensus();
  const { sim, boss } = spawnCryoRound(t);
  const row = modelTruthRowForEntity(boss);
  assert.equal(row.id, 'manifold_warden');
  assert.equal(row.worldSize[0], 67.2);
  assert.ok(Math.abs(row.worldSize[2] - 25.8) < 0.01);
  assert.match(resolveCollisionProxyManifest(boss).id, /^skin:manifold_warden\b/);

  const bow = spawnRock(sim, localPoint(boss, 42, 0), rotate(-120, 0, boss.rot));
  const flank = spawnRock(sim, localPoint(boss, 0, 26), rotate(0, -120, boss.rot));
  const owner = await createSg02DynamicBodyOwner();
  t.after(() => owner.dispose());
  owner.syncFromEntities([boss, bow, flank]);
  const hits = new Map();
  for (let tick = 1; tick <= 12 && hits.size < 2; tick += 1) {
    owner.step(SIM_DT, tick);
    for (const hit of owner.drainContactImpacts()) {
      const rockId = hit.aId === boss.id ? hit.bId : hit.bId === boss.id ? hit.aId : null;
      if (rockId == null || hits.has(rockId)) continue;
      hits.set(rockId, rotate(hit.pos.x - boss.pos.x, hit.pos.z - boss.pos.z, -boss.rot));
    }
  }
  const bowPoint = hits.get(bow.id);
  const flankPoint = hits.get(flank.id);
  assert.ok(Math.abs((bowPoint?.x ?? Infinity) - 33.6) < 1.5,
    `a bow hit lands at the end of the 67.2 WU block (contact: ${JSON.stringify(bowPoint)})`);
  assert.ok(Math.abs((flankPoint?.z ?? Infinity) - 12.9) < 1.5,
    `a flank hit lands at the plating, inside the old wider hull (contact: ${JSON.stringify(flankPoint)})`);
});

test('the Cryo Warden leaves a payload at the old mouth point in flight', t => {
  const { sim, boss, player, fight, scores, step } = spawnCryoRound(t);
  Object.assign(player.pos, localPoint(boss, 120, 0));
  let recovery;
  let swallowed = false;
  sim.bus.on('capitalBoss:recovery', event => {
    if (IRON_MAW.swarmMouth.openingBeats.includes(event.beatId)) recovery = event;
  });
  sim.bus.on('capitalBoss:mawSwallowed', () => { swallowed = true; });
  for (let tick = 0; tick < 1200 && !recovery; tick += 1) step();
  assert.ok(recovery, 'the shared score reaches a real broadside recovery');
  assert.equal(fight.phase, 'recovery');
  assert.equal(recovery.mouthLine, undefined);
  assert.equal(readIronMawMouth(sim.state), null);

  const mouthX = IRON_MAW.swarmMouth.centerAhead;
  const rock = spawnRock(sim, localPoint(boss, mouthX - 2, 0), rotate(-120, 0, boss.rot));
  rock.prevPos.copy(localPoint(boss, mouthX, 0));
  scores.scanSwarmMawIntake(SIM_DT);
  assert.equal(rock.alive, true);
  assert.equal(swallowed, false);
});
