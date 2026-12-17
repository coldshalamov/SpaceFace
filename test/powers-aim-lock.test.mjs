// sel.targeting S3: powers aimed at the pointer land on the lock (the one aim point).
import test from 'node:test';
import assert from 'node:assert/strict';
import { massSeedStakeTarget } from '../src/systems/massSeed.js';
import { resolveTransverseSnarePreview } from '../src/systems/masslineSnares.js';
import { resolveAimPoint, publishAimLead, lockedBody } from '../src/combat/aimPoint.js';
import { selectNext } from '../src/combat/targetSelect.js';
import { bindSelection } from '../src/combat/targetIdentity.js';

function stamp(entity, gen) {
  Object.defineProperty(entity, 'occupantGeneration', { value: gen, writable: true, configurable: true, enumerable: false });
  return entity;
}

function world(lock) {
  const player = stamp({ id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, mass: 16, data: { weapons: [{ projSpeed: 400 }] } }, 10);
  const rock = stamp({ id: 20, type: 'asteroid', alive: true, pos: { x: 100, z: 60 }, vel: { x: 0, z: 0 }, radius: 14, mass: 12, data: {}, physicsBody: undefined }, 200);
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

test('publishAimLead pins target identity + positions and refuses a reused numeric id across replies', () => {
  const s = world(20);
  bindSelection(s);
  const lead = publishAimLead(s);
  assert.equal(lead.targetId, 20);
  assert.equal(lead.targetGeneration, 200);
  assert.equal(lead.kind, 'object');
  assert.equal(lead.targetX, 100);
  assert.equal(lead.targetZ, 60);
  assert.equal(lead.aimX, 100);
  assert.equal(lead.aimZ, 60);
  assert.equal(lead.valid, false);

  // Incoming reply / entity swap: numeric id 20 now belongs to a new occupant (gen 999)
  // while aimLead still pins gen 200 on a fresh mirror state that never called bindSelection on gen 200.
  const heir = stamp({ id: 20, type: 'asteroid', alive: true, pos: { x: 40, z: -20 }, vel: { x: 0, z: 0 }, radius: 14, mass: 12, data: {} }, 999);
  const mirror = {
    playerId: 1, simTime: 2, tick: 120, mode: 'flight',
    player: { targetId: 20, targetKind: 'object', aimLead: { ...lead } },
    entities: new Map([[1, s.entities.get(1)], [20, heir]]),
    entityList: [s.entities.get(1), heir],
    input: { aimWorld: { x: -250, z: 0 } },
  };
  assert.equal(lockedBody(mirror), null, 'lockedBody refuses a reused id whose occupantGeneration mismatches pinned aimLead');
  const aim = resolveAimPoint(mirror);
  assert.equal(aim.targetId, null);
  assert.equal(aim.x, -250);
  assert.equal(aim.z, 0);
  const cleared = publishAimLead(mirror);
  assert.equal(cleared.targetId, null);
  assert.equal(cleared.targetGeneration, null);
  assert.equal(cleared.aimX, -250);
  assert.equal(cleared.aimZ, 0);
});

test('selectNext pick validates press-time hull identity and rejects a recycled id', () => {
  const s = world(null);
  const okPick = selectNext(s, 'pick', { x: 100, z: 60, pickId: 20, pickGeneration: 200 }, null);
  assert.equal(okPick.id, 20);
  assert.equal(okPick.kind, 'object');
  const stalePick = selectNext(s, 'pick', { x: 100, z: 60, pickId: 20, pickGeneration: 199 }, null);
  assert.equal(stalePick.id, null, 'stale pickGeneration is rejected instead of locking a reused id');
});
