import assert from 'node:assert/strict';
import test from 'node:test';
import {
  lastCrucibleSetup, clearCrucibleSetup, swarmRunsStarted, requestCrucibleRun, swarmPlaySetup,
} from '../src/ui/crucibleLaunch.js';
import {
  loadCrucibleMeta, saveCrucibleMeta, settleCrucibleRun, useCrucibleMetaStorage,
} from '../src/systems/survivalRecords.js';
import { SWARM_THREATS } from '../src/data/swarmThreats.js';
import { createGameState } from '../src/core/gameState.js';
import { mainMenuScreen } from '../src/ui/screens/mainMenu.js';
import { crucibleScreen } from '../src/ui/screens/crucible.js';
import { installDom } from './helpers/mini-dom.mjs';

function memoryStorage() {
  clearCrucibleSetup();
  const map = new Map();
  globalThis.localStorage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
  // The pilot profile has its own reader: point it at this shim, or runs leak between tests.
  useCrucibleMetaStorage(globalThis.localStorage);
}
function recordingBus() {
  const events = [];
  return { events, emit(name, payload) { events.push({ name, payload }); }, on() { return () => {}; } };
}
// The doors subscribe for the life of a press, so a test bus needs real listeners.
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

// Wait by time, not by loop turns: a zero-delay turn is ~1 ms on Linux and ~15 ms on Windows,
// so a fixed count gave the Launch path sixteen times less time on GitHub than here.
async function waitFor(fn, budgetMs = 10000) {
  const deadline = Date.now() + budgetMs;
  do {
    const value = fn();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 0));
  } while (Date.now() < deadline);
  return null;
}

// Mount the real Crucible setup screen under mini-dom with the node shims the other door tests use.
function mountSetupRoute(t) {
  memoryStorage();
  const dom = installDom();
  const { document } = dom;
  document.addEventListener = (...args) => document.body.addEventListener(...args);
  document.removeEventListener = (...args) => document.body.removeEventListener(...args);
  const createElement = document.createElement.bind(document);
  document.createElement = (tag) => {
    const node = createElement(tag);
    node.append = (...children) => {
      for (const child of children) {
        node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
      }
    };
    node.prepend = (child) => node.insertBefore(child, node.firstChild);
    node.removeChild = (child) => {
      node.childNodes.splice(node.childNodes.indexOf(child), 1);
      child.parentNode = null;
      return child;
    };
    node.replaceChild = (child, previous) => { previous.replaceWith(child); return previous; };
    node.replaceChildren = (...children) => {
      for (const child of [...node.childNodes]) node.removeChild(child);
      node.append(...children);
    };
    return node;
  };
  const root = document.createElement('div');
  document.body.appendChild(root);
  const bus = liveBus();
  const ctx = { bus, state: createGameState(4242), registry: { get: () => null } };
  const menu = Object.create(mainMenuScreen);
  menu._swarmDoorBusy = false;
  const screen = Object.create(crucibleScreen);
  t.after(() => {
    try { screen.dispose?.(); } catch { /* best-effort */ }
    dom.restore();
    clearCrucibleSetup();
  });
  return { document, root, bus, ctx, menu, screen };
}

