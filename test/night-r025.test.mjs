// R025 trial suite for src/combat/statuses.js rank/lookup/alloc sites.
//
// Census (derived from live producers, current lines pre-R025):
// - advance(): kernel prePhysics steps every roster combatant each tick
//   (kernel.js stepCombatant); quiet empty hulls exit via hasActiveStatusKeys
//   before any sort. Active hulls pay Object.keys().sort() at statuses.js:429
//   (lexical expiry order) and a conditional rebuild at :479 only after a
//   mutation (expiry or due attempt); the no-mutation tick reuses the entry
//   snapshot (:476). Full lexical order is observable in expiry traces/emits
//   and periodic routing order, and k <= distinct catalog ids (11 defs).
// - orderPendingStatuses (:315): sort fires only when the pushed row breaks
//   (applyTick, seq) order; the common tick+1/monotonic-seq push is a scan.
//   Full order is load-bearing (due prefix + admission tiebreak in advance).
// - spreadBurning (:145): one beat per 6 ticks (tick%6 + spreadTick dedup);
//   source order spends the shared 6-per-window budget, so it is observable.
//   Input arrives in integer-key order (near-sorted; engine sort is linear on
//   presorted runs) over the small set of currently burning hulls.
// - collectSpreadCandidates fallback sort (:302) + entities.values() (:294):
//   only when no step grid is published. Live flight publishes the grid in
//   the core prelude (coreSystem.js buildStepSpatialQuery) and
//   queryStepCandidates returns id-ordered rows; the fallback serves
//   headless/preview states and spends the same budget in candidate order.
// - isStatusImmune indexOf (:670): every catalog def carries 0-1 immunity
//   tags (combatDefs STATUS_DEFS) and every live profile carries [], copied
//   sorted at runtime creation, so the scan is over at most a fixture's tags.
// - tendFlameTrails new Array(pointLimit) (:211): pointLimit 15
//   (hazardTotems INDUCTION_CRUCIBLE.charged), allocated once per trail id
//   and retained as the ring buffer in the trails map until drained+unseen.
// - scalePacket entries/map (:690/:692): one caller (advance periodic, :491),
//   for the only two periodic defs (burning/goo, every 30 ticks, fixed
//   5-channel packets with no statuses). Result is routed synchronously,
//   deep-cloned if the kernel defers it, and freshly built per call.
//
// Landed: scalePacket channels fuse only (for-in own-key order, fresh
// per call); statuses keeps Array#map (retained result). All other sites
// STOP-COLD per the derivations above;
// these trials pin their observable behaviour so a future change must keep
// parity. Limits: sort/entries internals are not instrumented (no global
// patching); counts come from honest seams only (traces, bus emits, routed
// packets, fireWake payloads). Spread trials run the no-grid fallback
// because fixtures publish no step grid. Immunity tags are injected on the
// runtime row (the live seam seam-combat-statuses already uses) because no
// live profile carries any today. statuses.js reads no RNG (no Math.random,
// no state.rng), pinned here by identical traces across runs.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createCombatCatalog, ensureCombatant, ensureCombatState } from '../src/combat/runtime.js';
import { createStatusService } from '../src/combat/statuses.js';
import { INDUCTION_CRUCIBLE } from '../src/data/hazardTotems.js';

function bootSingle() {
  const state = { tick: 0, combat: {}, meta: { seed: 4242 } };
  ensureCombatState(state);
  const entity = {
    id: 2, type: 'ship', alive: true, team: 1,
    pos: { x: 10, z: 0 }, vel: { x: 0, z: 0 }, hull: 80, hullMax: 80,
  };
  const catalog = createCombatCatalog();
  const runtime = ensureCombatant(state, entity, catalog);
  const bus = createBus();
  const applied = [];
  bus.on('combat:statusApplied', (p) => applied.push(p));
  const statuses = createStatusService({ state, catalog, bus });
  return { state, entity, runtime, statuses, applied, bus, catalog };
}

