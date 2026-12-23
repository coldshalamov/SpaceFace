// Kiln's bet lives in the between-round breath, never in flight
// (FND-FX-R-GAP-BETWEEN-ROUND-PLATE merging PLAY-OPEN-QUIET): no card, no clock and no
// digit keys during a round; one offered bet for the next round answered while the hand
// is paused; a win pays that round's Scrap again, a loss costs nothing.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { createPromptDeck } from '../src/ui/promptDeck.js';
import { createSwarmWagerPrompt } from '../src/ui/swarmWagerPrompt.js';
import { KILN_WAGERS, kilnWagerIdForRound, kilnWagerRow } from '../src/data/swarmCourseCast.js';
import { promptDeckDocument } from './helpers/prompt-deck.mjs';

function play(t) {
  const state = createGameState(4242);
  const bus = createBus();
  state.mode = 'loading';
  state.playerId = 1;
  state.entities.set(1, { id: 1, alive: true, type: 'ship', pos: { x: 0, z: 0 } });
  const document = promptDeckDocument(1280, 720);
  const ctx = { state, bus, helpers: {}, document };
  const deck = createPromptDeck(ctx);
  const adapter = createSwarmWagerPrompt(ctx);
  const owner = Object.create(survivalRun);
  const session = Object.create(runSession);
  session.init(ctx);
  owner.init(ctx);
  t.after(() => { adapter.destroy(); deck.destroy(); owner.destroy(); session.destroy(); });
  function tick() {
    state.tick += 1;
    state.simTime += 1 / 60;
    owner.update(1 / 60);
    deck.tick();
  }
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 4242, arenaId: 'helios_core', zeroScrapOpening: true });
  bus.emit('run:loadoutReady', {});
  bus.emit('run:openingPrepareRequested', {});
  state.mode = 'flight';
  tick();
  assert.equal(state.run.phase, 'active', 'round 1 opens in flight');
  assert.equal(state.run.wave, 1);
  function award(wave, credits) {
    bus.emit('run:awardRequested', { wave, reason: 'sweep:round_clear', credits });
  }
  function clear(credits = 120) {
    const wave = state.run.wave;
    award(wave, credits);
    bus.emit('run:waveCleared', { wave, runWave: wave });
    tick();
    assert.equal(state.run.phase, 'cleanup');
    assert.equal(deck.size, 0, 'no wager card over the clear');
  }
  function untilPhase(phase, wave) {
    for (let i = 0; i < 2000; ++i) {
      if (state.run.phase === phase && (wave == null || state.run.wave === wave)) return true;
      tick();
    }
    return state.run.phase === phase && (wave == null || state.run.wave === wave);
  }
  // Clear the current round and stop on the first tick the breath (draft) is observable,
  // before the tick machine carries on without a hand to hold it.
  function breath() {
    clear();
    assert.ok(untilPhase('draft'), `breath draft reached after round ${state.run.wave}`);
    return state.run.telemetry.kilnOffer;
  }
  function takeBet(choice) {
    const offer = state.run.telemetry.kilnOffer;
    assert.ok(offer, 'a Kiln offer is on the table in the breath');
    bus.emit('swarm:eventVerdict', { eventId: 'kiln', wave: offer.forWave, runToken: state.run.retireToken, choice: choice || offer.id });
    return offer;
  }
  function nextRound() {
    assert.ok(untilPhase('draft'));
    // Later puts a waiting hand down; accept then advances without answering Kiln.
    bus.emit('run:breathEndRequested', { later: true, wave: state.run.wave, runToken: state.run.retireToken });
    bus.emit('run:breathEndRequested', { wave: state.run.wave, runToken: state.run.retireToken });
    for (let i = 0; i < 2000 && state.run.phase !== 'active'; ++i) tick();
    assert.equal(state.run.phase, 'active', 'next round reaches flight');
  }
  return { state, bus, document, deck, clear, award, breath, takeBet, nextRound, tick, untilPhase, owner };
}

test('round 1 flies quiet: no bet card, no clock, and a flight-side verdict lands nothing', t => {
  const { state, bus, deck, clear, tick } = play(t);
  assert.equal(deck.size, 0);
  assert.equal(state.run.telemetry.kilnOffer, undefined, 'never offered in round 1');
  const start = state.run.credits;
  for (let i = 0; i < 1800; ++i) tick(); // thirty seconds of flight: no auto-pass exists to fire
  assert.equal(state.run.phase, 'active');
  assert.equal(deck.size, 0);
  bus.emit('swarm:eventVerdict', { eventId: 'kiln', wave: 1, runToken: state.run.retireToken, choice: 'clean' });
  tick();
  assert.equal(state.run.telemetry.kilnWager, undefined);
  clear();
  assert.equal(state.run.credits, start + 120, 'only the round sweep lands');
});

