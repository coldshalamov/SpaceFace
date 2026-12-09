// Leave-page guard: a stray Back/swipe or tab close must not silently end a
// live browser Swarm run. Runs are activated through the real producer
// (runSession.begin via the bus, as sandboxSetup/runReset drive it), never by
// hand-setting run fields; simTime only advances the clock the guard reads.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createLeaveGuard } from '../src/core/leaveGuard.js';
import { runSession } from '../src/systems/runSession.js';

function fakeWindow({ shell = false } = {}) {
  const listeners = new Map();
  const historyCalls = [];
  let backCalls = 0;
  let intervalFn = null;
  const win = {
    spacefaceShell: shell ? {} : undefined,
    location: { href: 'https://example.test/game' },
    history: {
      replaceState(state, title, url) { historyCalls.push(['replaceState', state, url]); },
      pushState(state, title, url) { historyCalls.push(['pushState', state, url]); },
      back() { backCalls += 1; },
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    setInterval(fn) { intervalFn = fn; return 1; },
    clearInterval() { intervalFn = null; },
  };
  return {
    win,
    historyCalls,
    backCalls: () => backCalls,
    listenerCount: (type) => listeners.get(type)?.size || 0,
    hasInterval: () => intervalFn != null,
    // One poll of the guard's observer timer, as the page would run it.
    tick() { if (intervalFn) intervalFn(); },
    dispatch(type, event) {
      for (const fn of [...(listeners.get(type) || [])]) fn(event);
    },
  };
}

function boot({ shell = false } = {}) {
  const state = createGameState(7);
  const bus = createBus();
  runSession.init({ state, bus });
  const fake = fakeWindow({ shell });
  const guard = createLeaveGuard({ win: fake.win, getState: () => state });
  return { state, bus, guard, ...fake };
}

function unloadEvent() {
  return {
    defaultPrevented: false,
    returnValue: undefined,
    preventDefault() { this.defaultPrevented = true; },
  };
}

const SENTINEL = { __sfLeaveGuardSentinel: 1 };

test('install stamps a sentinel and listens; dispose removes both', () => {
  const h = boot();
  assert.equal(h.listenerCount('beforeunload'), 1);
  assert.equal(h.listenerCount('popstate'), 1);
  assert.equal(h.hasInterval(), true);
  assert.equal(h.historyCalls.filter(([op]) => op === 'replaceState').length, 1);
  assert.equal(h.historyCalls.filter(([op]) => op === 'pushState').length, 1);
  h.guard.dispose();
  assert.equal(h.listenerCount('beforeunload'), 0);
  assert.equal(h.listenerCount('popstate'), 0);
  assert.equal(h.hasInterval(), false);
  runSession.destroy();
});

test('live Swarm run in its first 10 seconds: closing is not argued with', () => {
  const h = boot();
  h.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 42 });
  assert.equal(h.state.run.phase, 'loadout');
  h.tick();
  h.state.simTime = 5;
  const event = unloadEvent();
  h.dispatch('beforeunload', event);
  assert.equal(event.defaultPrevented, false);
  assert.equal(event.returnValue, undefined);
  h.guard.dispose();
  runSession.destroy();
});

test('live Swarm run past 10 seconds: closing asks, and Back stays in the round', () => {
  const h = boot();
  h.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 42 });
  h.tick();
  h.state.simTime = 9;
  const early = unloadEvent();
  h.dispatch('beforeunload', early);
  assert.equal(early.defaultPrevented, false);

  h.state.simTime = 11;
  const late = unloadEvent();
  h.dispatch('beforeunload', late);
  assert.equal(late.defaultPrevented, true);
  assert.equal(late.returnValue, '');

  const pushesBefore = h.historyCalls.filter(([op]) => op === 'pushState').length;
  h.dispatch('popstate', { state: SENTINEL });
  assert.equal(h.historyCalls.filter(([op]) => op === 'pushState').length, pushesBefore + 1);
  assert.equal(h.backCalls(), 0);
  h.guard.dispose();
  runSession.destroy();
});

test('a second round gets its own 10-second grace (retire token keys the stamp)', () => {
  const h = boot();
  h.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 42 });
  h.tick();
  h.bus.emit('run:endRequested', { outcome: 'defeat', reason: 'hull_lost', tick: 100 });
  // Return the envelope to inactive through the owner reset, then begin anew.
  runSession.newGame();
  h.state.simTime = 600;
  h.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 43 });
  assert.equal(h.state.run.seed, 43);
  h.tick();
  h.state.simTime = 605;
  const event = unloadEvent();
  h.dispatch('beforeunload', event);
  assert.equal(event.defaultPrevented, false);
  h.guard.dispose();
  runSession.destroy();
});

