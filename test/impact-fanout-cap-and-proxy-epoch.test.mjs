// Impact bursts and the collision-proxy resolve cache (no-freeze world-speed work, 2026-11-21).
// 1. physics:impact fan-out is capped per tick; the rest carry to the next tick in order, keep the
//    tick they happened on, skip bodies that died or whose id was recycled, and receipts caused by
//    the player always deliver at once. Nothing is dropped.
// 2. The proxy resolve cache validates the full fingerprint once per worker sim step; inside the step
//    a body/data/type/revision swap is still seen at once, an in-place data edit from the next step.
import test from 'node:test';
import assert from 'node:assert/strict';
import { physics, SG02_IMPACT_FANOUT_CAP, snapshotNativePhysicsImpact } from '../src/core/physics.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { COMBAT_FLAGS } from '../src/data/featureFlags.js';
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
  sys._sg02ImpactCarry = [];
  sys._sg02ImpactCarryNext = [];
  sys._sg02PairLastEmit = new Map();
  const consequences = Object.assign(Object.create(collisionConsequences), { state });
  sys.registry = { get: (name) => name === 'collisionConsequences' ? consequences : null };
  let queue = [];
  sys._sg02 = { drainContactImpacts: () => { const out = queue; queue = []; return out; } };
  return { sys, state, ent, emits, push: (rs) => { queue = rs; } };
}

const receipt = (aId, bId, extra = {}) => ({ aId, bId, aGeneration: 1, bGeneration: 1, impulse: 5, normal: { x: 1, z: 0 }, pos: { x: 0, z: 0 }, ...extra });

test('a dense resting-contact burst scans expired pair records once per tick', () => {
  const { sys } = harness();
  const records = sys._sg02PairLastEmit;
  let scans = 0;
  records[Symbol.iterator] = function () { scans++; return Map.prototype.entries.call(this); };
  for (let i = 0; i < 2050; i++) records.set(`existing-${i}`, 1);
  const contact = receipt('rock', 'wall', { preSolveClosingSpeed: 1 });
  assert.equal(sys._restingPairRepeat(contact, 1), false);
  assert.equal(sys._restingPairRepeat(contact, 1), true);
  assert.equal(sys._restingPairRepeat(receipt('freight', 'wall'), 1), false);
  assert.equal(scans, 1);
  assert.equal(sys._restingPairRepeat(contact, 13), false);
  assert.equal(scans, 2);
  assert.equal(records.size, 1);
});

test('impact fan-out: capped per tick, carried in order with its own tick, player hits never wait', () => {
  const h = harness();
  h.ent('P');
  for (let i = 0; i < 100; i++) h.ent('r' + i);
  const burst = [];
  for (let i = 0; i < 80; i += 2) burst.push(receipt('r' + i, 'r' + (i + 1)));
  burst.push(receipt('P', 'r0'));
  h.push(burst);
  h.sys._emitSg02ContactImpacts(h.state);
  const first = h.emits.length;
  assert.equal(first, SG02_IMPACT_FANOUT_CAP + 1, 'cap non-player receipts, the player hit goes now');
  assert.ok(h.emits.some((e) => e.a === 'P'), 'the player receipt is delivered in its own tick');
  h.state.tick = 2;
  h.push([]);
  h.sys._emitSg02ContactImpacts(h.state);
  assert.equal(h.emits.length, 41, 'every carried receipt is delivered on the next tick');
  assert.ok(h.emits.slice(first).every((e) => e.tick === 1), 'a carried receipt keeps the tick it happened on');
  const order = h.emits.filter((e) => e.a !== 'P').map((e) => Number(e.a.slice(1)));
  assert.deepEqual(order, [...order].sort((x, y) => x - y), 'carried receipts keep their order');
});

