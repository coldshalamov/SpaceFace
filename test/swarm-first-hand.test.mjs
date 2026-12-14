import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { ROUND1_CLEAR_FLOOR_XP, runLevelForXp } from '../src/core/runState.js';
import { SWARM_BREATH_TICKS, SWARM_CLEANUP_TICKS, SWARM_RULESET } from '../src/data/swarmMode.js';
import { SWARM_RANK_SHOT_ID, SWARM_RANK_MIND_ID,
  SWARM_RANK_LONG_REEL_ID, SWARM_RANK_WIDE_ID } from '../src/data/swarmRanks.js';
import { runSession } from '../src/systems/runSession.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { createPilotBreathController, pilotCardsScreen } from '../src/ui/pilotCards.js';
import { createPromptDeck } from '../src/ui/promptDeck.js';
import { promptDeckDocument } from './helpers/prompt-deck.mjs';
import { createScreenManager } from '../src/ui/screenManager.js';
import { swarmChainBridge } from '../src/ui/survivalHud.js';
import { swarmJuiceHud } from '../src/ui/swarmJuiceHud.js';
import { pumpUiFrame } from '../src/ui/uiFrameClock.js';
import { fakeDom, findAll, findButtons } from './helpers/fake-dom.mjs';

const DT = 1 / 60;

function playRoundOne(t, { credited }) {
  const seed = 4242;
  const state = createGameState(seed);
  const bus = createBus();
  const spawnBudget = makeBudgetApi(state);
  const spawned = [];
  const planned = [];
  const awards = [];
  bus.on('run:wavePlanned', ({ wave }) => planned.push(wave));
  bus.on('run:awarded', (receipt) => awards.push(receipt));
  const ctx = {
    state, bus,
    helpers: {
      spawnBudget,
      spawnEntity(spec) {
        const entity = { ...spec, id: state.nextEntityId++, alive: true };
        state.entities.set(entity.id, entity);
        state.entityList.push(entity);
        if (entity.data?.runCohort === 'survival') spawned.push(entity);
        bus.emit('entity:spawned', { id: entity.id, entity });
        return entity;
      },
    },
  };
  const player = ctx.helpers.spawnEntity({ type: 'ship', pos: { x: 0, z: 0 } });
  state.playerId = player.id;
  const juiceHud = Object.create(swarmJuiceHud);
  const systems = [runSession, survivalWave, survivalRewards, survivalRun, swarmJuice, juiceHud];
  for (const system of systems) system.init(ctx);
  t.after(() => { for (const system of systems) system.destroy(); });
  bus.on('entity:destroyed', ({ id, entity }) => spawnBudget.releaseEntity(id, entity));

  function tick(count = 1) {
    for (let i = 0; i < count && state.timeScale !== 0; i++) {
      state.tick += 1;
      state.simTime += DT;
      survivalWave.update(DT);
      survivalRun.update(DT);
    }
  }

  state.mode = 'loading';
  bus.emit('run:beginRequested', {
    kind: 'survival', ruleset: SWARM_RULESET, seed, arenaId: 'helios_core', zeroScrapOpening: true,
  });
  bus.emit('run:loadoutReady', {});
  bus.emit('run:openingPrepareRequested', { retryEquipmentReady: true });
  state.mode = 'flight';
  assert.equal(state.run.phase, 'active');
  assert.equal(state.run.wave, 1);

  let resolved = 0;
  for (let i = 0; i < 4000 && state.run.phase === 'active'; i++) {
    // Feed the live cohort owner the same death receipt combat emits for a ship.
    const victim = spawned[resolved];
    if (victim) {
      resolved += 1;
      victim.alive = false;
      bus.emit('entity:killed', {
        id: victim.id, killerId: credited ? player.id : null, type: victim.type, pos: victim.pos,
        ...(credited ? {} : { cause: 'terrain_collision' }),
      });
      state.entities.delete(victim.id);
      bus.emit('entity:destroyed', { id: victim.id, entity: victim });
    }
    tick();
  }
  assert.equal(state.run.phase, 'cleanup', 'the live wave owner cleared round one');
  assert.equal(state.run.pilot.offer, null, 'the clear beat precedes the hand');
  tick(SWARM_CLEANUP_TICKS);
  assert.equal(state.run.phase, 'draft');
  return { state, bus, tick, planned, awards, juiceHud };
}

