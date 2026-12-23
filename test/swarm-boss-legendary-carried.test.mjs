// CX-fh2-fix-boss-legendary-carried-hand — a hand sent away with "Later" before round five
// must not swallow the round-five boss legendary at the break.
// Driven through the live route: begin/award intents on the bus, the `run:transitioned` break
// the owner deals on, the `swarm:bossDown` receipt swarmJuice emits, and `run:pilotCardRequested`
// picks. "Later" is the screen closing with the offer untouched — the state the break producer
// meets on the next round.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { runXpForLevel } from '../src/core/runState.js';
import {
  SWARM_ROOM_LEGENDARIES,
  ownedSwarmLegendaryIds,
  swarmLegendaryByOfferId,
} from '../src/data/swarmDraft.js';
import { runSession } from '../src/systems/runSession.js';

function boot(seed) {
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

function beginSwarm(harness, seed) {
  harness.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed });
  const walk = [['loadout', 'arena_intro'], ['arena_intro', 'wave_intro'], ['wave_intro', 'active']];
  for (const [from, to] of walk) {
    harness.bus.emit('run:transitionRequested', { expectedPhase: from, nextPhase: to, reason: 'test', tick: 0 });
  }
  assert.equal(harness.state.run.phase, 'active', 'the fight is live');
}

function awardToLevel(harness, level) {
  const delta = runXpForLevel(level) - harness.state.run.xp;
  if (delta > 0) harness.bus.emit('run:awardRequested', { xp: delta, reason: 'kill' });
  assert.equal(harness.state.run.level, level);
}

/** The round break: the transition the phase machine emits into `draft`, which deals the hand. */
function roundBreak(harness) {
  harness.state.run.phase = 'draft';
  harness.bus.emit('run:transitioned', { previousPhase: 'active', phase: 'draft' });
}

/** "Use Later": the breath ends, the next round starts, the offer stays open and banked. */
function useLater(harness) {
  harness.state.run.phase = 'active';
  harness.bus.emit('run:transitioned', { previousPhase: 'draft', phase: 'active' });
  assert.ok(harness.state.run.pilot.offer, 'Later leaves the hand carried');
  assert.ok(harness.state.run.pilot.banked > 0, 'Later leaves the pick banked');
}

const legendaryOfferIds = new Set(SWARM_ROOM_LEGENDARIES.map((row) => row.offerId));
const legendariesIn = (cards) => cards.filter((id) => legendaryOfferIds.has(id));

test('a carried hand gains the boss legendary in its wild slot at the round-5 break', () => {
  const harness = boot(301);
  beginSwarm(harness, 301);
  awardToLevel(harness, 2);

  // Round-4 break deals an ordinary hand; the pilot sends it away with Later.
  harness.state.run.wave = 4;
  roundBreak(harness);
  const carried = [...harness.state.run.pilot.offer.cards];
  assert.equal(legendariesIn(carried).length, 0, 'the carried hand starts with no legendary');
  useLater(harness);

  // Round 5: the boss falls, then the break producer runs.
  harness.state.run.wave = 5;
  harness.bus.emit('swarm:bossDown', { name: 'TEST CHAMPION', wave: 5 });
  roundBreak(harness);

  const bossHand = [...harness.state.run.pilot.offer.cards];
  assert.equal(bossHand.length, 3, 'the carried hand is still three cards');
  assert.equal(legendariesIn(bossHand).length, 1, 'the carried hand now carries the boss legendary');
  assert.ok(legendaryOfferIds.has(bossHand[2]), 'the boss legendary rides the wild (last) slot');
  assert.deepEqual(bossHand.slice(0, 2), carried.slice(0, 2), 'only the wild slot changed');

  // Sending the boss hand away with Later too must not lose or duplicate it.
  useLater(harness);
  harness.state.run.wave = 6;
  roundBreak(harness);
  assert.deepEqual([...harness.state.run.pilot.offer.cards], bossHand,
    'the carried boss hand survives the next break unchanged');

  // Re-rolling that carried boss hand keeps the trophy: a re-roll does not resolve it.
  harness.bus.emit('run:awardRequested', { credits: 500, reason: 'kill' });
  harness.bus.emit('run:pilotRerollRequested', {});
  const rerolled = [...harness.state.run.pilot.offer.cards];
  assert.equal(legendariesIn(rerolled).length, 1, 'the re-rolled carried hand still carries exactly one legendary');
  assert.ok(legendaryOfferIds.has(rerolled[rerolled.length - 1]), 'and it still rides the wild (last) slot');

  // Taking the legendary spends the banked pick and the run holds it.
  const row = swarmLegendaryByOfferId(legendariesIn(rerolled)[0]);
  assert.ok(row, 'the injected card is a catalogued legendary');
  harness.bus.emit('run:pilotCardRequested', { index: rerolled.indexOf(row.offerId) });
  assert.equal(harness.state.run.pilot.offer, null, 'the pick was taken');
  assert.equal(harness.state.run.pilot.banked, 0, 'the banked pick was spent');
  assert.deepEqual(ownedSwarmLegendaryIds(harness.state.run), [row.id], 'the run now holds the boss legendary');
});

test('skipping the legendary in the injected carried hand spends the trophy', () => {
  const harness = boot(302);
  beginSwarm(harness, 302);
  awardToLevel(harness, 3);
  assert.equal(harness.state.run.pilot.banked, 2);

  harness.state.run.wave = 4;
  roundBreak(harness);
  assert.equal(legendariesIn(harness.state.run.pilot.offer.cards).length, 0, 'no legendary before the boss');
  useLater(harness);

  harness.state.run.wave = 5;
  harness.bus.emit('swarm:bossDown', { name: 'TEST CHAMPION', wave: 5 });
  roundBreak(harness);
  assert.equal(legendariesIn(harness.state.run.pilot.offer.cards).length, 1,
    'the carried hand carries the boss legendary at the break');

  // Taking an ordinary card resolves that hand: the trophy is spent, not carried on.
  harness.bus.emit('run:pilotCardRequested', { index: 0 });
  assert.deepEqual(ownedSwarmLegendaryIds(harness.state.run), [], 'skipping grants nothing');
  assert.ok(harness.state.run.pilot.offer, 'the second banked pick deals its hand right away');
  assert.equal(legendariesIn(harness.state.run.pilot.offer.cards).length, 0,
    'no second forced legendary this break');
});
