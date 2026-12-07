// sel.targeting S3: powers aimed at the pointer land on the lock (the one aim point).
import test from 'node:test';
import assert from 'node:assert/strict';
import { massSeedStakeTarget } from '../src/systems/massSeed.js';
import { resolveTransverseSnarePreview } from '../src/systems/masslineSnares.js';
import { resolveAimPoint } from '../src/combat/aimPoint.js';

function world(lock) {
  const player = { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, mass: 16, data: {} };
  const rock = { id: 20, type: 'asteroid', alive: true, pos: { x: 100, z: 60 }, vel: { x: 0, z: 0 }, radius: 14, mass: 12, data: {}, physicsBody: undefined };
  const list = [player, rock];
  return { playerId: 1, simTime: 1, tick: 60, mode: 'flight', player: { targetId: lock, targetKind: lock ? 'object' : null },
    entities: new Map(list.map((e) => [e.id, e])), entityList: list, input: { aimWorld: { x: -250, z: 0 } } };
}

test('a Snare placed with a rock locked lands on the rock, not the pointer', () => {
  const locked = world(20);
  const a = resolveAimPoint(locked);
  const p = resolveTransverseSnarePreview(locked.entities.get(1), a, null);
  const dir = Math.atan2(p.direction.z, p.direction.x);
  assert.ok(Math.abs(dir - Math.atan2(60, 100)) < 1e-6, 'the snare points at the locked rock');
  const free = world(null);
  const q = resolveTransverseSnarePreview(free.entities.get(1), resolveAimPoint(free), null);
  assert.ok(q.direction.x < -0.99, 'with no lock it follows the pointer exactly');
});
