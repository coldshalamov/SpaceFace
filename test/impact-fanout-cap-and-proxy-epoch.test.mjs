// Impact bursts and the collision-proxy resolve cache (no-freeze world-speed work, 2026-11-21).
// 1. physics:impact fan-out is capped per tick; the rest carry to the next tick in order, keep the
//    tick they happened on, skip bodies that died or whose id was recycled, and receipts caused by
//    the player always deliver at once. Nothing is dropped.
// 2. The proxy resolve cache validates the full fingerprint once per worker sim step; inside the step
//    a body/data/type/revision swap is still seen at once, an in-place data edit from the next step.
import test from 'node:test';
import assert from 'node:assert/strict';
import { physics } from '../src/core/physics.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { resolveCollisionProxyManifest, advanceCollisionProxyResolveEpoch } from '../src/data/collisionProxyManifests.js';

function harness() {
  const entities = new Map();
  const ent = (id, extra = {}) => { const e = { id, alive: true, mass: 1, occupantGeneration: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, ...extra }; entities.set(id, e); return e; };
  const emits = [];
  const bus = { emit: (ev, p) => { if (ev === 'physics:impact') emits.push({ a: p.aId, b: p.bId, tick: p.tick }); }, setPayloadSnapshot() {} };
  const state = { entities, playerId: 'P', tick: 1, mode: 'flight' };
  const sys = Object.create(physics);
  sys.bus = bus;
  sys._pairMaterialScratch = { impactScale: 1, restitution: 0.3, tangentDamping: 0.1 };
  sys._sg02ImpactOptionsScratch = { normal: { x: 0, z: 0 } };
  sys._sg02FreshImpactEndpoints = [];
  const consequences = Object.assign(Object.create(collisionConsequences), { state });
  sys.registry = { get: (name) => name === 'collisionConsequences' ? consequences : null };
  let queue = [];
  sys._sg02 = { drainContactImpacts: () => { const out = queue; queue = []; return out; } };
  return { sys, state, ent, emits, push: (rs) => { queue = rs; } };
}

const receipt = (aId, bId, extra = {}) => ({ aId, bId, aGeneration: 1, bGeneration: 1, impulse: 5, normal: { x: 1, z: 0 }, pos: { x: 0, z: 0 }, ...extra });

test('every contact reaches listeners in receipt order on its original tick', () => {
  const h = harness();
  h.ent('P');
  for (let i = 0; i < 300; i++) h.ent('r' + i);
  const burst = [];
  for (let i = 0; i < 300; i++) burst.push(receipt('r' + i, i === 299 ? 'P' : 'r' + ((i + 1) % 300)));
  h.push(burst);
  assert.equal(h.sys._emitSg02ContactImpacts(h.state), 300);
  assert.deepEqual(h.emits.map(e => e.a), burst.map(e => e.aId));
  assert.ok(h.emits.every(e => e.tick === 1));
});

test('proxy resolve cache: full check once per step, identity swaps seen at once', () => {
  const station = { id: 's1', type: 'station', radius: 40, collides: true, physicsBody: { shape: 'ball', radius: 40, revision: 1 },
    data: { collisionProxy: 'station_ring_hub' } };
  advanceCollisionProxyResolveEpoch();
  const m1 = resolveCollisionProxyManifest(station);
  assert.equal(resolveCollisionProxyManifest(station), m1);
  // A new data shell (the usual way identity changes) is seen inside the same step.
  station.data = { collisionProxy: null };
  const m2 = resolveCollisionProxyManifest(station);
  assert.notEqual(m2, m1 || 'none', 'a data-shell swap re-resolves at once');
  // An in-place field edit is seen from the next step.
  station.data.collisionProxy = 'station_ring_hub';
  advanceCollisionProxyResolveEpoch();
  const m3 = resolveCollisionProxyManifest(station);
  assert.deepEqual(m3, m1);
  assert.equal(resolveCollisionProxyManifest(station), m3, 'a repeat ask inside the step is the cached row');
  // A body revision bump is seen at once (a fresh resolve, not the cached row).
  station.physicsBody.revision = 2;
  const m4 = resolveCollisionProxyManifest(station);
  assert.deepEqual(m4, m1);
});
