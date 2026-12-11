import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { masslineHud } from '../src/ui/masslineHud.js';
import { denialNextAction, lineMarkSuppressed, previewStatusCopy } from '../src/ui/line/model.js';

function initHud(simTime = 10) {
  const bus = createBus();
  const state = { simTime, masslineDenial: null, player: { tether: { active: false } } };
  const hud = Object.assign({}, masslineHud);
  // masslineHud subscribes its denial mirrors only when a document exists (headless lane
  // stays a no-op); these tests drive the real bus events, so lend it a document for init.
  const hadDocument = typeof document !== 'undefined';
  if (!hadDocument) globalThis.document = {};
  try { hud.init({ state, bus, helpers: {} }); }
  finally { if (!hadDocument) delete globalThis.document; }
  return { bus, state, hud };
}

test('INF-015 each denial names its condition plus one next action', () => {
  const blocked = denialNextAction('invalid', 'blocked');
  const range = denialNextAction('invalid', 'out-of-range');
  const prot = denialNextAction('invalid', 'protected');
  const noKit = denialNextAction('invalid', 'attachment_authority_unavailable');
  for (const a of [blocked, range, prot, noKit]) assert.ok(a && a.length > 3, 'every denial needs words');
  assert.notEqual(blocked, range);
  assert.notEqual(range, prot);
  assert.notEqual(prot, noKit);
});

test('INF-015 held-input repeats do not re-announce the same denial', () => {
  const { bus, state } = initHud(10);
  bus.emit('tether:latchDenied', { reason: 'blocked', targetId: 7 });
  const first = state.masslineDenial.untilSimTime;
  assert.equal(state.masslineDenial.reason, 'blocked');
  bus.emit('tether:latchDenied', { reason: 'blocked', targetId: 7 });
  assert.equal(state.masslineDenial.untilSimTime, first, 'same held denial must not refresh the timer');
  bus.emit('tether:latchDenied', { reason: 'out-of-range', targetId: 7 });
  assert.equal(state.masslineDenial.reason, 'out-of-range', 'a new reason replaces the pill at once');
});

test('INF-015 a successful latch clears stale denial text', () => {
  const { bus, state } = initHud(20);
  bus.emit('tether:latchDenied', { reason: 'blocked', targetId: 3 });
  assert.ok(state.masslineDenial, 'denial lands first');
  bus.emit('tether:latched', { targetId: 3 });
  assert.equal(state.masslineDenial, null, 'latch success clears the pill immediately');
});

// Cloud playtest 12-07 (r1): a Shift-Tab rock past the Line's reach refused F with a sound and no words —
// the refusal carries no body to mark, and OUT OF RANGE is drawn only as a shape on a mark.
test('a markless out-of-range refusal paints words under the ship; a marked one keeps its shape', async () => {
  const { denialPillPaintText, resolveMasslineBracketRead, DENIAL_TOO_FAR_WORDS } = await import('../src/ui/line/model.js');
  const far = resolveMasslineBracketRead('invalid', 'out-of-range');
  assert.equal(denialPillPaintText(far, false), DENIAL_TOO_FAR_WORDS);
  assert.match(DENIAL_TOO_FAR_WORDS, /TOO FAR/);
  assert.equal(denialPillPaintText(far, true), '', 'with a mark the out-of-range shape says it');
  const blocked = resolveMasslineBracketRead('invalid', 'blocked');
  assert.equal(denialPillPaintText(blocked, false), 'BLOCKED · CHANGE ANGLE', 'other refusals keep their words');
});