test('a clear with zero credited kills deals the gun, the rope and one Mind card, and gives the break its full minimum', (t) => {
  const { state, bus, tick, planned, awards } = playRoundOne(t, { credited: false });
  assert.ok(runLevelForXp(ROUND1_CLEAR_FLOOR_XP) >= 2);
  assert.ok(state.run.level >= 2);
  assert.deepEqual(awards.map(({ reason, xp, credits }) => ({ reason, xp, credits })), [
    { reason: 'wave_cleared', xp: ROUND1_CLEAR_FLOOR_XP, credits: 0 },
  ]);
  assert.equal(state.run.pilot.banked, 1);
  // fh2-x-god-deck: the first earned hand is the deal — +1 Shot, Long Reel and exactly one
  // seeded Mind card. Never a second Mind card, never a hand without the rope.
  const [shot, reel, mind] = state.run.pilot.offer.cards;
  assert.equal(state.run.pilot.offer.cards.length, 3);
  assert.deepEqual(state.run.pilot.nodes, []);
  assert.equal(shot, SWARM_RANK_SHOT_ID);
  assert.equal(reel, SWARM_RANK_LONG_REEL_ID);
  assert.ok([SWARM_RANK_MIND_ID, SWARM_RANK_WIDE_ID].includes(mind), mind);
  const shotIndex = state.run.pilot.offer.cards.indexOf(SWARM_RANK_SHOT_ID);
  assert.ok(shotIndex >= 0, 'the first hand contains +1 Shot');
  bus.emit('run:pilotCardRequested', { index: shotIndex });
  assert.equal(state.run.pilot.banked, 0);
  assert.deepEqual(state.run.pilot.nodes, [shot]);

  tick(SWARM_BREATH_TICKS - SWARM_CLEANUP_TICKS - 1);
  assert.deepEqual(planned, [1], 'an early pick still gets the full break');
  tick();
  assert.deepEqual(planned, [1, 2]);
});

