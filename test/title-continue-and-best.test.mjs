// Title Continue and Swarm-best badge: the newest save shell must not hide an older
// campaign, a provisional (pre-registry) Continue must hand off 'latest' so the save
// owner's fallback can skip an unreadable slot, and returning to the title rereads
// the settled Swarm best.
import assert from 'node:assert/strict';
import test from 'node:test';

import { mainMenuScreen } from '../src/ui/screens/mainMenu.js';
import {
  emptyCrucibleProfile, resetCrucibleMetaForTests, saveCrucibleMeta, useCrucibleMetaStorage,
} from '../src/systems/survivalRecords.js';
import { installDom } from './helpers/mini-dom.mjs';

function storageFor(t, entries = {}) {
  const before = globalThis.localStorage;
  const values = new Map(Object.entries(entries));
  globalThis.localStorage = {
    get length() { return values.size; },
    key: i => [...values.keys()][i] ?? null,
    getItem: k => values.get(String(k)) ?? null,
    setItem: (k, v) => values.set(String(k), String(v)),
    removeItem: k => values.delete(String(k)),
  };
  t.after(() => {
    if (before === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = before;
  });
  return globalThis.localStorage;
}

function pressContinue(ctx) {
  const events = [];
  const screen = Object.create(mainMenuScreen);
  screen._latestSave = undefined;
  screen._showContinueFade = () => events.push({ name: 'fade' });
  screen._render = () => {};
  screen._pick({ ...ctx, bus: { emit: (name, payload) => events.push({ name, payload }) } }, 'continue');
  return events;
}

const OLDER = { slot: '1', savedAt: '2026-10-15T10:00:00.000Z', playtimeS: 3600, sectorName: 'Helios Belt' };
const SHELL = { slot: '2', savedAt: '2026-10-16T10:00:00.000Z', playtimeS: 2 };

test('Continue targets the older save with real progress when the newest slot is a fresh shell', () => {
  const sys = { name: 'save', listSlotsIndexCards: () => [OLDER, SHELL] };
  const events = pressContinue({ registry: { get: () => sys } });
  assert.deepEqual(events, [
    { name: 'fade' }, { name: 'game:load', payload: { slot: '1' } },
  ], 'the under-five-seconds shell does not hide the older campaign');
});

test('a provisional Continue (no save registry yet) hands off latest; a settled one hands the exact slot', (t) => {
  storageFor(t, {
    'sf.save.index': JSON.stringify({
      auto: { savedAt: '2026-10-16T10:00:00.000Z', playtimeS: 4000 },
      1: { savedAt: '2026-10-15T10:00:00.000Z', playtimeS: 3600 },
    }),
  });
  const provisional = pressContinue({ registry: null });
  assert.deepEqual(provisional, [
    { name: 'fade' }, { name: 'game:load', payload: { slot: 'latest' } },
  ], 'before the registry exists, latest lets the save owner skip an unreadable newest slot');
  const settled = pressContinue({ registry: { get: () => ({ name: 'save' }) } });
  assert.deepEqual(settled, [
    { name: 'fade' }, { name: 'game:load', payload: { slot: 'auto' } },
  ], 'with the registry live, Continue hands over the displayed slot exactly');
});

// The title-door-ladder harness: mini-dom plus the dataset/layout shims the mount needs.
function giveLayout(doc) {
  const create = doc.createElement;
  doc.createElement = (tag) => {
    const node = create(tag);
    node.dataset = new Proxy({}, {
      set(target, prop, value) {
        target[prop] = value;
        node.attributes['data-' + String(prop).replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())] = String(value);
        return true;
      },
    });
    node.style.removeProperty = () => { delete node.style[name]; };
    node.getClientRects = () => {
      for (let n = node; n && n.nodeType === 1; n = n.parentNode) if (n.hasAttribute('hidden')) return [];
      return [{}];
    };
    return node;
  };
}

async function flushBadge() {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

test('returning to the title rereads the settled Swarm best onto the door', async (t) => {
  const values = new Map();
  const metaStorage = {
    getItem: k => values.get(String(k)) ?? null,
    setItem: (k, v) => values.set(String(k), String(v)),
    removeItem: k => values.delete(String(k)),
  };
  useCrucibleMetaStorage(metaStorage);
  const dom = installDom();
  giveLayout(dom.document);
  const savedWindow = globalThis.window;
  globalThis.window = {
    addEventListener() {}, removeEventListener() {}, innerWidth: 1600, innerHeight: 900,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  dom.document.addEventListener = () => {};
  dom.document.removeEventListener = () => {};
  t.after(() => {
    mainMenuScreen.onHide();
    mainMenuScreen.dispose();
    dom.restore();
    globalThis.window = savedWindow;
    resetCrucibleMetaForTests();
  });

  // The settled record, through the same writer a finished run settles with.
  const settleBest = (wave) => {
    const profile = emptyCrucibleProfile();
    profile.records.lifetime = {
      runs: 1, victories: 0, defeats: 1, aborted: 0, deepestWave: wave, bestScore: 0, bestKills: 0, bestWinTimeS: null,
    };
    assert.equal(saveCrucibleMeta(profile, metaStorage), true);
  };

  settleBest(3);
  const listeners = new Map();
  const manager = {
    hasScreen: () => true,
    pushScreen() {},
    syncVisibility() {},
  };
  const ctx = {
    screenManager: manager,
    state: { mode: 'menu', settings: {} },
    registry: { get: () => null },
    bus: {
      emit(name, payload) { for (const fn of listeners.get(name) || []) fn(payload); },
      on(name, fn) {
        if (!listeners.has(name)) listeners.set(name, []);
        listeners.get(name).push(fn);
        return () => {};
      },
    },
  };
  const root = dom.document.createElement('div');
  dom.document.body.appendChild(root);
  mainMenuScreen.mount(root, ctx);
  mainMenuScreen.onShow(ctx);
  await flushBadge();
  const status = () => {
    const swarm = root.querySelector('[data-action="swarm"]');
    const el = swarm && swarm.querySelector('.of-door__status');
    return el ? el.textContent : null;
  };
  assert.equal(status(), 'Best: round 3', 'the mount paint shows the settled best');

  // A later run settles a deeper best while the title is hidden; showing it again rereads.
  settleBest(7);
  mainMenuScreen.onShow(ctx);
  await flushBadge();
  assert.equal(status(), 'Best: round 7', 'the cached title shows the new best right after Run Over');
});
