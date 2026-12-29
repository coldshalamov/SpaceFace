// W2 — Separate removal, loss and transfer.
// Record-only eviction is not death; a kill before or after demotion lands on
// the same tombstone; a vessel-custody transfer terminates the living-world
// slot without killing the hull; a delayed old capture cannot resurrect a
// terminal record; a finished job's anchor releases only when no remaining
// mission still needs the record. Fixture idioms copied from
// test/world-residency-actor-continuity.test.mjs (bootWorld, drainArrivals,
// injectScenario) and test/world-residency.test.mjs (forced tier demote).
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { world as worldSystem } from '../src/systems/world.js';
import { RESIDENCY_TIER, sectorGlobalOrigin } from '../src/data/sectorCoordinates.js';
import {
  RECORD_KIND,
  ensureWorldRecords,
  upsertRecord,
} from '../src/world/worldRecords.js';

const HELIOS = 'sector_helios_prime';

function bootWorld(seed = 4242) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.meta.seed = seed;
  const bus = createBus();
  const helpers = {};
  const ctx = { state, bus, helpers, registry: null };
  core.init(ctx);
  const player = helpers.spawnEntity({
    type: 'ship', pos: { x: 0, z: 0 }, radius: 4, mass: 12, hull: 100, hullMax: 100, collides: true,
  });
  state.playerId = player.id;
  player.isPlayer = true;
  player.vel = player.vel || { x: 0, z: 0 };
  player.flags = player.flags || { boosting: false, docked: false, invuln: false, noInterp: false };
  const world = Object.assign(Object.create(worldSystem), {});
  world.init(ctx);
  return { state, bus, helpers, world, player };
}

function drainArrivals(world) {
  for (let i = 0; i < 512; i++) {
    let more = false;
    if (world._activeContinuousEnter && world._drainContinuousSectorEnter(1024)) more = true;
    if (world._activeEnter && !world._activeEnter.done) {
      world._drainDeferredSectorEnter(1024, false);
      more = more || !world._activeEnter.done;
    }
    if (world._pendingResidency && world._pendingResidency.length) {
      world._drainResidencyQueue(1024);
      more = more || world._pendingResidency.length > 0;
    }
    if (!more) return;
  }
}

function injectActor(ctx, { entityData = {} } = {}) {
  const { state, world, helpers } = ctx;
  world.enterSector(HELIOS);
  drainArrivals(world);
  const o = sectorGlobalOrigin(HELIOS);
  const bag = state.world.sectorContents[HELIOS];
  const actor = helpers.spawnEntity({
    type: 'ship', team: 1, factionId: 'faction_reach',
    pos: { x: o.x + 180, z: o.z + 90 }, vel: { x: 0, z: 0 }, rot: 0.2,
    radius: 6, mass: 15, hull: 55, hullMax: 80, collides: true,
    data: {
      defId: 'ship_hornet', enemyTypeId: 'reaver_pirate', level: 2,
      homeSectorId: HELIOS, ...entityData,
    },
  });
  actor.homeSectorId = HELIOS;
  world._assignDurableRecordId(actor, HELIOS, RECORD_KIND.NPC, 'w2:actor', bag);
  bag.enemies.push(actor.id);
  const recordId = actor.data.worldRecordId;
  // Commit the durable record now (the demote capture path) so arms start
  // from a persisted identity, not just a stamp.
  world._commitSectorDurableRecords(HELIOS, { reason: 'w2-setup' });
  return { actor, recordId };
}

function recordOf(state, recordId) {
  return ensureWorldRecords(state.world).byId[recordId] || null;
}
function liveCount(state, recordId) {
  return state.entityIndex?.byWorldRecordIdCount?.get(recordId) || 0;
}
function demote(ctx) {
  ctx.world._setSectorTier(HELIOS, RESIDENCY_TIER.RECORD_ONLY, { reason: 'w2-test' });
  drainArrivals(ctx.world);
}
function promote(ctx) {
  ctx.world.enterSector(HELIOS);
  drainArrivals(ctx.world);
}

test('W2: record-only eviction is not death — the actor returns with identity intact', () => {
  const ctx = bootWorld();
  const { actor, recordId } = injectActor(ctx);
  demote(ctx);
  assert.equal(liveCount(ctx.state, recordId), 0, 'eviction removes the living body');
  const slept = recordOf(ctx.state, recordId);
  assert.ok(slept, 'record survives eviction');
  assert.equal(slept.outcome, 'active', 'eviction is not a terminal outcome');
  assert.equal(slept.alive, true, 'eviction does not kill the record');
  promote(ctx);
  assert.equal(liveCount(ctx.state, recordId), 1, 'exactly one body returns');
  const back = ctx.state.entityIndex.byWorldRecordId.get(recordId);
  assert.equal(back.hull, actor.hull, 'hull preserved across eviction');
});

