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

test('on the played route the hull is swept before the drain, and the total still ends at the kill point as one number', (t) => {
  const { state, bus, text, seen } = setup(t, createFloatLedger());
  const e = hull(state, 21, 100, 100);
  const hit = (extra) => bus.emit('combat:damage', { amount: 5, targetId: 21, attackerId: state.playerId, pos: { x: e.pos.x, z: e.pos.z }, ...extra });
  bus.claimPresentationDrain();
  // Frame 1: the first hit drains while the hull is alive, and the label follows it.
  hit();
  bus.drainPresentationTail();
  text.update(0.05);
  e.pos.x = 250; e.pos.z = 200;
  text.update(0.05);
  // Frame 2: the hull flies on, is killed and swept in the sim step; only then do presentation events run.
  e.pos.x = 290; e.pos.z = 230;
  hit({ killing: true });
  e.alive = false;
  state.entities.delete(21);
  bus.drainPresentationTail();
  seen.length = 0;
  text.update(0.05);
  assert.deepEqual(seen[seen.length - 1], { x: 290, z: 230 }, 'the total sits at the kill point, not where the fire began');
  const pool = globalThis.document.getElementById('sf-floattext').children;
  const numbers = pool.filter((el) => el.style.display === 'block' && /^\d+$/.test(el.textContent));
  assert.deepEqual(numbers.map((el) => el.textContent), ['10'], 'the killing hit joins the total instead of printing a second number');
});

test('a recycled id never merges a new hull into a dead hull total', (t) => {
  const { state, bus } = setup(t, createFloatLedger());
  const a = hull(state, 21, 100, 100);
  const at = (e, extra) => ({ amount: 5, targetId: 21, attackerId: state.playerId, pos: { x: e.pos.x, z: e.pos.z }, ...extra });
  bus.claimPresentationDrain();
  bus.emit('combat:damage', at(a));
  bus.emit('combat:damage', at(a));
  bus.drainPresentationTail();
  a.alive = false;
  state.entities.delete(21);
  const b = hull(state, 21, 900, 900);
  bus.emit('combat:damage', { ...at(b), amount: 7 });
  b.alive = false;
  state.entities.delete(21);
  bus.drainPresentationTail();
  const pool = globalThis.document.getElementById('sf-floattext').children;
  const numbers = pool.filter((el) => el.style.display === 'block' && /^\d+$/.test(el.textContent)).map((el) => el.textContent).sort();
  assert.deepEqual(numbers, ['10', '7'], 'two hulls, two labels');
});
