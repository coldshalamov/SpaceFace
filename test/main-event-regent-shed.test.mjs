import test from 'node:test';
import assert from 'node:assert/strict';
import { createRunState } from '../src/core/runState.js';
import { createSimulation } from '../src/core/sim.js';
import { COMBAT_FLAGS } from '../src/data/featureFlags.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { createProductionCapitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import { swarmBossTricks } from '../src/systems/swarmBossTricks.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { combat } from '../src/systems/combat.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';

const wave = 30, seed = 4242, arenaId = 'helios_core', ruleset = 'swarm';
function finalAct(t) {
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
  const stages = [], torn = [], kills = [];
  bus.on('swarmBoss:stage', p => stages.push(p.stage));
  bus.on('capitalBoss:plateTorn', p => torn.push(p));
  bus.on('entity:killed', p => kills.push(p.id));
  bus.emit('run:wavePlanned', { wave, plan: planWave({ wave, arenaId, seed, ruleset }) });
  bus.emit('run:waveStarted', { wave });
  noteSwarmPilotAction(state);
  sim.runTicks(2);
  const fight = state.capitalBossEncounters.fights['swarm:w30'];
  const boss = state.entities.get(fight.bossId);
  const point = (distance, side) => ({ x: boss.pos.x + distance, z: boss.pos.z + side });
  Object.assign(player.pos, point(180, 0));
  for (let i = 0; i < 720 && fight.actIndex < 0; i++) sim.step();
  assert.equal(fight.actIndex, 0, 'enter the opening act through the real score');
  boss.hull = boss.hullMax * 0.31;
  boss.shield = boss.armor = 0;
  Object.assign(boss.vel, { x: 21, z: -6 });
  for (let i = 0; i < 160 && !torn.some(p => p.plateId === 'crown_plate'); i++) sim.step();
  assert.equal(fight.actIndex, 2);
  assert.deepEqual(stages, [1, 2, 3]);
  assert.deepEqual(torn.map(p => p.plateId), ['rim_plate', 'crown_plate']);
  const slab = state.entities.get(torn[1].entityId);
  assert.equal(slab.data.masslineTetherable, true);
  assert.equal(slab.mass, 95);
  assert.ok(Math.hypot(slab.pos.x - boss.pos.x, slab.pos.z - boss.pos.z) >= boss.radius + slab.radius);
  assert.ok(slab.vel.x > 10, 'the existing plate takes the moving boss velocity');
  assert.equal(boss.data.capitalPlateCover?.subsystem_weapon, undefined);
  return { sim, bus, state, fight, boss, player, slab, kills };
}

test('round 30 sheds once and gives the pilot the actual crown to return, never damage on aim', t => {
  const { sim, bus, state, fight, boss, player, slab, kills } = finalAct(t);
  const before = boss.hull;
  bus.emit('massline:throw', { payloadId: slab.id, aimTargetId: boss.id });
  assert.equal(boss.hull, before);
  recordImpulseProvenance(slab, { actorId: player.id, weaponId: 'massline', tag: 'massline_whip',
    at: state.simTime, appliedTick: state.tick, magnitude: 15000 });
  const contact = { backend: 'rapier-dynamic', consequenceKernelVersion: 1, contactAdmitted: true,
    tick: state.tick, aId: slab.id, bId: boss.id, causalActorId: slab.id, impulse: 15000,
    aGeneration: slab.occupantGeneration, bGeneration: boss.occupantGeneration,
    preSolveClosingSpeed: 160, pos: { ...slab.pos }, normal: { x: -1, z: 0 } };
  bus.emit('physics:impact', contact);
  bus.emit('physics:impact', contact);
  sim.runTicks(4);
  assert.equal(kills.filter(id => id === boss.id).length, 1);
  assert.equal(fight.terminal, 'victory');
});

test('a gun can finish the last act through the exposed nose with no return throw', t => {
  const { sim, bus, fight, boss, player, kills } = finalAct(t);
  const nose = { x: boss.pos.x + Math.cos(boss.rot) * boss.radius,
    z: boss.pos.z + Math.sin(boss.rot) * boss.radius };
  const hit = () => bus.emit('combat:routeDamage', {
    attackerId: player.id, targetId: boss.id, origin: { kind: 'weapon', id: 'wpn_railgun_m' },
    packet: scalarHitToDamagePacket({ damage: 36, damageType: 'kinetic', pos: nose,
      source: { kind: 'weapon', weaponId: 'wpn_railgun_m' } }),
  });
  const before = boss.hull;
  hit();
  assert.ok(before - boss.hull > 36, 'a nose hit finds the exposed socket outside overheat');
  for (let i = 0; i < 20 && boss.hull > 0; i++) hit();
  sim.runTicks(4);
  assert.equal(kills.filter(id => id === boss.id).length, 1);
  assert.equal(fight.terminal, 'victory');
});
