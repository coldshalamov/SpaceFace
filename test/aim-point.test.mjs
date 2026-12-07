// sel.targeting S3: one aim point. A locked hostile is its lead point, a locked object is its
// position, and with nothing locked the aim point is the raw pointer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveAimPoint } from '../src/combat/aimPoint.js';
import { solveLeadSolution } from '../src/combat/leadAngle.js';
import { tickAutoTarget, createAutoTargetRuntime } from '../src/combat/autoTargetMode.js';

function world({ lock = null, kind = null, aim = { x: -300, z: 40 } } = {}) {
  const player = { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, mass: 16,
    data: { weapons: [{ projSpeed: 400 }] } };
  const wasp = { id: 10, type: 'ship', team: 1, alive: true, pos: { x: 300, z: 0 }, vel: { x: 0, z: 100 }, radius: 12, mass: 80,
    data: { ai: { archetype: 'pirate' }, combat: {} } };
  const rock = { id: 20, type: 'asteroid', team: null, alive: true, pos: { x: 120, z: -90 }, vel: { x: 0, z: 0 }, radius: 12, mass: 12, data: {} };
  const list = [player, wasp, rock];
  return { mode: 'flight', simTime: 5, tick: 300, playerId: 1,
    player: { targetId: lock, targetKind: kind },
    entities: new Map(list.map((e) => [e.id, e])), entityList: list,
    input: { aimWorld: { ...aim }, aimAngle: Math.atan2(aim.z, aim.x), aimIntentActive: true } };
}

test('nothing locked: the aim point is the raw pointer', () => {
  const s = world();
  const a = resolveAimPoint(s);
  assert.deepEqual([a.x, a.z, a.targetId, a.kind, a.lead], [-300, 40, null, null, false]);
});

test('a locked hostile is its lead point at the gun speed', () => {
  const s = world({ lock: 10, kind: 'hostile' });
  const a = resolveAimPoint(s);
  const want = solveLeadSolution({ pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } }, s.entities.get(10), 400).aimPoint;
  assert.equal(a.kind, 'hostile');
  assert.equal(a.targetId, 10);
  assert.equal(a.lead, true);
  assert.ok(Math.abs(a.x - want.x) < 1e-6 && Math.abs(a.z - want.z) < 1e-6);
  assert.ok(a.z > 0, 'leads ahead of a target moving +z');
});

test('a locked object is its position, not a lead', () => {
  const s = world({ lock: 20, kind: 'object' });
  const a = resolveAimPoint(s);
  assert.deepEqual([a.x, a.z, a.kind, a.lead], [120, -90, 'object', false]);
});

test('a dead lock falls back to the pointer', () => {
  const s = world({ lock: 10, kind: 'hostile' });
  s.entities.get(10).alive = false;
  const a = resolveAimPoint(s);
  assert.deepEqual([a.x, a.z, a.kind], [-300, 40, null]);
});

test('the guns follow a Tab-locked hostile with the mouse pointing the other way, and the pointer is left alone', () => {
  const s = world({ lock: 10, kind: 'hostile' });
  const want = resolveAimPoint(s);
  tickAutoTarget(s, 1 / 60, null, createAutoTargetRuntime());
  assert.equal(s.input.autoAim?.targetId, 10);
  const angle = Math.atan2(want.z, want.x);
  assert.ok(Math.abs(s.input.aimAngle - angle) < 0.02, `aimAngle ${s.input.aimAngle} vs lead ${angle}`);
  assert.deepEqual([s.input.aimWorld.x, s.input.aimWorld.z], [-300, 40]);
});

test('no lock: the guns stay on the pointer', () => {
  const s = world();
  const before = s.input.aimAngle;
  tickAutoTarget(s, 1 / 60, null, createAutoTargetRuntime());
  assert.equal(s.input.aimAngle, before);
  assert.ok(!s.input.autoAim);
});

test('a locked object never steers the guns', () => {
  const s = world({ lock: 20, kind: 'object' });
  const before = s.input.aimAngle;
  tickAutoTarget(s, 1 / 60, null, createAutoTargetRuntime());
  assert.equal(s.input.aimAngle, before);
});
