// fh2-feel-swarm-curve-38 — the hand is identical run to run.
// A full scripted Swarm run on a fixed seed: par XP for each of the 30 rounds through the
// live award intent, the round-5 boss receipt through the live bossDown event, the round
// break through the live transition intent, and picks through the live pilot-card intent
// (always the first non-legendary card, so the script is the same every run). Every deal
// comes from state.rng inside runSession._drawPilotCards, so two runs on the same seed must
// deal identical hands, carry identical banked picks, and land on the same final ranked
// primitives — and a different seed must not (the deal really reads the seeded stream).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { mulberry32 } from '../src/core/rng.js';
import { runPilotCardPool } from '../src/data/pilotTree.js';
import { swarmParXpForRound, swarmParXpThroughRound } from '../src/data/swarmCourseCast.js';
import { ownedSwarmLegendaryIds, SWARM_ROOM_LEGENDARIES } from '../src/data/swarmDraft.js';
import {
  swarmRankAttackStacks,
  swarmRankCardIds,
  swarmRankTotal,
  swarmRunRank,
} from '../src/data/swarmRanks.js';
import { runSession } from '../src/systems/runSession.js';

const clone = (value) => JSON.parse(JSON.stringify(value));
const legendaryOfferIds = new Set(SWARM_ROOM_LEGENDARIES.map((row) => row.offerId));
const SEED = 73311;
const ROUNDS = 30;

// Drive the actual dealer without a round transition. A restricted pool
// stands in for a paid redraw that has already excluded the previous offer.
function fittedDeal(fittings, nodes = [], wave = 1, pool = null) {
  const rng = mulberry32(47);
  const pilot = { nodes, points: { gunner: nodes.length }, offer: pool ? { cards: [] } : null };
  const run = { kind: 'survival', ruleset: 'swarm', phase: 'draft', wave, pilot, modifiers: [] };
  const state = { run, rng, playerId: 1, player: { activeShipIndex: 0, ownedShips: [{ fittings }] } };
  const dealer = Object.create(runSession);
  dealer.state = state;
  dealer._bossLegendaryPending = wave === 5;
  const redraw = pool && runPilotCardPool(state, run).filter(card => pool.includes(card.id));
  const cards = dealer._drawPilotCards(state, run, !pool, redraw);
  return { cards, next: rng() };
}

test('a fixed fan or beam gets a useful gun pick without spending another draw or disturbing the opener', () => {
  const base = fittedDeal(['wpn_pulse_laser_s']);
  assert.equal(base.cards[0], 'gunner_plus_shot');
  assert.equal(base.cards[1], 'rigger_long_reel_rank');
  for (const gun of ['wpn_plasma_cone_s', 'wpn_beam_laser_m', 'wpn_flamethrower_s']) {
    const alternate = fittedDeal([gun]);
    assert.equal(alternate.cards[0], 'gunner_rapid_fire');
    assert.deepEqual(alternate.cards.slice(1), base.cards.slice(1));
    assert.equal(alternate.next, base.next);
    assert.deepEqual(fittedDeal([gun, 'wpn_pulse_laser_s']), base);
    assert.deepEqual(fittedDeal(['wpn_pulse_laser_s', gun]), base);
  }
});

test('native caps respect the third-card burst, new pair, trophy and restricted redraw slots', () => {
  const pierce = 'gunner_pierce';
  const rail = ['wpn_railgun_m'];
  const boss = fittedDeal(rail, [pierce], 5);
  const ordinary = fittedDeal(['wpn_pulse_laser_s'], [pierce], 5);
  assert.equal(ordinary.cards[0], pierce);
  assert.equal(boss.cards[0], 'gunner_rapid_fire');
  assert.deepEqual(boss.cards.slice(1), ordinary.cards.slice(1));
  assert.ok(legendaryOfferIds.has(boss.cards[2]));
  assert.equal(boss.next, ordinary.next);
  assert.equal(fittedDeal(rail, [pierce, pierce], 3).cards[0], pierce, 'third card adds a burst');
  assert.equal(fittedDeal(['wpn_disc_launcher_m'], ['gunner_bounce'], 2).cards[0], 'gunner_rapid_fire');
  assert.equal(fittedDeal(['wpn_disc_launcher_m'], ['gunner_plus_shot'], 2).cards[1], 'gunner_bounce', 'Ricochet');
  const pool = [pierce, 'conjurer_strong_mind', 'rigger_long_reel_rank', 'juggernaut_plating'];
  const redraw = fittedDeal(rail, [pierce], 2, pool);
  assert.equal(redraw.cards[0], pierce, 'preserve the reserved branch if no live Gunner replacement remains');
  assert.equal(new Set(redraw.cards).size, 3);
  assert.ok(redraw.cards.every(id => pool.includes(id)));
  assert.deepEqual(fittedDeal(rail, [pierce], 2, []).cards, []);
});

function boot(seed) {
  const state = createGameState(seed);
  const raw = createBus();
  const dealt = [];
  const bus = {
    on: raw.on.bind(raw),
    emit(event, payload) {
      if (event === 'run:pilotOffered') dealt.push([...payload.cards]);
      raw.emit(event, payload);
    },
  };
  runSession.init({ state, bus });
  return { state, bus, dealt };
}

