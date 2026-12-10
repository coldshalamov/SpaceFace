// fh2-feel-swarm-curve-04 — the level-up hand: rank-up, partner, wild.
// The hand is dealt only at the round break (entering `draft`), at most two hands a break,
// surplus banked picks carry to the next break, and the partner slot composes with the ranked
// card held most (partnersOf). Driven through the live route: begin/award intents on the bus,
// the `run:transitioned` break the owner deals on, and `run:pilotCardRequested` picks.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { runXpForLevel } from '../src/core/runState.js';
import { getPilotCard, isPilotCardEligible } from '../src/data/pilotTree.js';
import { partnersOf, SWARM_RANK_SHOT_ID } from '../src/data/swarmRanks.js';
import { runSession } from '../src/systems/runSession.js';

const clone = (value) => JSON.parse(JSON.stringify(value));

function boot(seed) {
  const state = createGameState(seed);
  const raw = createBus();
  const emitted = [];
  const dealt = []; // every hand the owner deals, with the pilot record it was dealt against
  const bus = {
    on: raw.on.bind(raw),
    emit(event, payload) {
      emitted.push({ event, payload });
      if (event === 'run:pilotOffered' && state.run?.pilot) {
        dealt.push({ cards: [...payload.cards], pilot: { ...clone(state.run.pilot), offer: null } });
      }
      raw.emit(event, payload);
    },
  };
  runSession.init({ state, bus });
  return { state, bus, emitted, dealt };
}

function beginSwarm(harness, seed) {
  harness.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed });
  const walk = [['loadout', 'arena_intro'], ['arena_intro', 'wave_intro'], ['wave_intro', 'active']];
  for (const [from, to] of walk) {
    harness.bus.emit('run:transitionRequested', { expectedPhase: from, nextPhase: to, reason: 'test', tick: 0 });
  }
  assert.equal(harness.state.run.phase, 'active', 'the fight is live');
}

/** XP through the award intent until the run reaches `level` (each level past 1 banks a pick). */
function awardToLevel(harness, level) {
  const delta = runXpForLevel(level) - harness.state.run.xp;
  if (delta > 0) harness.bus.emit('run:awardRequested', { xp: delta, reason: 'kill' });
  assert.equal(harness.state.run.level, level);
}

/** The round break: the transition the phase machine emits into `draft`, which deals the hand. */
function roundBreak(harness) {
  harness.bus.emit('run:transitioned', { previousPhase: 'active', phase: 'draft' });
}

function take(harness, id) {
  const offer = harness.state.run.pilot.offer;
  assert.ok(offer, 'a hand is waiting to pick from');
  const index = id === undefined ? 0 : offer.cards.indexOf(id);
  assert.ok(index >= 0, `${id} is in the hand ${offer.cards.join(', ')}`);
  const before = harness.state.run.pilot.nodes.length;
  harness.bus.emit('run:pilotCardRequested', { index });
  assert.equal(harness.state.run.pilot.nodes.length, before + 1, 'the pick landed');
  return harness.state.run.pilot.nodes.at(-1);
}

function assertDealtEligible(harness) {
  for (const { cards, pilot } of harness.dealt) {
    assert.equal(new Set(cards).size, cards.length, `no duplicate in ${cards.join(', ')}`);
    for (const id of cards) {
      const card = getPilotCard(id);
      assert.ok(card, `${id} is a real card`);
      assert.equal(isPilotCardEligible(card, pilot, 'swarm'), true,
        `${id} was eligible against ${JSON.stringify(pilot.nodes)}`);
    }
  }
}

test('the partner slot composes with the ranked card held most', () => {
  const harness = boot(31);
  beginSwarm(harness, 31);

  // First break: the hand is headed by +1 Shot.
  awardToLevel(harness, 2);
  assert.equal(harness.state.run.pilot.banked, 1);
  assert.equal(harness.state.run.pilot.offer, null, 'no hand over the live fight');
  roundBreak(harness);
  assert.equal(harness.state.run.pilot.offer.cards[0], SWARM_RANK_SHOT_ID, 'first hand carries +1 Shot first');
  assert.equal(take(harness, SWARM_RANK_SHOT_ID), SWARM_RANK_SHOT_ID);

  // Next break: slot 1 ranks the held Shot up, slot 2 is a card that composes with Shot.
  awardToLevel(harness, 3);
  roundBreak(harness);
  const cards = harness.state.run.pilot.offer.cards;
  assert.equal(cards.length, 3);
  assert.equal(cards[0], SWARM_RANK_SHOT_ID, 'the rank-up slot takes the held ranked card further');
  const partnerIds = partnersOf(SWARM_RANK_SHOT_ID).map((row) => row.id);
  assert.ok(partnerIds.includes(cards[1]),
    `slot 2 (${cards[1]}) composes with +1 Shot (${partnerIds.join(', ')})`);
  assertDealtEligible(harness);
});