test('after Run Over, closing and Back behave exactly as before', () => {
  const h = boot();
  h.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 42 });
  h.tick();
  h.state.simTime = 30;
  h.bus.emit('run:endRequested', { outcome: 'defeat', reason: 'hull_lost', tick: 100 });
  assert.equal(h.state.run.phase, 'ended');
  h.tick();
  const event = unloadEvent();
  h.dispatch('beforeunload', event);
  assert.equal(event.defaultPrevented, false);
  assert.equal(event.returnValue, undefined);

  h.dispatch('popstate', { state: SENTINEL });
  assert.equal(h.backCalls(), 1);
  // Landing on the sentinel again does not loop the step-back.
  h.dispatch('popstate', { state: SENTINEL });
  assert.equal(h.backCalls(), 1);
  h.guard.dispose();
  runSession.destroy();
});

test('Adventure is never asked and never trapped', () => {
  const h = boot();
  h.bus.emit('run:beginRequested', { kind: 'adventure', seed: 9 });
  assert.equal(h.state.run.kind, 'adventure');
  h.tick();
  h.state.simTime = 120;
  const event = unloadEvent();
  h.dispatch('beforeunload', event);
  assert.equal(event.defaultPrevented, false);
  h.dispatch('popstate', { state: SENTINEL });
  assert.equal(h.backCalls(), 1);
  assert.equal(h.historyCalls.filter(([op]) => op === 'pushState').length, 1);
  h.guard.dispose();
  runSession.destroy();
});

test('on the title (no run begun), Back steps past the sentinel once', () => {
  const h = boot();
  h.tick();
  const event = unloadEvent();
  h.dispatch('beforeunload', event);
  assert.equal(event.defaultPrevented, false);
  h.dispatch('popstate', { state: SENTINEL });
  assert.equal(h.backCalls(), 1);
  h.guard.dispose();
  runSession.destroy();
});

test('with the runtime teardown sharing the window (as in main), picking Stay keeps everything alive', () => {
  const h = boot();
  // The main-page beforeunload handler, registered after the guard exactly as
  // boot wires it: skip the one-shot runtime teardown whenever the guard's
  // prompt is going to be shown, because every handler runs before the prompt.
  let teardownCalls = 0;
  let failurePresenterDestroyed = 0;
  h.win.addEventListener('beforeunload', () => {
    if (h.guard.willPromptOnUnload()) return;
    teardownCalls += 1;
    failurePresenterDestroyed += 1;
  });
  h.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 42 });
  h.tick();
  h.state.simTime = 30;

  // Prompt shown, pilot picks Stay: teardown never ran, guard undisposed,
  // and the round is still live afterwards.
  const stayed = unloadEvent();
  h.dispatch('beforeunload', stayed);
  assert.equal(stayed.defaultPrevented, true);
  assert.equal(stayed.returnValue, '');
  assert.equal(teardownCalls, 0);
  assert.equal(failurePresenterDestroyed, 0);
  assert.equal(h.listenerCount('beforeunload'), 2);
  assert.equal(h.hasInterval(), true);
  assert.equal(h.state.run.phase, 'loadout');
  const pushesBefore = h.historyCalls.filter(([op]) => op === 'pushState').length;
  h.dispatch('popstate', { state: SENTINEL });
  assert.equal(h.historyCalls.filter(([op]) => op === 'pushState').length, pushesBefore + 1);

  // No prompt will show (run over): the confirmed-leave path tears down as before.
  h.bus.emit('run:endRequested', { outcome: 'defeat', reason: 'hull_lost', tick: 100 });
  h.tick();
  const left = unloadEvent();
  h.dispatch('beforeunload', left);
  assert.equal(left.defaultPrevented, false);
  assert.equal(teardownCalls, 1);
  assert.equal(failurePresenterDestroyed, 1);
  h.guard.dispose();
  runSession.destroy();
});

test('Electron shell present: the guard installs nothing at all', () => {
  const h = boot({ shell: true });
  assert.equal(h.listenerCount('beforeunload'), 0);
  assert.equal(h.listenerCount('popstate'), 0);
  assert.equal(h.hasInterval(), false);
  assert.equal(h.historyCalls.length, 0);
  h.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 42 });
  h.state.simTime = 60;
  const event = unloadEvent();
  h.dispatch('beforeunload', event);
  assert.equal(event.defaultPrevented, false);
  h.guard.dispose();
  runSession.destroy();
});
