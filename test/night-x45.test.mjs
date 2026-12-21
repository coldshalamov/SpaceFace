// X45 packet — one blast, one wreck, one group of survivors.
//
// Driven through the live producer surface (entity:killed as combat.kill publishes
// it: victim marked dead, body still in the store, then the deferred mint drain and
// the corpse sweep), with aftermathWrecks, combatOutcome and dyingHull on the same
// bus as production registers them. Pins:
//   * a second routing of the same death (another killer, or a later tick while the
//     corpse is still in the store — the INF-034 shape) mints no second marker, wreck,
//     dying record or rupture, and mining's plan names the one wreck;
//   * two distinct hulls dying together still get one wreck and one dying record
//     each, in the sector's single zone-less ecology field;
//   * the salvage pickup completes exactly once, and a repeat observation of the
//     salvaged life resurrects nothing (mining stands down);
//   * a recycled entity id is a new life: its death gets its own marker, wreck and
//     record, and the old life's stale completion receipt claims nothing;
//   * a stale kill receipt cannot unbind an ecology slot that has rebound to a
//     recycled live inhabitant (only the bound occupant's own receipts can).
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { combatOutcome } from '../src/systems/combatOutcome.js';
import { dyingHull } from '../src/systems/dyingHull.js';

const SECTOR = 'sector_tethys_junction';
const DT = 1 / 60;

function makeHarness() {
  const state = createGameState(4242);
  state.mode = 'flight';
  state.tick = 100;
  state.simTime = 10;
  state.ui = {};
  state.world = { currentSectorId: SECTOR, sectors: {} };
  const bus = createBus();
  const helpers = {};
  helpers.voice = { say() { return true; } };
  core.init({ state, bus, helpers, registry: null });
  const player = helpers.spawnEntity({
    type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, team: 0,
    hull: 100, hullMax: 100, data: { ai: { passive: true } },
  });
  state.playerId = player.id;
  player.isPlayer = true;
  const sys = Object.create(aftermathWrecks);
  sys.init({ state, bus, helpers, registry: null });
  const outcome = Object.create(combatOutcome);
  outcome.init({ state, bus, helpers, registry: null });
  const dying = Object.create(dyingHull);
  dying.init({ state, bus, helpers, registry: null });

  const seen = { begin: [], ruptured: [], completed: [] };
  bus.on('dyingHull:begin', (p) => seen.begin.push(p));
  bus.on('dyingHull:ruptured', (p) => seen.ruptured.push(p));
  bus.on('aftermathWreck:completed', (p) => seen.completed.push(p));

  const markers = () => state.aftermathWrecks.bySector[SECTOR] || [];
  const boundWrecks = (markerId = null) => state.entityList.filter((e) => e && e.alive !== false
    && e.type === 'wreck' && e.data && !e.data.arenaShardOf && (markerId == null || e.data.markerId === markerId));
  const drain = () => helpers.drainEntitySpawnJobs?.();
  const advance = (n) => {
    for (let i = 0; i < n; i++) {
      state.tick += 1;
      state.simTime += DT;
      dying.update(DT, state);
    }
  };
  const spawnVictim = (name, x, type = 'ship') => helpers.spawnEntity({
    type, team: 1, pos: { x, z: 0 }, vel: { x: 10, z: 0 }, rot: 0,
    radius: 12, mass: 48, hull: 100, hullMax: 100, factionId: 'faction_reach',
    data: { name, shipClass: 'frigate', ai: { hostileTeams: [0] } },
  });
  // combat.kill's published shape.
  const killPayload = (id, pos, killerId = player.id, type = 'ship') => ({
    id, killerId, type, pos: { x: pos.x, z: pos.z },
    factionId: 'faction_reach', victimClass: 'frigate',
    presentation: {
      cause: 'gun', position: { x: pos.x, z: pos.z }, direction: { x: 1, z: 0 },
      normal: null, surface: null, targetVelocity: { x: 10, z: 0 }, playerCaused: killerId === player.id,
    },
  });
  // Producer order: the victim is marked dead and the event fires while the body is
  // still in the store; deferred spawn jobs drain; the corpse sweep frees the id.
  // `beforeSweep` runs while the dead body is still in the store.
  const kill = (entity, beforeSweep = null) => {
    const pos = { x: entity.pos.x, z: entity.pos.z };
    entity.alive = false;
    bus.emit('entity:killed', killPayload(entity.id, pos, player.id, entity.type));
    drain();
    if (beforeSweep) beforeSweep(pos);
    helpers.removeEntity(entity.id, { immediate: true });
    bus.flush?.();
    return pos;
  };
  return {
    state, bus, helpers, player, sys, outcome, dying, seen,
    markers, boundWrecks, drain, advance, spawnVictim, kill, killPayload,
  };
}

