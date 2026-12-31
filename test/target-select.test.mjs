// sel.targeting S2: Tab / Shift-Tab / break / clear edges drive one selection; a dead hostile hands
// the lock to the next nearest hostile; objects never auto-advance; a cleared lock stays cleared.
import test from 'node:test';
import assert from 'node:assert/strict';
import { selectNext, tickSelection, SELECT_CYCLE_WINDOW_S } from '../src/combat/targetSelect.js';

function ship(id, x, z, extra = {}) {
  return { id, type: 'ship', team: 1, alive: true, pos: { x, z }, vel: { x: 0, z: 0 }, radius: 12, mass: 500,
    data: { ai: { archetype: 'pirate' }, combat: {} }, ...extra };
}
function rock(id, x, z, mass = 12) {
  return { id, type: 'asteroid', team: null, alive: true, pos: { x, z }, vel: { x: 0, z: 0 }, radius: 12, mass, collides: true, data: {} };
}
function world(contacts) {
  const player = { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, mass: 16, data: {} };
  const entityList = [player, ...contacts];
  return {
    mode: 'flight', simTime: 10, tick: 600, playerId: 1,
    player: { targetId: null },
    entities: new Map(entityList.map((e) => [e.id, e])), entityList,
    input: { selectEdges: [], aimWorld: { x: 0, z: 0 } },
  };
}
function step(state, edges = []) {
  state.input.selectEdges = edges;
  state.tick += 1; state.simTime += 1 / 60;
  tickSelection(state);
  state.input.selectEdges = [];
}

test('first Tab takes the top of the threat order (the hull firing at the ship, then the aim line); more Tabs walk that order', () => {
  // fix-tab-select (12-13): Tab ranks by threat, not by distance to the pointer. Ship 12 is firing at
  // the ship; 10 sits on the aim line; 11 is just off it.
  const gunner = ship(12, 300, -120);
  gunner.data.combat.targetId = 1;
  gunner.data.intent = { fire: true };
  const s = world([ship(10, 100, 0), ship(11, 200, 40), gunner, rock(20, 50, 50)]);
  step(s, [{ kind: 'tab', x: 210, z: 0 }]);
  assert.equal(s.player.targetId, 12, 'the hull shooting at the ship first');
  assert.equal(s.player.targetKind, 'hostile');
  step(s, [{ kind: 'tab', x: -999, z: 0 }]);
  assert.equal(s.player.targetId, 10, 'walks the frozen order, ignoring where the pointer went');
  step(s, [{ kind: 'tab', x: 0, z: 0 }]);
  assert.equal(s.player.targetId, 11);
  step(s, [{ kind: 'tab', x: 0, z: 0 }]);
  assert.equal(s.player.targetId, 12, 'wraps');
  // After the window the first Tab takes the best threat again.
  s.simTime += SELECT_CYCLE_WINDOW_S + 0.5;
  step(s, [{ kind: 'tab', x: 210, z: 0 }]);
  assert.equal(s.player.targetId, 12);
});

test('a hostile the pilot can see outranks one off the frame, even one firing at the ship', () => {
  const sniper = ship(31, 2000, 0);
  sniper.data.combat.targetId = 1;
  sniper.data.intent = { fire: true };
  const s = world([ship(30, 120, 300), sniper]);
  step(s, [{ kind: 'tab', x: 1990, z: 0, seen: [30] }]);
  assert.equal(s.player.targetId, 30, 'never the unseen hull while a visible hostile exists');
  step(s, [{ kind: 'tab', x: 1990, z: 0, seen: [30] }]);
  assert.equal(s.player.targetId, 30, 'pressing again keeps the only visible hostile');
});

test('Shift-Tab selects objects only, and sets targetKind object', () => {
  const s = world([ship(10, 100, 0), rock(20, 60, 0), rock(21, 120, 10, 99999)]);
  step(s, [{ kind: 'shiftTab', x: 0, z: 0 }]);
  assert.equal(s.player.targetId, 20, 'the throwable rock, never the anchor-sized one or the ship');
  assert.equal(s.player.targetKind, 'object');
});

test('break and clear drop the lock, and it stays dropped for a second of ticks', () => {
  for (const kind of ['break', 'clear']) {
    const s = world([ship(10, 100, 0)]);
    step(s, [{ kind: 'tab', x: 100, z: 0 }]);
    assert.equal(s.player.targetId, 10);
    step(s, [{ kind, x: 0, z: 0 }]);
    assert.equal(s.player.targetId, null);
    for (let i = 0; i < 60; i++) step(s);
    assert.equal(s.player.targetId, null, `${kind}: nothing re-locks on its own`);
    assert.equal(s.player.targetKind, null);
  }
});

test('a hostile that dies hands the lock to the next nearest hostile; an object does not', () => {
  const s = world([ship(10, 100, 0), ship(11, 200, 0), ship(12, 300, 0)]);
  step(s, [{ kind: 'tab', x: 100, z: 0 }]);
  assert.equal(s.player.targetId, 10);
  s.entities.get(10).alive = false;
  step(s);
  assert.equal(s.player.targetId, 11);
  assert.equal(s.player.targetKind, 'hostile');

  const o = world([ship(10, 100, 0), rock(20, 60, 0)]);
  step(o, [{ kind: 'shiftTab', x: 60, z: 0 }]);
  assert.equal(o.player.targetId, 20);
  o.entities.get(20).alive = false;
  step(o);
  assert.equal(o.player.targetId, null, 'a lost object does not jump to a hostile');
});