test('the round-1 breath carries the first card only; the first bet is after round 2, and winning it doubles the round', t => {
  const game = play(t);
  assert.equal(game.breath() ?? null, null, 'no bet in the breath after round 1');
  game.nextRound();
  assert.equal(game.state.run.wave, 2);
  const offer = game.breath(); // after round 2
  assert.deepEqual(offer, { id: 'clean', forWave: 3 });
  // A different bet than the one offered is not on the books.
  game.bus.emit('swarm:eventVerdict', { eventId: 'kiln', wave: 3, runToken: game.state.run.retireToken, choice: 'chain' });
  assert.equal(game.state.run.telemetry.kilnWager, undefined);
  game.takeBet();
  assert.deepEqual(game.state.run.telemetry.kilnWager, { id: 'clean', status: 'open', forWave: 3 });
  assert.equal(game.state.run.telemetry.kilnOffer, null);
  game.nextRound();
  assert.equal(game.state.run.wave, 3);
  const before = game.state.run.credits;
  game.clear(); // 120 sweep, no hull hit: the bet pays the same 120 again
  assert.equal(game.state.run.credits - before, 240);
  assert.equal(game.state.run.telemetry.kilnWager.status, 'won');
  assert.equal(game.state.run.telemetry.kilnWager.paid, 120);
});

test('the flight deck never resurrects the Kiln card; arena-event wagers still offer', t => {
  const { state, bus, deck, tick } = play(t);
  bus.emit('swarm:eventTelegraphed', {
    eventId: 'kiln', wave: 1, name: 'MADAME KILN · FREE BET',
    telegraph: 'Clear for +10% Scrap', wager: { score: 0, timeout: 'refuse' },
    deadlineAt: state.simTime + 6,
  });
  tick(); tick();
  assert.equal(deck.size, 0, 'no Kiln card, no digit keys, no auto-pass clock in flight');
  // The deck keeps its other uses: a real arena-event wager still offers and settles.
  bus.emit('swarm:eventTelegraphed', {
    eventId: 'test-event', wave: 1, name: 'Test Event',
    telegraph: 'Hold on.', wager: { score: 50, timeout: 'refuse' },
    deadlineAt: state.simTime + 6,
  });
  assert.equal(deck.size, 1, 'an arena-event wager still takes the deck');
  bus.emit('swarm:event', { eventId: 'test-event' });
  tick();
  assert.equal(deck.size, 0, 'the arena offer retires on settle');
});

test('the course row picks the bet, and every line Kiln speaks is eight words or fewer', () => {
  assert.equal(kilnWagerIdForRound(2, false), null, 'no bet before round 3');
  assert.equal(kilnWagerIdForRound(3, false), 'clean', 'the first bet, after round 2');
  assert.equal(kilnWagerIdForRound(4, false), 'clean');
  assert.equal(kilnWagerIdForRound(5, true), 'sigil', 'a boss round takes the lock');
  assert.equal(kilnWagerIdForRound(6, false), 'clean');
  assert.equal(kilnWagerIdForRound(7, false), 'chain');
  assert.equal(kilnWagerIdForRound(9, false), 'chain');
  assert.equal(kilnWagerIdForRound(10, true), 'sigil');
  assert.equal(kilnWagerIdForRound(12, false), 'clean');
  assert.equal(kilnWagerIdForRound(3.5, false), null);
  assert.deepEqual(KILN_WAGERS.map(row => row.id), ['clean', 'chain', 'sigil']);
  for (const row of KILN_WAGERS) {
    assert.equal(kilnWagerRow(row.id), row);
    assert.ok(row.line.split(/\s+/).length <= 8, `Kiln's line fits eight words: ${row.line}`);
  }
  assert.equal(kilnWagerRow('clean').line, 'No hull hits next round. Double Scrap.');
  assert.equal(kilnWagerRow('missing'), null);
});

