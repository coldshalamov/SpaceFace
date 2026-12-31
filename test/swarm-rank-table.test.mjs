// One rank record: every ranked Swarm power has a step line, a meta row and partners that exist;
// the total counts held ranks; a ranked pick fires run:primitiveRanked exactly once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { getPilotCard, PILOT_EVOLUTIONS, PILOT_NODES, runPilotCardPool } from '../src/data/pilotTree.js';
import { withPilotLiveNodesForTest, PILOT_LIVE_NODE_IDS } from '../src/data/pilotLive.js';
import {
  GOD_RANK_TOTAL, SWARM_RANK_MAX, SWARM_RANK_META, SWARM_PAIRS, SWARM_RANK_SHOT_ID,
  SWARM_RANK_SHOT_MAX, SWARM_RANK_MIND_ID, SWARM_RANK_MIND_MAX, SWARM_RANK_BOUNCE_ID, SWARM_RANK_PIERCE_ID, SWARM_RANK_STEPS,
  canRank, partnersOf, partnersAfterPick, swarmPairLive, swarmRankCapFor, swarmRankCardIds, swarmRankTotal,
} from '../src/data/swarmRanks.js';
import { runSession } from '../src/systems/runSession.js';

const runWith = (nodes) => ({ pilot: { points: {}, nodes, banked: 0, offer: null } });

test('the candidate rank counts, with newly playable pairs before existing tricks', () => {
  const shot = SWARM_RANK_SHOT_ID, bounce = SWARM_RANK_BOUNCE_ID, rapid = 'gunner_rapid_fire';
  const after = (nodes, id) => partnersAfterPick(runWith(nodes).pilot, id).map(row => row.pair);
  assert.deepEqual(after([shot], rapid), []);
  assert.deepEqual(after([shot, rapid], rapid), []);
  assert.deepEqual(after([shot, rapid, rapid], rapid), ['HAILSTORM']);
  assert.deepEqual(after([rapid, rapid, rapid, 'juggernaut_shield'], shot), ['HAILSTORM', 'RETURN FIRE']);
  assert.deepEqual(after([shot, bounce, 'gunner_pierce'], shot), ['RICOCHET WALL', 'LANCE WALL']);
  assert.deepEqual(after([shot, bounce, rapid, rapid], rapid), ['HAILSTORM']);
  assert.deepEqual(after([shot, bounce, 'juggernaut_plating'], 'juggernaut_shield'), ['BATTERING RAM', 'RETURN FIRE']);
});

test('every ranked id has a step line and a meta row', () => {
  for (const id of swarmRankCardIds()) {
    assert.ok(SWARM_RANK_STEPS[id]?.length > 0, `${id} has step lines`);
    assert.equal(SWARM_RANK_STEPS[id].length, swarmRankCapFor(id),
      `${id}: one step line per rank it can be dealt (shared cap 3, Wide Mind 2)`);
    const meta = SWARM_RANK_META[id];
    assert.ok(meta, `${id} has a meta row`);
    assert.ok(['gun', 'body', 'mind', 'line'].includes(meta.family), `${id} family`);
    assert.equal(getPilotCard(id).branch, meta.branch, `${id} scores for its own branch`);
  }
  assert.deepEqual(Object.keys(SWARM_RANK_META).sort(), swarmRankCardIds().sort());
});

test('every partner exists and every pair reads both ways with a line', () => {
  for (const { id, name, needs: [a, b], line, ranks } of SWARM_PAIRS) {
    assert.ok(getPilotCard(a) && getPilotCard(b), `${a} and ${b} are real cards`);
    assert.ok(line && line.length < 80, 'one plain line');
    assert.ok(partnersOf(a).some((p) => p.id === b && p.pair === name && p.composes === line));
    assert.ok(partnersOf(b).some((p) => p.id === a && p.pair === name && p.composes === line));
    assert.equal(swarmPairLive(runWith([a]), id), false);
    const [na, nb] = ranks ?? [1, 1];
    const held = [...Array(na).fill(a), 'gunner_steady_hands', ...Array(nb).fill(b)];
    assert.equal(swarmPairLive(runWith(held.slice(0, -1)), id), false, `${id} still needs its last rank`);
    assert.equal(swarmPairLive(runWith(held), id), true, `${id} is on at its two ranks`);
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
  assert.equal(SWARM_RANK_MAX, 3, 'dir.card-set.md Part A: every ranked card stops at rank 3');
  assert.equal(canRank(runWith(Array(SWARM_RANK_MAX - 1).fill(SWARM_RANK_BOUNCE_ID)), SWARM_RANK_BOUNCE_ID), true,
    'rank 3 is still there to take');
  assert.equal(canRank(runWith(Array(SWARM_RANK_MIND_MAX - 1).fill(SWARM_RANK_MIND_ID)), SWARM_RANK_MIND_ID), true,
    'Strong Mind rank 3 is still there to take');
  assert.equal(canRank(runWith(Array(SWARM_RANK_MIND_MAX).fill(SWARM_RANK_MIND_ID)), SWARM_RANK_MIND_ID), false,
    'Strong Mind stops at rank 3 with every other ranked card');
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
    assert.equal(pick('bruiser_stagger'), true);
    assert.equal(ranked().length, 2, 'an unranked card fires nothing');
  });
});

test('the Swarm hand holds none of the seven Adventure-only cards, no Stealth, and Echo is Aftershock', () => {
  const allCardsLive = [...PILOT_NODES.map((node) => node.id), ...PILOT_EVOLUTIONS.map((evo) => evo.id)];
  withPilotLiveNodesForTest(allCardsLive, () => {
    const state = { player: { ownedShips: [{}], activeShipIndex: 0 } };
    const run = {
      kind: 'survival', ruleset: 'swarm',
      pilot: { points: {}, nodes: [], banked: 0, offer: null },
    };
    const poolIds = runPilotCardPool(state, run).map((card) => card.id);
    for (const id of [
      'gunner_steady_hands', 'gunner_hollow_point', 'bruiser_cue_sight', 'juggernaut_ram_plate',
      'juggernaut_ballast', 'juggernaut_thick_skin', 'juggernaut_run_up',
    ]) {
      assert.ok(!poolIds.includes(id), `${id} is Adventure only`);
    }
    assert.ok(!poolIds.some((id) => id.startsWith('ghost_')), 'no Stealth card opens in Swarm');
    assert.equal(getPilotCard('conjurer_echo').name, 'Aftershock', 'the id stays pinned, the name changes');
  });
});
