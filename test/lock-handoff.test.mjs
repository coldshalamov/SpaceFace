// feel-frame 31: when the locked hostile dies the lock blooms on the next hostile near the
// pointer (within 900 WU of the ship and 450 WU of the pointer, same tick); with none near the
// circle retracts and the lock stays empty. Objects never hand off; a manual Tab the same tick wins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handoffAfterKill, tickSelection, HANDOFF_PLAYER_RANGE_WU, HANDOFF_POINTER_RANGE_WU } from '../src/combat/targetSelect.js';
import { clearRecycledEntityPointers } from '../src/core/coreSystem.js';

function ship(id, x, z, team = 1) {
  return { id, type: 'ship', team, alive: true, pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, radius: 12, mass: 500,
    data: { ai: { archetype: 'pirate' }, combat: {} } };
}
function rock(id, x, z) {
  return { id, type: 'asteroid', team: null, alive: true, pos: { x, z }, vel: { x: 0, z: 0 }, radius: 12, mass: 12, collides: true, data: {} };
}
function world(contacts, { aim = { x: 0, z: 0 }, lock = null, kind = null } = {}) {
  const player = { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, mass: 16, data: {} };
  const list = [player, ...contacts];
  return {
    mode: 'flight', simTime: 10, tick: 600, playerId: 1,
    player: { targetId: lock, targetKind: kind },
    entities: new Map(list.map((e) => [e.id, e])), entityList: list,
    input: { selectEdges: [], aimWorld: { ...aim } },
  };
}
function recycle(s, id) {
  s.entities.delete(id);
  s.entityList = s.entityList.filter((e) => e.id !== id);
  clearRecycledEntityPointers(s, id);
}

test('caps are the briefed 900 WU from the ship and 450 WU from the pointer', () => {
  assert.equal(HANDOFF_PLAYER_RANGE_WU, 900);
  assert.equal(HANDOFF_POINTER_RANGE_WU, 450);
});

test('a locked hostile dies: the lock blooms on the hostile nearest the pointer, same tick', () => {
  const dead = ship(10, 100, 0);
  const near = ship(11, 140, 60);
  const far = ship(12, 3000, 0);
  const s = world([dead, near, far], { aim: { x: 150, z: 40 }, lock: 10, kind: 'hostile' });
  recycle(s, 10);
  assert.equal(s.player.targetId, 11, 'handed off in the recycler, no timer');
  assert.equal(s.player.targetKind, 'hostile');
  assert.equal(s.player.selectCycle, null, 'the hand-off starts no Tab cycle');
});

test('no hostile near the pointer or ship: the lock clears and stays clear on the next tick', () => {
  const dead = ship(10, 100, 0);
  const outOfPointerCap = ship(11, 2000, 0); // in sensor range, far from the pointer
  const s = world([dead, outOfPointerCap], { aim: { x: 0, z: 0 }, lock: 10, kind: 'hostile' });
  tickSelection(s); // bind the memo to 10 as a live lock
  assert.equal(s.player.targetId, 10);
  recycle(s, 10);
  assert.equal(s.player.targetId, null, 'no hand-off past the 450 WU pointer cap');
  s.tick += 1; s.simTime += 1 / 60;
  tickSelection(s);
  assert.equal(s.player.targetId, null, 'the next tick does not re-lock the distant hostile');
});

test('a hand-off farther than 900 WU from the ship is refused even when it sits under the pointer', () => {
  const dead = ship(10, 100, 0);
  const tooFar = ship(11, 1200, 0);
  const s = world([dead, tooFar], { aim: { x: 1200, z: 0 }, lock: 10, kind: 'hostile' });
  recycle(s, 10);
  assert.equal(s.player.targetId, null);
});

test('a direct handoffAfterKill call is pure and returns the pick without writing the state', () => {
  const dead = ship(10, 100, 0);
  const near = ship(11, 140, 60);
  const s = world([dead, near], { aim: { x: 150, z: 40 }, lock: 10, kind: 'hostile' });
  s.entities.delete(10);
  s.player.targetId = null;
  const pick = handoffAfterKill(s, 10, { x: 150, z: 40 });
  assert.equal(pick.id, 11);
  assert.equal(s.player.targetId, null, 'pure: the caller writes the pick');
});

test('objects never hand off, even with a hostile right by the pointer', () => {
  const deadRock = rock(20, 100, 0);
  const hostile = ship(11, 120, 20);
  const s = world([deadRock, hostile], { aim: { x: 120, z: 20 }, lock: 20, kind: 'object' });
  recycle(s, 20);
  assert.equal(s.player.targetId, null);
  assert.equal(s.player.targetKind, null);
});

