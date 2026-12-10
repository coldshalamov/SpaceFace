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
import {
  SWARM_LEGENDARY_RECORD_KIND,
  SWARM_ROOM_LEGENDARIES,
  ownedSwarmLegendaryIds,
  swarmLegendaryByOfferId,
} from '../src/data/swarmDraft.js';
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

const legendaryOfferIds = new Set(SWARM_ROOM_LEGENDARIES.map((row) => row.offerId));
const legendariesIn = (cards) => cards.filter((id) => legendaryOfferIds.has(id));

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

test('from round 6 the wild slot can carry one rare legendary; picking it records the run legendary once', () => {
  // Rounds 1-5 never offer one on the chance roll: the wave at the deal is the round just
  // cleared, so wave 1 and wave 5 breaks across several seeds must deal a full hand with no
  // legendary in it. (The forced round-5 boss hand is job 34: it needs the boss-clear receipt,
  // which these breaks never emit — see the job-34 test below.)
  for (let seed = 101; seed <= 108; seed += 1) {
    for (const round of [1, 5]) {
      const harness = boot(seed);
      beginSwarm(harness, seed);
      awardToLevel(harness, 2);
      harness.state.run.wave = round;
      roundBreak(harness);
      const cards = harness.state.run.pilot.offer.cards;
      assert.equal(cards.length, 3, `round ${round} still deals three`);
      assert.equal(legendariesIn(cards).length, 0, `no legendary at the round-${round} break (seed ${seed})`);
    }
  }

  // From round 6 a hand sometimes carries exactly one, in the wild (last) slot. Seeds differ in
  // their rng stream, so walk them until the 1-in-3 lands.
  let found = null;
  for (let seed = 101; seed <= 240 && !found; seed += 1) {
    const harness = boot(seed);
    beginSwarm(harness, seed);
    awardToLevel(harness, 2);
    harness.state.run.wave = 6;
    roundBreak(harness);
    const cards = harness.state.run.pilot.offer.cards;
    if (legendariesIn(cards).length > 0) found = { harness, cards };
  }
  assert.ok(found, 'some seed deals a legendary from round 6');
  assert.equal(legendariesIn(found.cards).length, 1, 'at most one legendary per hand');
  assert.ok(legendaryOfferIds.has(found.cards[2]), 'the legendary rides the wild slot');

  // Picking it spends the banked pick (no pilot node, no points) and writes the run record the
  // legendary runtime reads — the same record the old Bench sale wrote.
  const { harness } = found;
  const offerId = legendariesIn(found.cards)[0];
  const row = swarmLegendaryByOfferId(offerId);
  assert.ok(row, `${offerId} is a catalogued legendary`);
  const nodesBefore = harness.state.run.pilot.nodes.length;
  harness.bus.emit('run:pilotCardRequested', { index: found.cards.indexOf(offerId) });
  assert.equal(harness.state.run.pilot.offer, null, 'the pick was taken');
  assert.equal(harness.state.run.pilot.banked, 0, 'the banked pick was spent');
  assert.equal(harness.state.run.pilot.nodes.length, nodesBefore, 'a legendary is not a pilot node');
  assert.deepEqual(ownedSwarmLegendaryIds(harness.state.run), [row.id], 'the run now holds it');
  const records = harness.state.run.modifiers.filter((r) => r.kind === SWARM_LEGENDARY_RECORD_KIND);
  assert.equal(records.length, 1);
  assert.equal(records[0].legendaryId, row.id);
  assert.equal(records[0].offerId, row.offerId);

  // Held once per run: later round-6+ hands may deal a different legendary, never this one again.
  let level = 2;
  let extraHands = 0;
  for (let i = 0; i < 40 && extraHands < 12; i += 1) {
    level += 1;
    awardToLevel(harness, level);
    if (harness.state.run.pilot.banked <= 0) break;
    roundBreak(harness);
    const offer = harness.state.run.pilot.offer;
    if (!offer) break;
    extraHands += 1;
    assert.ok(legendariesIn(offer.cards).length <= 1, 'still at most one per hand');
    assert.ok(!legendariesIn(offer.cards).includes(row.offerId), 'the held legendary is never dealt again');
    const pilotIndex = offer.cards.findIndex((id) => !legendaryOfferIds.has(id));
    assert.ok(pilotIndex >= 0, 'a pilot card is there to take instead');
    harness.bus.emit('run:pilotCardRequested', { index: pilotIndex });
  }
  assert.ok(extraHands >= 8, `later hands kept dealing to prove the exclusion (${extraHands} dealt)`);
  assert.deepEqual(ownedSwarmLegendaryIds(harness.state.run).filter((id) => id === row.id), [row.id],
    'still held exactly once');
});