test('W2: a kill before demotion and a kill after demotion agree — no resurrection', () => {
  // Kill before demotion.
  const before = bootWorld();
  const a = injectActor(before);
  before.world.markWorldRecordDestroyed(a.recordId, { outcome: 'destroyed' });
  a.actor.alive = false;
  demote(before);
  promote(before);
  assert.equal(liveCount(before.state, a.recordId), 0, 'killed-before-demote never returns');
  assert.equal(recordOf(before.state, a.recordId).outcome, 'destroyed');

  // Kill after demotion (record-only sleep, then terminal fact).
  const after = bootWorld();
  const b = injectActor(after);
  demote(after);
  assert.equal(recordOf(after.state, b.recordId).outcome, 'active');
  after.world.markWorldRecordDestroyed(b.recordId, { outcome: 'destroyed' });
  promote(after);
  assert.equal(liveCount(after.state, b.recordId), 0, 'killed-after-demote never returns');
  assert.equal(recordOf(after.state, b.recordId).outcome, 'destroyed');
});

test('W2: a delayed old capture cannot resurrect a terminal record', () => {
  const ctx = bootWorld();
  const { recordId } = injectActor(ctx);
  const pristine = structuredClone(recordOf(ctx.state, recordId));
  ctx.world.markWorldRecordDestroyed(recordId, { outcome: 'destroyed' });
  const merged = upsertRecord(ensureWorldRecords(ctx.state.world), { ...pristine, alive: true, outcome: 'active' });
  assert.equal(merged.outcome, 'destroyed', 'tombstone wins over the delayed capture');
  assert.equal(merged.alive, false);
});

test('W2: vessel custody transfer ends the slot, not the hull — and no twin on return', () => {
  // Proven path: world terminates its slot and never rematerializes a twin.
  // The hull's later materialization is shipjack's (vessel registry +
  // materializationOwner), not the world record's — asserted here only as
  // "world creates no second body for this record".
  const ctx = bootWorld();
  const { actor, recordId } = injectActor(ctx, { entityData: { vesselId: 'vessel-w2' } });
  const hullBefore = actor.hull;
  assert.equal(ctx.world.transferRecordToVesselCustody(actor.id, 'vessel-w2'), true);
  const rec = recordOf(ctx.state, recordId);
  assert.equal(rec.outcome, 'destroyed', 'the living-world slot terminated');
  assert.equal(rec.extra?.custodyOutcome, 'custody_transferred', 'custody provenance preserved');
  assert.equal(actor.alive, true, 'the hull itself lives on at transfer');
  assert.equal(actor.hull, hullBefore, 'transfer does not touch the hull');
  assert.equal(actor.data.persistenceOwner, 'shipjack');
  demote(ctx);
  promote(ctx);
  assert.equal(liveCount(ctx.state, recordId), 0, 'world rematerializes no twin for the transferred slot');
  assert.equal(recordOf(ctx.state, recordId).outcome, 'destroyed', 'the slot stays terminated after return');
});

test('W2: a finished job anchor releases only when no remaining mission needs the record', () => {
  const ctx = bootWorld();
  const { recordId } = injectActor(ctx);
  const bag = ensureWorldRecords(ctx.state.world);
  bag.byId[recordId] = { ...bag.byId[recordId], jobId: 'job:w2-anchor', retentionClass: 'permanent' };
  // A still-active mission references the record through its params only
  // (the record itself carries no missionId stamp yet).
  ctx.state.missions = { active: [{
    id: 'w2-mission', type: 'escort', status: 'active',
    params: { subjectRecordId: recordId },
  }] };
  assert.equal(ctx.world.clearWorldRecordJobAnchor(recordId, 'job:w2-anchor'), false,
    'anchor stays while a remaining mission needs the record');
  assert.equal(recordOf(ctx.state, recordId).retentionClass, 'permanent');
  ctx.state.missions.active = [];
  assert.equal(ctx.world.clearWorldRecordJobAnchor(recordId, 'job:w2-anchor'), true,
    'anchor releases once no mission needs it');
  assert.notEqual(recordOf(ctx.state, recordId).retentionClass, 'permanent');
});