// Swarm round 1 lane report: F on a selected rock out of rope reach said nothing readable. The pill
// the glass paints for an out-of-range refusal says TOO FAR · FLY CLOSER even when the refusal names
// the rock (a mark carries the shape; the words ride beside it).
test('an out-of-range refusal that names its rock still paints TOO FAR · FLY CLOSER', () => {
  const { bus, state, hud } = initHud(10);
  const el = () => ({ style: {}, attrs: {}, classes: new Set(), textContent: '',
    setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] ?? null; },
    classList: { toggle(n, on) { /* shape and state classes */ void n; void on; }, add() {}, remove() {}, contains() { return false; } },
    getBoundingClientRect() { return { left: 0, top: 0, width: 140, height: 20 }; } });
  const dom = { previewEl: el(), previewMark: el(), previewSourceMark: el(), previewSvg: el() };
  state.entities = new Map([[7, { id: 7, pos: { x: 694, z: 0 }, radius: 20, alive: true }]]);
  const w2s = () => ({ x: 400, y: 300, onScreen: true });
  // One-teaching-ledger rule: the words speak only for a refusal the pilot just asked for (a Rope press
  // carries its action receipt). The same refusal with no press behind it keeps the mark and says nothing.
  bus.emit('tether:latchDenied', { reason: 'out-of-range', targetId: 7 });
  hud._renderDenialPill(dom, state, { pos: { x: 0, z: 0 } }, w2s, state.masslineDenial);
  assert.equal(dom.previewEl.textContent, '', 'no Rope press, no scolding');
  state.masslineDenial = null;
  bus.emit('tether:latchDenied', { reason: 'out-of-range', targetId: 7, lineActionReceipt: { sequence: 1, tick: 1, phase: 'latch' } });
  hud._renderDenialPill(dom, state, { pos: { x: 0, z: 0 } }, w2s, state.masslineDenial);
  assert.equal(dom.previewEl.textContent, 'TOO FAR · FLY CLOSER');
});

// One rope mark (12-08): F is "Rope" as noun and verb; the old CANNOT LATCH copy is gone.
test('the warded denial reads CAN\'T ROPE THIS and still points at another target', () => {
  assert.equal(previewStatusCopy('invalid', 'not-tetherable'), "CAN'T ROPE THIS");
  assert.equal(previewStatusCopy('invalid', 'owner_missing'), "CAN'T ROPE THIS");
  assert.equal(denialNextAction('invalid', 'not-tetherable'), 'PICK ANOTHER TARGET');
});

// One rope mark: while a Tab lock is held, or telekinesis is aiming (the freeze), the
// Line paints no pill — the selection sigil already carries the F glyph and reach.
test('a held lock or telekinesis aim hides the denial pill; releasing the lock brings it back', () => {
  assert.equal(lineMarkSuppressed({ player: { targetId: 7 } }), true);
  assert.equal(lineMarkSuppressed({ player: { telekinesis: { phase: 'aim' } } }), true);
  assert.equal(lineMarkSuppressed({ player: {} }), false);
  assert.equal(lineMarkSuppressed({}), false);

  const { bus, state, hud } = initHud(10);
  const el = () => ({ style: {}, attrs: {}, classes: new Set(), textContent: '',
    setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] ?? null; },
    classList: { toggle(n, on) { void n; void on; }, add() {}, remove() {}, contains() { return false; } },
    getBoundingClientRect() { return { left: 0, top: 0, width: 140, height: 20 }; } });
  const dom = { previewEl: el(), previewMark: el(), previewSourceMark: el(), previewSvg: el() };
  state.entities = new Map([[7, { id: 7, pos: { x: 694, z: 0 }, radius: 20, alive: true }]]);
  const w2s = () => ({ x: 400, y: 300, onScreen: true });
  const ask = () => {
    state.masslineDenial = null;
    bus.emit('tether:latchDenied', { reason: 'out-of-range', targetId: 7, lineActionReceipt: { sequence: 1, tick: 1, phase: 'latch' } });
    hud._renderDenialPill(dom, state, { pos: { x: 0, z: 0 } }, w2s, state.masslineDenial);
  };

  state.player.targetId = 7;
  ask();
  assert.equal(dom.previewEl.textContent, '', 'locked: no pill, the sigil carries the Rope prompt');
  assert.equal(dom.previewMark.style.display, 'none', 'locked: no diamond either');

  state.player.targetId = null;
  ask();
  assert.equal(dom.previewEl.textContent, 'TOO FAR · FLY CLOSER', 'unlocked: the Line mark behaves as today');

  state.player.telekinesis = { phase: 'aim' };
  ask();
  assert.equal(dom.previewEl.textContent, '', 'telekinesis freeze: the Rope pill does not sit on screen');
  assert.equal(dom.previewMark.style.display, 'none');
});