test('the title Swarm door opens setup, and its Launch shows the wager popup before the run starts', async (t) => {
  const { document, root, bus, ctx, menu, screen } = mountSetupRoute(t);
  assert.equal(swarmRunsStarted(), 0);
  await menu._playSwarm(ctx);
  assert.ok(bus.events.some((e) => e.name === 'ui:pushScreen' && e.payload?.id === 'crucible'),
    'the title door opens the Crucible setup screen');
  assert.equal(bus.events.some((e) => e.name === 'game:new'), false, 'the title door never launches by itself');
  assert.equal(menu._swarmDoorBusy, false, 'the door frees itself once the setup screen opens');

  screen.mount(root, ctx);
  root.querySelector('.orr-prep-continue').click();
  assert.equal(root.dataset.prepStep, '1');
  const launch = root.querySelector('.sf-swarm-enter-key');
  assert.ok(launch, 'the setup screen has its Launch key');
  launch.click();
  const fly = await waitFor(() => document.querySelector('#sf-confirm-root .sf-confirm__ok'));
  assert.ok(fly, 'the wager popup opens at Launch');
  assert.equal(document.querySelector('#sf-confirm-root #sf-confirm-title')?.textContent, 'Raise the stakes?');
  assert.equal(bus.events.some((e) => e.name === 'game:new'), false, 'nothing launches until Fly');
  fly.click();
  const sent = await waitFor(() => bus.events.find((e) => e.name === 'game:new'));
  assert.ok(sent, 'Fly emits the ordinary new-game request');
  const setup = lastCrucibleSetup();
  assert.equal(setup.arenaId, 'helios_core');
  assert.equal(setup.wave, 1);
  assert.equal(setup.swarmThreats, undefined);
  assert.equal(loadCrucibleMeta().runsStarted, 1, 'the live launch counts once');
});

test('a setup Threat pick seeds the wager popup and rides the launch after Fly', async (t) => {
  const { document, root, bus, ctx, menu, screen } = mountSetupRoute(t);
  await menu._playSwarm(ctx);
  screen.mount(root, ctx);
  const seeded = SWARM_THREATS[0].id;
  const tile = [...root.querySelectorAll('.sf-crd-threat')].find((node) => node.dataset.threatId === seeded);
  assert.ok(tile, 'the setup screen offers the Threat');
  tile.click();
  root.querySelector('.orr-prep-continue').click();
  root.querySelector('.sf-swarm-enter-key').click();
  const fly = await waitFor(() => document.querySelector('#sf-confirm-root .sf-confirm__ok'));
  assert.ok(fly, 'the wager popup opened at Launch');
  const chip = [...document.querySelectorAll('.sf-swarm-card__threat')].find((node) => node.dataset.threat === seeded);
  assert.ok(chip, 'the popup shows the Threat chips');
  assert.equal(chip.getAttribute('aria-checked'), 'true', 'the popup opens seeded with the setup pick');
  fly.click();
  const sent = await waitFor(() => bus.events.find((e) => e.name === 'game:new'));
  assert.ok(sent, 'Fly starts the run');
  assert.deepEqual(lastCrucibleSetup().swarmThreats, [seeded], 'the wager travelled on the launch');
  assert.equal(loadCrucibleMeta().runsStarted, 1);
});

test('an old save that already played counts as started, and every launch counts once', () => {
  memoryStorage();
  const meta = loadCrucibleMeta();
  meta.records.lifetime = { ...(meta.records.lifetime || {}), runs: 3, deepestWave: 4 };
  delete meta.runsStarted;
  saveCrucibleMeta(meta);
  assert.equal(swarmRunsStarted(), 3);
  memoryStorage();
  const setup = swarmPlaySetup();
  assert.equal(requestCrucibleRun(recordingBus(), setup, 'swarm'), true);
  assert.equal(swarmRunsStarted(), 1);
});

test('the worker settling a run against its boot-time copy cannot reset the pilot to new', () => {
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
  assert.equal(requestCrucibleRun(recordingBus(), swarmPlaySetup(), 'swarm'), true);
  assert.equal(swarmRunsStarted(), 1);
  const result = {
    outcome: 'defeat', seed: 11, ruleset: 'swarm', arenaId: 'helios_core', wave: 2, deepestWave: 2, wavesCleared: 1,
    highestRoundEntered: 2, lastRoundCleared: 1, roundThreatBudget: 100, roundThreatResolved: 50, score: 500, credits: 10, bestChain: 2,
  };
  const settled = settleCrucibleRun({ result, run: { kind: 'survival', ruleset: 'swarm', seed: 11, arenaId: 'helios_core' }, storage: workerStorage });
  assert.ok(settled, 'the worker settled the run');
  // The relay writes the worker's copy over main's, counter and all.
  mainStorage.setItem('sf.save.crucible_meta', workerStorage.getItem('sf.save.crucible_meta'));
  assert.equal(loadCrucibleMeta().runsStarted, 0, 'the relay really did reset the counter');
  assert.equal(swarmRunsStarted(), 1, 'the settled run still marks the pilot as started');
});

