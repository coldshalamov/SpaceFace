import test from 'node:test';
import assert from 'node:assert/strict';
import { createRunState } from '../src/core/runState.js';
import { createSimulation } from '../src/core/sim.js';
import { COMBAT_FLAGS } from '../src/data/featureFlags.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { restoreCapitalBossFight, stepCapitalBossFight } from '../src/combat/capitalBossScore.js';
import { createProductionCapitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import { swarmBossTricks } from '../src/systems/swarmBossTricks.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { combat } from '../src/systems/combat.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';

const wave = 30, seed = 4242, arenaId = 'helios_core', ruleset = 'swarm';
function intake(t) {
  const oldImpacts = COMBAT_FLAGS.weaponImpulseConsequences;
  COMBAT_FLAGS.weaponImpulseConsequences = true; // Production profile, including the real contact owner.
  t.after(() => { COMBAT_FLAGS.weaponImpulseConsequences = oldImpacts; });
  const sim = createSimulation({ seed, systems: [
    spawnBudget, combat, survivalWave, swarmBossTricks, collisionConsequences,
    createProductionCapitalBossEncounters(),
  ] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  state.run = createRunState({ kind: 'survival', ruleset, seed });
  Object.assign(state.run, { phase: 'active', wave, arenaId });
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 8, hull: 900, hullMax: 900 });
  state.playerId = player.id;
  bus.emit('run:wavePlanned', { wave, plan: planWave({ wave, arenaId, seed, ruleset }) });
  bus.emit('run:waveStarted', { wave });
  noteSwarmPilotAction(state);
  sim.runTicks(2);
  const fight = state.capitalBossEncounters.fights['swarm:w30'];
  const boss = state.entities.get(fight.bossId);
  const point = (distance, side) => ({ x: boss.pos.x + distance, z: boss.pos.z + side });
  Object.assign(player.pos, point(180, 0));
  boss.hull = boss.hullMax * 0.6; // The second act fields the Regent's own escorts.
  const warnings = [], attacks = [], deaths = [], hits = [];
  bus.on('capitalBoss:telegraph', p => { if (p.beatId === 'feed_pull') warnings.push(p); });
  bus.on('capitalBoss:attack', p => { if (p.beatId === 'feed_pull') attacks.push(p); });
  bus.on('capitalBoss:hit', p => { if (p.beatId === 'feed_pull') hits.push(p); });
  bus.on('entity:killed', p => deaths.push(p));
  for (let i = 0; i < 900 && !warnings.length; i++) sim.step();
  assert.equal(warnings.at(-1)?.shapes.length, 2);
  const hit = (body, side, front = 30) => {
    Object.assign(body.pos, point(front + Math.sign(front) * body.radius, side));
    bus.emit('physics:impact', {
      consequenceKernelVersion: 1, contactAdmitted: true, tick: state.tick, backend: 'rapier-dynamic',
      aId: body.id, bId: boss.id, aGeneration: body.occupantGeneration, bGeneration: boss.occupantGeneration,
      causalActorId: body.id, preSolveClosingSpeed: 240, impulse: 4800,
      pos: point(front, side), normal: { x: -1, z: 0 },
    });
  };
  return { sim, state, boss, player, fight, hit, point, warnings, attacks, deaths, hits };
}

test('an unfed intake recovers harmlessly, including a strike on the back of the hull', t => {
  const { sim, fight, hit, attacks, hits, point } = intake(t);
  const wreck = sim.spawn({ type: 'wreck', mass: 50, radius: 10, pos: point(-40, 0) });
  hit(wreck, 0, -30);
  sim.runTicks(160);
  assert.equal(fight.phase, 'recovery');
  assert.equal(attacks.length, 0);
  assert.equal(hits.length, 0);
});

test('ordinary cargo arms both jets, including the side an escort could have blocked', t => {
  const { sim, hit, attacks, hits, point, player } = intake(t);
  hit(sim.spawn({ type: 'wreck', mass: 50, radius: 10, pos: point(40, 0) }), 8);
  Object.assign(player.pos, point(180, 60));
  sim.runTicks(160);
  assert.equal(attacks[0]?.shapes.length, 2);
  assert.equal(hits.length, 1);
});

test('a slung live escort jams the struck nozzle only and dies once on the contact route', t => {
  const { sim, state, fight, hit, attacks, hits, warnings, deaths, point, player } = intake(t);
  const escort = state.entities.get(fight.wings.regent_screen.ids[0]);
  assert.ok(escort?.alive);
  escort.hull = 1;
  escort.shield = escort.armor = 0;
  recordImpulseProvenance(escort, { actorId: player.id, weaponId: 'massline', tag: 'massline_whip',
    at: state.simTime, appliedTick: state.tick, magnitude: 4800 });
  hit(escort, 10);
  assert.equal(warnings.at(-1).shapes.length, 1);
  Object.assign(player.pos, point(180, 60));
  sim.runTicks(134);
  const casualties = deaths.filter(p => p.id === escort.id);
  assert.equal(casualties.length, 1);
  assert.equal(casualties[0].provenance.kind, 'collision');
  assert.deepEqual(attacks[0].shapes, warnings.at(-1).shapes);
  assert.equal(hits.length, 0, 'the cleared side is physically safe');
  Object.assign(player.pos, point(180, -60));
  sim.runTicks(2);
  assert.equal(hits.length, 1, 'the other nozzle still burns');
});

test('legacy single-mouth tells without a feed flag finish their original cast after restore', t => {
  const { fight, boss, player } = intake(t);
  const old = structuredClone(fight);
  delete old.cast.armed;
  old.cast.shapes = [{ ...old.cast.shapes[0], heading: old.cast.heading, halfAngle: 0.62 }];
  const restored = restoreCapitalBossFight(old);
  let attacks = 0;
  for (let i = 0; i < 160; i++) {
    const tick = restored.lastTick + 1;
    attacks += stepCapitalBossFight(restored, { tick, simTime: tick / 60, boss, target: player })
      .filter(c => c.type === 'attack').length;
  }
  assert.equal(attacks, 1);
});
