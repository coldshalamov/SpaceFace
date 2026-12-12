// fh2-deal-reply — the second earned hand remembers the first punch.
// Through the live route only: a Swarm run begins, banks two picks by XP, enters the round
// break (`draft`) where runSession deals the first hand, the player takes a real card through
// the pilot-card intent, and the owner deals the second hand. Asserted on that second hand:
// parallel fire (+1 Shot) answers with a bank or penetration in the partner slot, a force pick
// (Knockback / Strong Mind) answers with reach or extra grip, a handling pick (Long Reel /
// Wide Mind) answers with the force — never a duplicate, never an illegal rank, same seed and
// same first pick replaying to the same second hand, and a paid reroll still redraws freely.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runXpForLevel } from '../src/core/runState.js';
import { getPilotCard, isPilotCardEligible } from '../src/data/pilotTree.js';
import {
  SWARM_RANK_BOUNCE_ID, SWARM_RANK_KNOCK_ID, SWARM_RANK_LONG_REEL_ID, SWARM_RANK_MIND_ID,
  SWARM_RANK_PIERCE_ID, SWARM_RANK_SHOT_ID, SWARM_RANK_WIDE_ID,
  pilotRankIn, swarmRankCapFor,
} from '../src/data/swarmRanks.js';
import { runSession } from '../src/systems/runSession.js';

// Boot a Swarm run to its first round break with two picks banked: the first hand is dealt by
// the owner on entering `draft`, exactly as in play (no offer is hand-fed).
function bootToBreak(seed, levels = 2) {
  const state = createGameState(seed);
  const bus = createBus();
  runSession.init({ state, bus });
  const transition = (expectedPhase, nextPhase) => {
    bus.emit('run:transitionRequested', { expectedPhase, nextPhase, reason: 'test', tick: 0 });
    assert.equal(state.run.phase, nextPhase, `transition ${expectedPhase} -> ${nextPhase}`);
  };
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed });
  transition('loadout', 'arena_intro');
  transition('arena_intro', 'wave_intro');
  transition('wave_intro', 'active');
  // Level 3 banks two picks (and a purse for the reroll case); the break deals the first hand.
  bus.emit('run:awardRequested', { xp: runXpForLevel(1 + levels), credits: 1000, reason: 'kill' });
  assert.equal(state.run.pilot.banked, levels);
  transition('active', 'cleanup');
  transition('cleanup', 'draft');
  const offer = state.run.pilot.offer;
  assert.ok(offer && offer.cards.length === 3, `first hand dealt (got ${offer && offer.cards})`);
  assert.equal(new Set(offer.cards).size, 3, 'first hand has no duplicate card');
  return { state, bus, transition, firstHand: [...offer.cards] };
}

// Take `cardId` from the open hand through the real intent; returns the second hand the owner
// deals in its place plus the pilot record those cards were dealt against.
function takeFirstPick(harness, cardId) {
  const index = harness.state.run.pilot.offer.cards.indexOf(cardId);
  assert.ok(index >= 0, `first hand offers ${cardId} (got ${harness.state.run.pilot.offer.cards})`);
  harness.bus.emit('run:pilotCardRequested', { index });
  assert.deepEqual(harness.state.run.pilot.nodes, [cardId], 'the real first pick joined the build');
  const pilot = JSON.parse(JSON.stringify(harness.state.run.pilot));
  const second = harness.state.run.pilot.offer;
  assert.ok(second && second.cards.length === 3, `second hand dealt (got ${second && second.cards})`);
  return { secondHand: [...second.cards], pilot };
}

// Every dealt card is a real, currently eligible card — for a ranked card, one more rank is
// legal under its cap — and the hand never repeats a card.
function assertHandLegal(cards, pilot) {
  assert.equal(cards.length, 3, 'three slots');
  assert.equal(new Set(cards).size, 3, `no duplicate card in ${cards}`);
  for (const id of cards) {
    const card = getPilotCard(id);
    assert.ok(card, `${id} is a real pilot card`);
    assert.ok(isPilotCardEligible(card, pilot, 'swarm'), `${id} is eligible for this pilot`);
    assert.ok(pilotRankIn(pilot, id) < swarmRankCapFor(id), `${id} is never offered past its rank cap`);
  }
}

// Find a fixed seed whose dealt first hand offers one of `wanted`, through the live deal.
function seedOffering(wanted) {
  for (let seed = 1; seed <= 400; seed += 1) {
    const harness = bootToBreak(seed);
    const found = harness.firstHand.find((id) => wanted.includes(id));
    if (found) return { harness, seed, cardId: found };
  }
  assert.fail(`no seed up to 400 dealt any of ${wanted.join(', ')}`);
}