function teardown(h) {
  h.dying.destroy?.();
  h.sys.destroy();
  h.outcome.destroy();
}

test('a second routing of the same death mints no second wreck, record or rupture; pickup claims once', () => {
  const h = makeHarness();
  try {
    const rival = h.spawnVictim('R', 2000);
    const a = h.spawnVictim('A', 95);
    h.kill(a, (posA) => {
      // Same tick, another killer: the tick- and killer-salted marker id differs, so
      // only the victim-life identity holds.
      h.bus.emit('entity:killed', h.killPayload(a.id, posA, rival.id));
      h.drain();
      // A later tick while the corpse is still in the store.
      h.advance(2);
      h.bus.emit('entity:killed', h.killPayload(a.id, posA));
      h.drain();
      const plan = h.sys.immediateWreckPlan(h.killPayload(a.id, posA, rival.id));
      assert.equal(plan?.markerId, h.markers()[0]?.markerId, 'mining is pointed at the one marker');
      assert.equal(plan?.spec ?? null, null, 'mining is never handed a second wreck spec');
    });
    h.drain();
    assert.equal(h.markers().length, 1, 'one marker for the hull');
    const markerA = h.markers()[0];
    assert.equal(markerA.victimId, a.id);
    assert.equal(h.boundWrecks(markerA.markerId).length, 1, 'exactly one bound wreck');
    assert.equal(h.boundWrecks().length, 1, 'no anonymous second body');
    assert.equal(h.seen.begin.length, 1, 'one dying begin');
    assert.equal(h.state.dyingHullRuntime.count, 1);
    assert.equal(
      h.state.combatOutcome.outcomes.filter((r) => r.entityId === a.id).length, 1,
      'one outcome receipt for the hull',
    );
    assert.equal(
      h.state.combatOutcome.aftermath?.targets?.salvage, markerA.markerId,
      'the aftermath offer retargets salvage to the one wreck',
    );

    h.advance(300);
    assert.equal(h.seen.ruptured.length, 1, 'exactly one rupture blast');
    assert.equal(h.seen.ruptured[0].markerId, markerA.markerId);

    const wreckA = h.boundWrecks(markerA.markerId)[0];
    const receipt = { wreckId: wreckA.id, markerId: markerA.markerId, source: 'player_beam' };
    h.bus.emit('salvage:completed', receipt);
    assert.equal(h.seen.completed.length, 1);
    assert.equal(h.markers().length, 0, 'the marker retires on completion');
    h.bus.emit('salvage:completed', receipt);
    assert.equal(h.seen.completed.length, 1, 'a second completion receipt claims nothing again');
  } finally {
    teardown(h);
  }
});

test('hulls dying together get one wreck each; a recycled id is a new life', () => {
  const h = makeHarness();
  try {
    const b = h.spawnVictim('B', 300);
    const c = h.spawnVictim('C', 500);
    const posB = { x: b.pos.x, z: b.pos.z };
    const posC = { x: c.pos.x, z: c.pos.z };
    // One contact kills both before the sweep (the double kill).
    b.alive = false;
    c.alive = false;
    h.bus.emit('entity:killed', h.killPayload(b.id, posB));
    h.bus.emit('entity:killed', h.killPayload(c.id, posC));
    h.drain();
    h.helpers.removeEntity(b.id, { immediate: true });
    h.helpers.removeEntity(c.id, { immediate: true });
    h.bus.flush?.();
    assert.equal(h.markers().length, 2, 'two hulls, two markers — not merged');
    assert.deepEqual(h.markers().map((m) => m.victimId).sort((x, y) => x - y), [b.id, c.id].sort((x, y) => x - y));
    for (const m of h.markers()) {
      assert.equal(h.boundWrecks(m.markerId).length, 1, `one wreck for ${m.markerId}`);
    }
    assert.equal(h.seen.begin.length, 2, 'one dying begin per hull');
    const fieldIds = Object.keys(h.state.aftermathWrecks.ecology || {})
      .filter((id) => h.state.aftermathWrecks.ecology[id].sectorId === SECTOR);
    assert.equal(fieldIds.length, 1, 'both wrecks share the one zone-less field');

    // A new hull wearing B's number while B's marker is live is a new life.
    const before = new Set(h.markers().map((m) => m.markerId));
    h.state.freeIds = [b.id];
    h.advance(1);
    const d = h.spawnVictim('D', 700);
    assert.equal(d.id, b.id, 'the allocator recycled the dead hull’s id onto D');
    h.kill(d);
    h.drain();
    assert.equal(h.markers().length, 3, 'the recycled id records its own marker beside the earlier wrecks');
    const markerD = h.markers().find((m) => !before.has(m.markerId));
    assert.equal(markerD.victimId, d.id);
    assert.equal(h.markers().filter((m) => m.victimId === d.id).length, 2, 'two rows share the recycled number');
    assert.equal(h.boundWrecks(markerD.markerId).length, 1, 'D has exactly one wreck');
    assert.equal(h.seen.begin.length, 3, 'D begins its own dying failure');
  } finally {
    teardown(h);
  }
});

