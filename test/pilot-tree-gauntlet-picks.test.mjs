// Gauntlet is a survival run whose ruleset is 'scored', and pilotDoorForRun answers 'swarm' for
// every survival run — so the door alone cannot keep Swarm's ranked cards out of its pick
// allowance. pilotPicksRemaining must read the run's ruleset: outside 'swarm' a swarmOnly card may
// never bank a pick, while a Swarm run still counts every rank it has left.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PILOT_NODES, PILOT_BEND_GROUPS, pilotCardMaxRank, pilotPicksRemaining,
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
  // Callers that pass no ruleset keep the door's old answer (documented fallback); the run owner
  // passes next.ruleset so a Gauntlet run never reaches that path.
  assert.equal(pilotPicksRemaining(empty, 'swarm'), swarm, 'no ruleset keeps the door answer');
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
