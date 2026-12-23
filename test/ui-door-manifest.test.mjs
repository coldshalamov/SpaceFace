// FND-STRUCT-DOOR-UI: a piece of the interface that belongs to one game is built by that game's door
// and by nothing else. A Swarm run never builds an Adventure piece, not even for a moment on the way in.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { inSwarmRun } from '../src/ui/swarmGlass.js';
import { UI_DOOR_ROWS, createUiDoors, rowDoor } from '../src/ui/uiDoors.js';
import { composeWindowTitle } from '../src/ui/windowTitle.js';
import { arenaGatesComms } from '../src/ui/comms.js';
import { resolveBerthOffer } from '../src/ui/flightHelm.js';
import { fakeDom } from './helpers/fake-dom.mjs';
import { createWingmanRadial } from '../src/ui/wingmanRadial.js';

const swarmState = (overrides = {}) => ({
  mode: 'flight',
  run: { kind: 'survival', phase: 'active', ruleset: 'swarm', wave: 7, ...overrides },
});
const adventureState = () => ({ mode: 'flight', run: { kind: 'adventure', phase: 'inactive', ruleset: null } });

const swarmLaunch = { crucibleLaunch: true, crucibleSetup: { survivalRuleset: 'swarm' } };

function glass(state) {
  const bus = createBus();
  const calls = [];
  const row = (id, door) => ({ id, door, mount: () => calls.push(`+${id}`), unmount: () => calls.push(`-${id}`) });
  const ui = { ctx: { bus, state }, state };
  // A row that names no door is Adventure's.
  const doors = createUiDoors(ui, [row('plate', 'swarm'), row('hail'), row('news', 'adventure')]);
  const said = () => calls.splice(0).join(' ');
  return { bus, state, doors, said };
}

test('a Swarm launch builds only Swarm pieces, all the way from the title and through Again', () => {
  const g = glass({ mode: 'menu', run: { kind: 'adventure', phase: 'inactive' } });
  assert.equal(g.said(), '', 'the title builds neither game');

  g.bus.emit('game:new', swarmLaunch);
  assert.equal(g.said(), '+plate');
  g.doors.sync();
  // The world is flying a few frames before the run is: that is still the old state talking.
  g.state.mode = 'flight';
  g.doors.sync();
  g.bus.emit('game:started', {});
  g.doors.sync();
  g.state.run = swarmState().run;
  g.doors.sync();
  g.doors.sync();
  g.state.run.phase = 'ended';
  g.doors.sync();
  g.bus.emit('game:new', swarmLaunch);
  g.state.run = { kind: 'adventure', phase: 'inactive' };
  g.doors.sync();
  g.bus.emit('game:started', {});
  g.doors.sync();
  g.state.run = swarmState().run;
  g.doors.sync();
  assert.equal(g.said(), '', 'nothing was built or torn down on the way');

  g.state.mode = 'menu';
  g.bus.emit('game:exitToMenu', {});
  assert.equal(g.said(), '-plate');
});

test('Adventure is built before its world announces itself, and a refused load leaves a Swarm run alone', () => {
  const g = glass({ mode: 'menu', run: null });
  g.bus.emit('game:load', { slot: 'auto' });
  assert.equal(g.said(), '+hail +news', 'mounted in time to hear save:loaded');
  g.state.mode = 'flight';
  g.bus.emit('save:loaded', {});
  g.doors.sync();
  assert.equal(g.said(), '');

  g.bus.emit('game:new', swarmLaunch);
  assert.equal(g.said(), '-hail -news +plate');
  g.state.run = swarmState().run;
  g.bus.emit('game:started', {});
  g.doors.sync();
  g.bus.emit('game:load', { slot: 'quick' });
  g.bus.emit('save:error', { reason: 'load_failed' });
  g.doors.sync();
  assert.equal(g.said(), '', 'F9 that never restores changes nothing');
  g.bus.emit('save:restoring', {});
  g.doors.sync();
  assert.equal(g.said(), '-plate +hail +news', 'and holds while the ended run is still in state');
});

test('a launch that fails and is tried again opens the same door', () => {
  const g = glass({ mode: 'menu', run: null });
  g.bus.emit('game:new', swarmLaunch);
  g.bus.emit('game:startFailed', { code: 'X' });
  assert.equal(g.said(), '+plate -plate');
  g.bus.emit('game:retryStart', {});
  assert.equal(g.said(), '+plate');
});

test('the table: the wager and the run plate are Swarm\'s, every other piece is Adventure\'s', () => {
  assert.deepEqual(UI_DOOR_ROWS.filter((row) => rowDoor(row) === 'swarm').map((row) => row.id),
    ['swarmRunHud', 'swarmWagerPrompt']);
  assert.equal(new Set(UI_DOOR_ROWS.map((row) => row.id)).size, UI_DOOR_ROWS.length);
});

