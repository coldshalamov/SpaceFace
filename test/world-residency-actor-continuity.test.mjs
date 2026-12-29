// W1 — Preserve an actor across three levels of detail (FULL → REDUCED → RECORD_ONLY).
// One production-shaped scenario driven three ways: inside resident capacity
// (Helios → Tethys → Helios under cap 3), genuine eviction (tight-cap forced
// RECORD_ONLY demote), and eviction with a damaged hull. Routing uses the
// continuous enterSector lane; free-flight dwell ticks shelf distant ships
// into far-actor rows instead of the residency record path (probe-verified).
// Fixture idioms are
// copied from test/world-residency.test.mjs (bootWorld, drainArrivals,
// forced tier demote, Helios<->Tethys hop assertions) and
// test/m2-world-records.test.mjs
// (durable NPC injection + _assignDurableRecordId, demote/promote asserts).
// Identity is matched by stable worldRecordId through the live entity index
// (state.entityIndex.byWorldRecordId / byWorldRecordIdCount), never by numeric
// entity id and never by an entityList scan.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { world as worldSystem } from '../src/systems/world.js';
import {
  RESIDENCY_TIER,
  sectorGlobalOrigin,
} from '../src/data/sectorCoordinates.js';
import {
  RECORD_KIND,
  MAX_HULL_LOSSES,
  MAX_RECORDS_PER_SECTOR,
  MAX_RETENTION_RECEIPTS,
  ensureWorldRecords,
  findLiveEntityForRecord,
} from '../src/world/worldRecords.js';
import { FRONTIER_RUMOR_RECEIPT_LIMIT } from '../src/data/frontierRumors.js';

const HELIOS = 'sector_helios_prime';
const CERES = 'sector_ceres_belt';
const TETHYS = 'sector_tethys_junction';
const MISSION_ID = 'w1_mission_npc';

// Copied from test/world-residency.test.mjs bootWorld (also m2-world-records).
function bootWorld(seed = 42) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.meta.seed = seed;
  const bus = createBus();
  const helpers = {};
  const ctx = { state, bus, helpers, registry: null };
  core.init(ctx);
  const player = helpers.spawnEntity({
    type: 'ship',
    pos: { x: 0, z: 0 },
    radius: 4,
    mass: 12,
    hull: 100,
    hullMax: 100,
    collides: true,
  });
  state.playerId = player.id;
  player.isPlayer = true;
  player.vel = player.vel || { x: 0, z: 0 };
  player.flags = player.flags || { boosting: false, docked: false, invuln: false, noInterp: false };
  const world = Object.assign(Object.create(worldSystem), {});
  world.init(ctx);
  return { state, bus, helpers, world, player };
}