test('a hull hit loses the bet and costs nothing; an explicit pass leaves no bet at all', t => {
  const lost = play(t);
  const said = [];
  lost.bus.on('swarm:announce', p => { if (p?.kind === 'kiln') said.push(p.text); });
  lost.breath(); // after round 1: no bet yet
  lost.nextRound();
  lost.breath(); // after round 2: the first bet, for round 3
  lost.takeBet();
  lost.nextRound();
  const beforeLost = lost.state.run.credits;
  lost.bus.emit('combat:damage', { targetId: 1, shieldDamage: 100, hullDamage: 1 });
  lost.clear();
  assert.equal(lost.state.run.credits - beforeLost, 120, 'the round still pays its own sweep');
  assert.equal(lost.state.run.telemetry.kilnWager.status, 'lost');
  assert.equal(lost.state.run.telemetry.kilnWager.paid, 0);
  assert.ok(said.includes("That's coming out of your deposit."), 'Kiln names the loss, at no cost');

  const passed = play(t);
  passed.breath(); // after round 1: no bet yet
  passed.nextRound();
  passed.breath(); // after round 2: the first bet, for round 3
  passed.takeBet('pass');
  assert.equal(passed.state.run.telemetry.kilnWager, undefined);
  passed.nextRound();
  const beforePass = passed.state.run.credits;
  passed.clear();
  assert.equal(passed.state.run.credits - beforePass, 120);
  assert.equal(passed.state.run.telemetry.kilnWager, undefined);
});

test('the breath offer lapses unanswered when the round starts, and a late verdict is refused', t => {
  const game = play(t);
  game.breath(); // after round 1: no bet yet
  game.nextRound();
  const offer = game.breath(); // after round 2: the first bet
  game.nextRound(); // sends the breath away unanswered, as Later does in play
  assert.equal(game.state.run.telemetry.kilnOffer, null, 'the unanswered offer lapses with the breath');
  game.bus.emit('swarm:eventVerdict', { eventId: 'kiln', wave: offer.forWave, runToken: game.state.run.retireToken, choice: offer.id });
  game.tick();
  assert.equal(game.state.run.telemetry.kilnWager, undefined);
});

test('the boss lock is the round-5 bet, and chain is the round-7 bet', t => {
  const game = play(t);
  game.breath(); // after round 1: no bet yet
  game.nextRound();
  game.breath(); // after round 2: clean for 3, let it lapse
  game.nextRound();
  game.breath(); // after round 3: clean for 4, let it lapse
  game.nextRound();
  // Round 4 passes unanswered; the offer in its breath covers boss round 5.
  const offer5 = game.breath(); // clears round 4
  assert.deepEqual(offer5, { id: 'sigil', forWave: 5 });
  game.takeBet();
  game.nextRound();
  assert.equal(game.state.run.wave, 5);
  const boss = { id: 2, alive: true, hull: 100, data: { boss: { kind: 'swarm', wave: 5 } } };
  game.state.entities.set(2, boss);
  game.state.player.targetId = 2;
  game.tick(); // locks the boss
  boss.alive = false;
  game.bus.emit('entity:killed', { id: 2, killerId: 1 });
  const beforeBoss = game.state.run.credits;
  game.clear();
  assert.equal(game.state.run.credits - beforeBoss, 240);
  assert.equal(game.state.run.telemetry.kilnWager.status, 'won');

  // Round 6's bet (clean) lapses; the breath after round 6 offers chain for round 7.
  game.nextRound();
  game.breath(); // clears round 6
  const offer7 = game.state.run.telemetry.kilnOffer;
  assert.deepEqual(offer7, { id: 'chain', forWave: 7 });
  game.takeBet();
  game.nextRound();
  assert.equal(game.state.run.wave, 7);
  const beforeChain = game.state.run.credits;
  game.bus.emit('swarm:chain', { chain: 10, best: 10, wave: 7 });
  game.clear();
  assert.equal(game.state.run.credits - beforeChain, 240);
  assert.equal(game.state.run.telemetry.kilnWager.status, 'won');
});

test('a saved unanswered offer answers after resume: the tracker rebuilds from telemetry', t => {
  const game = play(t);
  game.breath(); // after round 1: no bet yet
  game.nextRound();
  const offer = game.breath(); // after round 2: the first bet, left open in the saved draft
  assert.deepEqual(offer, { id: 'clean', forWave: 3 });
  game.owner._kiln = null; // resume restores telemetry wholesale, with no live tracker
  game.takeBet();
  assert.deepEqual(game.state.run.telemetry.kilnWager, { id: 'clean', status: 'open', forWave: 3 });
});

test('a checkpoint opening armory offers no bet before its first round is flown', t => {
  const game = play(t);
  const run = game.state.run;
  run.telemetry.kilnOffer = null;
  run.telemetry.kilnWager = undefined;
  run.telemetry.startWave = 11;
  run.wave = 10; // parked one below the bought entry, as runSession leaves it
  game.owner._offerKilnBreathBet(run);
  assert.equal(run.telemetry.kilnOffer, null, 'no bet in the Round 11 opening armory');
  run.wave = 11; // round 11 flown in this run: its breath offers the round-12 bet
  game.owner._offerKilnBreathBet(run);
  assert.deepEqual(run.telemetry.kilnOffer, { id: 'clean', forWave: 12 });
  game.owner._kiln = null;
});
