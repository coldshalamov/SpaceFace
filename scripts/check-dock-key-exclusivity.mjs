// Dock and undock own a fresh interaction press. Exercise the capture and bubble
// listeners in registration order so the page router sees the same event in both phases.
import assert from 'node:assert/strict';

import { createUiInput } from '../src/ui/input.js';
import { BINDINGS } from '../src/ui/bindings.js';
import { DEFAULTS } from '../src/data/inputBindingLabels.js';

const failures = [];
function check(name, fn) {
  try { fn(); console.log(`ok   ${name}`); } catch (err) { failures.push(name); console.error(`FAIL ${name}\n     ${err.message}`); }
}

function installDomHarness() {
  const documentListeners = new Map();
  globalThis.document = {
    activeElement: null,
    body: { tagName: 'BODY', isContentEditable: false },
    addEventListener(type, fn) {
      if (!documentListeners.has(type)) documentListeners.set(type, new Set());
      documentListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { documentListeners.get(type)?.delete(fn); },
  };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  return documentListeners;
}

function press(listeners, key, code, { repeat = false } = {}) {
  const event = {
    key,
    code: code || ('Key' + String(key).toUpperCase()),
    repeat,
    target: globalThis.document.body,
    defaultPrevented: false,
    propagationStopped: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.cancelBubble = this.propagationStopped = true; },
  };
  const handlers = listeners.get('keydown');
  assert.ok(handlers?.size, 'UI input should register a keydown listener');
  for (const handler of handlers) handler(event);
  return event;
}

/** Player next to a dockable station (in range) or far from one (out of range). */
function makeHarness({ inRange }) {
  const listeners = installDomHarness();
  const player = { id: 'player', alive: true, type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
  const station = {
    id: 'station_1', alive: true, type: 'station',
    pos: inRange ? { x: 20, z: 0 } : { x: 9000, z: 0 },
    radius: 40,
    data: { stationId: 'station_helios', name: 'Helios Station', dockable: true },
  };
  const events = [];
  const state = {
    mode: 'flight',
    ui: { screenStack: [], docked: false },
    playerId: 'player',
    player: { credits: 1000, researchedNodes: [], cargo: { items: {} } },
    entities: new Map([['player', player], ['station_1', station]]),
    entityList: [player, station],
    world: { currentSectorId: 'sector_helios_prime', activeSector: { stations: [station] } },
  };
  // A real (tiny) bus: `dockInRange` is driven by a `dock:range` EVENT from physics, not derived from
  // entity positions, so the harness has to be able to deliver it.
  const handlers = new Map();
  const bus = {
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, new Set());
      handlers.get(name).add(fn);
      return () => handlers.get(name).delete(fn);
    },
    emit(name, payload) {
      events.push({ name, payload });
      for (const fn of handlers.get(name) || []) fn(payload);
    },
  };
  const ctx = { state, bus, gamepad: null, registry: { get() { return null; } } };
  const screenManager = {
    isOpen() { return state.ui.screenStack.length > 0; },
    hasScreen() { return true },
    pushScreen(id) { state.ui.screenStack.push(id); },
    getActiveScreenDef() { return state.ui.screenStack.length ? { id: state.ui.screenStack.at(-1) } : null; },
    popScreen() { state.ui.screenStack.pop(); },
  };
  const input = createUiInput(ctx, screenManager);
  // Physics publishes the dock prompt; replay it so the UI owner's dockInRange reflects the fixture.
  bus.emit('dock:range', { stationId: 'station_helios', inRange });
  return { listeners, events, state, input, bus, station };
}

check('the shipped flight schemes leave the interaction key to the UI', () => {
  const schemes = Object.entries(DEFAULTS.SCHEMES);
  assert.ok(schemes.length > 0);
  for (const [name, table] of schemes) {
    for (const [action, codes] of Object.entries(table)) {
      assert.ok(!codes.includes(BINDINGS.dock.code), name + '.' + action + ' overlaps dock');
    }
  }
});

check('docking in range stops propagation so the dock key cannot also fly the ship', () => {
  const h = makeHarness({ inRange: true });
  const ev = press(h.listeners, BINDINGS.dock.label, BINDINGS.dock.code);
  assert.equal(ev.defaultPrevented, true, 'dock key should be UI-owned while a dock prompt is live');
  assert.equal(ev.propagationStopped, true,
    'dock key must stop propagation — preventDefault alone does not keep the window-level flight adapter from strafing');
  h.input.dispose();
});

