import assert from 'node:assert/strict';
import test from 'node:test';
import {
  launchSwarmDoor, lastCrucibleSetup, clearCrucibleSetup, swarmDoorRoute, swarmRunsStarted, requestCrucibleRun, swarmPlaySetup,
} from '../src/ui/crucibleLaunch.js';
import { loadCrucibleMeta, saveCrucibleMeta, settleCrucibleRun } from '../src/systems/survivalRecords.js';
import { SWARM_THREATS } from '../src/data/swarmThreats.js';
import { installDom } from './helpers/mini-dom.mjs';

function memoryStorage() {
  clearCrucibleSetup();
  const map = new Map();
  globalThis.localStorage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}
function recordingBus() {
  const events = [];
  return { events, emit(name, payload) { events.push({ name, payload }); }, on() { return () => {}; } };
}
// The doors subscribe for the life of a latched press, so a test bus needs real listeners.
function liveBus() {
  const events = [];
  const listeners = new Map();
  return {
    events,
    emit(name, payload) {
      events.push({ name, payload });
      const list = listeners.get(name);
      if (list) for (const fn of [...list]) fn(payload);
    },
    on(name, fn) {
      const list = listeners.get(name) || [];
      list.push(fn);
      listeners.set(name, list);
      return () => {
        const at = list.indexOf(fn);
        if (at >= 0) list.splice(at, 1);
      };
    },
    count(name) { return (listeners.get(name) || []).length; },
  };
}

test('a fresh pilot presses Swarm and launches round 1 on the Foundry with no Threat', () => {
  memoryStorage();
  assert.equal(swarmRunsStarted(), 0);
  assert.equal(swarmDoorRoute(), 'launch');
  const bus = recordingBus();
  assert.equal(launchSwarmDoor(bus), true);
  const sent = bus.events.find((e) => e.name === 'game:new');
  assert.ok(sent, 'the press emits the ordinary new-game request');
  const setup = lastCrucibleSetup();
  assert.equal(setup.arenaId, 'helios_core');
  assert.equal(setup.wave, 1);
  assert.equal(lastCrucibleSetup().swarmThreats, undefined);
  assert.equal(loadCrucibleMeta().runsStarted, 1, 'the launch counts once');
});

test('from run 2 the door asks for the card, and the card launch carries the picked Threats', () => {
  memoryStorage();
  launchSwarmDoor(recordingBus());
  assert.equal(swarmDoorRoute(), 'card');
  const bus = recordingBus();
  assert.equal(launchSwarmDoor(bus, { threats: [SWARM_THREATS[0].id, 'not_a_threat'] }), true);
  const sent = bus.events.find((e) => e.name === 'game:new');
  assert.ok(sent);
  assert.deepEqual(lastCrucibleSetup().swarmThreats, [SWARM_THREATS[0].id]);
  assert.equal(loadCrucibleMeta().runsStarted, 2);
});

test('an old save that already played counts as started, and a boot rehearsal never counts', () => {
  memoryStorage();
  const meta = loadCrucibleMeta();
  meta.records.lifetime = { ...(meta.records.lifetime || {}), runs: 3, deepestWave: 4 };
  delete meta.runsStarted;
  saveCrucibleMeta(meta);
  assert.equal(swarmDoorRoute(), 'card');
  memoryStorage();
  const setup = swarmPlaySetup();
  requestCrucibleRun(recordingBus(), { ...setup, bootRehearsal: true }, 'swarm');
  assert.equal(swarmRunsStarted(), 0);
});

test('the worker settling a run against its boot-time copy cannot send the pilot back to the one-press launch', () => {
  memoryStorage();
  const mainStorage = globalThis.localStorage;
  // The worker seeded its own copy before the bump: explicit runsStarted 0.
  const seeded = new Map([['sf.save.crucible_meta', mainStorage.getItem('sf.save.crucible_meta') ?? '']]);
  const workerCopy = loadCrucibleMeta();
  workerCopy.runsStarted = 0;
  const workerStorage = {
    getItem: (k) => (seeded.has(k) ? seeded.get(k) : null),
    setItem: (k, v) => { seeded.set(k, String(v)); },
    removeItem: (k) => { seeded.delete(k); },
  };
  saveCrucibleMeta(workerCopy, workerStorage);
  launchSwarmDoor(recordingBus());
  assert.equal(swarmDoorRoute(), 'card');
  const result = {
    outcome: 'defeat', seed: 11, ruleset: 'swarm', arenaId: 'helios_core', wave: 2, deepestWave: 2, wavesCleared: 1,
    highestRoundEntered: 2, lastRoundCleared: 1, roundThreatBudget: 100, roundThreatResolved: 50, score: 500, credits: 10, bestChain: 2,
  };
  const settled = settleCrucibleRun({ result, run: { kind: 'survival', ruleset: 'swarm', seed: 11, arenaId: 'helios_core' }, storage: workerStorage });
  assert.ok(settled, 'the worker settled the run');
  // The relay writes the worker's copy over main's, counter and all.
  mainStorage.setItem('sf.save.crucible_meta', workerStorage.getItem('sf.save.crucible_meta'));
  assert.equal(loadCrucibleMeta().runsStarted, 0, 'the relay really did reset the counter');
  assert.equal(swarmDoorRoute(), 'card', 'the second press still gets the card');
});