test('a drone killed through combat (non-immediate removal) records once', () => {
  const h = makeHarness();
  try {
    const drone = h.spawnVictim('DR', 300, 'drone');
    const pos = { x: drone.pos.x, z: drone.pos.z };
    // combat.kill: removeEntity(id, { reason }) only marks it dead; the body stays
    // in the store for the emit and any second routing until the sweep.
    h.helpers.removeEntity(drone.id, { reason: 'combat_killed' });
    h.bus.emit('entity:killed', h.killPayload(drone.id, pos, h.player.id, 'drone'));
    h.drain();
    h.advance(1);
    h.bus.emit('entity:killed', h.killPayload(drone.id, pos, h.player.id, 'drone'));
    h.drain();
    h.helpers.removeEntity(drone.id, { immediate: true });
    h.bus.flush?.();
    assert.equal(h.markers().length, 1, 'one drone marker');
    assert.equal(h.boundWrecks(h.markers()[0].markerId).length, 1, 'one drone wreck');
    assert.equal(h.seen.begin.length, 1, 'one dying record');
  } finally {
    teardown(h);
  }
});

test('a repeat observation of a salvaged life resurrects nothing', () => {
  const h = makeHarness();
  try {
    const a = h.spawnVictim('A', 95);
    h.kill(a, (posA) => {
      const markerA = h.markers()[0];
      const wreckA = h.boundWrecks(markerA.markerId)[0];
      h.bus.emit('salvage:completed', { wreckId: wreckA.id, markerId: markerA.markerId, source: 'player_beam' });
      assert.equal(h.seen.completed.length, 1);
      assert.equal(h.markers().length, 0, 'completion retires the marker');
      const wrecksAfter = h.boundWrecks().length;

      h.bus.emit('entity:killed', h.killPayload(a.id, posA));
      h.drain();
      assert.equal(h.markers().length, 0, 'no marker resurrected');
      assert.equal(h.boundWrecks().length, wrecksAfter, 'no second wreck body');
      const plan = h.sys.immediateWreckPlan(h.killPayload(a.id, posA));
      assert.equal(plan?.deferred, true, 'mining stands down instead of minting an anonymous wreck');
      assert.equal(plan?.markerId, markerA.markerId);
    });
    assert.equal(h.seen.begin.length, 1, 'no second dying begin');
  } finally {
    teardown(h);
  }
});

