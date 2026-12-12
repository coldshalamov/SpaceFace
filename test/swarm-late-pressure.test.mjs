import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { swarmRoundBudget } from '../src/data/swarmCourseCast.js';
import { swarmLevel } from '../src/data/swarmMode.js';
import { materializeWaveBatch } from '../src/systems/waveMaterialization.js';

const seed = 4242;
const arenaId = 'helios_core';
const plan = wave => planWave({ seed, arenaId, wave, ruleset: 'swarm' });

test('each new band opens a loose line of ammunition beside its formation, inside the existing quota', () => {
  for (const wave of [11, 16, 21, 26]) {
    const { packages, swarm } = plan(wave);
    const loose = packages.filter(p => p.atTick === 0 && p.enemyId === 'wasp_swarmer');
    assert.ok(loose.length >= 3 && loose.every(p => p.count === 1));
    assert.equal(new Set(loose.map(p => p.gateGroup)).size, 1);
    assert.ok(loose.every((p, i) => i === 0 || p.distance > loose[i - 1].distance));
    assert.ok(packages.every(p => p.enemyId === 'wasp_swarmer' || p.gateGroup !== loose[0].gateGroup));
    assert.equal(swarm.killTarget, swarmRoundBudget(wave));
    assert.ok(packages.reduce((sum, p) => sum + p.count, 0) <= 24);
  }
});

test('an escorted battery gives way to a cross, a stepped wall, then two independent screens', () => {
  const eleven = plan(11).packages;
  const warden = eleven.find(p => p.enemyId === 'warden_escort');
  const guns = eleven.filter(p => p.enemyId === 'lancer_sniper');
  assert.ok(guns.some(p => p.gateGroup === warden.gateGroup && p.distance > warden.distance));
  assert.ok(guns.some(p => p.gateGroup !== warden.gateGroup && p.atTick > warden.atTick));
  const crossing = plan(16).packages.filter(p => p.enemyId !== 'wasp_swarmer');
  assert.deepEqual(crossing.filter(p => p.atTick === 0).map(p => p.gateGroup).sort(), ['nw', 'se']);
  assert.deepEqual(crossing.filter(p => p.atTick > 0).map(p => p.gateGroup).sort(), ['ne', 'sw']);
  const wall = plan(21).packages.filter(p => p.enemyId !== 'wasp_swarmer');
  assert.deepEqual(wall.map(p => p.gateGroup), ['nw', 'front', 'ne']);
  assert.ok(wall[0].distance < wall[1].distance && wall[1].distance < wall[2].distance);
  const wings = plan(26).packages.filter(p => p.enemyId === 'warden_escort');
  assert.deepEqual(wings.map(p => p.gateGroup).sort(), ['diagonal_a', 'diagonal_b']);
  assert.ok(wings.every(p => !p.staged));
});

test('the same materialized Wasp keeps its mass, defences and contact response across bands', t => {
  const sim = createSimulation({ seed, systems: [spawnBudget, survivalWave] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed });
  Object.assign(state.run, { arenaId, wave: 10, phase: 'active' });
  state.playerId = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    team: 0, alive: true, radius: 10, mass: 100, hull: 100, data: {} }).id;
  noteSwarmPilotAction(state);
  const body = wave => {
    state.run.wave = wave;
    const pkg = plan(wave).packages.find(p => p.enemyId === 'wasp_swarmer');
    const { spawnedIds } = materializeWaveBatch(sim.registry.ctx, {
      ...pkg, ownerId: `survival-wave:${wave}`, wave, seed, arenaId, level: swarmLevel(wave), swarm: true, count: 1,
    });
    const target = state.entities.get(spawnedIds[0]);
    assert.ok(target?.mass > 0 && target.hullMax > 0, `Wasp arrived on round ${wave}`);
    return { mass: target.mass, hull: target.hullMax, shield: target.shieldMax, armor: target.armorMax,
      contact: target.physicsBody?.contact };
  };
  const before = body(10);
  for (const wave of [11, 16, 21, 26]) assert.deepEqual(body(wave), before);
});