test('the clear precedes Kiln and the hands, and round two waits through the pick confirmation', (t) => {
  const { state, bus, tick, planned, juiceHud } = playRoundOne(t, { credited: true });
  assert.equal(state.run.pilot.banked, 2);
  const first = state.run.pilot.offer;
  assert.ok(first.cards.includes(SWARM_RANK_SHOT_ID));

  const doc = fakeDom();
  doc.addEventListener = doc.removeEventListener = () => {};
  const focusMoves = [];
  let deliverLayout;
  doc.defaultView = { ResizeObserver: class {
    constructor(callback) { this.callback = callback; }
    observe() { deliverLayout = this.callback; }
    disconnect() { deliverLayout = null; }
  } };
  const createElement = doc.createElement;
  doc.createElement = (tag) => {
    const element = createElement(tag);
    element.ownerDocument = doc;
    element.isConnected = true;
    element.contains = (node) => findAll(element, child => child === node).length > 0;
    element.querySelectorAll = (selector) => selector.includes('button') ? findButtons(element) : [];
    element.focus = (options) => {
      focusMoves.push({ element, options });
      doc.activeElement = element;
    };
    element.append = (...children) => {
      for (const child of children) {
        if (typeof child !== 'string') element.appendChild(child);
      }
    };
    element.replaceChildren = () => { element.children.length = 0; };
    element.removeChild = (child) => {
      element.children.splice(element.children.indexOf(child), 1);
      child.parentNode = null;
    };
    element.removeEventListener = () => {};
    return element;
  };
  doc.body = doc.createElement('body');
  const screens = doc.createElement('div');
  const backdrop = doc.createElement('div');
  const findById = doc.getElementById;
  doc.getElementById = (id) => {
    if (id === 'screens') return screens;
    if (id === 'modal-backdrop') return backdrop;
    return findById(id);
  };
  const oldDocument = globalThis.document;
  globalThis.document = doc;
  const manager = createScreenManager({ state, bus });
  const breath = createPilotBreathController({ state, bus, clearActive: () => swarmChainBridge.clearActive });
  t.after(() => {
    breath.destroy();
    manager.destroy();
    globalThis.document = oldDocument;
  });
  bus.on('ui:pushScreen', ({ id }) => manager.pushScreen(id));
  bus.on('ui:closeScreen', ({ id }) => { if (manager.top() === id) manager.popScreen(); });
  manager.register(pilotCardsScreen);
  breath.tick();
  assert.equal(manager.isOpen(), false, 'the dealt hand waits for the first clear to paint');
  juiceHud.update(DT, state);
  const { tally, tallyTitle, tallyKiln } = juiceHud._dom;
  assert.equal(tallyTitle.textContent, 'Round 1 clear · LAST ONE');
  assert.equal(tallyKiln.root.hidden, true, 'the stencil lands first');
  tick(40);
  juiceHud.update(DT, state);
  assert.equal(tallyKiln.root.hidden, false);
  assert.equal(tallyKiln.line.textContent, '"Pick a card, darling."');
  breath.tick();
  assert.equal(manager.isOpen(), false, 'Kiln gets the whole line before the hand opens');
  state.mode = 'paused';
  juiceHud.update(DT, state);
  state.mode = 'flight';
  breath.tick();
  assert.equal(manager.isOpen(), false, 'resuming still waits for the clear');
  tick(120);
  juiceHud.update(DT, state);
  assert.equal(tally.hidden, true);
  bus.emit('swarm:scoreboardToggle', {});
  juiceHud.update(DT, state);
  assert.equal(tallyKiln.root.hidden, true, 'the scoreboard cannot replay Kiln’s line');
  bus.emit('swarm:scoreboardToggle', {});
  breath.tick();
  assert.equal(manager.top(), pilotCardsScreen.id);
  assert.equal(focusMoves.length, 0, 'mounting the hidden hand never forces focus');
  deliverLayout();
  breath.tick();
  assert.equal(focusMoves.length, 1, 'the first visible hand receives focus exactly once');
  assert.deepEqual(focusMoves[0].options, { preventScroll: true });
  assert.equal(doc.activeElement, findButtons(screens)[0]);
  assert.ok(!findButtons(screens).some((button) => button.dataset.action === 'later'));
  assert.equal(pilotCardsScreen.onEscape(), true);
  backdrop.click();
  assert.equal(manager.top(), pilotCardsScreen.id, 'the first hand stays visible after a dismissal attempt');

  bus.emit('run:breathEndRequested', {});
  tick(2 * SWARM_BREATH_TICKS);
  assert.deepEqual(planned, [1], 'the first hand stays open past the old timeout');
  assert.equal(state.run.pilot.offer, first);

  const shot = findButtons(screens).find((button) => button.dataset.nodeId === SWARM_RANK_SHOT_ID);
  assert.ok(shot, '+1 Shot appears as a playable card');
  const otherCards = findButtons(screens).filter((button) => button.dataset.nodeId && button !== shot);
  const pickAt = performance.now();
  shot.click();
  assert.equal(shot.dataset.chosen, '1');
  assert.ok(otherCards.every((card) => card.dataset.dimmed === '1'));
  assert.equal(state.run.pilot.banked, 1);
  assert.ok(state.run.pilot.offer, 'the second pick is dealt immediately');
  assert.notEqual(state.run.pilot.offer, first);
  tick(2 * SWARM_BREATH_TICKS);
  assert.deepEqual(planned, [1], 'the second hand also holds the break');

  pumpUiFrame(pickAt + 16);
  const second = findButtons(screens).find(button => button.dataset.nodeId === SWARM_RANK_SHOT_ID);
  assert.ok(second && second !== shot, 'the next rank can be taken on the first frame after the deal');
  assert.equal(doc.activeElement, findButtons(screens)[0], 'the keyboard and pad keep their column on a redeal');
  assert.ok(findAll(second, node => node.dataset.held === '1').length, 'the newly dealt card shows its earned rank');
  const lastPickAt = performance.now();
  assert.equal(pilotCardsScreen.onKey({ key: '1' }), true);
  assert.equal(state.run.pilot.offer, null);
  assert.equal(state.run.pilot.banked, 0);
  pumpUiFrame(lastPickAt + 200);
  assert.equal(manager.isOpen(), true);
  assert.equal(state.timeScale, 0, 'the screen manager holds the fight through the last confirmation');
  assert.deepEqual(planned, [1]);
  pumpUiFrame(lastPickAt + 310);
  assert.equal(manager.isOpen(), false);
  tick();
  assert.deepEqual(planned, [1, 2], 'round two begins on resume without waiting out the paused tick floor');
});