check('Enter, the secondary dock trigger, is suppressed the same way', () => {
  const h = makeHarness({ inRange: true });
  const ev = press(h.listeners, 'Enter', 'Enter');
  assert.equal(ev.propagationStopped, true, 'the secondary dock trigger must not leak to gameplay either');
  h.input.dispose();
});

check('interact outside dock range flies to the offered berth without remotely docking', () => {
  const h = makeHarness({ inRange: false });
  const ev = press(h.listeners, BINDINGS.dock.label, BINDINGS.dock.code);
  assert.ok(ev.defaultPrevented && ev.propagationStopped);
  const routes = h.events.filter(event => event.name === 'ui:setCourse');
  assert.equal(routes.length, 1);
  assert.equal(routes[0].payload.targetEntityId, h.station.id);
  assert.equal(routes[0].payload.berthAutopilot, true);
  assert.ok(!h.events.some(event => event.name === 'dock:attempt' || event.name === 'dock:docked'));
  h.input.dispose();
});

check('without a berth or another interaction the key falls through', () => {
  const h = makeHarness({ inRange: false });
  h.state.entities.delete(h.station.id);
  h.state.entityList.pop();
  h.state.world.activeSector.stations.length = 0;
  const ev = press(h.listeners, BINDINGS.dock.label, BINDINGS.dock.code);
  assert.equal(ev.defaultPrevented, false, 'away from a dock the key must reach normal flight input');
  assert.equal(ev.propagationStopped, false, 'away from a dock the key must not be swallowed');
  h.input.dispose();
});

check('holding interact into dock range requires a fresh press before docking', () => {
  const h = makeHarness({ inRange: false });
  press(h.listeners, BINDINGS.dock.label, BINDINGS.dock.code);
  h.station.pos.x = 20;
  h.bus.emit('dock:range', { stationId: 'station_helios', inRange: true });
  const repeated = press(h.listeners, BINDINGS.dock.label, BINDINGS.dock.code, { repeat: true });
  assert.equal(h.events.filter((event) => event.name === 'dock:attempt').length, 0,
    'keyboard repeat from a held key must not become a newly available dock command');
  assert.equal(repeated.propagationStopped, false, 'a held flight action should remain available to flight input');
  press(h.listeners, BINDINGS.dock.label, BINDINGS.dock.code);
  assert.equal(h.events.filter((event) => event.name === 'dock:docked').length, 1,
    'releasing and pressing the dock key should still dock');
  h.input.dispose();
});

check('Enter also requires a fresh press to issue a dock command', () => {
  const h = makeHarness({ inRange: true });
  press(h.listeners, 'Enter', 'Enter', { repeat: true });
  assert.equal(h.events.filter((event) => event.name === 'dock:attempt').length, 0,
    'holding Enter must not repeat a newly available dock command');
  press(h.listeners, 'Enter', 'Enter');
  assert.equal(h.events.filter((event) => event.name === 'dock:docked').length, 1);
  h.input.dispose();
});

check('holding the docking key through the station transition cannot immediately undock', () => {
  const h = makeHarness({ inRange: true });
  press(h.listeners, BINDINGS.dock.label, BINDINGS.dock.code);
  assert.equal(h.events.filter((event) => event.name === 'dock:docked').length, 1);
  // uiRoot owns this transition in the browser; model its committed result before the next keydown.
  h.state.ui.docked = true;
  h.state.ui.screenStack.push('station');
  const repeated = press(h.listeners, BINDINGS.dock.label, BINDINGS.dock.code, { repeat: true });
  assert.equal(h.events.filter((event) => event.name === 'dock:undocked').length, 0,
    'the same held docking press must not become an undock after the station opens');
  assert.equal(repeated.propagationStopped, true, 'the station must keep owning repeated keys');
  assert.equal(repeated.defaultPrevented, true, 'repeat must not activate a focused station control');
  press(h.listeners, BINDINGS.dock.label, BINDINGS.dock.code);
  assert.equal(h.events.filter((event) => event.name === 'dock:undocked').length, 1,
    'a fresh station interact press should still undock');
  h.input.dispose();
});

if (failures.length) {
  console.error(`\nFAIL check:dock-key-exclusivity — ${failures.length} failing group(s)`);
  process.exit(1);
}
console.log('\nPASS check:dock-key-exclusivity');
