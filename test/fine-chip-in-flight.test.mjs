// A wanted pilot launches with the law desk's fine still open. In flight the fine rests as a
// one-line chip: it holds no key but its own, and the answers work once the pilot opens it.
import test from 'node:test';
import assert from 'node:assert/strict';

import { lawSecurity } from '../src/systems/lawSecurity.js';
import { fineWarrantDetail, impoundPayPrompt } from '../src/ui/impoundPayPrompt.js';
import { createPromptDeck } from '../src/ui/promptDeck.js';
import { setPromptDevice } from '../src/ui/bindings.js';
import { createStage } from '../src/ui/stage.js';
import { dockLogBus } from './helpers/eventBuses.mjs';
import { promptDeckDocument } from './helpers/prompt-deck.mjs';

function launchWanted({ credits = 5000, stage = false } = {}) {
  const document = promptDeckDocument(1280, 720);
  const station = { id: 'station_helios', type: 'station', alive: true, factionId: 'faction_scn',
    pos: { x: 0, z: 0 }, data: { stationId: 'station_helios' } };
  const ship = { id: 'player', alive: true, pos: { x: 0, z: 0 } };
  const state = {
    meta: { seed: 4242 }, simTime: 40, tick: 80, mode: 'flight', playerId: 'player',
    player: { heat: 0.3, credits, cargo: { items: {} } }, ui: {},
    world: { currentSectorId: 'sector_helios_prime' },
    entities: new Map([[station.id, station], [ship.id, ship]]), entityList: [station, ship],
  };
  const bus = dockLogBus();
  const law = Object.create(lawSecurity);
  law.init({ state, bus, helpers: {}, registry: { get() { return null; } } });
  const slots = stage ? createStage({ document }) : null;
  const deck = createPromptDeck({ document, state, bus, stage: slots });
  const prompt = Object.create(impoundPayPrompt);
  prompt.init({ bus, state, helpers: {} });
  // The page forwards the dock before it commits ui.docked, so the law sees them in this order.
  bus.emit('dock:docked', { stationId: station.id });
  Object.assign(state.ui, { docked: true, dockedStationId: station.id });
  deck.tick();
  assert.equal(deck.el.hidden, true, 'the station screen owns the fine while docked');
  bus.emit('dock:undocked', {});
  Object.assign(state.ui, { docked: false, dockedStationId: null });
  deck.tick();
  return {
    document, state, bus, deck, slots,
    chip: () => deck.el.children.find((el) => el.classList.contains('sf-prompt-chip')),
    card: () => deck.el.children.find((el) => el.classList.contains('sf-prompt')),
    press: (digit) => document.dispatch('keydown', { key: digit, code: `Digit${digit}` }),
    replies: () => bus.emitLog.filter((row) => row.evt === 'law:fineChoice').map((row) => row.payload.choice),
    count: (evt) => bus.emitLog.filter((row) => row.evt === evt).length,
    close() { prompt.destroy(); deck.destroy(); slots?.destroy(); },
  };
}

test('after launch the fine is one chip that leaves the screen, the pad and the other keys alone', () => {
  const fx = launchWanted();
  try {
    assert.equal(fx.card(), undefined);
    assert.equal(fx.chip().children[1].textContent, 'FINE 350 CR');
    assert.equal(fx.chip().children[0].textContent, '0');
    assert.equal(fx.document.body.getAttribute('data-sf-prompt-open'), null, 'the target panel keeps its column');
    assert.equal(fx.deck.gamepadCapture({ accept: { pressed: true } }), false, 'A still flies the ship');
    for (const digit of ['6', '7', '8', '9']) fx.press(digit);
    fx.document.dispatch('keydown', { key: 'Enter', code: 'Enter' });
    assert.deepEqual(fx.replies(), []);
    assert.equal(fx.card(), undefined);
  } finally { fx.close(); }
});

test('the chip key opens the card and never pays; pay then settles through the law desk once', () => {
  const fx = launchWanted();
  try {
    fx.press('0');
    assert.ok(fx.card());
    assert.equal(fx.chip(), undefined);
    assert.equal(fx.document.body.getAttribute('data-sf-prompt-open'), '1');
    assert.deepEqual(fx.replies(), []);
    fx.press('6');
    assert.deepEqual(fx.replies(), ['pay']);
    assert.equal(fx.count('economy:chargeCredits'), 1);
    assert.equal(fx.deck.hasDecision('law-fine'), false);
  } finally { fx.close(); }
});

test('a double tap on the chip key carries the warrant and spends nothing', () => {
  const fx = launchWanted();
  try {
    fx.press('0');
    fx.press('0');
    assert.deepEqual(fx.replies(), ['leave']);
    assert.equal(fx.count('economy:chargeCredits'), 0);
  } finally { fx.close(); }
});