function transition(harness, expectedPhase, nextPhase) {
  harness.bus.emit('run:transitionRequested', { expectedPhase, nextPhase, reason: 'test', tick: 0 });
  assert.equal(harness.state.run.phase, nextPhase, `${expectedPhase} -> ${nextPhase}`);
}

/** One full scripted run: 30 rounds at par XP, slot-0 (first pilot card) picks at every break. */
function play(seed) {
  const harness = boot(seed);
  harness.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed });
  transition(harness, 'loadout', 'arena_intro');
  transition(harness, 'arena_intro', 'wave_intro');
  transition(harness, 'wave_intro', 'active');

  const handsByRound = [];
  const bankedTrajectory = [];
  for (let round = 1; round <= ROUNDS; round += 1) {
    // The round's par income through the live award intent (the kill/clear seam).
    harness.bus.emit('run:awardRequested', { xp: swarmParXpForRound(round), reason: 'kill' });
    const bankedAfterAward = harness.state.run.pilot.banked;
    assert.equal(harness.state.run.pilot.offer, null, `round ${round}: no hand over the live fight`);

    // The round just cleared is the wave at the deal, and round 5's boss fell.
    harness.state.run.wave = round;
    if (round === 5) harness.bus.emit('swarm:bossDown', { name: 'TEST CHAMPION', wave: 5 });

    const handsBefore = harness.dealt.length;
    transition(harness, 'active', 'draft');
    let guard = 0;
    while (harness.state.run.pilot.offer) {
      guard += 1;
      assert.ok(guard <= bankedAfterAward, `round ${round}: no unearned hands`);
      const cards = harness.state.run.pilot.offer.cards;
      const index = cards.findIndex((id) => !legendaryOfferIds.has(id));
      assert.ok(index >= 0, `round ${round}: a pilot card is there to take`);
      harness.bus.emit('run:pilotCardRequested', { index });
    }
    handsByRound.push(harness.dealt.slice(handsBefore));
    bankedTrajectory.push({ round, bankedAfterAward, after: harness.state.run.pilot.banked });

    if (round < ROUNDS) {
      transition(harness, 'draft', 'wave_intro');
      transition(harness, 'wave_intro', 'active');
    }
  }

  const run = harness.state.run;
  const primitives = {};
  for (const id of swarmRankCardIds()) primitives[id] = swarmRunRank(run, id);
  return {
    handsByRound,
    bankedTrajectory,
    pilot: clone(run.pilot),
    legendaries: ownedSwarmLegendaryIds(run),
    primitives,
    rankTotal: swarmRankTotal(run),
    attackStacks: clone(swarmRankAttackStacks(run)),
    level: run.level,
    xp: run.xp,
  };
}

test('a 30-round scripted run deals identical hands, banked picks and primitives on the same seed', () => {
  const first = play(SEED);
  const second = play(SEED);

  // The script really ran the distance: par income through round 30 is level 25 (job 19's
  // table), every round dealt at least the first break's hand, and picks were spent.
  assert.equal(first.xp, swarmParXpThroughRound(ROUNDS), 'par XP banked round by round');
  assert.equal(first.level, 25, 'level 25 at par through round 30');
  assert.equal(first.handsByRound.length, ROUNDS);
  const flat = first.handsByRound.flat();
  assert.ok(flat.length >= 20, `the run dealt ${flat.length} hands over 30 rounds`);
  for (const [round, hands] of first.handsByRound.entries()) {
    const { bankedAfterAward, after } = first.bankedTrajectory[round];
    assert.equal(hands.length, bankedAfterAward - after, `round ${round + 1}: one hand per spent point`);
    for (const cards of hands) {
      assert.equal(new Set(cards).size, cards.length, `round ${round + 1}: no duplicate card in a hand`);
      assert.ok(cards.length >= 1 && cards.length <= 3, `round ${round + 1}: a hand of three (or fewer when the pool runs short)`);
    }
  }

  // The determinism contract itself: same seed, same script, same everything the hand dealt.
  assert.deepEqual(second.handsByRound, first.handsByRound, 'identical hands every round on state.rng');
  assert.deepEqual(second.bankedTrajectory, first.bankedTrajectory, 'identical banked picks at every award and break');
  assert.deepEqual(second.pilot, first.pilot, 'identical pilot record (nodes, points, banked)');
  assert.deepEqual(second.legendaries, first.legendaries, 'identical legendaries held');
  assert.deepEqual(second.primitives, first.primitives, 'identical final ranked primitives');
  assert.equal(second.rankTotal, first.rankTotal, 'identical capped rank total');
  assert.deepEqual(second.attackStacks, first.attackStacks, 'identical attack-trait stacks the ranks feed');

  // The deal reads the seeded stream, not a constant: another seed deals different hands.
  const other = play(SEED + 1);
  assert.notDeepEqual(other.handsByRound, first.handsByRound, 'a different seed deals different hands — the stream is the seed');
});
