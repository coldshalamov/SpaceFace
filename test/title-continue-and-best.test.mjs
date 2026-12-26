// Title Continue and Swarm-best badge: the newest save shell must not hide an older
// campaign, a provisional (pre-registry) Continue must hand off 'latest' so the save
// owner's fallback can skip an unreadable slot, and returning to the title rereads
// the settled Swarm best.
import assert from 'node:assert/strict';
import test from 'node:test';

import { mainMenuScreen, latestContinueSave } from '../src/ui/screens/mainMenu.js';
import {
  resetCrucibleMetaForTests, settleCrucibleRun, useCrucibleMetaStorage,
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

function pressContinue(ctx, slots) {
  const events = [];
  const screen = Object.create(mainMenuScreen);
  screen._showContinueFade = () => events.push({ name: 'fade' });
  // f82249d49e/e288503e84: Continue reads the newest save where the menu keeps it —
  // _render stamps _latestSave from the title's cards, and _pick hands that slot off.
  // Mirror the continue-one-rule harness: render derives the latest from these slots.
  const cards = Object.fromEntries(slots.map((c) => [c.slot, c]));
  screen._render = () => { screen._latestSave = latestContinueSave(cards); };
  screen._pick({ ...ctx, bus: { emit: (name, payload) => events.push({ name, payload }) } }, 'continue');
  return events;
}

const OLDER = { slot: '1', savedAt: '2026-10-15T10:00:00.000Z', playtimeS: 3600, sectorName: 'Helios Belt' };
const SHELL = { slot: '2', savedAt: '2026-10-16T10:00:00.000Z', playtimeS: 2 };

test('Continue targets the newest saved slot even when playtime is short', () => {
  const events = pressContinue({ registry: null }, [OLDER, SHELL]);
  assert.deepEqual(events, [
    { name: 'fade' }, { name: 'game:load', payload: { slot: '2', savedAt: SHELL.savedAt, continued: true } },
  ], 'the newest saved slot is offered');
});

test('Continue always hands the exact displayed slot, registry or not (one rule: newest with real progress; see continue-one-rule.test.mjs)', (t) => {
  storageFor(t, {
    'sf.save.index': JSON.stringify({
      auto: { savedAt: '2026-10-16T10:00:00.000Z', playtimeS: 4000 },
      1: { savedAt: '2026-10-15T10:00:00.000Z', playtimeS: 3600 },
    }),
  });
  const slots = [
    { slot: 'auto', savedAt: '2026-10-16T10:00:00.000Z', playtimeS: 4000 },
    { slot: '1', savedAt: '2026-10-15T10:00:00.000Z', playtimeS: 3600 },
  ];
  const want = [{ name: 'fade' }, { name: 'game:load', payload: { slot: 'auto', savedAt: '2026-10-16T10:00:00.000Z', continued: true } }];
  assert.deepEqual(pressContinue({ registry: null }, slots), want);
  assert.deepEqual(pressContinue({ registry: { get: () => ({ name: 'save' }) } }, slots), want);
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
    node.style.removeProperty = (prop) => { delete node.style[prop]; };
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
    settleCrucibleRun({ storage: metaStorage, run: { ruleset: 'swarm', seed: wave, telemetry: {} },
      result: { outcome: 'defeat', ruleset: 'swarm', seed: wave, deepestWave: wave, score: wave,
        bestChain: wave, buildName: 'Rope and cannon' } });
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
  assert.equal(status(), 'Best round 3 · Best combo 3 · Best build Rope and cannon · Runs 1', 'the mount paint shows the settled record');

  // A later run settles a deeper best while the title is hidden; showing it again rereads.
  // The manager delivers onHide when the title is covered and one onShow per showing
  // (29684e7337 FX-52: a repeat onShow while shown only re-renders), so hide first.
  settleBest(7);
  mainMenuScreen.onHide();
  mainMenuScreen.onShow(ctx);
  await flushBadge();
  assert.equal(status(), 'Best round 7 · Best combo 7 · Best build Rope and cannon · Runs 2', 'the cached title shows the new best right after Run Over');
});