// Copied from test/world-residency.test.mjs: manual chunk pumping.
function drainArrivals(world) {
  for (let i = 0; i < 512; i++) {
    let more = false;
    if (world._activeContinuousEnter
      && world._drainContinuousSectorEnter(1024)) more = true;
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

// ── live-index identity (the existing index, not entityList scans) ─────────
function liveCarrierCount(state, recordId) {
  const index = state.entityIndex;
  assert.ok(index && index.byWorldRecordId instanceof Map
    && index.byWorldRecordIdCount instanceof Map,
  'live entity index with byWorldRecordId must exist for identity matching');
  return index.byWorldRecordIdCount.get(recordId) || 0;
}

function liveBodyFor(state, recordId, label) {
  const index = state.entityIndex;
  const count = liveCarrierCount(state, recordId);
  assert.equal(count, 1, `${label}: exactly one living body for ${recordId}, index count=${count}`);
  const body = index.byWorldRecordId.get(recordId);
  assert.ok(body && body.alive !== false, `${label}: index body for ${recordId} must be alive`);
  assert.equal(body.data.worldRecordId, recordId, `${label}: body stamp must match record id`);
  assert.equal(findLiveEntityForRecord(state.entityList, recordId), body,
    `${label}: live-index body and first-match lookup must agree on the single carrier`);
  return body;
}

function snapshotBody(e) {
  return {
    id: e.id,
    hull: e.hull,
    hullMax: e.hullMax,
    vel: { x: e.vel ? e.vel.x : 0, z: e.vel ? e.vel.z : 0 },
    pos: { x: e.pos.x, z: e.pos.z },
    rot: e.rot,
    worldRecordId: e.data.worldRecordId,
    missionId: e.data.missionId || e.data.missionTag || null,
    missionPinned: !!(e.flags && e.flags.missionPinned) || !!e.data.missionPinned,
    persistenceOwner: e.data.persistenceOwner ?? null,
    ownerId: e.data.ownerId ?? null,
    playerOwned: !!e.data.playerOwned,
  };
}

// Ballistic catch-up on rematerialize: pos += vel * (toT - lastExactT), vel and
// hull (zero regen rate) preserved. Expected pose derives from the record
// snapshot taken after capture, before any rematerialize advance.
function expectedDriftPos(recSnap, toT) {
  const dt = toT - recSnap.lastExactT;
  if (!(dt > 0)) return { ...recSnap.pos };
  return {
    x: recSnap.pos.x + recSnap.vel.x * dt,
    z: recSnap.pos.z + recSnap.vel.z * dt,
  };
}

function assertVitalsPreserved(label, snap, body, state, recSnap) {
  assert.equal(body.hull, snap.hull, `${label}: hull preserved (${snap.hull} -> ${body.hull})`);
  assert.equal(body.hullMax, snap.hullMax, `${label}: hullMax preserved`);
  assert.equal(body.vel.x, snap.vel.x, `${label}: vel.x preserved`);
  assert.equal(body.vel.z, snap.vel.z, `${label}: vel.z preserved`);
  const expected = recSnap ? expectedDriftPos(recSnap, state.simTime || 0) : snap.pos;
  assert.ok(Math.abs(body.pos.x - expected.x) < 1e-6 && Math.abs(body.pos.z - expected.z) < 1e-6,
    `${label}: pos preserved modulo ballistic catch-up, expected (${expected.x},${expected.z}) `
    + `got (${body.pos.x},${body.pos.z}) from (${snap.pos.x},${snap.pos.z})`);
}

function assertOwnershipPreserved(label, snap, body, state) {
  assert.equal(body.data.worldRecordId, snap.worldRecordId, `${label}: stable record id unchanged`);
  assert.equal(body.data.missionId || body.data.missionTag || null, snap.missionId,
    `${label}: mission ownership unchanged`);
  assert.equal(!!body.data.playerOwned, snap.playerOwned, `${label}: playerOwned unchanged`);
  assert.equal(body.data.persistenceOwner ?? null, snap.persistenceOwner,
    `${label}: persistenceOwner unchanged (no foreign owner adopted)`);
  assert.equal(body.data.ownerId ?? null, snap.ownerId, `${label}: ownerId unchanged`);
  const rec = ensureWorldRecords(state.world).byId[snap.worldRecordId];
  assert.ok(rec, `${label}: durable record still present`);
  assert.equal(rec.missionId || null, snap.missionId, `${label}: record missionId unchanged`);
  assert.equal(rec.playerOwned === true, snap.playerOwned, `${label}: record playerOwned unchanged`);
}

// ── scenario setup ──────────────────────────────────────────────────────────
// One mission NPC (mission-pinned/owned), one unclaimed ship (ambient,
// owned-less), one scenery fx, all homed in Helios; one unrelated neighbor
// homed in Ceres. Injection mirrors m2-world-records.test.mjs:239-268.
function injectScenario(seed) {
  const ctx = bootWorld(seed);
  const { state, world, helpers } = ctx;
  world.enterSector(HELIOS);
  drainArrivals(world);
  const o = sectorGlobalOrigin(HELIOS);
  const heliosBag = state.world.sectorContents[HELIOS];
  assert.ok(heliosBag, 'Helios FULL bag exists after boot');

  const missionNpc = helpers.spawnEntity({
    type: 'ship',
    team: 1,
    factionId: 'faction_reach',
    pos: { x: o.x + 220, z: o.z + 140 },
    vel: { x: 1.5, z: -0.5 },
    rot: 0.4,
    radius: 6,
    mass: 15,
    hull: 44,
    hullMax: 80,
    shield: 5,
    shieldMax: 20,
    collides: true,
    flags: { missionPinned: true },
    data: {
      defId: 'ship_hornet',
      lootTableId: 'reaver_pirate',
      enemyTypeId: 'reaver_pirate',
      level: 3,
      homeSectorId: HELIOS,
      missionId: MISSION_ID,
      missionTag: MISSION_ID,
      missionPinned: true,
      ai: { archetype: 'pirate' },
    },
  });
  missionNpc.homeSectorId = HELIOS;
  missionNpc.flags = missionNpc.flags || {};
  missionNpc.flags.missionPinned = true;
  world._assignDurableRecordId(missionNpc, HELIOS, RECORD_KIND.MISSION_TARGET, `mission:${MISSION_ID}:0`, heliosBag);
  heliosBag.enemies.push(missionNpc.id);

  const unclaimed = helpers.spawnEntity({
    type: 'ship',
    team: 1,
    factionId: 'faction_reach',
    pos: { x: o.x - 260, z: o.z + 90 },
    vel: { x: -2, z: 1 },
    rot: -0.2,
    radius: 6,
    mass: 15,
    hull: 60,
    hullMax: 80,
    collides: true,
    data: {
      defId: 'ship_hornet',
      lootTableId: 'reaver_pirate',
      enemyTypeId: 'reaver_pirate',
      level: 2,
      homeSectorId: HELIOS,
      ai: { archetype: 'pirate' },
    },
  });
  unclaimed.homeSectorId = HELIOS;
  world._assignDurableRecordId(unclaimed, HELIOS, RECORD_KIND.NPC, 'w1-unclaimed', heliosBag);
  heliosBag.enemies.push(unclaimed.id);

  const scenery = helpers.spawnEntity({
    type: 'fx',
    pos: { x: o.x + 420, z: o.z - 300 },
    radius: 2,
    hull: 1,
    hullMax: 1,
    collides: false,
    data: { worldDressing: true, homeSectorId: HELIOS, w1Scenery: true },
  });
  scenery.homeSectorId = HELIOS;
  world._stampHomeSector(scenery, HELIOS);
  // Register as bag dressing so FULL→REDUCED strips cull it like authored
  // dressing (strip collects despawn ids from bag.enemies + bag.dressing).
  heliosBag.dressing = heliosBag.dressing || [];
  heliosBag.dressing.push({ id: scenery.id });

  // Unrelated neighbor in a different sector: must remain untouched throughout.
  // Homed in Tethys, which stays materialized (REDUCED/FULL) under both the
  // Helios and Tethys cap-3 plans — Ceres falls to RECORD_ONLY from a Tethys
  // focus and would be legitimately demoted. Deliberately not pushed into
  // the bag enemy list, so FULL→REDUCED strips (which cull bag-listed ids)
  // cannot touch it either; only a Tethys RECORD_ONLY demote could, and this
  // scenario never demotes Tethys.
  const tethysO = sectorGlobalOrigin(TETHYS);
  const neighbor = helpers.spawnEntity({
    type: 'ship',
    team: 2,
    factionId: 'faction_mts',
    pos: { x: tethysO.x + 150, z: tethysO.z - 80 },
    vel: { x: 0.5, z: 0.25 },
    rot: 0.1,
    radius: 6,
    mass: 15,
    hull: 71,
    hullMax: 90,
    collides: true,
    data: {
      defId: 'ship_mule',
      enemyTypeId: 'patrol_lawman',
      lootTableId: 'patrol_lawman',
      level: 2,
      homeSectorId: TETHYS,
      ai: { archetype: 'patrol' },
    },
  });
  neighbor.homeSectorId = TETHYS;
  const tethysBag = state.world.sectorContents[TETHYS];
  world._assignDurableRecordId(neighbor, TETHYS, RECORD_KIND.NPC, 'w1-neighbor', tethysBag);

  const snaps = {
    mission: snapshotBody(missionNpc),
    unclaimed: snapshotBody(unclaimed),
    neighbor: snapshotBody(neighbor),
    sceneryPos: { x: scenery.pos.x, z: scenery.pos.z },
  };
  assert.ok(snaps.mission.worldRecordId && snaps.unclaimed.worldRecordId && snaps.neighbor.worldRecordId,
    'all three tracked identities carry stable worldRecordIds at spawn');
  assert.equal(scenery.data.worldRecordId, undefined, 'scenery starts without a durable record id');
  return { ...ctx, missionNpc, unclaimed, scenery, neighbor, snaps };
}

function assertNeighborUntouched(label, ctx) {
  const { state, neighbor, snaps } = ctx;
  assert.equal(state.entities.get(snaps.neighbor.id), neighbor,
    `${label}: neighbor body object identity untouched`);
  assert.equal(neighbor.hull, snaps.neighbor.hull, `${label}: neighbor hull untouched`);
  assert.equal(neighbor.hullMax, snaps.neighbor.hullMax, `${label}: neighbor hullMax untouched`);
  assert.equal(neighbor.pos.x, snaps.neighbor.pos.x, `${label}: neighbor pos.x untouched`);
  assert.equal(neighbor.pos.z, snaps.neighbor.pos.z, `${label}: neighbor pos.z untouched`);
  assert.equal(neighbor.data.worldRecordId, snaps.neighbor.worldRecordId,
    `${label}: neighbor record id untouched`);
  assert.equal(liveBodyFor(state, snaps.neighbor.worldRecordId, label), neighbor,
    `${label}: neighbor remains the single live carrier of its record`);
}

function assertSceneryNotDurable(label, ctx) {
  const { state, snaps } = ctx;
  const bag = ensureWorldRecords(state.world);
  const offenders = Object.values(bag.byId).filter((r) => r && (
    r.type === 'fx'
    || (r.identityKey || '').includes('w1Scenery')
    || (r.extra && r.extra.w1Scenery === true)
    || (r.pos && r.pos.x === snaps.sceneryPos.x && r.pos.z === snaps.sceneryPos.z)
  ));
  assert.deepEqual(offenders.map((r) => r.recordId), [],
    `${label}: ambient scenery must never gain a durable record`);
  const live = state.entityList.filter((e) => e && e.alive && e.data && e.data.w1Scenery === true);
  assert.equal(live.length, 0, `${label}: scenery must not be rematerialized as a live body`);
}

// Routing uses the continuous enterSector lane (the same lane free-flight
// membership drives internally). Free-flight dwell ticks were rejected for
// this fixture: world.update shelves distant ships into far-actor rows
// (verified by probe: unclaimed hull shelved with no bag record), which is
// the far-actor subsystem, not the _commitSectorDurableRecords path W1 owns.
function flyToTethys(ctx) {
  const { state, world } = ctx;
  world.enterSector(TETHYS, { continuous: true, noTeleport: true });
  drainArrivals(world);
  assert.equal(state.world.currentSectorId, TETHYS, 'membership reached Tethys');
}

function flyToHelios(ctx) {
  const { state, world } = ctx;
  world.enterSector(HELIOS, { continuous: true, noTeleport: true });
  drainArrivals(world);
  assert.equal(state.world.currentSectorId, HELIOS, 'membership reached Helios');
}

function recordSnapshot(state, recordId) {
  const rec = ensureWorldRecords(state.world).byId[recordId];
  assert.ok(rec, `durable record ${recordId} captured`);
  return { pos: { ...rec.pos }, vel: { ...rec.vel }, lastExactT: rec.lastExactT, hull: rec.hull, hullMax: rec.hullMax };
}

// ── Arm A: inside resident capacity (cap 3: FULL → REDUCED → FULL) ─────────
test('W1 inside capacity: Helios -> Tethys -> Helios preserves one body per tracked identity', () => {
  const ctx = injectScenario(901);
  const { state, snaps } = ctx;
  assert.equal(state.world.residentSectors[HELIOS].tier, RESIDENCY_TIER.FULL);
  assert.equal(liveBodyFor(state, snaps.mission.worldRecordId, 'A baseline'), ctx.missionNpc);
  assert.equal(liveBodyFor(state, snaps.unclaimed.worldRecordId, 'A baseline'), ctx.unclaimed);

  flyToTethys(ctx);
  assert.equal(state.world.residentSectors[TETHYS].tier, RESIDENCY_TIER.FULL);
  assert.equal(state.world.residentSectors[HELIOS].tier, RESIDENCY_TIER.REDUCED);
  // Capture before culling: the strip committed the unclaimed ship's vitals
  // before its live body was destroyed.
  const stripRec = recordSnapshot(state, snaps.unclaimed.worldRecordId);
  assert.equal(stripRec.hull, snaps.unclaimed.hull, 'A: strip captured hull before culling the body');
  assert.equal(stripRec.pos.x, snaps.unclaimed.pos.x, 'A: strip captured pos before culling');
  assert.equal(liveCarrierCount(state, snaps.unclaimed.worldRecordId), 0,
    'A: unclaimed body is record-only while Helios is REDUCED');
  // Mission-pinned body is protected from residency: it stays the single live
  // carrier (an inactive record backing a live body is legal; converse not asserted).
  assert.equal(liveBodyFor(state, snaps.mission.worldRecordId, 'A at Tethys'), ctx.missionNpc);
  assertNeighborUntouched('A at Tethys', ctx);
  assertSceneryNotDurable('A at Tethys', ctx);

  state.simTime = (state.simTime || 0) + 20; // exercise ballistic catch-up on rematerialize
  flyToHelios(ctx);
  assert.equal(state.world.residentSectors[HELIOS].tier, RESIDENCY_TIER.FULL);
  const missionBody = liveBodyFor(state, snaps.mission.worldRecordId, 'A return');
  const unclaimedBody = liveBodyFor(state, snaps.unclaimed.worldRecordId, 'A return');
  assert.equal(missionBody, ctx.missionNpc, 'A: protected mission body never left the live index');
  assertVitalsPreserved('A mission', snaps.mission, missionBody, state, null);
  assertVitalsPreserved('A unclaimed', snaps.unclaimed, unclaimedBody, state, stripRec);
  assertOwnershipPreserved('A mission', snaps.mission, missionBody, state);
  assertOwnershipPreserved('A unclaimed', snaps.unclaimed, unclaimedBody, state);
  assertNeighborUntouched('A return', ctx);
  assertSceneryNotDurable('A return', ctx);
});

// ── Arm B: genuine eviction (tight-cap RECORD_ONLY) + reused numeric id ────
test('W1 genuine eviction: RECORD_ONLY demote then return; reused numeric id decoy untouched', () => {
  const ctx = injectScenario(902);
  const { state, world, helpers, snaps } = ctx;
  const freedNumericId = snaps.unclaimed.id;

  // Genuine eviction via the tight-cap fixture (world-residency forced demote):
  // _commitSectorDurableRecords captures before _demoteSectorToRecordOnly culls.
  world._setSectorTier(HELIOS, RESIDENCY_TIER.RECORD_ONLY, { reason: 'w1-tight-cap-evict' });
  const preEvictRec = recordSnapshot(state, snaps.unclaimed.worldRecordId);
  assert.equal(preEvictRec.hull, snaps.unclaimed.hull);
  assert.equal(state.world.residentSectors[HELIOS].tier, RESIDENCY_TIER.RECORD_ONLY);
  // Capture-before-culling evidence survives the evict commit unchanged.
  const evictRec = recordSnapshot(state, snaps.unclaimed.worldRecordId);
  assert.equal(evictRec.hull, snaps.unclaimed.hull, 'B: evict commit kept captured hull');
  assert.equal(evictRec.hullMax, snaps.unclaimed.hullMax, 'B: evict commit kept captured hullMax');
  assert.equal(liveCarrierCount(state, snaps.unclaimed.worldRecordId), 0,
    'B: unclaimed identity is record-only during eviction');
  assert.equal(liveBodyFor(state, snaps.mission.worldRecordId, 'B evicted'), ctx.missionNpc,
    'B: mission-pinned body remains the single live carrier through eviction');
  assertNeighborUntouched('B evicted', ctx);
  assertSceneryNotDurable('B evicted', ctx);
  state.simTime = (state.simTime || 0) + 20; // exercise ballistic catch-up on rematerialize

  // Reused numeric id arm: a different body now occupies the freed numeric id
  // via the reserved-id spawn path (coreSystem constructEntity honors spec.id
  // when the number is free). Probe-verified: after the RECORD_ONLY demote the
  // unclaimed corpse is retired (entities entry deleted, id on freeIds).
  assert.equal(state.entities.has(freedNumericId), false,
    'B precondition: freed numeric id no longer occupied after demotion');
  const tethysO = sectorGlobalOrigin(TETHYS);
  const decoy = helpers.spawnEntity({
    id: freedNumericId,
    type: 'ship',
    team: 2,
    pos: { x: tethysO.x + 30, z: tethysO.z + 30 },
    vel: { x: 0, z: 0 },
    radius: 6,
    mass: 15,
    hull: 99,
    hullMax: 99,
    collides: true,
    data: { homeSectorId: TETHYS, w1Decoy: true },
  });
  assert.equal(decoy.id, freedNumericId, 'B precondition: decoy occupies the freed numeric id');
  assert.equal(decoy.data.worldRecordId, undefined, 'B precondition: decoy carries no durable record id');

  // Interlude at Tethys: Helios comes back only as far as REDUCED here, which
  // rematerializes mission/wreck records only — the unclaimed identity must
  // stay record-only and the decoy must stay untouched.
  flyToTethys(ctx);
  assert.equal(liveCarrierCount(state, snaps.unclaimed.worldRecordId), 0,
    'B: unclaimed identity still record-only at REDUCED');
  assert.equal(state.entities.get(freedNumericId), decoy, 'B: decoy still owns the reused numeric id at Tethys');

  flyToHelios(ctx);
  assert.equal(state.world.residentSectors[HELIOS].tier, RESIDENCY_TIER.FULL);
  const missionBody = liveBodyFor(state, snaps.mission.worldRecordId, 'B return');
  const unclaimedBody = liveBodyFor(state, snaps.unclaimed.worldRecordId, 'B return');
  assert.notEqual(unclaimedBody, decoy, 'B: rematerialization must not adopt the numeric-id decoy');
  assert.notEqual(unclaimedBody.id, freedNumericId, 'B: rematerialized body takes a fresh numeric id');
  assertVitalsPreserved('B mission', snaps.mission, missionBody, state, null);
  assertVitalsPreserved('B unclaimed', snaps.unclaimed, unclaimedBody, state, preEvictRec);
  assertOwnershipPreserved('B mission', snaps.mission, missionBody, state);
  assertOwnershipPreserved('B unclaimed', snaps.unclaimed, unclaimedBody, state);
  // Decoy untouched by rematerialization.
  assert.equal(state.entities.get(freedNumericId), decoy, 'B: decoy body still owns the reused numeric id');
  // The Tethys FULL→REDUCED strip on the return hop legitimately captures the
  // decoy as its OWN durable Tethys record (any homed ship is a durable
  // candidate). Adoption would mean carrying the TRACKED record id — probe-
  // verified distinct: decoy record homes in Tethys at the decoy pose.
  assert.notEqual(decoy.data.worldRecordId, snaps.unclaimed.worldRecordId,
    'B: decoy never adopted the tracked record id');
  if (decoy.data.worldRecordId) {
    const decoyRec = ensureWorldRecords(state.world).byId[decoy.data.worldRecordId];
    assert.ok(decoyRec && decoyRec.homeSectorId === TETHYS,
      'B: any record the decoy gained at the Tethys strip is its own Tethys capture');
  }
  assert.equal(decoy.hull, 99, 'B: decoy hull untouched');
  assert.equal(decoy.pos.x, tethysO.x + 30, 'B: decoy pos untouched');
  assertNeighborUntouched('B return', ctx);
  assertSceneryNotDurable('B return', ctx);
});

// ── Arm C: eviction with one hull damaged before demotion ──────────────────
test('W1 damaged hull: eviction preserves damaged hull/hullMax instead of rerolling', () => {
  const ctx = injectScenario(903);
  const { state, world, snaps } = ctx;

  // Damage the unclaimed hull before any demotion captures it.
  ctx.unclaimed.hull = 17;
  ctx.unclaimed.hullMax = 63;
  const damaged = snapshotBody(ctx.unclaimed);
  assert.equal(damaged.worldRecordId, snaps.unclaimed.worldRecordId);

  flyToTethys(ctx);
  // Capture-before-culling with damage: the strip committed the damaged vitals.
  const stripRec = recordSnapshot(state, damaged.worldRecordId);
  assert.equal(stripRec.hull, 17, 'C: capture-before-culling recorded damaged hull');
  assert.equal(stripRec.hullMax, 63, 'C: capture-before-culling recorded damaged hullMax');
  assert.equal(liveCarrierCount(state, damaged.worldRecordId), 0,
    'C: damaged unclaimed body is record-only while REDUCED');

  world._setSectorTier(HELIOS, RESIDENCY_TIER.RECORD_ONLY, { reason: 'w1-damaged-evict' });
  assert.equal(state.world.residentSectors[HELIOS].tier, RESIDENCY_TIER.RECORD_ONLY);
  const evictRec = recordSnapshot(state, damaged.worldRecordId);
  assert.equal(evictRec.hull, 17, 'C: evict commit kept damaged hull');
  assertNeighborUntouched('C evicted', ctx);
  assertSceneryNotDurable('C evicted', ctx);
  state.simTime = (state.simTime || 0) + 20; // exercise ballistic catch-up on rematerialize

  flyToHelios(ctx);
  assert.equal(state.world.residentSectors[HELIOS].tier, RESIDENCY_TIER.FULL);
  const unclaimedBody = liveBodyFor(state, damaged.worldRecordId, 'C return');
  const missionBody = liveBodyFor(state, snaps.mission.worldRecordId, 'C return');
  assertVitalsPreserved('C unclaimed(damaged)', damaged, unclaimedBody, state, stripRec);
  assertOwnershipPreserved('C unclaimed(damaged)', damaged, unclaimedBody, state);
  // Undamaged mission control keeps its original vitals through the same eviction.
  assertVitalsPreserved('C mission(control)', snaps.mission, missionBody, state, null);
  assertOwnershipPreserved('C mission(control)', snaps.mission, missionBody, state);
  assertNeighborUntouched('C return', ctx);
  assertSceneryNotDurable('C return', ctx);
});

// ── J3: campaign length — shuttle residue growth over 2 / 8 / 32 returns ────
// One fixed durable cast (injectScenario: mission NPC, unclaimed ship, Tethys
// neighbor) shuttles Helios -> Tethys -> Helios. After every return we count
// live entities, live-index rows, durable world records, pending jobs, bus
// listener sets on the shuttle path, temporary resource-work leases, event
// receipts and serialized bytes by section (world.serialize()). Windows land
// at 2, 8 and 32 returns, always at the same phase (back in Helios FULL).
// Warm-up is bounded: the first demote captures sector records and the live
// set settles within the first trips. A residue is what keeps growing every
// trip after that. Counts must be exact-stable from window 2 on; serialized
// bytes must plateau (digit-length jitter of a few bytes is not growth — a
// per-trip residue adds a whole record/section entry, orders more).
const J3_SHUTTLE_EVENTS = [
  'sector:enter', 'sector:exit', 'sector:discovered', 'sector:demoted',
  'sector:membershipCandidate', 'entity:spawned', 'entity:destroyed',
  'entity:spawnedBatch',
];
// Owner: src/systems/world.js RESOURCE_WORK_LEDGER_LIMIT (not exported).
const J3_RESOURCE_WORK_LEDGER_LIMIT = 64;
// Serialized-byte jitter allowance: numeric fields crossing a digit boundary
// (sim-time, ticks) oscillate section length by a byte or two per trip.
const J3_BYTE_JITTER = 4;

function j3BusCount(bus, event) {
  const set = bus._listeners && bus._listeners.get(event);
  return set ? set.size : 0;
}

function j3Metrics(ctx) {
  const { state, world, bus, helpers } = ctx;
  const w = state.world;
  const bag = ensureWorldRecords(w);
  const recs = Object.values(bag.byId || {});
  let recordsHelios = 0;
  let recordsTethys = 0;
  for (const rec of recs) {
    if (rec.homeSectorId === HELIOS) recordsHelios++;
    else if (rec.homeSectorId === TETHYS) recordsTethys++;
  }
  const rw = w.resourceWork || {};
  const fr = w.frontierRumors || {};
  let listenerTotal = 0;
  let listenerEvents = 0;
  if (bus._listeners) {
    for (const set of bus._listeners.values()) {
      listenerTotal += set.size;
      if (set.size) listenerEvents++;
    }
  }
  const counts = {
    liveEntities: state.entities ? state.entities.size : -1,
    aliveEntities: state.entityList
      ? state.entityList.filter((e) => e && e.alive !== false).length : -1,
    indexByRecord: state.entityIndex && state.entityIndex.byWorldRecordId
      ? state.entityIndex.byWorldRecordId.size : -1,
    indexCountMap: state.entityIndex && state.entityIndex.byWorldRecordIdCount
      ? state.entityIndex.byWorldRecordIdCount.size : -1,
    recordsTotal: recs.length,
    recordsHelios,
    recordsTethys,
    pendingResidency: world._pendingResidency ? world._pendingResidency.length : -1,
    activeEnter: world._activeEnter ? 1 : 0,
    activeContinuousEnter: world._activeContinuousEnter ? 1 : 0,
    pendingSpawnJobs: typeof helpers.pendingEntitySpawnJobs === 'function'
      ? helpers.pendingEntitySpawnJobs() : -1,
    pendingSpawns: w.pendingSpawns ? Object.keys(w.pendingSpawns).length : -1,
    npcJobs: state.npcJobs && state.npcJobs.byId
      ? Object.keys(state.npcJobs.byId).length : -1,
    residentSectors: w.residentSectors ? Object.keys(w.residentSectors).length : -1,
    sectorContents: w.sectorContents ? Object.keys(w.sectorContents).length : -1,
    discovery: w.discovery ? Object.keys(w.discovery).length : -1,
    retentionReceipts: bag.retentionReceipts ? bag.retentionReceipts.length : 0,
    hullLosses: bag.hullLosses ? bag.hullLosses.length : 0,
    resourceWorkLedger: rw.ledger ? rw.ledger.length : -1,
    resourceWorkDenied: rw.deniedUntilBySector
      ? Object.keys(rw.deniedUntilBySector).length : -1,
    resourceWorkSeq: rw.seq ?? -1,
    frontierReceipts: fr.receipts ? fr.receipts.length : -1,
    frontierRumors: fr.byId ? Object.keys(fr.byId).length : -1,
    worldUnsubs: world._unsubs ? world._unsubs.length : -1,
    listenerTotal,
    listenerEvents,
  };
  for (const ev of J3_SHUTTLE_EVENTS) counts[`lis:${ev}`] = j3BusCount(bus, ev);
  const saved = world.serialize();
  const serBytes = {};
  let serTotal = 0;
  for (const key of Object.keys(saved)) {
    const n = JSON.stringify(saved[key] ?? null).length;
    serBytes[key] = n;
    serTotal += n;
  }
  return { counts, serBytes, serTotal };
}

test('J3 shuttle growth: 2/8/32 returns keep counts stable and bytes plateaued (no per-trip residue)', () => {
  const ctx = injectScenario(901);
  const { state, snaps } = ctx;
  const series = new Map(); // trip -> metrics, captured at Helios phase
  for (let trip = 1; trip <= 32; trip++) {
    state.simTime = (state.simTime || 0) + 2; // exercise ballistic catch-up per trip
    flyToTethys(ctx);
    flyToHelios(ctx);
    series.set(trip, j3Metrics(ctx));
    if (trip === 2 || trip === 8 || trip === 32) {
      const at = `J3 window ${trip}`;
      assert.equal(state.world.currentSectorId, HELIOS, `${at}: back in Helios`);
      assert.equal(state.world.residentSectors[HELIOS].tier, RESIDENCY_TIER.FULL,
        `${at}: Helios FULL at window phase`);
      assert.equal(liveBodyFor(state, snaps.mission.worldRecordId, at), ctx.missionNpc,
        `${at}: fixed mission actor stays the single live carrier`);
      liveBodyFor(state, snaps.unclaimed.worldRecordId, at);
      // Neighbor homes in Tethys (REDUCED at the Helios phase): an NPC record
      // is record-only there, so identity tracks by record, never >1 carrier.
      assert.ok(liveCarrierCount(state, snaps.neighbor.worldRecordId) <= 1,
        `${at}: fixed neighbor never duplicated`);
      assert.equal(recordSnapshot(state, snaps.neighbor.worldRecordId).hull, snaps.neighbor.hull,
        `${at}: neighbor record hull preserved`);
      assertSceneryNotDurable(at, ctx);
    }
  }
  const w2 = series.get(2);
  const w8 = series.get(8);
  const w32 = series.get(32);
  const names = Object.keys(w2.counts);
  const table = names.map((name) => (
    `${name}: 2=${w2.counts[name]} 8=${w8.counts[name]} 32=${w32.counts[name]}`)).join('; ');
  const firstCountTrip = (name) => {
    for (let trip = 3; trip <= 32; trip++) {
      if (series.get(trip).counts[name] !== w2.counts[name]) return trip;
    }
    return null;
  };
  // Pending terminal-transition work must drain to zero and stay there.
  for (const name of ['pendingResidency', 'activeEnter', 'activeContinuousEnter',
    'pendingSpawnJobs', 'pendingSpawns', 'npcJobs']) {
    assert.equal(w8.counts[name], 0, `J3 ${name}: zero pending at window 8 (got ${w8.counts[name]})`);
    assert.equal(w32.counts[name], 0, `J3 ${name}: zero pending at window 32 (got ${w32.counts[name]})`);
  }
  // Every count metric: exact-stable across equal windows (2 -> 8 -> 32).
  // A per-trip residue fails here naming the metric and its first growing trip.
  for (const name of names) {
    assert.equal(w8.counts[name], w2.counts[name],
      `J3 count ${name} grew/shrank by window 8 (${w2.counts[name]}->${w8.counts[name]}), `
      + `first trip off window-2 value: ${firstCountTrip(name)}. Table: ${table}`);
    assert.equal(w32.counts[name], w8.counts[name],
      `J3 count ${name} grew/shrank by window 32 (${w8.counts[name]}->${w32.counts[name]}), `
      + `first trip off window-2 value: ${firstCountTrip(name)}. Table: ${table}`);
  }
  // Serialized bytes by section: warm-up may step within the first trips
  // (window 2 -> 8 delta is that bounded step), but the plateau must hold:
  // window 32 within jitter of window 8, and no trip after warm-up may
  // exceed the window-8 section size by more than jitter (a residue
  // ratchets upward every trip and trips this guard).
  const sections = [...new Set([...Object.keys(w2.serBytes), ...Object.keys(w8.serBytes),
    ...Object.keys(w32.serBytes)])].sort();
  const firstByteTrip = (key) => {
    for (let trip = 4; trip <= 32; trip++) {
      if ((series.get(trip).serBytes[key] || 0) > (w8.serBytes[key] || 0) + J3_BYTE_JITTER) return trip;
    }
    return null;
  };
  const byteTable = sections.map((key) => (
    `${key}: 2=${w2.serBytes[key] || 0} 8=${w8.serBytes[key] || 0} 32=${w32.serBytes[key] || 0}`)).join('; ');
  for (const key of sections) {
    assert.ok((w32.serBytes[key] || 0) <= (w8.serBytes[key] || 0) + J3_BYTE_JITTER,
      `J3 bytes section ${key} kept growing past window 8 `
      + `(${w8.serBytes[key] || 0}->${w32.serBytes[key] || 0}), first trip over plateau: `
      + `${firstByteTrip(key)}. Table: ${byteTable}`);
    assert.equal(firstByteTrip(key), null,
      `J3 bytes section ${key} exceeded the window-8 plateau at trip ${firstByteTrip(key)}. Table: ${byteTable}`);
  }
  assert.ok(w32.serTotal <= w8.serTotal + J3_BYTE_JITTER * sections.length,
    `J3 serialized total kept growing past window 8 (${w8.serTotal}->${w32.serTotal}). Table: ${byteTable}`);
  // Retention limits maintained — bounded stores stay bounded, history kept.
  assert.ok(w32.counts.recordsHelios <= MAX_RECORDS_PER_SECTOR,
    `J3 Helios records ${w32.counts.recordsHelios} over per-sector cap ${MAX_RECORDS_PER_SECTOR}`);
  assert.ok(w32.counts.recordsTethys <= MAX_RECORDS_PER_SECTOR,
    `J3 Tethys records ${w32.counts.recordsTethys} over per-sector cap ${MAX_RECORDS_PER_SECTOR}`);
  assert.ok(w32.counts.retentionReceipts <= MAX_RETENTION_RECEIPTS,
    `J3 retention receipts ${w32.counts.retentionReceipts} over cap ${MAX_RETENTION_RECEIPTS}`);
  assert.ok(w32.counts.hullLosses <= MAX_HULL_LOSSES,
    `J3 hull losses ${w32.counts.hullLosses} over cap ${MAX_HULL_LOSSES}`);
  assert.ok(w32.counts.resourceWorkLedger <= J3_RESOURCE_WORK_LEDGER_LIMIT,
    `J3 resource-work ledger ${w32.counts.resourceWorkLedger} over cap ${J3_RESOURCE_WORK_LEDGER_LIMIT}`);
  assert.ok(w32.counts.frontierReceipts <= FRONTIER_RUMOR_RECEIPT_LIMIT,
    `J3 frontier receipts ${w32.counts.frontierReceipts} over cap ${FRONTIER_RUMOR_RECEIPT_LIMIT}`);
  // A later valid visit still works after 32 returns.
  const unclaimedRecAt32 = recordSnapshot(state, snaps.unclaimed.worldRecordId);
  state.simTime = (state.simTime || 0) + 2;
  flyToTethys(ctx);
  assert.equal(liveCarrierCount(state, snaps.neighbor.worldRecordId), 1,
    'J3 final visit: neighbor single carrier at Tethys after 32 returns');
  flyToHelios(ctx);
  assert.equal(state.world.residentSectors[HELIOS].tier, RESIDENCY_TIER.FULL,
    'J3 final visit: Helios FULL after 32 returns');
  const missionBody = liveBodyFor(state, snaps.mission.worldRecordId, 'J3 final visit');
  const unclaimedBody = liveBodyFor(state, snaps.unclaimed.worldRecordId, 'J3 final visit');
  assertVitalsPreserved('J3 final mission', snaps.mission, missionBody, state, null);
  // Final-visit vitals compare against the window-32 record (the durable
  // source of truth after 32 trips), not the spawn snapshot: rematerialized
  // velocity is whatever the last strip captured.
  assertVitalsPreserved('J3 final unclaimed', {
    hull: unclaimedRecAt32.hull,
    hullMax: unclaimedRecAt32.hullMax,
    vel: unclaimedRecAt32.vel,
    pos: unclaimedRecAt32.pos,
  }, unclaimedBody, state, unclaimedRecAt32);
  assertOwnershipPreserved('J3 final mission', snaps.mission, missionBody, state);
  assertOwnershipPreserved('J3 final unclaimed', snaps.unclaimed, unclaimedBody, state);
  assertSceneryNotDurable('J3 final visit', ctx);
});