test('inSwarmRun is the one live-survival predicate, whatever the ruleset', () => {
  assert.equal(inSwarmRun(swarmState()), true);
  assert.equal(inSwarmRun(swarmState({ ruleset: 'scored' })), true, 'Gauntlet is still the Swarm door');
  assert.equal(inSwarmRun(swarmState({ ruleset: 'block' })), true);
  assert.equal(inSwarmRun(swarmState({ ruleset: null })), true);
  assert.equal(inSwarmRun(swarmState({ phase: 'ended' })), true, 'results still belong to the Swarm door');
  assert.equal(inSwarmRun(swarmState({ phase: 'inactive' })), false);
  assert.equal(inSwarmRun(adventureState()), false);
  assert.equal(inSwarmRun({}), false);
  assert.equal(inSwarmRun(null), false);
});

test('the comms arena gate and the berth offer read the same door', () => {
  assert.equal(arenaGatesComms(swarmState(), {}), true);
  assert.equal(arenaGatesComms(swarmState({ ruleset: 'scored' }), {}), true);
  assert.equal(arenaGatesComms(adventureState(), {}), false);
  assert.equal(arenaGatesComms(swarmState({ phase: 'inactive' }), {}), false);

  const pick = { station: { id: 9 }, chosen: true };
  assert.equal(resolveBerthOffer(swarmState(), { pick }), null, 'no berth button in Swarm');
  const adv = { ...adventureState(), ui: {}, player: { targetId: 9 }, nav: null };
  assert.notEqual(resolveBerthOffer(adv, { pick }), null, 'the berth offer still lives in Adventure');
});

test('the window title names the round in a survival run and the sector in Adventure', () => {
  assert.equal(
    composeWindowTitle({ mode: 'flight', runKind: 'survival', ruleset: 'swarm', sectorName: 'Helios Prime', round: 7 }),
    'SpaceFace — Swarm · Round 7');
  assert.equal(
    composeWindowTitle({ mode: 'flight', runKind: 'survival', ruleset: 'scored', sectorName: 'Helios Prime', round: 3 }),
    'SpaceFace — Gauntlet · Round 3');
  assert.equal(
    composeWindowTitle({ mode: 'flight', runKind: 'survival', ruleset: 'swarm', sectorName: 'Helios Prime' }),
    'SpaceFace — Swarm', 'no round known yet: game and label, never the sector');
  assert.equal(
    composeWindowTitle({ mode: 'flight', runKind: 'adventure', sectorName: 'Helios Prime', round: 7 }),
    'Adventure — Helios Prime');
});

test('the wingman radial destroy unmounts it: no DOM, no toggle, no receipt paint', () => {
  // Same fake-DOM shape as fb-wing-order-refusal, plus a remove() and a bus whose
  // on() returns a real unsubscribe — the production door teardown depends on both.
  const doc = fakeDom();
  doc.addEventListener = () => {};
  doc.removeEventListener = () => {};
  doc.activeElement = null;
  const make = doc._make;
  const wrapped = (tag) => {
    const node = make(tag);
    node._qsCache = {};
    node.querySelector = (sel) => node._qsCache[sel] || (node._qsCache[sel] = make('span'));
    node.querySelectorAll = () => [];
    node.insertAdjacentHTML = () => {};
    node.removeEventListener = () => {};
    node.isConnected = true;
    node.remove = () => {
      const parent = node.parentNode;
      if (parent) { const i = parent.children.indexOf(node); if (i >= 0) parent.children.splice(i, 1); node.parentNode = null; }
    };
    return node;
  };
  doc.createElement = wrapped;
  const uiRoot = wrapped('div');
  uiRoot.id = 'ui-root';
  doc.head.appendChild(uiRoot);

  const handlers = new Map();
  const bus = {
    on(evt, fn) {
      const set = handlers.get(evt) || new Set();
      set.add(fn); handlers.set(evt, set);
      return () => set.delete(fn);
    },
    emit(evt, payload) { for (const fn of [...(handlers.get(evt) || [])]) fn(payload); },
  };
  const state = {
    mode: 'flight', ui: {}, player: { targetId: 'hostile-1' },
    automation: { fleet: [{ id: 'wing-a' }] },
  };
  const previousDocument = globalThis.document;
  globalThis.document = doc;
  try {
    const radial = createWingmanRadial({ bus, state });
    assert.equal(typeof radial.destroy, 'function', 'the radial can be torn down, not just closed');
    const overlay = doc.getElementById('sf-wingman-radial');
    assert.ok(overlay, 'dial DOM mounted for Adventure');

    radial.destroy();
    assert.equal(doc.getElementById('sf-wingman-radial'), null, 'dial DOM removed at teardown');
    assert.doesNotThrow(() => radial.destroy(), 'teardown is idempotent');

    bus.emit('ui:wingmanRadial');
    assert.equal(radial.isOpen, false, 'a torn-down radial cannot reopen in the Swarm door');
    bus.emit('wingOrder:blocked', { order: 'attack', reason: 'target_missing' });
    assert.equal(overlay.hidden, true, 'a torn-down radial cannot flash a receipt');
  } finally {
    globalThis.document = previousDocument;
  }
});
