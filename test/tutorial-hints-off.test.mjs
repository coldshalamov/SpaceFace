// "Tutorial hints: Off" means every first-use card stays off, whoever sends it, and none of the
// refused lessons is spent: turning hints back on still teaches each of them once.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { onboarding } from '../src/systems/onboarding.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { buildFirstTradeOffer } from '../src/data/economyContractTemplates.js';
import { mountSwarmTeaching, liveTeachingCardIds, resetSwarmTeachingSession } from '../src/ui/swarmTeaching.js';
import { installDom } from './helpers/swarmTeachingDom.mjs';

function flight() {
  const player = { id: 1, type: 'ship', team: 1, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
  const enemy = { id: 9, type: 'ship', team: 3, alive: true, pos: { x: 120, z: 0 }, vel: { x: 0, z: 0 }, data: { ai: { huntPlayer: true } } };
  return {
    mode: 'flight', run: { kind: 'adventure' }, playerId: 1, tick: 0, simTime: 0,
    settings: { gameplay: { tutorialHints: false }, controls: {} },
    player: { hints: {}, targetId: null, targetKind: null },
    entities: new Map([[1, player], [9, enemy]]), entityList: [player, enemy],
    input: {}, ui: {},
  };
}

const TEACHERS = {
  'a rope head': (h) => h.owner(tetherGameplay)._announceHead(h.state, 'tractor', 9),
  'a ride': (h) => h.owner(tetherGameplay)._announceRide(h.state, 9),
  'the first hostile': (h) => {
    const o = h.owner(onboarding);
    o._hostileTeachAccum = 0;
    o._teachFirstHostile(h.state, 0.25);
  },
};

for (const [name, teach] of Object.entries(TEACHERS)) {
  test(`${name}: silent and unspent with hints off, taught once with hints on`, () => {
    const state = flight();
    const bus = createBus();
    const shown = [];
    bus.on('hud:firstUse', (p) => shown.push(p.verbId));
    const h = { state, owner: (system) => Object.assign(Object.create(system), { state, bus }) };
    teach(h);
    assert.deepEqual(shown, []);
    assert.deepEqual(state.player.hints, {}, 'a refused lesson is not spent');
    state.settings.gameplay.tutorialHints = true;
    teach(h);
    teach(h);
    assert.equal(shown.length, 1);
    assert.deepEqual(state.player.hints, { [shown[0]]: true });
  });
}

test('a refused toll line does not spend the gate lesson', () => {
  const state = flight();
  const bus = createBus();
  const offer = buildFirstTradeOffer(4242);
  state.missions = { active: [{ ...offer, status: 'active' }] };
  state.world = { currentSectorId: 'sector_helios_prime' };
  const owner = Object.create(onboarding);
  owner.init({ state, bus, helpers: {}, registry: null });
  bus.emit('gate:range', { gateTo: offer.destSectorId, inRange: true });
  assert.equal(state.player.hints.firstGate, undefined);
  owner.destroy();
});

test('switching hints off takes down the card on the glass and those waiting behind it', () => {
  const dom = installDom();
  resetSwarmTeachingSession();
  const state = flight();
  state.settings.gameplay.tutorialHints = true;
  const bus = createBus();
  const lane = mountSwarmTeaching({ bus, state, ttlMs: 60_000 });
  try {
    bus.emit('hud:firstUse', { verbId: 'firstHostileLock', text: 'Target the hostile.' });
    bus.emit('hud:firstUse', { verbId: 'firstGate', text: 'Plot a jump.' });
    assert.equal(liveTeachingCardIds().length, 2);
    state.settings.gameplay.tutorialHints = false;
    bus.emit('settings:changed', { section: 'gameplay', key: 'tutorialHints' });
    assert.deepEqual(liveTeachingCardIds(), []);
    bus.emit('hud:firstUse', { verbId: 'firstClaim', text: 'Build here.' });
    assert.deepEqual(liveTeachingCardIds(), []);
  } finally {
    lane.destroy();
    resetSwarmTeachingSession();
    dom.restore();
  }
});