test('a manual Tab the same tick wins over the hand-off', () => {
  const dead = ship(10, 100, 0);
  const handed = ship(11, 140, 60);
  const tabbed = ship(12, -300, 0);
  const s = world([dead, handed, tabbed], { aim: { x: 150, z: 40 }, lock: 10, kind: 'hostile' });
  recycle(s, 10);
  assert.equal(s.player.targetId, 11);
  s.input.selectEdges = [{ kind: 'tab', x: -300, z: 0 }];
  s.tick += 1; s.simTime += 1 / 60;
  tickSelection(s);
  assert.equal(s.player.targetId, 12, 'input runs after the hand-off and the pilot choice wins');
});

test('a recycled id that was never locked is untouched', () => {
  const other = ship(11, 140, 60);
  const s = world([other], { aim: { x: 150, z: 40 }, lock: null, kind: null });
  s.entities.delete(11);
  s.entityList = s.entityList.filter((e) => e.id !== 11);
  clearRecycledEntityPointers(s, 11);
  assert.equal(s.player.targetId, null);
  assert.equal(s.player.targetKind, null);
});

test('a Tab after the hand-off is a fresh pick from the pointer, not the hand-off list', () => {
  const dead = ship(10, 100, 0);
  const handed = ship(11, 140, 60);
  const pointed = ship(12, 500, 0);
  const s = world([dead, handed, pointed], { aim: { x: 150, z: 40 }, lock: 10, kind: 'hostile' });
  recycle(s, 10);
  assert.equal(s.player.targetId, 11);
  s.input.selectEdges = [{ kind: 'tab', x: 500, z: 0 }];
  s.tick += 1; s.simTime += 1 / 60;
  tickSelection(s);
  assert.equal(s.player.targetId, 12, 'the Tab starts from the pointer, not the hand-off cycle');
});

test('a still pointer: the first Tab after the hand-off moves on to the next hostile', () => {
  const dead = ship(10, 100, 0);
  const a = ship(11, 140, 60);
  const b = ship(12, 200, 80);
  const c = ship(13, 300, 0);
  const aim = { x: 150, z: 40 };
  const s = world([dead, a, b, c], { aim, lock: 10, kind: 'hostile' });
  recycle(s, 10);
  assert.equal(s.player.targetId, 11, 'the hand-off locks A');
  s.input.selectEdges = [{ kind: 'tab', x: aim.x, z: aim.z }];
  s.tick += 1; s.simTime += 1 / 60;
  tickSelection(s);
  assert.equal(s.player.targetId, 12, 'the first press steps off A to B instead of re-picking A');
  assert.equal(s.player.targetKind, 'hostile');
  s.input.selectEdges = [{ kind: 'tab', x: aim.x, z: aim.z }];
  s.tick += 1; s.simTime += 1 / 60;
  tickSelection(s);
  assert.equal(s.player.targetId, 13, 'the next press keeps walking the frozen list');
});

test('a lock the pilot pressed for is kept when a later fresh Tab ranks it top again', () => {
  const a = ship(11, 140, 60);
  const b = ship(12, 200, 80);
  const aim = { x: 150, z: 40 };
  const s = world([a, b], { aim, lock: null, kind: null });
  s.input.selectEdges = [{ kind: 'tab', x: aim.x, z: aim.z }];
  tickSelection(s);
  assert.equal(s.player.targetId, 11);
  s.tick += 600; s.simTime += 10; // the walk window is long closed
  tickSelection(s);
  assert.equal(s.player.targetId, 11, 'still the pilot\'s lock, top of the order');
});

test('a cold Tab with nothing locked still picks the hostile nearest the pointer', () => {
  const a = ship(11, 140, 60);
  const b = ship(12, 200, 80);
  const c = ship(13, 300, 0);
  const s = world([a, b, c], { aim: { x: 150, z: 40 }, lock: null, kind: null });
  s.input.selectEdges = [{ kind: 'tab', x: 150, z: 40 }];
  s.tick += 1; s.simTime += 1 / 60;
  tickSelection(s);
  assert.equal(s.player.targetId, 11, 'no lock to step off: the nearest-the-pointer pick stands');
});

test('a declined hand-off stays declined when the pointer moves on the next tick', () => {
  const dead = ship(10, 100, 0);
  const away = ship(11, 600, 0);
  const s = world([dead, away], { aim: { x: 0, z: 0 }, lock: 10, kind: 'hostile' });
  recycle(s, 10);
  assert.equal(s.player.targetId, null, 'nothing within 450 WU of the pointer');
  s.input.aimWorld = { x: 600, z: 0 };
  s.tick += 1; s.simTime += 1 / 60;
  tickSelection(s);
  assert.equal(s.player.targetId, null, 'the recycler made the one decision; no second attempt');
});