test('the Swarm door guard reads the mode the screen manager shows and never blocks on an unknown one', async () => {
  const { mainMenuScreen: menu } = await import('../src/ui/screens/mainMenu.js');
  const press = async (managerMode, stateMode) => {
    memoryStorage();
    const bus = liveBus();
    const host = Object.create(menu);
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
  const { mainMenuScreen: menu } = await import('../src/ui/screens/mainMenu.js');
  memoryStorage();
  const bus = liveBus();
  const host = Object.create(menu);
  host._swarmDoorBusy = false;
  await host._playSwarm({ bus, screenManager: { mode: () => 'menu' }, state: { mode: 'menu' } });
  assert.ok(bus.events.some((e) => e.name === 'ui:pushScreen' && e.payload?.id === 'crucible'), 'the press opens the Crucible setup screen');
  assert.equal(bus.events.some((e) => e.name === 'game:new'), false, 'the door itself never launches a run');
  assert.equal(host._swarmDoorBusy, false, 'the door is free again: the setup screen owns the launch from here');
  assert.equal(host._swarmDoorLatch, undefined, 'no launch latch is kept on the menu');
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
  assert.match(seededChip.textContent || '', /Thick Pack/, 'the chip names the Threat');
  assert.match(seededChip.textContent || '', /35% more enemies/, 'the chip says what the Threat does');
  assert.doesNotMatch(seededChip.textContent || '', /Bounty/, 'no bounty number on the popup chip');
  const total = dom.document.querySelector('.sf-swarm-card__total');
  assert.equal(total, null, 'the popup no longer totals the stacked banked Bounty');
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

test('a second Swarm press after the door opened does not open the setup twice', async () => {
  const { mainMenuScreen: menu } = await import('../src/ui/screens/mainMenu.js');
  memoryStorage();
  const bus = liveBus();
  let shownMode = 'menu';
  bus.on('ui:pushScreen', (payload) => { if (payload?.id === 'crucible') shownMode = 'crucible'; });
  const host = Object.create(menu);
  const ctx = { bus, screenManager: { mode: () => shownMode }, state: { mode: 'menu' } };
  host._playSwarm(ctx);
  host._playSwarm(ctx);
  const opens = bus.events.filter((e) => e.name === 'ui:pushScreen' && e.payload?.id === 'crucible');
  assert.equal(opens.length, 1, 'the second press is a no-op once the setup is shown');
});

test('a dare taken off Kiln’s slip in the popup rides the launch', async (t) => {
  const { document, root, bus, ctx, menu, screen } = mountSetupRoute(t);
  await menu._playSwarm(ctx);
  screen.mount(root, ctx);
  root.querySelector('.orr-prep-continue').click();
  root.querySelector('.sf-swarm-enter-key').click();
  const fly = await waitFor(() => document.querySelector('#sf-confirm-root .sf-confirm__ok'));
  const chip = document.querySelector('#sf-confirm-root .sf-swarm-card__dares .sf-swarm-card__threat');
  assert.ok(chip, 'the popup offers a dare');
  chip.click();
  fly.click();
  const sent = await waitFor(() => bus.events.find((e) => e.name === 'game:new'));
  assert.ok(sent);
  assert.deepEqual(lastCrucibleSetup().swarmTerms, { dare: chip.dataset.dare });
  assert.match(JSON.stringify(sent.payload), new RegExp(`"dare":"${chip.dataset.dare}"`));
});
