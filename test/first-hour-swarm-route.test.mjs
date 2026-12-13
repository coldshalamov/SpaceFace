// A headless Foundry round. Supply lethal projectile contacts and let the game
// own deaths, clear rewards, the hand, rank and transition to the next wave.
import { combat } from '../src/systems/combat.js';
import { FOUNDRY_ARENA_ID } from '../src/data/survivalArenas.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import { compileAttackSpec } from '../src/combat/attackSpec.js';
import { describeVolley } from '../src/combat/attackPropagation.js';
import { createSimulation } from '../src/core/sim.js';
import { WEAPONS } from '../src/data/weapons.js';
import { SWARM_RANK_SHOT_ID, swarmRankAttackStacks, swarmRunRank } from '../src/data/swarmRanks.js';
import { runSession } from '../src/systems/runSession.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';

const SYSTEMS = [combat, spawnBudget, runSession, survivalRewards, survivalWave, survivalRun];

function makeRun(t, seed) {
  const sim = createSimulation({ seed, systems: SYSTEMS });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, hull: 200, hullMax: 200,
    radius: 14, pos: { x: 825, z: -350 }, vel: { x: 0, z: 0 } });
  state.playerId = pilot.id;
  const clears = [];
  bus.on('run:waveCleared', (p) => clears.push(p));
  const shootOne = () => {
    const victim = [...state.entities.values()].find((e) =>
      e.id !== pilot.id && e.alive && e.data?.runCohort === SURVIVAL_COHORT_TAG);
    if (!victim) return;
    noteSwarmPilotAction(state);
    bus.emit('projectile:hit', {
      targetId: victim.id, ownerId: pilot.id, pos: victim.pos, weaponId: 'wpn_pulse_laser_s',
      damagePacket: { channels: { kinetic: 1e6 }, subsystemShare: 0, flags: {} },
    });
  };
  const stepToDraft = () => {
    for (let i = 0; i < 9000; i += 1) {
      sim.step();
      if (i % 6 === 0) shootOne();
      if (state.run.phase === 'draft' && state.run.pilot?.offer) return state.run.pilot.offer.cards;
    }
    assert.fail(`round never reached a dealt draft (phase: ${state.run.phase})`);
  };
  const stepToActive = (wave) => {
    for (let i = 0; i < 3000; i += 1) {
      sim.step();
      if (state.run.wave === wave && state.run.phase === 'active') return;
    }
    assert.fail(`round ${wave} never armed (wave: ${state.run.wave}, phase: ${state.run.phase})`);
  };
  const takeHands = () => {
    for (let picks = 0; state.run.pilot?.offer && picks <= 10; picks += 1) {
      const cards = [...state.run.pilot.offer.cards];
      const shot = cards.indexOf(SWARM_RANK_SHOT_ID);
      bus.emit('run:pilotCardRequested', { index: shot >= 0 ? shot : 0 });
    }
    assert.equal(state.run.pilot?.offer, null, 'every dealt hand was taken');
  };
  return { state, bus, pilot, clears, stepToDraft, stepToActive, takeHands };
}

test('Foundry round one pays a repeatable hand and the upgraded gun carries into round two', (t) => {
  const SEED = 99;
  const run = makeRun(t, SEED);
  run.bus.emit('run:beginRequested', {
    kind: 'survival', ruleset: 'swarm', arenaId: FOUNDRY_ARENA_ID, seed: SEED, zeroScrapOpening: true,
  });
  run.bus.emit('run:loadoutReady', {});

  const firstHand = run.stepToDraft();
  assert.equal(run.clears.length, 1, 'survivalWave emitted exactly one clear receipt');
  assert.equal(run.clears[0].wave, 1, 'the cleared round is round 1');
  assert.ok(firstHand.includes(SWARM_RANK_SHOT_ID),
    `first hand offers +1 Shot (dealt: ${firstHand.join(',')})`);
  assert.ok(run.state.run.level >= 2, `clear rewards leveled the run (level: ${run.state.run.level})`);
  assert.ok(run.state.run.credits > 0, `clear rewards paid scrap (credits: ${run.state.run.credits})`);

  run.takeHands();
  const rank = swarmRunRank(run.state.run, SWARM_RANK_SHOT_ID);
  assert.ok(rank >= 1, `+1 Shot is ranked in the live pilot record (rank: ${rank})`);
  const stacks = Object.fromEntries(swarmRankAttackStacks(run.state.run));
  assert.equal(stacks.mod_twin_mount, rank, 'the rank feeds the attack stacks as the twin-mount trait');
  const gun = WEAPONS.find((w) => w.id === 'wpn_pulse_laser_s');
  const { spec, ok, issues } = compileAttackSpec({ weapon: gun, modifiers: swarmRankAttackStacks(run.state.run) });
  assert.equal(ok, true, JSON.stringify(issues));
  assert.equal(describeVolley(spec).rootCount, rank + 1, 'the ranked power fires one extra parallel bolt per rank');

  // The draft resolves on its own and the phase machine arms round 2.
  run.stepToActive(2);

  // Same seed, same route: a second sim deals a byte-identical first hand.
  const again = makeRun(t, SEED);
  again.bus.emit('run:beginRequested', {
    kind: 'survival', ruleset: 'swarm', arenaId: FOUNDRY_ARENA_ID, seed: SEED, zeroScrapOpening: true,
  });
  again.bus.emit('run:loadoutReady', {});
  assert.deepEqual(again.stepToDraft(), firstHand, 'seed 99 first hand is deterministic');
});

test('banked checkpoint at round 11 banks ten catch-up hands at begin', (t) => {
  const run = makeRun(t, 7);
  run.bus.emit('run:beginRequested', {
    kind: 'survival', ruleset: 'swarm', arenaId: FOUNDRY_ARENA_ID, seed: 7, startWave: 11, zeroScrapOpening: true,
  });
  assert.equal(run.state.run.telemetry.catchUpHands, 10,
    'the begin itself banks the ten hands rounds 1-10 would have dealt');
  assert.ok(run.state.run.pilot.banked >= 10,
    `banked picks carry the catch-up (banked: ${run.state.run.pilot.banked})`);
  assert.equal(run.state.run.level, 11, 'the bought run starts at the round-11 level preset');
  assert.equal(run.state.run.wave, 10, 'the bought run is preset one before round 11, not at round 1');
});