test('empty cleanup offers the next room without stealing a waiting hand, and pad confirm advances at once', t => {
  const { state, bus, tick, planned } = playRoundOne(t, { credited: false });
  const document = promptDeckDocument(1280, 720);
  const deck = createPromptDeck({ state, bus, document });
  const ctl = createPilotBreathController({ state, bus });
  t.after(() => { ctl.destroy(); deck.destroy(); });
  tick(720);
  assert.equal(state.run.phase, 'draft');
  assert.ok(state.run.pilot.offer);
  bus.emit('run:pilotCardRequested', { index: 0 });
  tick();
  bus.emit('run:waveIntroComplete', {});
  tick();
  assert.equal(state.run.phase, 'active');
  bus.emit('run:waveCleared', { wave: 2, runWave: 2, killed: 0 });
  tick();
  assert.equal(state.run.phase, 'cleanup');
  assert.equal(state.run.pilot.banked, 0);
  ctl.tick();
  assert.equal(deck.raisedId, 'swarm:next-round');
  assert.equal(deck.gamepadCapture({ accept: { pressed: true } }), true);
  tick(2);
  ctl.tick();
  assert.deepEqual(planned, [1, 2, 3]);
  assert.equal(deck.size, 0);
});

for (const slot of [1, 2]) {
  test('the opening physics choice in slot ' + (slot + 1) + ' reaches round two without a free rank', t => {
    const { state, bus, tick, planned } = playRoundOne(t, { credited: false });
    const card = state.run.pilot.offer.cards[slot];
    bus.emit('run:pilotCardRequested', { index: slot });
    tick(SWARM_BREATH_TICKS - SWARM_CLEANUP_TICKS);
    assert.deepEqual(planned, [1, 2]);
    assert.deepEqual(state.run.pilot.nodes, [card]);
  });
}

test('the deal draws its Mind card from the seed: both Mind cards appear across seeds, one per hand', (t) => {
  // Live producer: runSession deals the hand when the round's break opens (run:transitioned to
  // draft). Drive that seam directly across seeds; the Mind card is a seeded draw, never both.
  const seen = new Set();
  for (let seed = 1; seed <= 24; seed += 1) {
    const state = createGameState(seed);
    const bus = createBus();
    runSession.init({ state, bus, helpers: {} });
    bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed, arenaId: 'helios_core' });
    const run = { ...state.run, phase: 'draft', wave: 1, pilot: { ...state.run.pilot, banked: 1 } };
    state.run = run;
    bus.emit('run:transitioned', { phase: 'draft', previousPhase: 'cleanup' });
    const cards = state.run.pilot.offer.cards;
    const minds = cards.filter(id => id === SWARM_RANK_MIND_ID || id === SWARM_RANK_WIDE_ID);
    assert.deepEqual(cards.slice(0, 2), [SWARM_RANK_SHOT_ID, SWARM_RANK_LONG_REEL_ID], 'seed ' + seed);
    assert.equal(minds.length, 1, 'seed ' + seed + ' deals exactly one Mind card');
    seen.add(minds[0]);
    runSession.destroy();
  }
  t.after(() => runSession.destroy());
  assert.deepEqual([...seen].sort(), [SWARM_RANK_MIND_ID, SWARM_RANK_WIDE_ID].sort());
});
