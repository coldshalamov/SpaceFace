// fh2-feel-swarm-curve-19 — one level per round: the par-keyed XP table in runState.js.
// Par is the live gun-only income (killXpFor(1) = 3 per budgeted body + the 64 + 14×round
// clear purse); the table must land a run at level 3 after round 1, a level at nearly every
// break through round 10 (level 13 = god mode at 12 ranks), 17 by round 15, 20 by round 20
// and 25 by round 30 — with no level skipped and at most two hands dealt per break, surplus
// banked picks carrying to the next break untouched.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { RUN_XP_TABLE, runLevelForXp, runXpForLevel } from '../src/core/runState.js';
import {
  SWARM_PAR_XP_PER_ROUND,
  swarmParXpForRound,
  swarmParXpThroughRound,
} from '../src/data/swarmCourseCast.js';
import { swarmCourseQuota, swarmRewards } from '../src/data/swarmMode.js';
import { SWARM_ROOM_KILL_PAY, killXpFor } from '../src/systems/survivalRewards.js';
import { withPilotLiveNodesForTest } from '../src/data/pilotLive.js';
import { PILOT_EVOLUTIONS, PILOT_NODES } from '../src/data/pilotTree.js';
import { choosePilotCard, runSession } from '../src/systems/runSession.js';

const ALL_PILOT_CARDS = Object.freeze([
  ...PILOT_NODES.map((node) => node.id),
  ...PILOT_EVOLUTIONS.map((evo) => evo.id),
]);
const withAllCardsLive = (fn) => withPilotLiveNodesForTest(ALL_PILOT_CARDS, fn);

test('par XP reconstructs from the live award sites and lands the stated levels', () => {
  // The exposed par table is exactly the live income: quota bodies at killXpFor(1), plus clear.
  for (let wave = 1; wave <= 30; wave++) {
    const livePar = swarmCourseQuota(wave) * killXpFor(1) + swarmRewards(wave).xp;
    assert.equal(swarmParXpForRound(wave), livePar, `round ${wave}: par matches the live award sites`);
    assert.equal(SWARM_PAR_XP_PER_ROUND[wave - 1], livePar, `round ${wave}: exported table matches`);
  }
  assert.equal(killXpFor(1), 3, 'a Swarm body pays 3 XP by gun');
  assert.equal(swarmRewards(1).xp, 64 + 14, 'the clear purse is 64 + 14 × round');
  assert.ok(Math.round(killXpFor(1) * SWARM_ROOM_KILL_PAY) > killXpFor(1),
    'a room kill pays 2.5× live, so using the room levels faster than par');

  // The stated checkpoints at par (brief fh2-feel-swarm-curve-19).
  const checkpoints = [[1, 3], [2, 4], [3, 6], [4, 7], [5, 8], [6, 9], [7, 10], [8, 11], [9, 12],
    [10, 13], [15, 17], [20, 20], [30, 25]];
  for (const [round, level] of checkpoints) {
    assert.equal(runLevelForXp(swarmParXpThroughRound(round)), level,
      `level ${level} at the end of round ${round} at par`);
  }

  // God mode: GOD_RANK_TOTAL (12) ranks = level − 1 lands at level 13, about round 10.
  assert.equal(runLevelForXp(swarmParXpThroughRound(9)), 12, 'round 9 at par is still rank 11');
  assert.equal(runXpForLevel(13), swarmParXpThroughRound(10), 'level 13 costs exactly par through round 10');

  // The table itself: monotone, round-trips, and never returns level 0.
  assert.equal(RUN_XP_TABLE[0], 0, 'level 1 costs nothing');
  for (let level = 1; level <= 60; level++) {
    const cost = runXpForLevel(level);
    assert.equal(runLevelForXp(cost), level, `exactly ${cost} XP is level ${level} (no level skipped)`);
    if (level > 1) assert.equal(runLevelForXp(cost - 1), level - 1, `1 XP short of level ${level}`);
    if (level > 1) assert.ok(cost > runXpForLevel(level - 1), `level ${level} costs more than ${level - 1}`);
  }
  for (const xp of [0, -50, Number.NaN, undefined]) {
    assert.equal(runLevelForXp(xp), 1, `xp ${String(xp)} earns level 1, never 0`);
  }
});

function boot(seed = 1) {
  const state = createGameState(seed);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    emit(event, payload) {
      emitted.push({ event, payload });
      raw.emit(event, payload);
    },
  };
  runSession.init({ state, bus });
  return { state, bus, emitted };
}

