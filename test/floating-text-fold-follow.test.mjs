// A climbing damage total follows its hull to the kill point, and stays seated in a horde.
// Run: node --test test/floating-text-fold-follow.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createFloatingText } from '../src/ui/floatingText.js';
import { createFloatLedger } from '../src/ui/floatingTextRules.js';

function setup(t, ledger) {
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
  t.mock.method(Math, 'random', () => 0.5);
  const state = createGameState(7);
  state.settings = { gameplay: { damageNumbers: true } };
  const bus = createBus();
  const seen = [];
  const text = createFloatingText({
    state, bus, floatLedger: ledger,
    helpers: { worldToScreen: (p, out) => { seen.push({ x: p.x, z: p.z }); const o = out || {}; o.x = p.x; o.y = p.z; o.onScreen = true; return o; } },
  });
  t.after(() => { text.destroy(); if (prev === undefined) delete globalThis.document; else globalThis.document = prev; });
  return { state, bus, text, seen };
}
function hull(state, id, x, z) {
  const e = { id, alive: true, pos: { x, z } };
  state.entities.set(id, e);
  return e;
}

test('a total folded on a moving hull stays at the kill point after the hull dies', (t) => {
  const { state, bus, text, seen } = setup(t, createFloatLedger());
  const e = hull(state, 11, 100, 100);
  bus.emit('combat:damage', { amount: 5, targetId: 11, attackerId: state.playerId });
  e.pos.x = 400; e.pos.z = 300;
  bus.emit('combat:damage', { amount: 5, targetId: 11, attackerId: state.playerId, killing: true });
  state.entities.delete(11);
  seen.length = 0;
  text.update(0.05);
  assert.ok(seen.length > 0, 'the label was drawn');
  assert.deepEqual(seen[seen.length - 1], { x: 400, z: 300 }, 'the label sits where the hull died, not where the fire began');
});

test('a climbing total keeps its seat when a horde of other hulls is hit', (t) => {
  let clock = 0;
  const ledger = createFloatLedger({ now: () => clock });
  const { state, bus } = setup(t, ledger);
  for (let id = 1; id <= 5; id++) hull(state, id, id * 10, id * 10);
  const hit = (id) => { clock += 0.1; bus.emit('combat:damage', { amount: 5, targetId: id, attackerId: state.playerId }); };
  hit(1);
  const first = ledger.live[0];
  hit(2); hit(3); hit(4);
  hit(1); // folds into the first label: it is fresh again
  hit(5); // a fifth hull needs a seat: the oldest label gives way, not the climbing one
  assert.ok(ledger.live.includes(first), 'the climbing total survives');
});
