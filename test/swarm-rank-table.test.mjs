// One rank record: every ranked Swarm power has a step line, a meta row and partners that exist;
// the total counts held ranks; a ranked pick fires run:primitiveRanked exactly once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { getPilotCard } from '../src/data/pilotTree.js';
import { withPilotLiveNodesForTest, PILOT_LIVE_NODE_IDS } from '../src/data/pilotLive.js';
import {
  GOD_RANK_TOTAL, SWARM_RANK_MAX, SWARM_RANK_META, SWARM_RANK_PAIRS, SWARM_RANK_SHOT_ID,
  SWARM_RANK_SHOT_MAX, SWARM_RANK_MIND_ID, SWARM_RANK_MIND_MAX, SWARM_RANK_BOUNCE_ID, SWARM_RANK_PIERCE_ID, SWARM_RANK_STEPS,
  canRank, partnersOf, swarmRankCapFor, swarmRankCardIds, swarmRankTotal,
} from '../src/data/swarmRanks.js';
import { runSession } from '../src/systems/runSession.js';

const runWith = (nodes) => ({ pilot: { points: {}, nodes, banked: 0, offer: null } });

test('every ranked id has a step line and a meta row', () => {
  for (const id of swarmRankCardIds()) {
    assert.ok(SWARM_RANK_STEPS[id]?.length > 0, `${id} has step lines`);
    assert.equal(SWARM_RANK_STEPS[id].length, swarmRankCapFor(id),
      `${id}: one step line per rank it can be dealt (rank 5, +1 Shot 3, Wide Mind 2, Strong Mind 4)`);
    const meta = SWARM_RANK_META[id];
    assert.ok(meta, `${id} has a meta row`);
    assert.ok(['gun', 'body', 'mind', 'line'].includes(meta.family), `${id} family`);
    assert.equal(getPilotCard(id).branch, meta.branch, `${id} scores for its own branch`);
  }
  assert.deepEqual(Object.keys(SWARM_RANK_META).sort(), swarmRankCardIds().sort());
});

test('every partner exists and every pair reads both ways with a line', () => {
  assert.equal(SWARM_RANK_PAIRS.length, 9);
  for (const [a, b, line] of SWARM_RANK_PAIRS) {
    assert.ok(getPilotCard(a) && getPilotCard(b), `${a} and ${b} are real cards`);
    assert.ok(line && line.length < 80, 'one plain line');
    assert.ok(partnersOf(a).some((p) => p.id === b && p.composes === line));
    assert.ok(partnersOf(b).some((p) => p.id === a && p.composes === line));
  }
  assert.deepEqual(partnersOf('gunner_steady_hands'), []);
});

test('the total counts held ranks and canRank stops at each cap', () => {
  assert.equal(swarmRankTotal(null), 0);
  const shot = SWARM_RANK_SHOT_ID;
  assert.equal(swarmRankTotal(runWith([shot, shot, SWARM_RANK_BOUNCE_ID, 'gunner_steady_hands'])), 3);
  assert.equal(canRank(runWith([shot]), shot), true);
  assert.equal(canRank(runWith(Array(SWARM_RANK_SHOT_MAX).fill(shot)), shot), false);
  assert.equal(canRank(runWith(Array(SWARM_RANK_MAX).fill(SWARM_RANK_PIERCE_ID)), SWARM_RANK_PIERCE_ID), false);
  assert.equal(canRank(runWith([]), 'gunner_steady_hands'), false);
  assert.equal(SWARM_RANK_MAX, 5, 'fh2-feel-swarm-curve-26: the shared cap is five');
  assert.equal(canRank(runWith(Array(4).fill(SWARM_RANK_BOUNCE_ID)), SWARM_RANK_BOUNCE_ID), true,
    'rank 5 is still there to take');
  assert.equal(canRank(runWith(Array(SWARM_RANK_MIND_MAX - 1).fill(SWARM_RANK_MIND_ID)), SWARM_RANK_MIND_ID), true,
    'Strong Mind rank 4 is still there to take');
  assert.equal(canRank(runWith(Array(SWARM_RANK_MIND_MAX).fill(SWARM_RANK_MIND_ID)), SWARM_RANK_MIND_ID), false,
    'Strong Mind stops at the telekinesis table top');
  assert.ok(Number.isInteger(GOD_RANK_TOTAL) && GOD_RANK_TOTAL > SWARM_RANK_MAX);
});

test('a ranked pick fires run:primitiveRanked once, with the rank and the total', () => {
  withPilotLiveNodesForTest([...PILOT_LIVE_NODE_IDS], () => {
    const state = createGameState(5);
    const raw = createBus();
    const emitted = [];
    runSession.init({ state, bus: { on: raw.on.bind(raw), emit(e, p) { emitted.push({ e, p }); raw.emit(e, p); } } });
    raw.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 5 });
    for (const [from, to] of [['loadout', 'arena_intro'], ['arena_intro', 'wave_intro'], ['wave_intro', 'active']]) {
      raw.emit('run:transitionRequested', { expectedPhase: from, nextPhase: to, reason: 'test', tick: 0 });
    }
    const pick = (id) => {
      state.run.pilot = { ...state.run.pilot, banked: 1, offer: { cards: [id], rerolls: 0 } };
      return runSession.choosePilotCard(state, 0);
    };
    const ranked = () => emitted.filter((x) => x.e === 'run:primitiveRanked').map((x) => x.p);
    assert.equal(pick(SWARM_RANK_BOUNCE_ID), true, state.run && state.run.phase + ' ' + emitted.map((x) => x.e));
    assert.deepEqual(ranked(), [{ id: SWARM_RANK_BOUNCE_ID, rank: 1, total: 1 }]);
    assert.equal(pick(SWARM_RANK_BOUNCE_ID), true);
    assert.deepEqual(ranked().at(-1), { id: SWARM_RANK_BOUNCE_ID, rank: 2, total: 2 });
    assert.equal(ranked().length, 2, 'one event per pick');
    assert.equal(pick('gunner_steady_hands'), true);
    assert.equal(ranked().length, 2, 'an unranked card fires nothing');
  });
});