function beginSwarm(harness, seed = 7) {
  harness.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed });
  const walk = [['loadout', 'arena_intro'], ['arena_intro', 'wave_intro'], ['wave_intro', 'active']];
  for (const [from, to] of walk) {
    harness.bus.emit('run:transitionRequested', { expectedPhase: from, nextPhase: to, reason: 'test', tick: 0 });
  }
  return harness.state.run;
}

function transition(harness, expectedPhase, nextPhase) {
  harness.bus.emit('run:transitionRequested', { expectedPhase, nextPhase, reason: 'test', tick: 0 });
}

function offeredCount(harness) {
  return harness.emitted.filter((entry) => entry.event === 'run:pilotOffered').length;
}

test('level-ups driven through runSession bank one pick per level, none skipped', () => {
  const harness = boot(31);
  beginSwarm(harness, 31);

  // One award crossing five levels at once: the level jumps and every pick is banked.
  harness.bus.emit('run:awardRequested', { xp: runXpForLevel(6), reason: 'kill' });
  assert.equal(harness.state.run.level, 6);
  assert.equal(harness.state.run.pilot.banked, 5, 'one banked pick per level above 1');
  const levelUps = harness.emitted.filter((entry) => entry.event === 'run:levelUp');
  assert.equal(levelUps.length, 1);
  assert.deepEqual(
    { previousLevel: levelUps[0].payload.previousLevel, level: levelUps[0].payload.level },
    { previousLevel: 1, level: 6 },
    'the level-up beat spans the whole jump — no level skipped',
  );

  // A stray point banks nothing; reaching the next threshold banks exactly one more.
  harness.bus.emit('run:awardRequested', { xp: 1, reason: 'kill' });
  assert.equal(harness.state.run.level, 6);
  assert.equal(harness.state.run.pilot.banked, 5);
  harness.bus.emit('run:awardRequested', { xp: runXpForLevel(7) - harness.state.run.xp, reason: 'kill' });
  assert.equal(harness.state.run.level, 7);
  assert.equal(harness.state.run.pilot.banked, 6);
});

test('banked picks deal at most two hands per break and carry, never dropped', () => withAllCardsLive(() => {
  const harness = boot(32);
  beginSwarm(harness, 32);

  // Five picks banked mid-round (levels 2–6); no hand is dealt mid-fight.
  harness.bus.emit('run:awardRequested', { xp: runXpForLevel(6), reason: 'kill' });
  assert.equal(harness.state.run.pilot.banked, 5);
  assert.equal(harness.state.run.pilot.offer, null, 'the pick waits for the breath');

  // Break 1: two hands dealt (draft entry + after the first choice), then the cap holds.
  transition(harness, 'active', 'draft');
  assert.equal(offeredCount(harness), 1, 'first hand of the break');
  assert.equal(harness.state.run.pilot.offer.cards.length, 3);
  assert.equal(choosePilotCard(harness.state, 0), true);
  assert.equal(offeredCount(harness), 2, 'second hand of the break, dealt after the first choice');
  assert.equal(choosePilotCard(harness.state, 0), true);
  assert.equal(offeredCount(harness), 2, 'no third hand this break');
  assert.equal(harness.state.run.pilot.offer, null);
  assert.equal(harness.state.run.pilot.banked, 3, 'surplus picks carry to the next break');

  // Break 2: the carried picks deal two more hands, and the third still carries.
  transition(harness, 'draft', 'wave_intro');
  transition(harness, 'wave_intro', 'active');
  transition(harness, 'active', 'draft');
  assert.equal(offeredCount(harness), 3, 'first hand of the next break deals a carried pick');
  assert.equal(choosePilotCard(harness.state, 0), true);
  assert.equal(offeredCount(harness), 4, 'second hand of the next break');
  assert.equal(choosePilotCard(harness.state, 0), true);
  assert.equal(harness.state.run.pilot.offer, null, 'the cap holds again');
  assert.equal(harness.state.run.pilot.banked, 1, 'one pick still carried, none dropped');

  // Break 3: the last carried pick deals and spends — five picks, five cards taken.
  transition(harness, 'draft', 'wave_intro');
  transition(harness, 'wave_intro', 'active');
  transition(harness, 'active', 'draft');
  assert.equal(offeredCount(harness), 5);
  assert.equal(choosePilotCard(harness.state, 0), true);
  assert.equal(harness.state.run.pilot.banked, 0);
  assert.equal(harness.state.run.pilot.offer, null);
  assert.equal(harness.state.run.pilot.nodes.length, 5, 'every banked pick became a card');
}));
