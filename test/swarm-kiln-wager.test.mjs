import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { createPromptDeck } from '../src/ui/promptDeck.js';
import { createEncounterChoicePrompt } from '../src/ui/encounterChoicePrompt.js';
import { promptDeckDocument } from './helpers/prompt-deck.mjs';
import { kilnRunOverLine } from '../src/data/swarmCourseCast.js';

function play(t) {
  const state = createGameState(4242);
  const bus = createBus();
  state.mode = 'loading';
  state.playerId = 1;
  state.entities.set(1, { id: 1, alive: true, type: 'ship', pos: { x: 0, z: 0 } });
  const document = promptDeckDocument(1280, 720);
  const ctx = { state, bus, helpers: {}, document };
  const deck = createPromptDeck(ctx);
  const adapter = createEncounterChoicePrompt(ctx);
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
  bus.emit('run:openingPrepareRequested', { retryEquipmentReady: true });
  state.mode = 'flight';
  tick();
  assert.equal(state.run.phase, 'active');
  assert.equal(deck.raisedId, 'swarm:kiln');
  function clear() {
    const wave = state.run.wave;
    bus.emit('run:awardRequested', { wave, reason: 'sweep:round_clear', credits: 120 });
    bus.emit('run:waveCleared', { wave, runWave: wave });
    tick();
    assert.equal(state.run.phase, 'cleanup');
    assert.equal(deck.size, 0);
  }
  function next() {
    clear();
    for (let i = 0; i < 500 && state.run.phase !== 'active'; ++i) tick();
    assert.equal(state.run.phase, 'active');
  }
  return { state, bus, document, deck, clear, next, tick };
}

test('an untouched hull earns one tenth of the round on top, never a second grant', t => {
  const { state, bus, document, clear, tick } = play(t);
  document.dispatch('keydown', { code: 'Digit6' });
  assert.equal(state.run.telemetry.kilnWager.id, 'clean');
  const before = state.run.credits;
  bus.emit('combat:damage', { targetId: 1, shieldDamage: 100, hullDamage: 0 });
  clear();
  assert.equal(state.run.credits - before, 132);
  assert.equal(state.run.telemetry.kilnWager.paid, 12);
  bus.emit('run:waveCleared', { wave: 1 });
  tick();
  assert.equal(state.run.credits - before, 132);
});

test('damage before acceptance still counts, and an explicit pass incurs no penalty', t => {
  const round = play(t);
  round.bus.emit('combat:damage', { targetId: 1, hullDamage: 1 });
  round.deck.gamepadCapture({ accept: { pressed: true } });
  round.clear();
  assert.equal(round.state.run.telemetry.kilnWager.status, 'lost');
  const pass = play(t);
  pass.document.dispatch('keydown', { key: 'Escape' });
  assert.equal(pass.deck.size, 0);
  pass.clear();
  assert.equal(pass.state.run.telemetry.kilnWager, undefined);
  assert.equal(pass.state.run.credits, round.state.run.credits);
});

test('chain terms survive a quiet opening but only pay the matching round', t => {
  const game = play(t);
  game.deck.gamepadNav('down');
  game.deck.gamepadCapture({ accept: { pressed: true } });
  game.next();
  assert.equal(game.state.run.credits, 120);
  game.bus.emit('swarm:chain', { chain: 10, best: 10, wave: 2 });
  game.clear();
  assert.equal(game.state.run.credits, 252);
});

for (const drop of [true, false]) test('boss lock ' + (drop ? 'broken on a live boss forfeits the bonus' : 'cleared by the kill pays the bonus'), t => {
  const game = play(t);
  game.document.dispatch('keydown', { code: 'Digit8' });
  for (let i = 1; i < 5; ++i) game.next();
  const boss = { id: 2, alive: true, hull: 100, data: { boss: { kind: 'swarm', wave: 5 } } };
  game.state.entities.set(2, boss);
  game.state.player.targetId = 2;
  game.tick();
  game.state.player.targetId = null;
  if (drop) game.tick();
  boss.alive = false;
  game.bus.emit('entity:killed', { id: 2, killerId: 1 });
  game.clear();
  assert.equal(game.state.run.credits, drop ? 600 : 612);
});

test('eight distinct calls use the receipt and never blame a weapon if the cause is missing', () => {
  const examples = ['arena impact', 'thrown mass', 'hull ram', 'blast', 'crush'].map(physicalLabel => ({ physicalLabel }));
  examples.push({ source: { kind: 'self' } }, { weapon: 'Laser' }, {});
  assert.equal(new Set(examples.map(defeat => kilnRunOverLine({ defeat }))).size, 8);
  assert.equal(kilnRunOverLine(null), kilnRunOverLine({ defeat: { source: { kind: 'unknown' } } }));
});

test('12 seconds of flight automatically pass the wager and a late answer cannot debit or award Scrap', t => {
  const { state, deck, tick, bus, clear } = play(t);
  const late = { eventId: 'kiln', runToken: state.run.retireToken, choice: 'clean', wave: 1 };
  const start = state.run.credits;
  state.simTime = 11.9;
  tick();
  assert.equal(deck.raisedId, 'swarm:kiln');
  state.simTime = 12 + 1 / 60;
  bus.emit('swarm:eventVerdict', late); // Input can arrive before the sim step retires the offer.
  tick();
  assert.equal(deck.size, 0);
  assert.equal(state.run.credits, start);
  assert.equal(state.run.phase, 'active');
  bus.emit('swarm:eventVerdict', late);
  clear();
  assert.equal(state.run.telemetry.kilnWager, undefined);
  assert.equal(state.run.credits, start + 120);
});
