// Drive the real boss trick, damage router, ledger and wallet with one controlled crown-plate contact. No synthetic crown fact or award, and no flight launch.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { combat } from '../src/systems/combat.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmBossTricks } from '../src/systems/swarmBossTricks.js';
import { swarmCourseTwists } from '../src/systems/swarmCourseTwists.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { crownAim, crownResult, watchCrownReceipts } from './helpers/swarmRound30.mjs';

const wave = 30, seed = 73311, arenaId = 'helios_core', ruleset = 'swarm', fightId = 'regent:30';
const paid = { wave, line: 'Returned the crown.', credits: 150 };
function conduct(t, play) {
  const sim = createSimulation({ seed, systems: [spawnBudget, combat, runSession, survivalRewards, swarmCourseTwists, swarmBossTricks] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight'; state.tick = 600; state.simTime = 10;
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset, seed }), { wave, arenaId, phase: 'active' });
  const pilot = sim.spawn({ type: 'ship', team: 0, pos: { x: -250, z: 0 }, hull: 200, hullMax: 200, radius: 10 });
  state.playerId = pilot.id;
  const plan = planWave({ wave, seed, arenaId, ruleset });
  assert.equal(plan.completionRules.kind, 'cohort');
  bus.emit('run:wavePlanned', { wave, plan });
  const boss = sim.spawn({ type: 'ship', team: 2, pos: { x: 0, z: 0 }, rot: 0, mass: 420, radius: 32, hull: 720, hullMax: 720, shield: 0, armor: 0,
    data: { runCohort: 'survival', runWave: wave, missionTag: 'capital_boss', lootTableId: 'forge_regent', boss: { kind: 'swarm', wave } } });
  const plate = sim.spawn({ type: 'wreck', pos: { x: -70, z: 0 }, vel: { x: 200, z: 0 }, mass: 95, radius: 10, hull: 240, hullMax: 240,
    data: { capitalPlate: { fightId, bossId: boss.id, plateId: 'crown_plate', mode: 'swarm', covers: 'subsystem_weapon' } } });
  state.capitalBossEncounters = { fights: { regent: { bossId: boss.id, fightId, actIndex: play === 'early' ? 1 : 2, phase: 'recovery', clock: 100 } } };
  bus.emit('run:waveStarted', { wave });
  bus.flush();
  noteSwarmPilotAction(state);
  const row = watchCrownReceipts(sim);
  bus.emit('capitalBoss:plateTorn', { fightId, bossId: boss.id, plateId: 'crown_plate', entityId: plate.id, cause: 'act' });
  if (play === 'gun') {
    sim.helpers.routeCombatDamage({ attackerId: pilot.id, targetId: boss.id, packet: scalarHitToDamagePacket({ damage: 100, damageType: 'kinetic' }), origin: { kind: 'weapon', id: 'wpn_pulse_laser_s' } });
  } else {
    if (play !== 'unowned') recordImpulseProvenance(plate, { actorId: pilot.id, tag: 'telekinesis', appliedTick: state.tick,
      assistChain: { rootActorId: pilot.id, rootVerb: 'power_field', startedTick: state.tick, startedAt: state.simTime, hops: 0 } });
    bus.emit('physics:impact', { aId: boss.id, bId: plate.id, causalActorId: plate.id, preSolveClosingSpeed: play === 'slow' ? 40 : 145, contactAdmitted: play !== 'blocked',
      backend: 'rapier-dynamic', aGeneration: boss.occupantGeneration, bGeneration: plate.occupantGeneration + (play === 'stale' ? 1 : 0), tick: state.tick, pos: { x: -32, z: 0 } });
  }
  bus.flush();
  if (play === 'return' || play === 'gun') assert.ok(boss.hull < 720, 'the contact reached the real hull');
  else assert.equal(boss.hull, 720, play + ' dealt no crown damage');
  boss.alive = false; boss.hull = 0;
  bus.emit('entity:killed', { id: boss.id, targetHostileToPlayer: true, killerId: pilot.id, cause: 'player_gun' });
  bus.emit('run:waveCleared', { wave, runWave: wave, completionKind: 'cohort', admitted: plan.swarm.killTarget, starved: false });
  bus.flush();
  assert.equal(row.clearPay, 1500);
  return { ...row, alive: true, phase: 'cleanup' };
}

test('R30 a returned crown plate pays the ordinary 1500 clear purse and one separate 150 Scrap bonus', t => {
  const row = conduct(t, 'return');
  assert.deepEqual(row.bonuses, [paid]);
  assert.equal(row.crown, true);
  assert.ok(row.hits.length === 1 && row.hits[0].id === row.plates[0].id && row.hits[0].applied > 0);
  assert.deepEqual(crownResult(row), { move: true, paid: true, survived: true, missed: null, earned: true });
  for (const bonuses of [[], [paid, paid], [{ ...paid, credits: 149 }], [{ ...paid, wave: 29 }], [{ ...paid, line: 'other' }]]) {
    const verdict = crownResult({ ...row, bonuses });
    assert.equal(verdict.move, true); assert.equal(verdict.paid, false); assert.equal(verdict.earned, false);
  }
  for (const change of [{ crown: false }, { hits: [] }, { hits: [{ ...row.hits[0], applied: 0 }] },
    { plates: [] }, { plates: [{ ...row.plates[0], gen: -1 }] }, { alive: false },
    { phase: 'active' }, { clearPay: 0 }, { clear: { ...row.clear, starved: true } }, { clear: { ...row.clear, admitted: 0 } },
    { clear: { ...row.clear, completionKind: 'duration' } }]) {
    const verdict = crownResult({ ...row, ...change });
    assert.equal(verdict.paid, true); assert.equal(verdict.earned, false); assert.ok(verdict.missed, JSON.stringify(change));
  }
});
for (const play of ['gun', 'early', 'slow', 'unowned', 'blocked', 'stale']) {
  test('R30 ' + play + ' cannot buy the crown award', t => {
    const row = conduct(t, play);
    if (play === 'gun') assert.ok(row.gunDamage > 0 && row.gunDamage <= 100);
    assert.equal(row.crown, false);
    assert.deepEqual(row.bonuses, []);
    const verdict = crownResult(row);
    assert.equal(verdict.move, false); assert.equal(verdict.survived, true); assert.equal(verdict.earned, false);
  });
}

test('R30 aim counters the lateral drift of the shed crown', () => {
  const boss = { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  const plate = { id: 2, type: 'wreck', alive: true, mass: 95, radius: 10, pos: { x: -70, z: 0 }, vel: { x: -12, z: 30 } };
  const box = { x0: -87, x1: -53, z0: -17, z1: 17 };
  assert.equal(crownAim({ playerId: 1 }, { ...boss, radius: 53 }, plate, box), undefined);
  const aim = crownAim({ playerId: 1 }, { ...boss, radius: 52 }, plate, box);
  assert.ok(aim.x > plate.pos.x && aim.z < 0);
});
