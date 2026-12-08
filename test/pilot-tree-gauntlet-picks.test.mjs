// Gauntlet is a survival run whose ruleset is 'scored', and pilotDoorForRun answers 'swarm' for
// every survival run — so the door alone cannot keep Swarm's ranked cards out of its pick
// allowance. pilotPicksRemaining must read the run's ruleset: outside 'swarm' a swarmOnly card may
// never bank a pick, while a Swarm run still counts every rank it has left.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createPilotProgress, createRunState } from '../src/core/runState.js';
import { runSession } from '../src/systems/runSession.js';
import {
  PILOT_NODES, PILOT_BEND_GROUPS, PILOT_EVOLUTIONS, pilotCardMaxRank, pilotPicksRemaining,
} from '../src/data/pilotTree.js';
// pilotTree.js reads the live set but does not re-export the accessor; import it from its owner.
import { pilotLiveNodeIds } from '../src/data/pilotLive.js';

const emptyPilot = () => ({ points: {}, nodes: [], banked: 0, offer: null, level: 5 });

// Every live card that exists only in Swarm. Ranked primitives (swarmRanks.js) carry maxRank > 1;
// the list is read from data so a new one is covered the day it lands.
function liveSwarmOnlyCards() {
  const live = pilotLiveNodeIds();
  const cards = PILOT_NODES.filter((node) => node.swarmOnly && live.has(node.id));
  assert.ok(cards.length >= 1, 'at least one live Swarm-only card exists');
  for (const card of cards) {
    assert.equal(card.swarmOnly, true);
    assert.ok(card.maxRank > 1, `${card.id} is a ranked primitive (maxRank ${card.maxRank})`);
  }
  return cards;
}

test('a scored (Gauntlet) allowance banks no pick for a Swarm-only card; a Swarm allowance does', () => {
  const cards = liveSwarmOnlyCards();
  const bendIds = new Set(PILOT_BEND_GROUPS.flatMap((group) => group.bends));
  assert.deepEqual(
    cards.filter((card) => bendIds.has(card.id)).map((card) => card.id),
    [],
    'no ranked card shares a bend group, so each untaken one banks exactly one open pick',
  );
  // pilotPicksRemaining counts one open pick per untaken card and a taken card's remaining ranks
  // as they open, so an empty pilot gets one pick per Swarm-only card, not each card's rank cap.
  const expected = cards.length;
  const empty = emptyPilot();
  const swarm = pilotPicksRemaining(empty, 'swarm', 'swarm');
  const scored = pilotPicksRemaining(empty, 'swarm', 'scored');
  assert.equal(swarm - scored, expected, `${expected} Swarm-only cards are banked by Swarm and not by Gauntlet`);
  // No ruleset is not Swarm: it skips the Swarm-only cards exactly as 'scored' does.
  assert.equal(pilotPicksRemaining(empty, 'swarm'), scored, 'no ruleset behaves like a non-Swarm run');
});

test('every Swarm-only card at max rank changes only the Swarm allowance', () => {
  const cards = liveSwarmOnlyCards();
  const empty = emptyPilot();
  const emptySwarm = pilotPicksRemaining(empty, 'swarm', 'swarm');
  const emptyScored = pilotPicksRemaining(empty, 'swarm', 'scored');
  for (const card of cards) {
    const maxRank = pilotCardMaxRank(card, 'swarm');
    const onePick = { ...emptyPilot(), nodes: [card.id] };
    const maxed = { ...emptyPilot(), nodes: Array.from({ length: maxRank }, () => card.id) };
    // Scored: the card never enters the count, at any rank.
    assert.equal(pilotPicksRemaining(onePick, 'swarm', 'scored'), emptyScored, `Gauntlet ignores ${card.id} at rank 1`);
    assert.equal(pilotPicksRemaining(maxed, 'swarm', 'scored'), emptyScored, `Gauntlet ignores ${card.id} at max rank`);
    // Swarm: the card's open pick becomes its remaining ranks as it is taken.
    assert.equal(
      pilotPicksRemaining(onePick, 'swarm', 'swarm'),
      emptySwarm - 1 + (maxRank - 1),
      `Swarm counts ${card.id}'s ${maxRank - 1} remaining rank(s) after the first pick`,
    );
    assert.equal(
      pilotPicksRemaining(maxed, 'swarm', 'swarm'),
      emptySwarm - 1,
      `Swarm stops offering ${card.id} at max rank`,
    );
  }
});

test('ordinary cards stay counted in a scored allowance', () => {
  const empty = emptyPilot();
  const scored = pilotPicksRemaining(empty, 'swarm', 'scored');
  const ordinary = PILOT_NODES.find((node) => pilotLiveNodeIds().has(node.id)
    && !node.swarmOnly
    && node.tier === 1
    && pilotCardMaxRank(node, 'swarm') === 1);
  assert.ok(ordinary, 'a live, take-once tier-1 card exists');
  const held = { ...emptyPilot(), nodes: [ordinary.id] };
  assert.equal(
    pilotPicksRemaining(held, 'swarm', 'scored'),
    scored - 1,
    `${ordinary.id} is still counted in a scored (Gauntlet) allowance`,
  );
});

// A pilot with every pick it can be dealt already taken: every live ordinary card at its rank
// cap (one bend per group), every live evolution taken, and no Swarm-only card taken.
function pilotWithOnlySwarmCardsLeft() {
  const live = pilotLiveNodeIds();
  const nodes = [];
  for (const node of PILOT_NODES) {
    if (!live.has(node.id) || node.swarmOnly) continue;
    const group = PILOT_BEND_GROUPS.find((row) => row.bends.includes(node.id));
    if (group && group.bends.some((id) => nodes.includes(id))) continue;
    for (let rank = pilotCardMaxRank(node, 'swarm'); rank > 0; rank -= 1) nodes.push(node.id);
  }
  for (const evolution of PILOT_EVOLUTIONS) if (live.has(evolution.id)) nodes.push(evolution.id);
  return { ...createPilotProgress(), nodes };
}

function bootRun(ruleset, pilot) {
  const state = createGameState(7);
  state.run = createRunState({ kind: 'survival', ruleset, seed: 7 });
  state.run.phase = 'loadout';
  state.run.pilot = pilot;
  state.tick = 0;
  runSession.init({ state, bus: createBus() });
  return state;
}

test('the run award call site passes the ruleset, so Gauntlet banks no Swarm-only pick', () => {
  const cards = liveSwarmOnlyCards();
  const pilot = pilotWithOnlySwarmCardsLeft();
  assert.equal(pilotPicksRemaining(pilot, 'swarm', 'scored'), 0, 'Gauntlet has no card left to be dealt');
  assert.equal(pilotPicksRemaining(pilot, 'swarm', 'swarm'), cards.length, 'Swarm has one card per Swarm-only card');

  // 25 xp is past the level-2 threshold (24), so a pick would bank if the allowance counted one.
  const gauntlet = bootRun('scored', pilot);
  assert.equal(runSession.award({ xp: 25, reason: 'test_levelup' }), true);
  assert.equal(gauntlet.run.level, 2, 'the award gains a level');
  assert.equal(gauntlet.run.pilot.banked, 0, 'Gauntlet banks no pick for Swarm-only cards');

  const swarm = bootRun('swarm', pilot);
  assert.equal(runSession.award({ xp: 25, reason: 'test_levelup' }), true);
  assert.equal(swarm.run.level, 2, 'the award gains a level');
  assert.ok(swarm.run.pilot.banked >= 1, 'Swarm banks the Swarm-only picks');
});
