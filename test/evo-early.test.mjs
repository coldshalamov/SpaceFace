import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import { swarmParXpForRound } from '../src/data/swarmCourseCast.js';
import {
  getPilotCard, isPilotCardEligible, pilotEvolutionRoutes, pilotNodeStanding, pilotPicksRemaining,
  PILOT_EVOLUTIONS, runPilotCardPool,
} from '../src/data/pilotTree.js';
import { firstBreak } from './helpers/swarm-hand.mjs';

// Expected round income and real offers. Pick toward the less developed half
// of the build when offered. No extra XP, rewrites to the hand or free rerolls.
function pursue(seed, build) {
  const state = createGameState(seed), bus = createBus();
  const session = Object.create(runSession);
  session.init({ state, bus });
  const go = nextPhase => {
    bus.emit('run:transitionRequested', { expectedPhase: state.run.phase, nextPhase, reason: 'round', tick: 0 });
    assert.equal(state.run.phase, nextPhase);
  };
  try {
    bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed });
    go('arena_intro');
    for (let round = 1; round <= 10; round++) {
      go('wave_intro');
      go('active');
      state.run.wave = round;
      bus.emit('run:awardRequested', { xp: swarmParXpForRound(round), reason: 'kill' });
      if (round === 5) bus.emit('swarm:bossDown', { name: 'Iron Maw', wave: 5 });
      go('draft');
      for (let n = 0; state.run.pilot.offer; n++) {
        assert.ok(n < 2);
        const { offer, points } = state.run.pilot;
        const cards = offer.cards.map(getPilotCard);
        assert.equal(new Set(offer.cards).size, 3);
        if (round === 5 && n === 0) assert.match(offer.cards[2], /^legendary_/);
        const steps = cards.filter(card => card && build.requires.includes(card.branch))
          .sort((a, b) => (points[a.branch] || 0) - (points[b.branch] || 0));
        const choice = cards.find(card => card?.id === build.id) || steps[0] || cards.find(Boolean);
        const index = cards.indexOf(choice);
        bus.emit('run:pilotCardRequested', { index });
        assert.equal(state.run.pilot.nodes.at(-1), choice.id);
        if (choice.id === build.id) {
          assert.equal(index, 1);
          return round;
        }
      }
    }
    return Infinity;
  } finally {
    session.destroy();
  }
}

test('the six builds with both branches in the ordinary Swarm hand can be earned in ten rounds', () => {
  const builds = PILOT_EVOLUTIONS.filter(card => !card.requires.includes('ghost'));
  assert.equal(builds.length, 6);
  for (const build of builds) {
    for (const seed of [1, 5, 9]) {
      assert.ok(pursue(seed, build) <= 10, `${build.name}, seed ${seed}`);
    }
  }
});

test('Turncoat only pairs Powers and Rope in a Swarm run', () => {
  const card = getPilotCard('evolution_turncoat');
  for (const [door, rule, swarm] of [['swarm', 'swarm', true], ['swarm', 'scored', false], ['adventure', null, false]]) {
    const pilot = { nodes: [], points: { conjurer: 4 } };
    assert.equal(pilotEvolutionRoutes(pilot, door, rule).some(row => row.card === card), swarm);
    pilot.points.rigger = 4;
    assert.equal(isPilotCardEligible(card, pilot, door, rule), swarm);
    assert.equal(pilotNodeStanding(card, pilot, door, rule).state, swarm ? 'open' : 'locked');
    if (door === 'swarm') {
      assert.equal(runPilotCardPool({}, { kind: 'survival', ruleset: rule, pilot }).includes(card), swarm);
    }
  }
});

test('Gauntlet uses the combat tree with the old four-point gate and no Swarm cap', () => {
  const [one, two, three] = PILOT_EVOLUTIONS;
  const run = { kind: 'survival', ruleset: 'scored',
    pilot: { nodes: [], points: { gunner: 3, rigger: 3 } } };
  const offered = id => runPilotCardPool({}, run).some(card => card.id === id);
  assert.equal(offered(one.id), false);
  run.pilot.points = { gunner: 4, rigger: 4, bruiser: 4, juggernaut: 4 };
  assert.equal(offered(one.id), true);
  run.pilot.nodes.push(one.id, two.id);
  assert.equal(offered(three.id), true);
});

test('rerolling a ready build buys different cards, and passing it keeps the build for the next pick', t => {
  const { state, bus } = firstBreak(t, { level: 12, credits: 900 });
  const saw = 'evolution_orbital_saw';
  state.run.pilot = {
    points: { gunner: 3, rigger: 2 },
    nodes: [...Array(3).fill('gunner_plus_shot'), ...Array(2).fill('rigger_long_reel_rank')],
    banked: 4, offer: { cards: ['rigger_long_reel_rank'], rerolls: 0 },
  };
  bus.emit('run:pilotCardRequested', { index: 0 });
  const first = state.run.pilot.offer.cards;
  assert.equal(first[1], saw);
  const credits = state.run.credits;
  bus.emit('run:pilotRerollRequested', {});
  assert.equal(state.run.credits, credits - 150);
  assert.ok(state.run.pilot.offer.cards.every(id => !first.includes(id)));
  bus.emit('run:pilotCardRequested', { index: 0 });
  assert.equal(state.run.pilot.offer.cards[1], saw);
});

test('the second evolution spends the last slot, including on a stale offer or a legacy run', t => {
  const { state, bus } = firstBreak(t, { level: 18 });
  const [one, two, three, four] = PILOT_EVOLUTIONS;
  const points = { rigger: 4, gunner: 4, juggernaut: 4, bruiser: 4, conjurer: 4 };
  const pilot = state.run.pilot = { points, nodes: [one.id], banked: 2,
    offer: { cards: [two.id], rerolls: 0 } };
  const before = pilotPicksRemaining(pilot, 'swarm', 'swarm');
  bus.emit('run:pilotCardRequested', { index: 0 });
  assert.deepEqual(state.run.pilot.nodes, [one.id, two.id]);
  assert.deepEqual(state.run.pilot.points, points);
  assert.equal(pilotPicksRemaining(state.run.pilot, 'swarm', 'swarm'), before - 1);
  assert.ok(!runPilotCardPool(state).some(card => card.kind === 'evolution'));
  assert.equal(pilotNodeStanding(three, state.run.pilot, 'swarm').state, 'locked');
  state.run.pilot.offer = { cards: [three.id], rerolls: 0 };
  bus.emit('run:pilotCardRequested', { index: 0 });
  assert.deepEqual(state.run.pilot.nodes, [one.id, two.id]);
  assert.equal(state.run.pilot.banked, 1);
  const legacy = { points, nodes: [one.id, two.id, three.id] };
  assert.equal(isPilotCardEligible(four, legacy, 'swarm'), false);
  assert.equal(isPilotCardEligible(four, legacy, 'adventure'), true);
  assert.equal(pilotPicksRemaining(legacy, 'swarm', 'swarm'), before - 1);
  assert.deepEqual(legacy.nodes, [one.id, two.id, three.id]);
});