function traceKinds(state, kind) {
  return ((state.combat.trace && state.combat.trace.events) || [])
    .filter((event) => event.kind === kind);
}

function bootWorld({ reverse = false, nodes = [] } = {}) {
  const state = {
    tick: 0, combat: {}, meta: { seed: 4242 }, playerId: 1,
    run: { ruleset: 'swarm', pilot: { nodes } },
  };
  ensureCombatState(state);
  state.entities = new Map();
  state.entityList = [];
  const bus = createBus();
  const catalog = createCombatCatalog();
  const statuses = createStatusService({ state, catalog, bus });
  const wakes = [];
  bus.on('hazard:fireWake', (p) => wakes.push(p));
  function addBody(id, x, type = 'ship') {
    const entity = {
      id, type, alive: true, team: id === 1 ? 0 : 1,
      pos: { x, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, hull: 100, hullMax: 100, data: {},
    };
    state.entities.set(id, entity);
    state.entityList.push(entity);
    const runtime = ensureCombatant(state, entity, catalog);
    return { entity, runtime };
  }
  function advanceAt(tick, route = () => ({ ok: true })) {
    state.tick = tick;
    for (const entity of [...state.entities.values()]) {
      const runtime = state.combat.entities[entity.id];
      if (runtime) statuses.advance(entity, runtime, route);
    }
  }
  return { state, bus, catalog, statuses, wakes, addBody, advanceAt };
}

function igniteSource(world, source, attackerId) {
  const result = world.statuses.schedule(source.entity, source.runtime,
    { id: 'status_burning', stacks: 1, applyTick: 0 }, { attackerId });
  assert.equal(result.ok, true);
  world.advanceAt(0);
  assert.ok(source.runtime.statuses.status_burning, 'source burn must be live');
}

test('rank: spread spends candidates in ascending id order regardless of map insertion (fallback sort)', () => {
  const run = (reverse) => {
    const world = bootWorld({ reverse });
    const source = world.addBody(10, 0);
    const ids = [30, 15, 20];
    const ordered = reverse ? [...ids].reverse() : ids;
    for (const id of ordered) world.addBody(id, 20);
    if (reverse) {
      // Force true reverse Map iteration for the candidate fallback.
      const entries = [...world.state.entities.entries()].reverse();
      world.state.entities = new Map(entries);
    }
    igniteSource(world, source, 99);
    world.advanceAt(6); // first spread beat after the tick-0 application
    return traceKinds(world.state, 'status.spread').map((e) => e.targetId);
  };
  assert.deepEqual(run(false), [15, 20, 30]);
  assert.deepEqual(run(true), [15, 20, 30], 'insertion order must not change spend order');
});

test('rank: all-ineligible and empty worlds spread nothing and emit no wake', () => {
  const world = bootWorld();
  const source = world.addBody(10, 0);
  const dead = world.addBody(15, 20);
  dead.entity.alive = false;
  world.addBody(20, 20, 'asteroid'); // cold asteroid: not flammable
  world.addBody(25, 500); // in reach of nothing (distance gate)
  world.addBody(99, 20); // the attacker id is skipped by the spread rule
  igniteSource(world, source, 99);
  world.advanceAt(6);
  world.advanceAt(12);
  assert.deepEqual(traceKinds(world.state, 'status.spread'), []);

  const empty = bootWorld();
  empty.addBody(10, 0);
  empty.addBody(15, 20);
  empty.advanceAt(6);
  assert.deepEqual(traceKinds(empty.state, 'status.spread'), []);
  assert.deepEqual(empty.wakes, [], 'no trails exist to wake');
});

test('rank: expiry emits in full lexical order, not application order', () => {
  const { state, entity, runtime, statuses, bus } = bootSingle();
  try {
    for (const id of ['status_ionized', 'status_goo', 'status_burning']) {
      assert.equal(statuses.schedule(entity, runtime, { id, stacks: 1, applyTick: 0 }, { attackerId: 4 }).ok, true);
    }
    statuses.advance(entity, runtime, () => {});
    assert.deepEqual(Object.keys(runtime.statuses).sort(), ['status_burning', 'status_goo', 'status_ionized']);
    state.tick = 300;
    statuses.advance(entity, runtime, () => { throw new Error('expired hulls route nothing'); });
    assert.deepEqual(
      traceKinds(state, 'status.expired').map((e) => e.statusId),
      ['status_burning', 'status_goo', 'status_ionized'],
    );
    assert.deepEqual(runtime.statuses, {});
  } finally { bus.clear(); }
});

test('rank: simultaneous periodics route in lexical order with scaled contents', () => {
  const { state, entity, runtime, statuses, bus } = bootSingle();
  try {
    assert.equal(statuses.schedule(entity, runtime, { id: 'status_goo', stacks: 1, applyTick: 0 }, { attackerId: 4 }).ok, true);
    assert.equal(statuses.schedule(entity, runtime, { id: 'status_burning', stacks: 1, applyTick: 0 }, { attackerId: 4 }).ok, true);
    statuses.advance(entity, runtime, () => {});
    const routed = [];
    state.tick = 30;
    statuses.advance(entity, runtime, (payload) => { routed.push(payload); return { ok: true }; });
    assert.deepEqual(routed.map((p) => p.packet.source.statusId), ['status_burning', 'status_goo']);
    assert.equal(routed[0].packet.channels.thermal, 4);
    assert.equal(routed[1].packet.channels.kinetic, 3);
  } finally { bus.clear(); }
});

test('rank: pending rows apply by (applyTick, admission seq) after off-order pushes', () => {
  const { state, entity, runtime, statuses, applied, bus } = bootSingle();
  try {
    assert.equal(statuses.schedule(entity, runtime, { id: 'status_ionized', stacks: 1, applyTick: 10 }, { attackerId: 4 }).ok, true);
    assert.equal(statuses.schedule(entity, runtime, { id: 'status_burning', stacks: 1, applyTick: 5 }, { attackerId: 4 }).ok, true);
    assert.equal(statuses.schedule(entity, runtime, { id: 'status_goo', stacks: 1, applyTick: 5 }, { attackerId: 4 }).ok, true);
    assert.deepEqual(runtime.pendingStatuses.map((p) => p.id),
      ['status_burning', 'status_goo', 'status_ionized']);
    state.tick = 5;
    statuses.advance(entity, runtime, () => {});
    assert.deepEqual(applied.map((p) => p.statusId), ['status_burning', 'status_goo'],
      'equal applyTicks keep admission order');
    assert.deepEqual(runtime.pendingStatuses.map((p) => p.id), ['status_ionized']);
    state.tick = 10;
    statuses.advance(entity, runtime, () => {});
    assert.deepEqual(applied.map((p) => p.statusId), ['status_burning', 'status_goo', 'status_ionized']);
  } finally { bus.clear(); }
});

test('rank: quiet ticks after application change nothing and route nothing', () => {
  const { state, entity, runtime, statuses, bus } = bootSingle();
  try {
    assert.equal(statuses.schedule(entity, runtime, { id: 'status_ionized', stacks: 1, applyTick: 0 }, { attackerId: 4 }).ok, true);
    statuses.advance(entity, runtime, () => {});
    const tracesBefore = traceKinds(state, 'status.periodic').length;
    for (const tick of [1, 2, 3]) {
      state.tick = tick;
      let calls = 0;
      const changed = statuses.advance(entity, runtime, () => { calls++; return { ok: true }; });
      assert.equal(changed, false);
      assert.equal(calls, 0);
    }
    assert.ok(runtime.statuses.status_ionized, 'active status survives quiet ticks');
    assert.equal(traceKinds(state, 'status.periodic').length, tracesBefore);
  } finally { bus.clear(); }
});

test('lookup: duplicate and shuffled immunity tags refuse identically; removal reopens', () => {
  const { state, entity, runtime, statuses, bus, applied } = bootSingle();
  try {
    runtime.immunityTags = ['thermal_immune', 'thermal_immune'];
    assert.deepEqual(statuses.schedule(entity, runtime, { id: 'status_burning', stacks: 1 }, { attackerId: 4 }),
      { ok: false, reason: 'immune' });
    runtime.immunityTags = ['thermal_immune', 'ion_immune'];
    assert.equal(statuses.schedule(entity, runtime, { id: 'status_ionized', stacks: 1 }, { attackerId: 4 }).reason, 'immune');
    runtime.immunityTags = ['ion_immune', 'thermal_immune'];
    assert.equal(statuses.schedule(entity, runtime, { id: 'status_burning', stacks: 1 }, { attackerId: 4 }).reason, 'immune');
    assert.equal(runtime.pendingStatuses.length, 0);
    assert.equal(traceKinds(state, 'status.immune').length, 3);

    runtime.immunityTags = [];
    assert.equal(statuses.schedule(entity, runtime, { id: 'status_burning', stacks: 1 }, { attackerId: 4 }).ok, true);
    runtime.immunityTags = ['thermal_immune']; // arrives between schedule and apply
    state.tick += 1;
    statuses.advance(entity, runtime, () => { throw new Error('refused burns route nothing'); });
    assert.equal(runtime.statuses.status_burning, undefined);
    assert.equal(applied.filter((p) => p.statusId === 'status_burning').length, 0);
    assert.equal(runtime.pendingStatuses.length, 0);
  } finally { bus.clear(); }
});

test('lookup: a respawned occupant with the same id inherits no immunity index', () => {
  const { entity, runtime, statuses, bus, catalog, state } = bootSingle();
  try {
    const bodyA = { ...entity, id: 7, occupantGeneration: 'gen-a', data: {} };
    const runtimeA = ensureCombatant(state, bodyA, catalog);
    runtimeA.immunityTags = ['thermal_immune'];
    assert.equal(statuses.schedule(bodyA, runtimeA, { id: 'status_burning', stacks: 1 }, { attackerId: 4 }).reason, 'immune');

    const bodyB = { ...entity, id: 7, occupantGeneration: 'gen-b', data: {} };
    const runtimeB = ensureCombatant(state, bodyB, catalog);
    assert.notEqual(runtimeB, runtimeA);
    assert.deepEqual(runtimeB.immunityTags, [], 'fresh occupant starts from its profile tags');
    assert.equal(statuses.schedule(bodyB, runtimeB, { id: 'status_burning', stacks: 1 }, { attackerId: 4 }).ok, true);
  } finally { bus.clear(); }
});

function burningBoot(stacks) {
  const boot = bootSingle();
  const { state, entity, runtime, statuses } = boot;
  assert.equal(statuses.schedule(entity, runtime,
    { id: 'status_burning', stacks, applyTick: 0 }, { attackerId: 4 }).ok, true);
  statuses.advance(entity, runtime, () => {});
  assert.equal(runtime.statuses.status_burning.stacks, stacks);
  return boot;
}

test('alloc: periodic packets are fresh per call; retaining and mutating one never touches another', () => {
  const { state, entity, runtime, statuses, bus } = burningBoot(3);
  try {
    const packets = [];
    const route = (payload) => { packets.push(payload.packet); return { ok: true }; };
    state.tick = 30;
    statuses.advance(entity, runtime, route);
    state.tick = 60;
    statuses.advance(entity, runtime, route);
    state.tick = 90;
    statuses.advance(entity, runtime, route);
    assert.equal(packets.length, 3);
    const [first, second, third] = packets;
    assert.notEqual(first, second);
    assert.notEqual(first, third, 'a pool-of-2 would hand the first slot back to the third packet');
    assert.notEqual(first.channels, second.channels);
    assert.notEqual(first.channels, third.channels);
    assert.notEqual(first.statuses, second.statuses);
    assert.notEqual(first.statuses, third.statuses);
    assert.notEqual(second.channels, third.channels);
    assert.notEqual(second.statuses, third.statuses);
    // deepEqual is order-blind, so pin the live packet's insertion order
    // (combatDefs.js status_burning packet) explicitly on every retained packet.
    const liveOrder = ['kinetic', 'thermal', 'ion', 'plasma', 'phase'];
    assert.deepEqual(Object.keys(first.channels), liveOrder);
    assert.deepEqual(Object.keys(second.channels), liveOrder);
    assert.deepEqual(Object.keys(third.channels), liveOrder);
    const shape = (p) => ({
      channels: p.channels, penetration: p.penetration, impulse: p.impulse, heat: p.heat, statuses: p.statuses,
    });
    assert.deepEqual(shape(second), shape(first));
    assert.deepEqual(shape(third), shape(first));
    assert.equal(first.heat, 3);
    assert.equal(first.channels.thermal, 12);
    assert.equal(first.channels.kinetic, 0);
    assert.deepEqual(first.statuses, []);
    third.channels.thermal = 999;
    third.statuses.push({ id: 'status_goo', stacks: 1 });
    assert.equal(first.channels.thermal, 12, 'retained packet must not alias the third packet');
    assert.deepEqual(first.statuses, []);
    assert.equal(second.channels.thermal, 12, 'second retained packet must not alias the third packet');
    assert.deepEqual(second.statuses, []);
  } finally { bus.clear(); }
});

// Live periodic packets (combatDefs.js status_burning/status_goo) carry
// statuses: [] and plain own-key channels, so element-copy and inherited-key
// semantics have no live instance. This probe def drives the same seam
// (advance periodic -> scalePacket -> routeDamage) with both features present.
test('alloc: probe periodic copies status elements per packet and drops inherited channels', () => {
  const { state, entity, runtime, statuses, bus, catalog } = bootSingle();
  try {
    const probePacket = {
      channels: Object.assign(Object.create({ phase: 99, inheritedOnly: 7 }), { kinetic: 1, thermal: 2 }),
      penetration: 0, heat: 2, statuses: [{ id: 'status_goo', stacks: 2 }],
    };
    catalog.statuses.set('status_probe', {
      id: 'status_probe', version: 1, tags: [], durationTicks: 120,
      stacking: { mode: 'stack', maxStacks: 3 }, immunityTags: [], effects: {}, interactions: [],
      periodic: { everyTicks: 30, packet: probePacket }, cueId: null,
    });
    assert.equal(statuses.schedule(entity, runtime,
      { id: 'status_probe', stacks: 2, applyTick: 0 }, { attackerId: 4 }).ok, true);
    statuses.advance(entity, runtime, () => {});
    assert.ok(runtime.statuses.status_probe, 'probe status must be live');

    const packets = [];
    const route = (payload) => { packets.push(payload.packet); return { ok: true }; };
    for (const tick of [30, 60, 90]) {
      state.tick = tick;
      statuses.advance(entity, runtime, route);
    }
    assert.equal(packets.length, 3);
    const [first, second, third] = packets;
    assert.deepEqual(Object.keys(first.channels), ['kinetic', 'thermal'],
      'own channels keep insertion order; inherited enumerable keys are excluded');
    assert.equal(first.channels.phase, undefined);
    assert.equal(first.heat, 4);
    assert.deepEqual(first.statuses, [{ id: 'status_goo', stacks: 2 }]);
    assert.notEqual(first.statuses[0], second.statuses[0], 'elements are copied per packet, not shared');
    assert.notEqual(first.statuses[0], third.statuses[0]);

    third.channels.thermal = 999;
    third.statuses[0].stacks = 999;
    third.statuses.push({ id: 'status_burning', stacks: 1 });
    for (const retained of [first, second]) {
      assert.deepEqual(retained.channels, { kinetic: 2, thermal: 4 });
      assert.equal(retained.heat, 4);
      assert.deepEqual(retained.statuses, [{ id: 'status_goo', stacks: 2 }],
        'mutating the third packet must leave retained element objects intact');
    }
    assert.equal(probePacket.statuses[0].stacks, 2, 'packet elements are spread copies, not the source row');
  } finally { bus.clear(); }
});

test('alloc: re-entrant routing (nested advance and schedule) leaves the outer packet intact', () => {
  {
    const { state, entity, runtime, statuses, bus } = burningBoot(1);
    try {
      const packets = [];
      let reentered = false;
      const innerRoute = (payload) => { packets.push(payload.packet); return { ok: true }; };
      const outerRoute = (payload) => {
        packets.push(payload.packet);
        if (!reentered) {
          reentered = true;
          statuses.advance(entity, runtime, innerRoute);
        }
        return { ok: true };
      };
      state.tick = 30;
      statuses.advance(entity, runtime, outerRoute);
      assert.equal(packets.length, 2, 'outer plus one nested periodic');
      assert.notEqual(packets[0], packets[1]);
      assert.deepEqual(packets[0].channels, packets[1].channels);
      assert.deepEqual(Object.keys(packets[0].channels),
        ['kinetic', 'thermal', 'ion', 'plasma', 'phase'],
        'channel order is insertion order, not merely equal contents');
      assert.equal(runtime.statuses.status_burning.nextPeriodicTick, 90,
        'nested tick consumed 30->60, outer resume adds its own 30');
    } finally { bus.clear(); }
  }
  {
    const { state, entity, runtime, statuses, bus } = burningBoot(1);
    try {
      let captured = null;
      let snapshot = null;
      let scheduled = false;
      const route = (payload) => {
        if (!scheduled) {
          scheduled = true;
          captured = payload.packet;
          snapshot = JSON.parse(JSON.stringify(payload.packet));
          assert.equal(statuses.schedule(entity, runtime,
            { id: 'status_goo', stacks: 1 }, { attackerId: 4 }).ok, true);
        }
        return { ok: true };
      };
      state.tick = 30;
      statuses.advance(entity, runtime, route);
      assert.deepEqual(JSON.parse(JSON.stringify(captured)), snapshot,
        'scheduling inside routing must not mutate the in-flight packet');
      assert.deepEqual(runtime.pendingStatuses.map((p) => p.id), ['status_goo']);
      state.tick = 31;
      statuses.advance(entity, runtime, () => ({}));
      assert.ok(runtime.statuses.status_goo, 'mid-route schedule applies next tick');
    } finally { bus.clear(); }
  }
});

test('alloc: flame trail ring populates to the limit, drains with age, and recycles fresh', () => {
  const world = bootWorld({ nodes: ['gunner_flame', 'gunner_flame', 'gunner_flame'] });
  const source = world.addBody(1, 0);
  source.entity.vel = { x: 100, z: 0 };
  igniteSource(world, source, 1); // playerId 1 at flame rank 3: trail-bearing burn
  const limit = INDUCTION_CRUCIBLE.charged.pointLimit;
  for (let tick = 6; tick <= 60; tick += 6) world.advanceAt(tick);
  const counts = () => world.wakes.filter((w) => w.entityId === 1).map((w) => w.points.length);
  assert.deepEqual(counts().slice(0, 3), [1, 2, 3]);
  assert.ok(counts().every((n) => n <= limit), 'ring never exceeds pointLimit');
  assert.equal(Math.max(...counts()), 10);

  source.entity.vel = { x: 0, z: 0 };
  for (let tick = 66; tick <= 156; tick += 6) world.advanceAt(tick);
  const drained = counts();
  assert.ok(drained.includes(0), 'drained trail emits its empty wake before deletion');
  assert.equal(world.wakes.filter((w) => w.entityId === 1).at(-1).tick, 150,
    'last point (tick 60) ages out at beat 150; later beats emit nothing for the id');

  assert.equal(world.statuses.schedule(source.entity, source.runtime,
    { id: 'status_burning', stacks: 1, applyTick: 156 }, { attackerId: 1 }).ok, true);
  world.advanceAt(157);
  source.entity.vel = { x: 100, z: 0 };
  world.advanceAt(162);
  const recycled = world.wakes.filter((w) => w.entityId === 1).at(-1);
  assert.equal(recycled.tick, 162);
  assert.equal(recycled.points.length, 1, 'recycled trail starts a fresh ring');
});