test('at the rank cap the rank-up slot falls through and the capped card is never dealt', () => {
  const harness = boot(32);
  beginSwarm(harness, 32);

  awardToLevel(harness, 2);
  roundBreak(harness);
  take(harness, SWARM_RANK_SHOT_ID);

  awardToLevel(harness, 3);
  roundBreak(harness);
  assert.equal(harness.state.run.pilot.offer.cards[0], SWARM_RANK_SHOT_ID, 'rank 2 is dealt while held at 1');
  take(harness, SWARM_RANK_SHOT_ID);

  // Rank 2 is the cap: the next hand cannot offer Shot again, and the slot falls through.
  const cappedPilot = clone(harness.state.run.pilot);
  assert.equal(isPilotCardEligible(getPilotCard(SWARM_RANK_SHOT_ID), cappedPilot, 'swarm'), false, 'cap reached');
  awardToLevel(harness, 4);
  roundBreak(harness);
  const cards = harness.state.run.pilot.offer.cards;
  assert.equal(cards.length, 3, 'the hand is still three cards');
  assert.ok(!cards.includes(SWARM_RANK_SHOT_ID), 'the capped card is never dealt');
  const partnerIds = partnersOf(SWARM_RANK_SHOT_ID).map((row) => row.id);
  assert.ok(partnerIds.includes(cards[0]),
    `the fall-through slot (${cards[0]}) is a partner of the most-held card`);
  assertDealtEligible(harness);
});

test('banked picks deal two hands a break, surplus carries, and the same seed deals the same hands', () => {
  const play = (seed) => {
    const harness = boot(seed);
    beginSwarm(harness, seed);
    // The retired pick-at-once setting must not deal over the fight any more.
    harness.state.settings.gameplay.pilotPickAtOnce = true;

    // Four levels at once bank four picks during the fight; nothing is dealt yet.
    awardToLevel(harness, 5);
    assert.equal(harness.state.run.pilot.banked, 4);
    assert.equal(harness.state.run.pilot.offer, null, 'banked mid-fight, dealt at the break');
    assert.equal(harness.dealt.length, 0);

    // Break one: two hands — the first on entry, the second right after the first pick.
    roundBreak(harness);
    assert.equal(harness.dealt.length, 1);
    assert.equal(harness.state.run.pilot.offer.cards[0], SWARM_RANK_SHOT_ID, 'the first hand heads with +1 Shot');
    take(harness);
    assert.equal(harness.dealt.length, 2, 'the second banked pick deals after the first pick');
    take(harness);
    assert.equal(harness.state.run.pilot.banked, 2, 'the surplus carries: none lost');
    assert.equal(harness.state.run.pilot.offer, null, 'no third hand at this break');
    assert.equal(harness.dealt.length, 2);

    // The next round runs, then its break deals the carried picks the same way.
    harness.bus.emit('run:transitioned', { previousPhase: 'draft', phase: 'active' });
    roundBreak(harness);
    assert.equal(harness.dealt.length, 3, 'the carried pick is dealt at the next break');
    take(harness);
    assert.equal(harness.dealt.length, 4, 'and its pair with it');
    take(harness);
    assert.equal(harness.state.run.pilot.banked, 0);
    assert.equal(harness.state.run.pilot.nodes.length, 4, 'all four banked picks were taken');

    assertDealtEligible(harness);
    return { hands: harness.dealt.map((d) => d.cards), pilot: clone(harness.state.run.pilot) };
  };

  const first = play(41);
  const second = play(41);
  assert.deepEqual(second.hands, first.hands, 'the same seed and picks deal identical hands on state.rng');
  assert.deepEqual(second.pilot, first.pilot, 'and land on the identical pilot record');
});
