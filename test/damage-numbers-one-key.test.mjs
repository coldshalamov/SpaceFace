// Damage numbers have ONE setting, gameplay.damageNumbers, and it starts ON. The old root
// `showDamageNumbers` key is migrated once on read (only a legacy false survives, as the new key)
// and deleted, so it can never veto the Settings toggle again.
// Run: node --test test/damage-numbers-one-key.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { save } from '../src/save/saveSystem.js';
import { createFloatingText } from '../src/ui/floatingText.js';

const KEY = 'sf.settings.profile.v1';

function fakeStorage(initial) {
  const store = new Map();
  if (initial !== undefined) store.set(KEY, JSON.stringify({ version: 1, settings: initial }));
  return {
    store,
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
  };
}

function launch(initial) {
  const storage = fakeStorage(initial);
  globalThis.localStorage = storage;
  const state = createGameState(4242);
  save.init({ state, bus: createBus(), helpers: { playerProfile: storage }, registry: { get: () => null } });
  save._loadProfileSettings();
  return { state, storage };
}

function visibleNumbers(t, state) {
  const prev = globalThis.document;
  const made = [];
  const doc = {
    createElement() {
      const el = { id: '', style: {}, className: '', children: [],
        get textContent() { return this._text !== undefined ? this._text : this.children.map((c) => c.textContent).join(''); },
        set textContent(v) { this.children.length = 0; this._text = v; },
        appendChild(c) { this.children.push(c); return c; } };
      made.push(el);
      return el;
    },
    getElementById(id) { return made.find((el) => el.id === id) || null; },
  };
  doc.head = doc.createElement();
  doc.body = doc.createElement();
  globalThis.document = doc;
  t.after(() => { if (prev === undefined) delete globalThis.document; else globalThis.document = prev; });
  t.mock.method(Math, 'random', () => 0.5);
  const bus = createBus();
  const text = createFloatingText({ state, bus, helpers: { worldToScreen: (p) => ({ x: p.x, y: p.z, onScreen: true }) } });
  t.after(() => text.destroy());
  bus.emit('combat:damage', { amount: 7, pos: { x: 10, z: 10 } });
  const pool = doc.getElementById('sf-floattext').children;
  return pool.filter((el) => el.style.display === 'block').length;
}

test('legacy showDamageNumbers:false becomes gameplay.damageNumbers:false and suppresses numbers', (t) => {
  const { state } = launch({ showDamageNumbers: false });
  assert.equal(state.settings.gameplay.damageNumbers, false);
  assert.equal('showDamageNumbers' in state.settings, false);
  assert.equal(visibleNumbers(t, state), 0);
});

test('legacy true and an empty profile end ON with the legacy key gone', (t) => {
  for (const initial of [{ showDamageNumbers: true }, {}]) {
    const { state } = launch(initial);
    assert.equal(state.settings.gameplay.damageNumbers, true);
    assert.equal('showDamageNumbers' in state.settings, false);
  }
  const { state } = launch({});
  assert.ok(visibleNumbers(t, state) > 0, 'a default pilot sees damage numbers');
});

test('the pilot visible Settings choice beats the legacy key in both directions', () => {
  const a = launch({ showDamageNumbers: false, gameplay: { damageNumbers: true } }).state;
  assert.equal(a.settings.gameplay.damageNumbers, true);
  assert.equal('showDamageNumbers' in a.settings, false);
  const b = launch({ showDamageNumbers: true, gameplay: { damageNumbers: false } }).state;
  assert.equal(b.settings.gameplay.damageNumbers, false);
  assert.equal('showDamageNumbers' in b.settings, false);
});

test('a fresh game starts ON with no root legacy key', () => {
  const state = createGameState(4242);
  assert.equal(state.settings.gameplay.damageNumbers, true);
  assert.equal('showDamageNumbers' in state.settings, false);
});

test('the written profile never carries the legacy key, and an off choice survives a re-injected legacy true', () => {
  const { state, storage } = launch({ showDamageNumbers: false });
  state.settings.gameplay.damageNumbers = false;
  save._writeProfileSettings();
  const raw = storage.getItem(KEY);
  assert.equal(raw.includes('showDamageNumbers'), false);
  const written = JSON.parse(raw);
  written.settings.showDamageNumbers = true;
  storage.setItem(KEY, JSON.stringify(written));
  const next = createGameState(4242);
  save.init({ state: next, bus: createBus(), helpers: { playerProfile: storage }, registry: { get: () => null } });
  save._loadProfileSettings();
  assert.equal(next.settings.gameplay.damageNumbers, false);
  assert.equal('showDamageNumbers' in next.settings, false);
});
