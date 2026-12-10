import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { save } from '../src/save/saveSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { createLaneSystemFacade } from '../src/runtime/laneSystemFacades.js';
import { mainMenuScreen } from '../src/ui/screens/mainMenu.js';
import { saveLoadScreen } from '../src/ui/screens/saveLoad.js';
import { fnv1a } from '../src/save/checksum.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { fakeDom, findAll } from './helpers/fake-dom.mjs';

const LEGACY = readFileSync(new URL('./fixtures/fb-save-v01.json', import.meta.url), 'utf8');
const WHEN = '2026-10-15T10:00:00.000Z';

function currentEnvelope() {
  const prepared = save._prepareEnvelopeString(LEGACY);
  assert.equal(prepared.ok, true, 'the existing v1 fixture is playable through real migrations');
  return JSON.stringify({ fmt: 'spaceface-save', version: CURRENT_VERSION,
    savedAt: WHEN, playtimeS: 3600, data: prepared.data,
    checksum: fnv1a(JSON.stringify(prepared.data)) });
}

function storageFor(t, entries = {}) {
  const before = globalThis.localStorage;
  const values = new Map(Object.entries(entries));
  const storage = {
    get length() { return values.size; },
    key: i => [...values.keys()][i] ?? null,
    getItem: key => values.get(String(key)) ?? null,
    setItem: (key, value) => values.set(String(key), String(value)),
    removeItem: key => values.delete(String(key)),
  };
  globalThis.localStorage = storage;
  t.after(() => {
    if (before === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = before;
  });
  return storage;
}

// The persisted index omits the readable slot '1' and names the corrupt newest
// slot 'auto'. The worker's validation pass is the producer that knows better.
function staleIndexStorage(t) {
  return storageFor(t, {
    'sf.save.1': currentEnvelope(),
    'sf.save.auto': '{truncated',
    'sf.save.index': JSON.stringify({
      auto: { savedAt: '2026-10-16T10:00:00.000Z', playtimeS: 4000 },
    }),
  });
}

function saveOwner() {
  const owner = Object.create(save);
  owner._slotIndexCache = null;
  owner._restoreFrameYield = async () => {};
  owner.state = { ui: {}, mode: 'menu', save: {} };
  owner.events = [];
  owner.bus = { emit: (name, payload) => owner.events.push({ name, payload }) };
  owner._hasPlayerEntity = () => false;
  return owner;
}

async function validatedPayload(t) {
  staleIndexStorage(t);
  const owner = saveOwner();
  owner.listSlotsIndexCards(); // first paint: persisted cards, validation kicked
  await owner._slotIndexValidationInFlight?.promise;
  const receipt = owner.events.find((e) => e.name === 'save:slotsValidated');
  assert.ok(receipt, 'the validation pass emits its receipt');
  return receipt.payload;
}

function facadeCtx() {
  const ctx = { bus: createBus(),
    state: { mode: 'menu', save: { currentSlot: null }, player: { ownedShips: [] },
      settings: { accessibility: { motionReduce: true } } } };
  ctx.registry = { get: createLaneSystemFacade(ctx) };
  return ctx;
}

function publicContinue(ctx) {
  const events = [];
  const screen = Object.create(mainMenuScreen);
  screen._latestSave = undefined;
  screen._showContinueFade = () => { events.push({ name: 'fade' }); };
  screen._render = () => {};
  screen._pick({ registry: ctx.registry,
    bus: { emit: (name, payload) => events.push({ name, payload }) } }, 'continue');
  return events;
}

test('validated receipt carries the readable slot the persisted index omitted, and Continue opens it', async (t) => {
  const payload = await validatedPayload(t);
  assert.deepEqual(Object.keys(payload.slots || {}), ['1'],
    'the receipt names only the slot whose bytes validated');

  const ctx = facadeCtx();
  const facade = ctx.registry.get('save');
  assert.equal(typeof facade.validatedSlotCards, 'function', 'the save facade exposes the validated cards');
  assert.equal(facade.validatedSlotCards(), null, 'before validation the facade has no validated map (first paint stays persisted)');

  ctx.bus.emit('save:slotsValidated', payload);
  assert.deepEqual(Object.keys(ctx.registry.get('save').validatedSlotCards()), ['1']);
  assert.deepEqual(publicContinue(ctx), [
    { name: 'fade' }, { name: 'game:load', payload: { slot: '1' } },
  ], 'Continue skips the unreadable newest slot for the newest readable one');
});

// Extend the fake DOM with the tree operations the Load screen mounts with.
function saveDom() {
  const doc = fakeDom(), make = doc.createElement;
  doc.createElement = (tag) => {
    const node = make(tag);
    node.remove = () => {
      if (node.parentNode) {
        const siblings = node.parentNode.children;
        siblings.splice(siblings.indexOf(node), 1);
        node.parentNode = null;
      }
    };
    const asNode = child => typeof child === 'string'
      ? Object.assign(make('#text'), { textContent: child }) : child;
    node.appendChild = child => {
      child = asNode(child); child.remove?.(); child.parentNode = node;
      node.children.push(child); return child;
    };
    node.insertBefore = (child, ref) => {
      child.remove?.(); child.parentNode = node;
      const at = node.children.indexOf(ref);
      node.children.splice(at < 0 ? node.children.length : at, 0, child); return child;
    };
    node.append = (...children) => children.forEach(child => node.appendChild(child));
    node.prepend = (...children) => children.reverse().forEach(child => node.insertBefore(asNode(child), node.firstChild));
    node.replaceChildren = (...children) => {
      for (const child of node.children) child.parentNode = null;
      node.children = []; node.append(...children);
    };
    node.insertAdjacentElement = (_where, child) => node.parentNode?.appendChild(child);
    node.removeEventListener = () => {};
    node.style.removeProperty = name => { delete node.style[name]; };
    node.querySelectorAll = selector => findAll(node, child => {
      if (child === node) return false;
      if (selector.startsWith('.')) return child.classList?.contains(selector.slice(1));
      return false;
    });
    node.querySelector = selector => node.querySelectorAll(selector)[0] || null;
    node.getContext = () => null;
    return node;
  };
  return doc;
}

test('mounted Load screen repaints from the validated cards after the receipt', async (t) => {
  const payload = await validatedPayload(t);
  const keys = ['document', 'matchMedia', 'Worker'];
  const previous = keys.map(key => Object.getOwnPropertyDescriptor(globalThis, key));
  const doc = saveDom();
  Object.assign(globalThis, { document: doc, Worker: undefined,
    matchMedia: () => ({ matches: true }) });
  const ctx = facadeCtx();
  const root = doc.createElement('div');
  t.after(() => {
    saveLoadScreen.dispose?.();
    keys.forEach((key, i) => {
      if (previous[i]) Object.defineProperty(globalThis, key, previous[i]);
      else delete globalThis[key];
    });
  });
  saveLoadScreen.mount(root, ctx);
  const rows = () => Object.fromEntries(
    findAll(root, node => node.dataset?.id && node.classList?.contains('sf-slot'))
      .map(node => [node.dataset.id, node]));
  assert.equal(rows().auto?.classList.contains('empty'), false,
    'first paint still trusts the persisted index card for auto');
  assert.equal(rows()['1']?.classList.contains('empty'), true,
    'first paint hides the readable slot the index omitted');

  ctx.bus.emit('save:slotsValidated', payload);
  assert.equal(rows()['1']?.classList.contains('empty'), false,
    'after validation the readable slot is occupied on Load');
  assert.match(rows()['1']?.textContent || '', /played/,
    'the validated card fills the slot row');
  const sub = findAll(root, node => node.classList?.contains('k-t-emph'))[0];
  assert.match(sub?.textContent || '', /Oct 15, 2026/,
    'the count line now flies from the validated slot, not the corrupt newest index card');
});