test('entity-id reuse: a stale completion cannot resurrect or claim the recycled id’s new wreck', () => {
  const h = makeHarness();
  try {
    const a = h.spawnVictim('A', 95);
    h.kill(a);
    h.drain();
    const markerA = h.markers()[0];
    const wreckA = h.boundWrecks(markerA.markerId)[0];
    assert.ok(wreckA, 'the kill minted its wreck');
    const wreckAId = wreckA.id;
    const wreckAGeneration = wreckA.occupantGeneration;

    h.bus.emit('salvage:completed', { wreckId: wreckAId, markerId: markerA.markerId, source: 'player_beam' });
    assert.equal(h.seen.completed.length, 1);
    assert.equal(h.markers().length, 0);
    h.helpers.removeEntity(wreckAId, { immediate: true });
    h.bus.flush?.();
    h.advance(3); // the dead hull's dying record releases as lost, never ruptures
    assert.equal(h.seen.ruptured.length, 0);

    h.state.freeIds = [wreckAId];
    const b = h.spawnVictim('B', 95);
    assert.equal(b.id, wreckAId, 'the new ship recycled the wreck id');

    h.bus.emit('salvage:completed', { wreckId: b.id, markerId: markerA.markerId, source: 'player_beam' });
    assert.equal(h.seen.completed.length, 1, 'stale receipt rejected after id reuse');
    assert.equal(h.markers().length, 0, 'no marker resurrected');

    h.kill(b);
    h.drain();
    assert.equal(h.markers().length, 1);
    const markerB = h.markers()[0];
    assert.notEqual(markerB.markerId, markerA.markerId);
    assert.equal(markerB.victimId, b.id);
    const wreckB = h.boundWrecks(markerB.markerId)[0];
    assert.ok(wreckB, 'the recycled id’s ship minted its own wreck');
    assert.notEqual(wreckB.id, b.id);

    h.bus.emit('salvage:completed', { wreckId: wreckB.id, markerId: markerA.markerId, source: 'player_beam' });
    assert.equal(h.seen.completed.length, 1, 'the old marker id cannot complete the new wreck');
    h.bus.emit('salvage:completed', { wreckId: wreckB.id, markerId: markerB.markerId, source: 'player_beam', occupantGeneration: wreckAGeneration });
    assert.equal(h.seen.completed.length, 1, 'a stale occupant generation cannot complete the new wreck');
    h.bus.emit('salvage:completed', { wreckId: wreckB.id, markerId: markerB.markerId, source: 'player_beam' });
    assert.equal(h.seen.completed.length, 2, 'the new wreck completes under its own marker');
    assert.equal(h.markers().length, 0);
    h.bus.emit('salvage:completed', { wreckId: wreckB.id, markerId: markerB.markerId, source: 'player_beam' });
    assert.equal(h.seen.completed.length, 2, 'and only once');
  } finally {
    teardown(h);
  }
});

test('ecology slot: a stale kill receipt cannot unbind a recycled live inhabitant', () => {
  const h = makeHarness();
  try {
    const field = {
      fieldId: 'x45field', sectorId: SECTOR, zoneId: null,
      roster: [{ id: 'slot1', role: 'scavenger', status: 'live' }],
    };
    h.state.aftermathWrecks.ecology[field.fieldId] = field;
    const slot = field.roster[0];
    const key = `${field.fieldId}::${slot.id}`;

    const a = h.spawnVictim('A', 95);
    const generationA = a.occupantGeneration;
    assert.equal(h.sys._bindEcologySlot(field, slot, a), true);
    assert.equal(h.sys._ecologySpawned.get(key), a.id, 'A owns the slot');

    h.helpers.removeEntity(a.id, { immediate: true });
    h.bus.flush?.();
    h.state.freeIds = [a.id];
    const b = h.spawnVictim('B', 300);
    assert.equal(b.id, a.id, 'B recycled A’s numeric id');
    assert.equal(h.sys._bindEcologySlot(field, slot, b), true);
    assert.equal(h.sys._ecologySpawnedEntity.get(key), b, 'the slot now binds the recycled occupant');

    assert.equal(h.sys._noteInhabitantGone(h.killPayload(a.id, a.pos)), false,
      'a kill receipt cannot retire a live replacement occupant');
    assert.equal(h.sys._ecologySpawnedEntity.get(key), b);
    assert.equal(slot.status, 'live', 'the slot is not marked gone');

    assert.equal(h.sys._noteInhabitantGone({ id: a.id, occupantGeneration: generationA }), false,
      'a stamped receipt for the departed life cannot retire B either');
    assert.equal(slot.status, 'live');

    // B's own death in producer order (dead before the emit) retires the slot.
    b.alive = false;
    assert.equal(h.sys._noteInhabitantGone(h.killPayload(b.id, b.pos)), true,
      'the bound occupant’s own kill receipt still unbinds');
    assert.equal(slot.status, 'gone');
    assert.equal(h.sys._ecologySpawned.has(key), false);

    assert.equal(h.sys._bindEcologySlot(field, slot, b), true);
    assert.equal(h.sys._noteInhabitantGone({ id: b.id, type: b.type, entity: b }), true,
      'a core destroyed receipt naming the bound object unbinds');
    assert.equal(slot.status, 'gone');
  } finally {
    teardown(h);
  }
});