test('one pick per round still offers a trajectory change on the following break', () => {
  const { state, bus, transition } = bootToBreak(4242, 1);
  bus.emit('run:pilotCardRequested', { index: 0 });
  assert.deepEqual(state.run.pilot.nodes, [SWARM_RANK_SHOT_ID]);
  assert.equal(state.run.pilot.offer, null);
  transition('draft', 'wave_intro');
  transition('wave_intro', 'active');
  bus.emit('run:awardRequested', { xp: runXpForLevel(3) - runXpForLevel(2), reason: 'kill' });
  transition('active', 'cleanup');
  transition('cleanup', 'draft');
  assert.ok([SWARM_RANK_BOUNCE_ID, SWARM_RANK_PIERCE_ID].includes(state.run.pilot.offer.cards[1]));
});

test('parallel fire first: the second hand banks or penetrates, and replays identically', () => {
  const play = () => {
    const harness = bootToBreak(4242);
    assert.equal(harness.firstHand[0], SWARM_RANK_SHOT_ID, 'the first hand opens on +1 Shot');
    const { secondHand, pilot } = takeFirstPick(harness, SWARM_RANK_SHOT_ID);
    assertHandLegal(secondHand, pilot);
    return { firstHand: harness.firstHand, secondHand };
  };
  const a = play();
  const b = play();
  assert.deepEqual(b, a, 'same seed and same first pick deal the same second hand');
  assert.ok(
    [SWARM_RANK_BOUNCE_ID, SWARM_RANK_PIERCE_ID].includes(a.secondHand[1]),
    `partner slot answers parallel fire with a bank or penetration (got ${a.secondHand[1]})`,
  );
});

test('a force pick first: the second hand answers with reach or extra grip', () => {
  const { harness, cardId } = seedOffering([SWARM_RANK_KNOCK_ID, SWARM_RANK_MIND_ID]);
  const { secondHand, pilot } = takeFirstPick(harness, cardId);
  assertHandLegal(secondHand, pilot);
  assert.ok(
    [SWARM_RANK_LONG_REEL_ID, SWARM_RANK_WIDE_ID].includes(secondHand[1]),
    `partner slot answers ${cardId} with reach or extra grip (got ${secondHand[1]})`,
  );
});

test('a handling pick first: the second hand answers with the force', () => {
  const { harness, cardId } = seedOffering([SWARM_RANK_LONG_REEL_ID, SWARM_RANK_WIDE_ID]);
  const { secondHand, pilot } = takeFirstPick(harness, cardId);
  assertHandLegal(secondHand, pilot);
  assert.equal(secondHand[1], SWARM_RANK_MIND_ID,
    `partner slot answers ${cardId} with Strong Mind (got ${secondHand[1]})`);
});

test('the second hand still rerolls freely for scrap', () => {
  const harness = bootToBreak(4242);
  const { pilot } = takeFirstPick(harness, SWARM_RANK_SHOT_ID);
  const creditsBefore = harness.state.run.credits;
  harness.bus.emit('run:pilotRerollRequested', {});
  assert.equal(harness.state.run.credits, creditsBefore - 150, 'the reroll charged its price');
  assert.equal(harness.state.run.pilot.offer.rerolls, 1, 'the redraw is the rerolled hand');
  assertHandLegal(harness.state.run.pilot.offer.cards, harness.state.run.pilot);
  assert.deepEqual(harness.state.run.pilot.nodes, [SWARM_RANK_SHOT_ID], 'a reroll takes nothing');
  assert.ok(pilot.banked > 0, 'the waiting pick is still banked after the reroll');
});

function takeSecondAndDealThird(harness, index) {
  const { bus, state, transition } = harness;
  bus.emit('run:pilotCardRequested', { index });
  assert.equal(state.run.pilot.nodes.length, 2);
  if (!state.run.pilot.offer) {
    transition('draft', 'wave_intro');
    transition('wave_intro', 'active');
    transition('active', 'cleanup');
    transition('cleanup', 'draft');
  }
  const hand = state.run.pilot.offer.cards;
  assertHandLegal(hand, state.run.pilot);
  return hand;
}

test('third earned hand can immediately deepen the trajectory picked on the second hand', () => {
  const play = seed => {
    const h = bootToBreak(seed, 3);
    const { secondHand } = takeFirstPick(h, SWARM_RANK_SHOT_ID);
    const hand = takeSecondAndDealThird(h, 1);
    assert.equal(hand[0], secondHand[1]);
    assert.deepEqual(h.state.run.pilot.nodes, [SWARM_RANK_SHOT_ID, secondHand[1]]);
    return hand;
  };
  assert.deepEqual(play(4242), play(4242));
  play(47);
});

test('third earned hand never offers a third Wide Mind rank', () => {
  const { seed } = seedOffering([SWARM_RANK_WIDE_ID]);
  const h = bootToBreak(seed, 3);
  const { secondHand } = takeFirstPick(h, SWARM_RANK_WIDE_ID);
  assert.equal(secondHand[0], SWARM_RANK_WIDE_ID);
  const third = takeSecondAndDealThird(h, 0);
  assert.equal(pilotRankIn(h.state.run.pilot, SWARM_RANK_WIDE_ID), 2);
  assert.ok(!third.includes(SWARM_RANK_WIDE_ID));
});
