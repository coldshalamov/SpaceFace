// SIM-WASTE-1: a fixed body's proxy cache is keyed by its body revision plus the identity fields
// authors rewrite in place; the full 33-slot fingerprint still guards dynamic hulls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceCollisionProxyResolveEpoch,
  resolveCollisionProxyManifest,
} from '../src/data/collisionProxyManifests.js';
import { resetSimCoreFlags, setSimCoreFlags } from '../src/core/simCoreFlags.js';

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

function withFlags(flags, fn) {
  const previous = globalThis.__SF_SIM_CORE_FLAGS__;
  setSimCoreFlags({ ...(previous || {}), ...flags });
  try {
    return fn();
  } finally {
    if (previous === undefined) delete globalThis.__SF_SIM_CORE_FLAGS__;
    else globalThis.__SF_SIM_CORE_FLAGS__ = previous;
    resetSimCoreFlags();
  }
}

test('a fixed station reuses its resolved proxy across steps while its revision holds', () => {
  withFlags({ collisionProxyRevisionFast: true }, () => {
    const entity = station();
    assert.ok(resolveCollisionProxyManifest(entity), 'the station resolves a proxy');
    const slot = entity._collisionProxyResolve;
    advanceCollisionProxyResolveEpoch();
    resolveCollisionProxyManifest(entity);
    assert.equal(entity._collisionProxyResolve, slot, 'an unchanged fixed body keeps its cache slot');
  });
});

test('an in-place identity rewrite removes the fixed cache slot', () => {
  withFlags({ collisionProxyRevisionFast: true }, () => {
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
});

test('the legacy full-fingerprint arm resolves the same manifests', () => {
  withFlags({ collisionProxyRevisionFast: false }, () => {
    const entity = station();
    const manifest = resolveCollisionProxyManifest(entity);
    assert.ok(manifest);
    const slot = entity._collisionProxyResolve;
    advanceCollisionProxyResolveEpoch();
    assert.equal(resolveCollisionProxyManifest(entity), manifest);
    assert.equal(entity._collisionProxyResolve, slot);
  });
});
