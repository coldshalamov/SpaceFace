// Feed a controlled impact into the boss, damage router, ledger and wallet.
// No synthetic anvilHit, round facts or award.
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
import { anvilResult, seamTicks, sternThrow, watchAnvilReceipts } from './helpers/swarmRound25.mjs';

const wave = 25, seed = 73311, arenaId = 'helios_core', ruleset = 'swarm';
const paid = { wave, line: 'Split the seam.', credits: 125 };

function conduct(t, play) {
  const sim = createSimulation({ seed, systems: [spawnBudget, combat, runSession, survivalRewards, swarmCourseTwists, swarmBossTricks] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  state.tick = 600;
  state.simTime = 10;
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset, seed }), { wave, arenaId, phase: 'active' });
  const pilot = sim.spawn({ type: 'ship', team: 0, pos: { x: -250, z: 0 }, hull: 200, hullMax: 200, radius: 10 });
  state.playerId = pilot.id;
  const plan = planWave({ wave, seed, arenaId, ruleset });
  assert.equal(plan.completionRules.kind, 'cohort');
  bus.emit('run:wavePlanned', { wave, plan });
  const boss = sim.spawn({ type: 'ship', team: 2, pos: { x: 0, z: 0 }, rot: 0, mass: 2400, radius: 38,
    hull: 1200, hullMax: 1200, shield: 0, armor: 0,
    data: { runCohort: 'survival', runWave: wave, missionTag: 'capital_boss', lootTableId: 'the_anvil' } });
  const rock = sim.spawn({ type: 'asteroid', pos: { x: -140, z: 0 }, vel: { x: 300, z: 0 },
    mass: 40, radius: 16, hull: 100, hullMax: 100, data: { physicalRole: 'throw_mass' } });
  const fight = { bossId: boss.id, phase: 'recovery', clock: play === 'late' ? 280 : 120,
    recovery: { beatId: 'rivet_sweep', startedAt: 100, durationTicks: 180 } };
  state.capitalBossEncounters = { fights: { anvil: fight } };
  bus.emit('run:waveStarted', { wave });
  bus.flush();
  noteSwarmPilotAction(state);
  const row = watchAnvilReceipts(sim);
  if (play === 'gun') {
    sim.helpers.routeCombatDamage({ attackerId: pilot.id, targetId: boss.id,
      packet: scalarHitToDamagePacket({ damage: 100, damageType: 'kinetic' }),
      origin: { kind: 'weapon', id: 'wpn_pulse_laser_s' } });
  } else {
    if (play !== 'unowned') recordImpulseProvenance(rock, {
      actorId: pilot.id, tag: 'telekinesis', appliedTick: state.tick,
      assistChain: { rootActorId: pilot.id, rootVerb: 'power_field', startedTick: state.tick, startedAt: state.simTime, hops: 0 },
    });
    bus.emit('physics:impact', { aId: boss.id, bId: rock.id, causalActorId: rock.id, preSolveClosingSpeed: 300,
      pos: play === 'flank' ? { x: 0, z: 38 } : { x: -38, z: 0 } });
  }
  bus.flush();
  assert.ok(boss.hull < 1200, 'the contact reached the real hull');
  boss.alive = false;
  boss.hull = 0;
  bus.emit('entity:killed', { id: boss.id, targetHostileToPlayer: true, killerId: pilot.id, cause: 'player_gun' });
  bus.emit('run:waveCleared', { wave, runWave: wave, completionKind: 'cohort', admitted: plan.swarm.killTarget, starved: false });
  bus.flush();
  assert.equal(row.clearPay, 1250);
  return { ...row, alive: true, phase: 'cleanup' };
}

test('R25 player throw at the stern pays the ordinary clear and one separate 125 Scrap bonus', t => {
  const row = conduct(t, 'seam');
  assert.deepEqual(row.bonuses, [paid]);
  assert.deepEqual(anvilResult(row), { move: true, paid: true, earned: true, missed: null });
  for (const bonuses of [[], [paid, paid], [{ ...paid, credits: 124 }], [{ ...paid, wave: 24 }], [{ ...paid, line: 'other' }]]) {
    const verdict = anvilResult({ ...row, bonuses });
    assert.equal(verdict.move, true);
    assert.equal(verdict.paid, false);
    assert.equal(verdict.earned, false);
  }
  for (const change of [{ seam: false }, { hits: [] }, { hits: [{ ...row.hits[0], applied: 0 }] },
    { alive: false }, { phase: 'active' }, { clear: { ...row.clear, starved: true } },
    { clear: { ...row.clear, admitted: 0 } }, { clear: { ...row.clear, completionKind: 'duration' } }]) {
    const verdict = anvilResult({ ...row, ...change });
    assert.equal(verdict.paid, true);
    assert.equal(verdict.earned, false);
  }
});

for (const play of ['gun', 'flank', 'unowned', 'late']) {
  test('R25 ' + play + ' damage cannot buy a seam award', t => {
    const row = conduct(t, play);
    if (play === 'gun') assert.ok(row.gunDamage > 0 && row.gunDamage <= 10);
    else assert.equal(row.hits[0].seam, play === 'unowned');
    assert.equal(row.seam, false);
    assert.deepEqual(row.bonuses, []);
    assert.equal(anvilResult(row).move, false);
  });
}

test('R25 throws from behind the stern, compensates drift and leaves time for the four mouse edges', () => {
  const state = { playerId: 1 }, boss = { pos: { x: 0, z: 0 }, rot: 0, radius: 38 };
  const body = { id: 2, type: 'ship', mass: 12, radius: 12, pos: { x: -150, z: 0 }, vel: { x: 0, z: 20 } };
  const fight = { phase: 'recovery', clock: 100, recovery: { beatId: 'rivet_sweep', startedAt: 100, durationTicks: 180 } };
  const cast = sternThrow(state, boss, body, seamTicks(fight));
  assert.ok(cast.aim.x > body.pos.x && cast.aim.z < 0);
  const plate = { ...body, type: 'wreck', data: { detachedBossPlate: true } };
  assert.equal(sternThrow(state, boss, plate, 180), undefined);
  const companion = { ...body, id: 3, pos: { x: -150, z: 26 } };
  const group = { ...state, entityList: [body, companion] };
  assert.equal(sternThrow(group, boss, body, 180).aim.z, 0, 'the second hull overlaps the corner');
  const solo = { ...state, entityList: [body, { ...plate, id: 4 }] };
  assert.deepEqual(sternThrow(solo, boss, body, 180).aim, cast.aim, 'a new plate stays behind');
  const orbit = { ...state, player: { telekinesis: { orbit: [{ id: 4 }] } } };
  assert.equal(sternThrow(orbit, boss, body, 180).aim.z, 0, 'an existing plate joins the throw');
  assert.equal(sternThrow(state, boss, { ...body, pos: { x: 150, z: 0 } }, 180), undefined);
  assert.equal(sternThrow(state, boss, body, 4), undefined);
  assert.equal(seamTicks({ ...fight, clock: 280 }), 0);
  assert.equal(seamTicks({ ...fight, phase: 'active' }), 0);
});