test('fh2-feel-swarm-curve-34: the round-5 boss hand always carries exactly one legendary', () => {
  // The live producer of the boss clear is swarmJuice's `swarm:bossDown` receipt
  // ({ name, wave }); the hand is dealt when the break transitions into `draft`.
  for (const seed of [101, 102, 103, 104]) {
    const harness = boot(seed);
    beginSwarm(harness, seed);
    awardToLevel(harness, 2);
    harness.state.run.wave = 5;
    harness.bus.emit('swarm:bossDown', { name: 'TEST CHAMPION', wave: 5 });
    roundBreak(harness);
    const cards = harness.state.run.pilot.offer.cards;
    assert.equal(cards.length, 3, `the boss hand is still three cards (seed ${seed})`);
    assert.equal(legendariesIn(cards).length, 1, `exactly one legendary in the round-5 boss hand (seed ${seed})`);
    assert.ok(legendaryOfferIds.has(cards[2]), 'the forced legendary rides the wild (last) slot');
    // Taking it spends the banked pick and the run holds it, like any hand legendary.
    if (seed === 104) {
      const row = swarmLegendaryByOfferId(legendariesIn(cards)[0]);
      harness.bus.emit('run:pilotCardRequested', { index: cards.indexOf(row.offerId) });
      assert.deepEqual(ownedSwarmLegendaryIds(harness.state.run), [row.id], 'the boss legendary was taken');
    }
  }

  // No other round before 6 carries one, boss receipt or not: rounds 1-4 never arm the flag.
  for (const round of [1, 2, 3, 4]) {
    const seed = 70 + round;
    const harness = boot(seed);
    beginSwarm(harness, seed);
    awardToLevel(harness, 2);
    harness.state.run.wave = round;
    harness.bus.emit('swarm:bossDown', { name: 'TEST CHAMPION', wave: round });
    roundBreak(harness);
    assert.equal(legendariesIn(harness.state.run.pilot.offer.cards).length, 0,
      `no legendary at the round-${round} break`);
  }
});

test('fh2-feel-swarm-curve-34: a skipped boss legendary is not carried, and a re-roll keeps it', () => {
  // Skipped: two banked picks at the boss break; picking the pilot card spends the trophy, so
  // the second hand of the same break deals just pilot cards.
  const skipped = boot(201);
  beginSwarm(skipped, 201);
  awardToLevel(skipped, 3);
  assert.equal(skipped.state.run.pilot.banked, 2);
  skipped.state.run.wave = 5;
  skipped.bus.emit('swarm:bossDown', { name: 'TEST CHAMPION', wave: 5 });
  roundBreak(skipped);
  assert.equal(legendariesIn(skipped.state.run.pilot.offer.cards).length, 1, 'the boss hand carries it');
  take(skipped); // slot 0 is a pilot card: the legendary is passed over
  assert.deepEqual(ownedSwarmLegendaryIds(skipped.state.run), [], 'skipping grants nothing');
  assert.equal(skipped.dealt.length, 2, 'the second banked pick deals its hand right away');
  assert.equal(legendariesIn(skipped.state.run.pilot.offer.cards).length, 0,
    'the skipped legendary is not carried into the next hand');

  // Re-rolled: paying Scrap redraws the boss hand, trophy included.
  const rerolled = boot(202);
  beginSwarm(rerolled, 202);
  awardToLevel(rerolled, 2);
  rerolled.bus.emit('run:awardRequested', { credits: 500, reason: 'kill' });
  rerolled.state.run.wave = 5;
  rerolled.bus.emit('swarm:bossDown', { name: 'TEST CHAMPION', wave: 5 });
  roundBreak(rerolled);
  assert.equal(legendariesIn(rerolled.state.run.pilot.offer.cards).length, 1, 'before the re-roll');
  rerolled.bus.emit('run:pilotRerollRequested', {});
  const cards = rerolled.state.run.pilot.offer.cards;
  assert.equal(cards.length, 3, 'the re-rolled hand is still three cards');
  assert.equal(legendariesIn(cards).length, 1, 'the re-rolled boss hand still carries exactly one legendary');
  assert.ok(legendaryOfferIds.has(cards[2]), 'and it still rides the wild (last) slot');
});
