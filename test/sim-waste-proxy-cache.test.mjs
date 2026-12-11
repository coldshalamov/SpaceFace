// SIM-WASTE-1: a fixed body's proxy cache is keyed by its body revision plus the identity fields
// authors rewrite in place; the full 33-slot fingerprint still guards dynamic hulls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceCollisionProxyResolveEpoch,
  resolveCollisionProxyManifest,
} from '../src/data/collisionProxyManifests.js';

function station(overrides = {}) {
  return {
    id: 77,
    type: 'station',
    alive: true,
    pos: { x: 0, z: 0 },
    rot: 0,
    radius: 42,
    collides: true,
    kind: null,
    physicsBody: { schemaVersion: 1, dynamic: false, radius: 42, revision: 0, material: 'station' },
    data: {
      stationId: 'station_helios',
      dockRadius: 90,
      collisionProxy: 'helios_trade_hub',
      corridorBearingDeg: 135,
    },
    ...overrides,
  };
}

test('a fixed station reuses its resolved proxy across steps while its revision holds', () => {
  const entity = station();
  assert.ok(resolveCollisionProxyManifest(entity), 'the station resolves a proxy');
  const slot = entity._collisionProxyResolve;
  advanceCollisionProxyResolveEpoch();
  resolveCollisionProxyManifest(entity);
  assert.equal(entity._collisionProxyResolve, slot, 'an unchanged fixed body keeps its cache slot');
});

test('an in-place identity rewrite removes the fixed cache slot', () => {
  const stamp = station();
  resolveCollisionProxyManifest(stamp);
  const firstSlot = stamp._collisionProxyResolve;
  stamp.data.collisionProxy = 'gate_jump_ring';
  stamp.physicsBody.revision = 2;
  advanceCollisionProxyResolveEpoch();
  resolveCollisionProxyManifest(stamp);
  assert.notEqual(stamp._collisionProxyResolve, firstSlot, 'a stamped proxy + revision must re-resolve');

  const room = station();
  resolveCollisionProxyManifest(room);
  const roomSlot = room._collisionProxyResolve;
  room.data.stationTypeId = 'station_type_trade';
  advanceCollisionProxyResolveEpoch();
  resolveCollisionProxyManifest(room);
  assert.notEqual(room._collisionProxyResolve, roomSlot, 'a station identity rewrite must re-resolve');
});