test('losing sensor contact continues at the sight or frees the gun', () => {
  for (const near of [true, false]) {
    const lost = ship(10, 100, 0);
    const s = world([lost, ship(11, -90, 0), ...(near ? [ship(12, 580, 40)] : [])]);
    s.player.targetId = lost.id;
    s.input.aimWorld = { x: 600, z: 0 };
    step(s);
    lost.pos.x = 1e6;
    step(s);
    assert.equal(s.player.targetId, near ? 12 : null);
  }
});

test('a hostile removed outright (id gone) also advances; a lock cleared by someone else does not', () => {
  const s = world([ship(10, 100, 0), ship(11, 200, 0)]);
  step(s, [{ kind: 'tab', x: 100, z: 0 }]);
  s.entities.delete(10); s.entityList = s.entityList.filter((e) => e.id !== 10);
  s.player.targetId = null; // the id recycler nulls the pointer
  step(s);
  assert.equal(s.player.targetId, 11);

  const t = world([ship(10, 100, 0), ship(11, 200, 0)]);
  step(t, [{ kind: 'tab', x: 100, z: 0 }]);
  t.player.targetId = null; // a script clears it while the body lives
  step(t);
  assert.equal(t.player.targetId, null);
});

test('stick-aim modes keep a body to follow unless the pilot cleared the lock', () => {
  const s = world([ship(10, 100, 0)]);
  s.input.autoFire = true;
  step(s);
  assert.equal(s.player.targetId, 10);
  step(s, [{ kind: 'clear', x: 0, z: 0 }]);
  for (let i = 0; i < 30; i++) step(s);
  assert.equal(s.player.targetId, null);
  step(s, [{ kind: 'tab', x: 100, z: 0 }]);
  assert.equal(s.player.targetId, 10);
});

test('selectNext is pure and deterministic', () => {
  const s = world([ship(10, 100, 0), ship(11, 100, 0), ship(12, 250, 0)]);
  const a = selectNext(s, 'hostile', { x: 100, z: 0 }, null);
  const b = selectNext(s, 'hostile', { x: 100, z: 0 }, null);
  assert.deepEqual(a, b);
  assert.equal(a.id, 10, 'equal distance breaks by id');
  assert.equal(s.player.targetId, null, 'does not write state');
  assert.deepEqual(a.cycle.ids, [10, 11, 12]);
});

// The Line refuses an out-of-reach selection instead of roping another body (12-07), so a rock the
// pilot's own power has already sent away must not stay selected: the next F takes what they aim at.
test('a selected rock the Line held is spent when the Line lets it go; assist stays on', () => {
  const s = world([ship(10, 300, 0), rock(20, 60, 0)]);
  step(s, [{ kind: 'shiftTab', x: 60, z: 0 }]);
  assert.equal(s.player.targetId, 20);
  s.player.tether = { active: true, targetId: 20 };
  for (let i = 0; i < 5; i++) step(s);
  assert.equal(s.player.targetId, 20, 'held on the Line it stays selected');
  s.player.tether = { active: false, targetId: null };
  step(s);
  assert.equal(s.player.targetId, null, 'thrown, cut or snapped: the selection is spent');
  assert.equal(s.player.targetKind, null);
  assert.notEqual(s.input.targetAssistDisabled, true, 'a spent pick is not the pilot clearing the lock');
  step(s, [{ kind: 'shiftTab', x: 60, z: 0 }]);
  for (let i = 0; i < 5; i++) step(s);
  assert.equal(s.player.targetId, 20, 'picking the same rock again holds again');
});

test('a selected rock a telekinesis cast throws is spent; an older cast or another rock is not', () => {
  const s = world([rock(20, 60, 0), rock(21, 90, 0)]);
  s.player.telekinesis = { lastCast: { tick: s.tick, ids: [20] } };
  step(s, [{ kind: 'shiftTab', x: 60, z: 0 }]);
  for (let i = 0; i < 3; i++) step(s);
  assert.equal(s.player.targetId, 20, 'a cast from before the pick does not spend it');
  s.player.telekinesis = { lastCast: { tick: s.tick, ids: [21] } };
  step(s);
  assert.equal(s.player.targetId, 20, 'a cast that threw another rock does not spend it');
  s.player.telekinesis = { lastCast: { tick: s.tick, ids: [21, 20] } };
  step(s);
  assert.equal(s.player.targetId, null, 'the cast threw the selected rock');
});

test('a far rock the pilot picked and never roped stays selected (the Line still refuses it)', () => {
  const s = world([rock(20, 900, 0)]);
  step(s, [{ kind: 'shiftTab', x: 900, z: 0 }]);
  s.player.tether = { active: false, targetId: null };
  for (let i = 0; i < 120; i++) step(s);
  assert.equal(s.player.targetId, 20);
  assert.equal(s.player.targetKind, 'object');
});