test('impact fan-out delivers a player-caused wreck hit on the contact tick after the ambient budget is spent', () => {
  const h = harness();
  h.state.tick = 200;
  h.ent('P');
  const wreck = h.ent('wreck', { type: 'wreck' });
  const victim = h.ent('victim', { type: 'ship' });
  const ambient = h.ent('ambient', { type: 'wreck' });
  const other = h.ent('other', { type: 'ship' });
  const underCap = h.ent('under-cap', { type: 'wreck' });
  recordImpulseProvenance(wreck, { actorId: 'P', tag: 'massline_throw', appliedTick: 199, magnitude: 900 });
  // The canonical selector keeps the stronger same-tick cause even when the latest stamp is weaker.
  recordImpulseProvenance(wreck, { actorId: 'npc', tag: 'weapon_hit', appliedTick: 199, magnitude: 30 });
  recordImpulseProvenance(ambient, { actorId: 'P', tag: 'massline_throw', appliedTick: 198, magnitude: 900 });
  recordImpulseProvenance(other, { actorId: 'npc', tag: 'weapon_hit', appliedTick: 199, magnitude: 30 });
  recordImpulseProvenance(underCap, { actorId: 'P', tag: 'massline_throw', appliedTick: 199, magnitude: 900 });

  const snapshots = [];
  const emit = h.sys.bus.emit;
  h.sys.bus.emit = (event, payload) => {
    emit(event, payload);
    if (event === 'physics:impact') snapshots.push(snapshotNativePhysicsImpact(payload));
  };

  const burst = [];
  burst.push(receipt(underCap.id, victim.id));
  for (let i = 1; i < SG02_IMPACT_FANOUT_CAP; i++) {
    burst.push(receipt(h.ent('a' + i).id, h.ent('b' + i).id));
  }
  burst.push(receipt(ambient.id, other.id), receipt(wreck.id, victim.id, { causalActorId: wreck.id }));
  h.push(burst);
  h.sys._emitSg02ContactImpacts(h.state);

  assert.deepEqual(h.emits.slice(SG02_IMPACT_FANOUT_CAP), [
    { a: wreck.id, b: victim.id, tick: 200 },
  ]);
  h.state.tick++;
  h.sys._emitSg02ContactImpacts(h.state);
  assert.deepEqual(h.emits.slice(SG02_IMPACT_FANOUT_CAP), [
    { a: wreck.id, b: victim.id, tick: 200 },
    { a: ambient.id, b: other.id, tick: 200 },
  ]);
  const flags = snapshots.filter(p => [underCap.id, wreck.id, ambient.id].includes(p.aId))
    .map(p => ({ body: p.aId, involved: p.playerInvolved, caused: p.playerCaused, deltaV: p.playerDeltaV }));
  assert.deepEqual(flags, [
    { body: underCap.id, involved: false, caused: true, deltaV: 0 },
    { body: wreck.id, involved: false, caused: true, deltaV: 0 },
    { body: ambient.id, involved: false, caused: false, deltaV: 0 },
  ]);
});

test('a carried contact preserves a later throw by the same body', (t) => {
  const previous = COMBAT_FLAGS.weaponImpulseConsequences;
  COMBAT_FLAGS.weaponImpulseConsequences = true;
  t.after(() => { COMBAT_FLAGS.weaponImpulseConsequences = previous; });
  const h = harness();
  h.state.tick = 200;
  h.ent('P');
  const wreck = h.ent('wreck', { type: 'wreck' });
  const crate = h.ent('crate', { type: 'payload' });
  const victim = h.ent('victim', { type: 'ship' });

  const consequences = h.sys.registry.get('collisionConsequences');
  consequences._pairTicks = new Map();
  const causes = [];
  consequences._resolveContact = (a, b, payload, impulse, tick, provenance) => {
    causes.push({ other: b.id, tick, actor: provenance?.actorId ?? null });
  };
  const emit = h.sys.bus.emit;
  h.sys.bus.emit = (event, payload) => {
    emit(event, payload);
    if (event === 'physics:impact' && payload.aId === wreck.id) consequences._onImpact(payload);
  };

  const ambient = [];
  for (let i = 0; i < SG02_IMPACT_FANOUT_CAP; i++) {
    ambient.push(receipt(h.ent('a' + i).id, h.ent('b' + i).id));
  }
  h.push([...ambient, receipt(wreck.id, crate.id)]);
  h.sys._emitSg02ContactImpacts(h.state);
  assert.deepEqual(causes, [], 'the original contact waits because it was ambient');

  h.state.tick++;
  recordImpulseProvenance(wreck, { actorId: 'P', tag: 'massline_throw', appliedTick: 201, magnitude: 900 });
  h.push([...ambient, receipt(wreck.id, victim.id)]);
  h.sys._emitSg02ContactImpacts(h.state);
  assert.deepEqual(causes, [
    { other: crate.id, tick: 200, actor: null },
    { other: victim.id, tick: 201, actor: 'P' },
  ]);
});

test('impact fan-out: a carried receipt whose body died or was recycled is skipped', () => {
  const h = harness();
  for (let i = 0; i < 100; i++) h.ent('r' + i);
  const burst = [];
  for (let i = 0; i < 80; i += 2) burst.push(receipt('r' + i, 'r' + (i + 1)));
  h.push(burst);
  h.sys._emitSg02ContactImpacts(h.state);
  // r70 died, r72 was recycled into a new occupant before the next tick.
  h.state.entities.get('r70').alive = false;
  h.state.entities.get('r72').occupantGeneration = 2;
  h.state.tick = 2;
  h.sys._emitSg02ContactImpacts(h.state);
  assert.equal(h.emits.length, 40 - 2);
  assert.ok(!h.emits.some((e) => e.a === 'r70' || e.a === 'r72'));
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
