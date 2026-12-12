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
    assert.equal(bus.events.some((e) => e.name === 'game:new'), false, 'the door opens the setup screen; it never launches by itself');
    return bus.events.some((e) => e.name === 'ui:pushScreen' && e.payload?.id === 'crucible');
  };
  assert.equal(await press(undefined, undefined), true, 'an undefined mode does not block the door');
  assert.equal(await press('menu', 'paused'), true, 'the shown title mode wins over a lagged paused state copy');
  assert.equal(await press('flight', 'menu'), false, 'a non-menu shown mode blocks the door');
  assert.equal(await press(undefined, 'flight'), false, 'a non-menu state mode blocks when nothing is shown yet');
});

test('the Swarm door opens the setup screen and frees itself at once (no launch latch)', async () => {
  const { mainMenuScreen } = await import('../src/ui/screens/mainMenu.js');
  memoryStorage();
  const bus = liveBus();
  const host = Object.create(mainMenuScreen);
  host._swarmDoorBusy = false;
  await host._playSwarm({ bus, screenManager: { mode: () => 'menu' }, state: { mode: 'menu' } });
  assert.ok(bus.events.some((e) => e.name === 'ui:pushScreen' && e.payload?.id === 'crucible'), 'the press opens the Crucible setup screen');
  assert.equal(bus.events.some((e) => e.name === 'game:new'), false, 'the door itself never launches a run');
  assert.equal(host._swarmDoorBusy, false, 'the door is free again: the setup screen owns the launch from here');
});

test('the wager popup shows at Launch: seeded with the setup picks, Fly resolves them, no Ship and room button', async (t) => {
  const { openSwarmRunCard } = await import('../src/ui/screens/mainMenu.js');
  const dom = installDom();
  t.after(() => dom.restore());
  dom.document.addEventListener = () => {};
  dom.document.removeEventListener = () => {};
  const seeded = SWARM_THREATS[0].id;
  const answerPromise = openSwarmRunCard(SWARM_THREATS, [seeded]);
  let fly = null;
  for (let i = 0; i < 20 && !fly; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    fly = dom.document.querySelector('#sf-confirm-root .sf-confirm__ok');
  }
  assert.ok(fly, 'the wager popup mounted its Fly key');
  const seededChip = dom.document.querySelector('.sf-swarm-card__threat');
  assert.equal(seededChip.dataset.threat, seeded, 'the first chip is the seeded Threat');
  assert.equal(seededChip.getAttribute('aria-checked'), 'true', 'the popup starts from the setup screen picks');
  assert.match(seededChip.textContent || '', /Bounty/, 'the chip names the credit it pays more of');
  const total = dom.document.querySelector('.sf-swarm-card__total');
  assert.ok(total && (total.textContent || '').includes('×1.25'), 'the popup totals the stacked banked Bounty in plain numbers');
  assert.equal(dom.document.querySelector('.sf-swarm-card__more'), null, 'no button prompts toward a screen the player already visited');
  const { confirmGamepadNav, confirmGamepadAccept } = await import('../src/ui/confirm.js');
  fly.focus();
  assert.equal(confirmGamepadNav('right'), true);
  assert.equal(dom.document.activeElement, seededChip);
  assert.equal(confirmGamepadAccept(), true);
  assert.equal(seededChip.getAttribute('aria-checked'), 'false');
  confirmGamepadAccept();
  assert.equal(seededChip.getAttribute('aria-checked'), 'true');
  confirmGamepadNav('left');
  assert.equal(dom.document.activeElement, fly);
  confirmGamepadAccept();
  const answer = await answerPromise;
  assert.deepEqual(answer, { play: true, threats: [seeded] }, 'Fly launches with the wager as shown');
});

test('a second Swarm press while the door is busy does not open the setup twice', async () => {
  const { mainMenuScreen } = await import('../src/ui/screens/mainMenu.js');
  memoryStorage();
  const bus = liveBus();
  const host = Object.create(mainMenuScreen);
  host._swarmDoorBusy = false;
  const ctx = { bus, screenManager: { mode: () => 'menu' }, state: { mode: 'menu' } };
  const first = host._playSwarm(ctx);
  const second = host._playSwarm(ctx);
  await Promise.all([first, second]);
  const opens = bus.events.filter((e) => e.name === 'ui:pushScreen' && e.payload?.id === 'crucible');
  assert.equal(opens.length, 1, 'the busy press is a no-op');
  assert.equal(host._swarmDoorBusy, false, 'the door frees itself after the press');
});