test('the Swarm door guard reads the mode the screen manager shows and never blocks on an unknown one', async () => {
  const { mainMenuScreen } = await import('../src/ui/screens/mainMenu.js');
  const press = async (managerMode, stateMode) => {
    memoryStorage();
    const bus = liveBus();
    const host = Object.create(mainMenuScreen);
    host._swarmDoorBusy = false;
    await host._playSwarm({
      bus,
      screenManager: managerMode === undefined ? undefined : { mode: () => managerMode },
      state: stateMode === undefined ? {} : { mode: stateMode },
    });
    const launched = bus.events.some((e) => e.name === 'game:new');
    // A launched press holds the door for ten seconds; release it so no timer outlives the test.
    if (host._swarmDoorBusy) bus.emit('game:startFailed', { code: 'test_release' });
    return launched;
  };
  assert.equal(await press(undefined, undefined), true, 'an undefined mode does not block the door');
  assert.equal(await press('menu', 'paused'), true, 'the shown title mode wins over a lagged paused state copy');
  assert.equal(await press('flight', 'menu'), false, 'a non-menu shown mode blocks the door');
  assert.equal(await press(undefined, 'flight'), false, 'a non-menu state mode blocks when nothing is shown yet');
});

test('game:startFailed frees the Swarm door after the one-press launch', async () => {
  const { mainMenuScreen } = await import('../src/ui/screens/mainMenu.js');
  memoryStorage();
  assert.equal(swarmDoorRoute(), 'launch');
  const bus = liveBus();
  const host = Object.create(mainMenuScreen);
  host._swarmDoorBusy = false;
  await host._playSwarm({ bus, screenManager: { mode: () => 'menu' }, state: { mode: 'menu' } });
  assert.ok(bus.events.some((e) => e.name === 'game:new'), 'the press launched');
  assert.equal(host._swarmDoorBusy, true, 'the door stays latched over the loading cover');
  assert.equal(bus.count('game:startFailed'), 1, 'the failure release outlives the press');
  bus.emit('game:startFailed', { code: 'boot_failed', stage: 'boot' });
  assert.equal(host._swarmDoorBusy, false, 'a failed start frees the door at once');
  assert.equal(bus.count('game:startFailed'), 0, 'and the release lets go');
});

test('game:startFailed frees the Swarm door after the run card launches too', async (t) => {
  const { mainMenuScreen } = await import('../src/ui/screens/mainMenu.js');
  memoryStorage();
  launchSwarmDoor(recordingBus()); // the first run counts, so this press opens the run card
  assert.equal(swarmDoorRoute(), 'card');
  const dom = installDom();
  t.after(() => dom.restore());
  // The shared confirm traps focus on document; the mini DOM needs those two hooks.
  dom.document.addEventListener = () => {};
  dom.document.removeEventListener = () => {};
  const bus = liveBus();
  const host = Object.create(mainMenuScreen);
  host._swarmDoorBusy = false;
  const press = host._playSwarm({ bus, screenManager: { mode: () => 'menu' }, state: { mode: 'menu' } });
  let fly = null;
  for (let i = 0; i < 20 && !fly; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    fly = dom.document.querySelector('#sf-confirm-root .sf-confirm__ok');
  }
  assert.ok(fly, 'the run card mounted its Fly key');
  fly.click();
  await press;
  assert.ok(bus.events.some((e) => e.name === 'game:new'), 'the card launched the run');
  assert.equal(host._swarmDoorBusy, true, 'the door stays latched over the loading cover');
  assert.equal(bus.count('game:startFailed'), 1, 'the failure release outlives the card press');
  bus.emit('game:startFailed', { code: 'boot_failed', stage: 'boot' });
  assert.equal(host._swarmDoorBusy, false, 'a failed start frees the door at once');
  assert.equal(bus.count('game:startFailed'), 0, 'and the release lets go');
});

test('a stale launch timer cannot unlock a newer press', async (t) => {
  const { mainMenuScreen } = await import('../src/ui/screens/mainMenu.js');
  memoryStorage();
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  const held = [];
  // Hold the ten-second timers by hand so the first press's timer can fire late, after a newer press.
  globalThis.setTimeout = (fn, ms, ...rest) => {
    if (ms === 10000) { held.push(fn); return held.length; }
    return realSetTimeout(fn, ms, ...rest);
  };
  globalThis.clearTimeout = (id) => { if (typeof id !== 'number') realClearTimeout(id); };
  const dom = installDom();
  t.after(() => { globalThis.setTimeout = realSetTimeout; globalThis.clearTimeout = realClearTimeout; dom.restore(); });
  dom.document.addEventListener = () => {};
  dom.document.removeEventListener = () => {};
  const bus = liveBus();
  const host = Object.create(mainMenuScreen);
  host._swarmDoorBusy = false;
  const ctx = { bus, screenManager: { mode: () => 'menu' }, state: { mode: 'menu' } };
  // Press 1 launches and holds the door with a pending timer.
  await host._playSwarm(ctx);
  assert.equal(held.length, 1, 'the launch armed its release timer');
  assert.equal(host._swarmDoorBusy, true);
  // The failed start frees the door; the first press's timer is now stale.
  bus.emit('game:startFailed', { code: 'boot_failed', stage: 'boot' });
  assert.equal(host._swarmDoorBusy, false);
  // Press 2 is the run card (run 2 onward) and stays open.
  assert.equal(swarmDoorRoute(), 'card');
  const press2 = host._playSwarm(ctx);
  for (let i = 0; i < 20 && !dom.document.querySelector('#sf-confirm-root .sf-confirm__ok'); i += 1) {
    await new Promise((resolve) => realSetTimeout(resolve, 0));
  }
  assert.equal(host._swarmDoorBusy, true, 'the card press holds the door');
  held[0]();
  assert.equal(host._swarmDoorBusy, true, 'the first press timer firing late leaves the newer press busy');
  dom.document.querySelector('#sf-confirm-root .sf-confirm__ok').click();
  await press2;
  bus.emit('game:startFailed', { code: 'test_release' });
  assert.equal(host._swarmDoorBusy, false);
});
