// A pilot can reach every capstone. Adventure keeps all its evolutions, Swarm has two slots.
// (Progression lead 2026-11-20: cutting the dead nodes must never strand a capstone.)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PILOT_LIVE_NODE_IDS } from '../src/data/pilotLive.js';
import {
  PILOT_BEND_GROUPS,
  PILOT_BRANCHES,
  PILOT_EVOLUTIONS,
  PILOT_NODES,
  eligiblePilotCards,
  pilotNodeStanding,
  pilotPicksRemaining,
  runPilotCardPool,
} from '../src/data/pilotTree.js';

function climb(door, order) {
  // A climb to the top: a high pilot level, so Telekinesis (open from level 3) is takeable.
  const pilot = { points: {}, nodes: [], banked: 0, offer: null, level: 99 };
  for (let guard = 0; guard < 500; guard++) {
    const remaining = pilotPicksRemaining(pilot, door, door === 'swarm' ? 'swarm' : null);
    const open = door === 'swarm'
      ? runPilotCardPool({}, { kind: 'survival', ruleset: 'swarm', pilot })
      : eligiblePilotCards(pilot, door);
    if (remaining > 0) assert.ok(open.length > 0, `${door}: ${remaining} picks left but nothing to take (${pilot.nodes.join(', ')})`);
    if (!open.length) break;
    const card = order(open);
    pilot.nodes.push(card.id);
    if (card.kind !== 'evolution') pilot.points[card.branch] = (pilot.points[card.branch] || 0) + 1;
  }
  return pilot;
}

for (const door of ['swarm', 'adventure']) {
  test(`${door}: first and last card climbs reach every available node and fill the evolution slots`, () => {
    const inDoor = (node) => door === 'adventure' ? !node.swarmOnly
      : (!node.swarmHidden && !node.adventureOnly && !PILOT_BRANCHES.find((b) => b.id === node.branch).adventureOnly);
    const want = [
      ...PILOT_NODES.filter((n) => PILOT_LIVE_NODE_IDS.has(n.id) && inDoor(n)).map((n) => n.id),
    ].sort();
    // W4-4 bend groups are mutually exclusive by design: one bend per power, so a single
    // climb can never hold both siblings. The honest reach contract: every non-bend live node
    // is reached, and each bend group contributes exactly one of its pair.
    const bendIds = new Set(PILOT_BEND_GROUPS.flatMap((g) => [...g.bends]));
    const wantNonBend = want.filter((id) => !bendIds.has(id));
    for (const order of [(cards) => cards[0], (cards) => cards[cards.length - 1]]) {
      const pilot = climb(door, order);
      // Ranked primitives are taken up to their cap (3 in Swarm, once in Adventure): the reach
      // contract is the set of ids, and every ranked card must have reached its cap.
      const got = [...new Set(pilot.nodes)].sort();
      const builds = PILOT_EVOLUTIONS.filter(e => PILOT_LIVE_NODE_IDS.has(e.id) && (door === 'swarm' || !e.swarmOnly));
      const takenBuilds = builds.filter(e => got.includes(e.id));
      assert.equal(takenBuilds.length, door === 'swarm' ? 2 : builds.length);
      assert.equal(pilotPicksRemaining(pilot, door, door === 'swarm' ? 'swarm' : null), 0);
      for (const node of PILOT_NODES.filter((n) => n.maxRank > 1 && inDoor(n) && PILOT_LIVE_NODE_IDS.has(n.id))) {
        assert.equal(pilot.nodes.filter((id) => id === node.id).length, door === 'swarm' ? node.maxRank : 1,
          `${door}: ${node.id} climbs to its rank cap`);
      }
      assert.deepEqual(got.filter((id) => !bendIds.has(id) && !takenBuilds.some(e => e.id === id)), wantNonBend,
        `${door}: every non-bend live node is reachable`);
      for (const group of PILOT_BEND_GROUPS) {
        const inDoor2 = group.bends.filter((id) => {
          const node = PILOT_NODES.find((n) => n.id === id);
          return node && inDoor(node);
        });
        if (!inDoor2.length) continue;
        const taken = group.bends.filter((id) => pilot.nodes.includes(id));
        assert.equal(taken.length, 1, `${door}: exactly one ${group.id} bend is taken — the sibling locks`);
      }
    }
  });
}

test('every live id is a real node or evolution, and every combat capstone is live', () => {
  const ids = new Set([...PILOT_NODES.map((n) => n.id), ...PILOT_EVOLUTIONS.map((e) => e.id)]);
  for (const id of PILOT_LIVE_NODE_IDS) assert.ok(ids.has(id), `${id} is in the tree`);
  // The Line's Hurricane capstone (and Sweet Spot, Whip Snap, Slingshot) were pushes the Rope added on
  // release; the 2026-12-13 ruling (the Rope only lets go) cut them. Lasso (FND:CONTENT-CARDSET-LASSO)
  // later authored the Rigger capstone, closing the last open slot.
  const OPEN_CAPSTONE = new Set();
  for (const branch of PILOT_BRANCHES.filter((b) => !b.adventureOnly)) {
    const cap = PILOT_NODES.find((n) => n.branch === branch.id && n.tier === 'capstone');
    if (OPEN_CAPSTONE.has(branch.id)) {
      assert.equal(cap, undefined, `${branch.name}: a new capstone is authored — drop it from OPEN_CAPSTONE`);
      continue;
    }
    assert.ok(cap && PILOT_LIVE_NODE_IDS.has(cap.id), `${branch.name}: a live capstone`);
  }
});

test('the tree screen standing names what a locked node needs, in words', () => {
  const pilot = { points: { gunner: 1 }, nodes: ['gunner_steady_hands'], banked: 0, offer: null };
  const find = (id) => [...PILOT_NODES, ...PILOT_EVOLUTIONS].find((n) => n.id === id);
  assert.deepEqual(pilotNodeStanding(find('gunner_steady_hands'), pilot, 'swarm'), { state: 'taken', needs: '' });
  assert.equal(pilotNodeStanding(find('gunner_bounce'), pilot, 'swarm').state, 'open');
  assert.deepEqual(pilotNodeStanding(find('gunner_execution'), pilot, 'swarm'), { state: 'locked', needs: 'Needs 2 more points in Guns' });
  assert.deepEqual(pilotNodeStanding(find('ghost_ambush'), pilot, 'swarm'), { state: 'locked', needs: 'Needs Cloak first' });
  assert.equal(pilotNodeStanding(find('evolution_orbital_saw'), pilot, 'swarm').needs, 'Needs 3 points in Guns and in Rope');
  assert.equal(pilotNodeStanding(find('evolution_orbital_saw'), pilot, 'adventure').needs, 'Needs 4 points in Guns and in Rope');
});