test('a click opens the chip, and a short account leaves the card open to answer again', () => {
  const fx = launchWanted({ credits: 10 });
  try {
    fx.chip().click();
    fx.press('6');
    assert.equal(fx.count('economy:chargeCredits'), 0);
    assert.ok(fx.card(), 'the refused card does not fold away');
    fx.press('7');
    assert.deepEqual(fx.replies(), ['pay', 'work']);
    assert.equal(fx.state.lawSecurity.fineOffer.status, 'working');
  } finally { fx.close(); }
});

test('a timed demand takes the card while the fine waits, then the fine rests again', () => {
  const fx = launchWanted();
  try {
    fx.press('0');
    fx.deck.offerDecision({ id: 'demand', headline: 'PIRATE DEMAND', deadlineAt: 60,
      choices: [{ id: 'comply', label: 'COMPLY' }, { id: 'refuse', label: 'REFUSE', cancel: true }] });
    assert.equal(fx.card().dataset.deckId, 'demand');
    const key = fx.chip().children[0].textContent;
    assert.ok(key && key !== '6' && key !== '0', `the fine takes a free key, not ${key}`);
    fx.deck.resolveDecision('demand');
    assert.equal(fx.deck.raisedId, null);
    assert.equal(fx.chip().children[0].textContent, '0');
  } finally { fx.close(); }
});

test('the resting chip leaves the prompt slot to a hail; the open card claims it', () => {
  const fx = launchWanted({ stage: true });
  try {
    fx.slots.show('prompt', 'Hail', { id: 'contact-hail', severity: 'info' });
    assert.deepEqual(fx.slots.visible('prompt'), ['contact-hail']);
    fx.press('0');
    assert.deepEqual(fx.slots.visible('prompt'), ['sf-prompt-deck-seat']);
    fx.press('0');
    assert.deepEqual(fx.slots.visible('prompt'), ['contact-hail']);
  } finally { fx.close(); }
});

test('the open card follows the live warrant and goes when the warrant lapses', () => {
  const fx = launchWanted();
  try {
    fx.press('0');
    const text = () => fx.card().children[2].textContent;
    fx.state.player.heatZone = { active: true, center: { x: 0, z: 0 }, radius: 1200, level: 2,
      outsideS: 0, clearAfterS: 5, sectorId: 'sector_helios_prime' };
    fx.state.simTime += 1;
    fx.deck.tick();
    assert.match(text(), /follow you · leave the search zone\./);
    assert.doesNotMatch(text(), /berth/);
    fx.state.player.heat = 0;
    fx.state.simTime += 1;
    fx.deck.tick();
    assert.equal(fx.deck.hasDecision('law-fine'), false);
  } finally { fx.close(); }
});

test('a shift taken at the desk and left early offers no card in flight, where every answer is refused', () => {
  const fx = launchWanted();
  try {
    fx.bus.emit('dock:docked', { stationId: 'station_helios' });
    Object.assign(fx.state.ui, { docked: true, dockedStationId: 'station_helios' });
    fx.bus.emit('law:fineChoice', { choice: 'work', stationId: 'station_helios' });
    assert.equal(fx.state.lawSecurity.fineOffer.status, 'working');
    // The page hears the launch before it lets go of ui.docked, so the deck's own tick settles it.
    fx.bus.emit('dock:undocked', {});
    Object.assign(fx.state.ui, { docked: false, dockedStationId: null });
    fx.state.simTime += 1;
    fx.deck.tick();
    assert.equal(fx.deck.hasDecision('law-fine'), false);
    assert.equal(fx.chip(), undefined);
  } finally { fx.close(); }
});

test('no key is printed on the chip where no key answers it', () => {
  const fx = launchWanted();
  try {
    for (const device of ['touch', 'gamepad']) {
      setPromptDevice(device);
      fx.deck.tick();
      assert.equal(fx.chip().children[0].hidden, true, device);
    }
  } finally { setPromptDevice('kbm'); fx.close(); }
});

test('the fine text reads as sentences in every state', () => {
  const offer = { amount: 350, heatLevel: 2, stationId: 'station_helios' };
  for (const status of ['offered', 'working']) {
    for (const ui of [{ docked: true }, { docked: false }]) {
      for (const heatZone of [null, { active: true, center: { x: 0, z: 0 }, radius: 1200, sectorId: 'sector_helios_prime' }]) {
        const text = fineWarrantDetail({ ...offer, status }, { mode: 'flight', ui, playerPos: { x: 0, z: 0 },
          world: { currentSectorId: 'sector_helios_prime' }, player: { heat: 0.3, credits: 10, heatZone } });
        assert.doesNotMatch(text, /\. ·|\.\.|·\s*\./, text);
      }
    }
  }
});
