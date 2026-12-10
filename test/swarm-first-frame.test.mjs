// fh2-feel-environment-foundry-first-frame — Swarm round 1 in the Foundry opens on a fight.
//
// The owner's rule pinned here: the first group carries an explicit 650 WU entrance distance
// from the cast through the composer into the wave owner's schedule entry, and in a live
// Foundry round-1 world at the opening tick exactly those three Wasps are spawned (the other
// seven stay owed to the opening beat), a throwable rock and the Arc Coil spot both stand
// within reach of the pilot, and two identical runs digest identically.
import assert from 'node:assert/strict';
import test from 'node:test';

import { planWave } from '../src/systems/survivalWavePlanner.js';
import { isThrowableRock } from '../src/systems/masslineThrow.js';
import { bootFoundrySwarm, DT } from './helpers/foundryHallRuntime.mjs';

test('round 1 cast: the first group entrance distance reaches the wave schedule entry', () => {
  const plan = planWave({ seed: 4242, arenaId: 'helios_core', wave: 1, ruleset: 'swarm' });
  assert.equal(plan.ok !== false && !plan.error, true, `plan is valid (${JSON.stringify(plan.issues || [])})`);
  const first = plan.packages.find((pkg) => pkg.count === 3);
  assert.ok(first, 'the authored first group of three Wasps is planned');
  assert.equal(first.distance, 650, 'the first group carries the explicit 650 WU entrance distance');
  const entry = plan.schedule.find((e) => e.packageIndex === plan.packages.indexOf(first));
  assert.ok(entry, 'the schedule carries the first group');
  assert.equal(entry.distance, 650, 'the wave owner entry carries the entrance distance');
  const owed = plan.schedule.find((e) => e.afterOpeningBeat === true);
  assert.ok(owed && owed.count === 7, 'the other seven stay owed to the opening beat');
  assert.equal(owed.distance, undefined, 'the owed seven keep the ordinary gate distance');
});

test('live Foundry round 1: three Wasps at the opening tick, rock and coil in reach, digest stable', { timeout: 240_000 }, async (t) => {
  const openRound = async () => {
    const boot = await bootFoundrySwarm({ seed: 4242, startWave: 1 });
    const { runtime, state, player } = boot;
    const cohort = () => state.entityList.filter((e) => e.alive !== false && e.type === 'ship'
      && e.id !== player.id && e.data && e.data.runCohort === 'survival');
    // The opening dispatch tick: step idle until the first group has landed (the spawn ledger
    // may pay it over a few ticks), never long enough for the opening beat to end.
    for (let i = 0; i < 30 && cohort().length < 3; i++) runtime.step(DT);
    const wasps = cohort();
    const digest = wasps
      .map((e) => [e.data.defId || e.data.enemyId || e.type, +e.pos.x.toFixed(2), +e.pos.z.toFixed(2)])
      .sort((a, b) => a[1] - b[1] || a[2] - b[2]);
    const rocks = state.entityList.filter((e) => e.alive !== false && e.type === 'asteroid' && isThrowableRock(e));
    const nearestRock = rocks.length
      ? Math.min(...rocks.map((e) => Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z)))
      : Infinity;
    const coils = state.entityList.filter((e) => e.alive !== false && e.data && e.data.hazardTotemSpot === 'arc_start');
    const coil = coils[0] || null;
    const coilDistance = coil ? Math.hypot(coil.pos.x - player.pos.x, coil.pos.z - player.pos.z) : Infinity;
    runtime.dispose();
    return { wasps, digest, nearestRock, coilDistance, playerPos: { x: player.pos.x, z: player.pos.z } };
  };

  const a = await openRound();
  t.after(() => {});
  assert.equal(a.wasps.length, 3, `exactly the first three Wasps are spawned at the opening tick (not ${a.wasps.length})`);
  for (const w of a.wasps) {
    const d = Math.hypot(w.pos.x - a.playerPos.x, w.pos.z - a.playerPos.z);
    assert.ok(d <= 700, `a first-group Wasp opens ${d.toFixed(0)} WU from the pilot (needs <= 700)`);
  }
  assert.ok(a.nearestRock <= 350, `a throwable rock stands ${a.nearestRock.toFixed(0)} WU from the pilot (needs <= 350)`);
  assert.ok(a.coilDistance <= 350, `the Arc Coil stands ${a.coilDistance.toFixed(0)} WU from the pilot (needs <= 350)`);

  const b = await openRound();
  assert.equal(b.wasps.length, 3, 'the second run also opens with exactly three Wasps');
  assert.deepEqual(b.digest, a.digest, 'two identical runs digest identically');
});
