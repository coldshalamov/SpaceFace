// W4 — Interrupted promotion and stale continuation.
//
// A record-dense Helios return is started as a generator and suspended at a
// real 'materialize:records-batch' yield inside _rematerializeSectorRecordsChunks
// (every 8 processed records, world.js:2524-2527). It is then superseded —
// by enterSector(Tethys) (Arm A), by a restored world (Arm B) — and the loser
// generator is resumed to completion. The loser must not announce an arrival,
// must not leave its own spawns alive, must not half-publish its bag, and must
// not remove a newer owner's bodies (Arm C: a preparation that throws
// mid-records must leave the prior completed bag byte-identical).
//
// Which production path each arm proves:
// - A0: the staged continuous-enter lane. _tickResidency mints
//   _activeContinuousEnter {toSectorId, world} + gen with an ownsEnter fence
//   (world.js:3119-3127) and drains 3 steps. That gen suspends exactly once,
//   at 'enter-pre-emit' (world.js:1464): the staged branch then calls the
//   SYNC _applyResidencyPlan (world.js:1524-1525), so a staged gen.next()
//   never suspends mid-records. A0 steps it to that real yield, supersedes
//   via enterSector(Tethys) (which clears _activeContinuousEnter,
//   world.js:1297), and resumes it.
// - A/B/C loser: the non-staged enterSectorChunked generator lane (the
//   restore-lane shape, world.js:1530-1533) driven manually with .next() to
//   a 'materialize:records-batch' yield, then resumed. Its stale predicate
//   is world identity + enterSerial epoch (world.js:1475-1476), threaded
//   into _ensureSectorMaterializedChunks / _rematerializeSectorRecordsChunks
//   as opts.stale; abandonment runs _abandonSectorMaterialize
//   (world.js:2106+) from the generator finally (world.js:2090-2096).
// - Winner: sync enterSector(Tethys) (world.js:1296-1335) drained inline.
//
// Fixture idioms copied from test/world-residency.test.mjs (bootWorld,
// drainArrivals) and test/m2-world-records.test.mjs /
// test/world-residency-actor-continuity.test.mjs (durable NPC injection via
// helpers.spawnEntity + world._assignDurableRecordId + bag.enemies push,
// _setSectorTier RECORD_ONLY demote, live-index carrier counting via
// state.entityIndex.byWorldRecordIdCount). No production edits.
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
  createEmptyRecordsBag,
  ensureWorldRecords,
  serializeRecordsBag,
} from '../src/world/worldRecords.js';

const HELIOS = 'sector_helios_prime';
const TETHYS = 'sector_tethys_junction';
const SEEDED_COUNT = 24;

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
  player.flags = player.flags || { boosting: false, docked: false, invuln: false };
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

// ── live-index identity ─────────────────────────────────────────────────────
function liveCarrierCount(state, recordId) {
  const index = state.entityIndex;
  assert.ok(index && index.byWorldRecordId instanceof Map
    && index.byWorldRecordIdCount instanceof Map,
  'live entity index with byWorldRecordId must exist for identity matching');
  return index.byWorldRecordIdCount.get(recordId) || 0;
}

function liveBodyIdFor(state, recordId) {
  const body = state.entityIndex.byWorldRecordId.get(recordId);
  return body && body.alive !== false ? body.id : null;
}

function seededCarrierCount(state, recordIds) {
  return recordIds.filter((id) => liveCarrierCount(state, id) > 0).length;
}

function aliveScanCount(state, recordId) {
  return state.entityList.filter((e) => e && e.alive && e.data
    && e.data.worldRecordId === recordId).length;
}

function idOf(row) {
  if (row == null) return null;
  if (typeof row === 'object') return row.id != null ? row.id : null;
  return row;
}

// Pure-data snapshot of a completed sector bag: tier/epoch + contents ids.
function bagSnapshot(state, sectorId) {
  const bag = state.world.sectorContents[sectorId];
  const rec = state.world.residentSectors[sectorId];
  return {
    tier: rec && rec.tier != null ? rec.tier : null,
    epoch: rec && Number.isFinite(rec.epoch) ? rec.epoch : null,
    bag: bag ? {
      stations: (bag.stations || []).map(idOf),
      gates: (bag.gates || []).map(idOf),
      fields: (bag.fields || []).map((f) => ({
        id: f && f.id != null ? f.id : null,
        asteroidIds: [...((f && f.asteroidIds) || [])],
      })),
      enemies: (bag.enemies || []).map(idOf),
      dressing: (bag.dressing || []).map(idOf),
      pois: (bag.pois || []).map(idOf),
      hazards: (bag.hazards || []).map(idOf),
      fullExtrasBuilt: bag.fullExtrasBuilt != null ? bag.fullExtrasBuilt : null,
    } : null,
  };
}

function homedAlive(state, sectorId) {
  return state.entityList.filter((e) => {
    if (!e || !e.alive) return false;
    return (e.homeSectorId || (e.data && e.data.homeSectorId)) === sectorId;
  });
}

function homedAliveTypeIds(state, sectorId, type, gateOnly = null) {
  return homedAlive(state, sectorId)
    .filter((e) => e.type === type && (gateOnly == null
      || (!!e.data && !!e.data.isGate) === gateOnly))
    .map((e) => e.id);
}

// ── scenario setup ──────────────────────────────────────────────────────────
// Boot Helios FULL, inject SEEDED_COUNT durable NPC records (m2 idiom), then
// demote Helios to RECORD_ONLY so a return must rematerialize from records.
// Membership stays Helios; no Tethys enter yet (a Tethys enter would first
// materialize Helios REDUCED and _ensureSectorMaterializedChunks would
// early-return on that live bag instead of rematerializing records).
function setupDenseDemoted(seed, seeded = SEEDED_COUNT) {
  const ctx = bootWorld(seed);
  const { state, world, helpers } = ctx;
  world.enterSector(HELIOS);
  drainArrivals(world);
  const o = sectorGlobalOrigin(HELIOS);
  const heliosBag = state.world.sectorContents[HELIOS];
  assert.ok(heliosBag, 'setup: Helios FULL bag exists after boot');
  assert.equal(state.world.residentSectors[HELIOS].tier, RESIDENCY_TIER.FULL);

  const recordIds = [];
  const originalIds = [];
  for (let i = 0; i < seeded; i++) {
    const npc = helpers.spawnEntity({
      type: 'ship',
      team: 1,
      factionId: 'faction_reach',
      pos: { x: o.x + 200 + i * 37, z: o.z + 100 + i * 11 },
      vel: { x: 1.5, z: -0.5 },
      rot: 0.4,
      radius: 6,
      mass: 15,
      hull: 40 + i,
      hullMax: 80,
      shield: 5,
      shieldMax: 20,
      collides: true,
      data: {
        defId: 'ship_hornet',
        lootTableId: 'reaver_pirate',
        enemyTypeId: 'reaver_pirate',
        level: 3,
        homeSectorId: HELIOS,
        ai: { archetype: 'pirate' },
      },
    });
    npc.homeSectorId = HELIOS;
    world._assignDurableRecordId(npc, HELIOS, RECORD_KIND.NPC, `w4-seed-${i}`, heliosBag);
    assert.ok(npc.data.worldRecordId, `setup: seeded npc ${i} carries a record id`);
    recordIds.push(npc.data.worldRecordId);
    originalIds.push(npc.id);
    heliosBag.enemies = heliosBag.enemies || [];
    heliosBag.enemies.push(npc.id);
  }
  assert.equal(new Set(recordIds).size, seeded, 'setup: seeded record ids are unique');

  world._setSectorTier(HELIOS, RESIDENCY_TIER.RECORD_ONLY, { reason: 'w4-dense-evict' });
  assert.equal(state.world.residentSectors[HELIOS].tier, RESIDENCY_TIER.RECORD_ONLY,
    'setup: Helios demoted to RECORD_ONLY');
  const bag = ensureWorldRecords(state.world);
  for (const recordId of recordIds) {
    assert.ok(bag.byId[recordId], `setup: demote captured ${recordId}`);
    assert.equal(liveCarrierCount(state, recordId), 0,
      `setup: ${recordId} is record-only after demote`);
  }
  for (const originalId of originalIds) {
    assert.equal(state.entities.get(originalId), undefined,
      `setup: original seeded body ${originalId} culled by demote`);
  }
  return { ...ctx, recordIds, originalIds };
}

// Start the loser: non-staged continuous enterSectorChunked (restore-lane
// shape). Stepped manually by the caller; never drained inline.
function startLoserChunked(world) {
  return world.enterSectorChunked(HELIOS, { continuous: true, noTeleport: true });
}

// Step until a real records yield with at least two seeded carriers live:
// proof the pass is genuinely mid-_rematerializeSectorRecordsChunks with
// loser-owned spawns on the books, bag still unpublished.
function stepToRecordsYield(gen, state, recordIds) {
  let sawBatch = false;
  let lastYield = null;
  for (let step = 0; step < 4000; step++) {
    const s = gen.next();
    if (s.done) break;
    lastYield = s.value;
    if (s.value === 'materialize:records-batch') sawBatch = true;
    const carriers = seededCarrierCount(state, recordIds);
    if (sawBatch && carriers >= 2) return { sawBatch, lastYield, carriers, steps: step + 1 };
  }
  return { sawBatch, lastYield, carriers: seededCarrierCount(state, recordIds), steps: -1 };
}

function resumeToCompletion(gen) {
  let steps = 0;
  let value;
  let done = false;
  for (let i = 0; i < 4000 && !done; i++) {
    const s = gen.next();
    steps++;
    done = !!s.done;
    if (done) value = s.value;
  }
  assert.ok(done, `loser generator completes within step cap (steps=${steps})`);
  return { value, steps };
}

function trackArrivals(bus) {
  const enters = [];
  const discovered = [];
  bus.on('sector:enter', (p) => enters.push(p.sectorId));
  bus.on('sector:discovered', (p) => discovered.push(p.sectorId));
  return { enters, discovered };
}

// ── Arm A0: staged continuous-enter ownership ───────────────────────────────
// Proves the _activeContinuousEnter lane (_tickResidency mint, world.js:3119-3127):
// the staged gen suspends only at 'enter-pre-emit' before acceptance, so the
// loser owns no spawns; enterSector(Tethys) clears _activeContinuousEnter and
// the resumed loser must return null without an arrival or any spawn.
test('W4 A0 staged continuous enter superseded by enterSector(Tethys) announces nothing and spawns nothing', () => {
  const ctx = setupDenseDemoted(9101);
  const { state, world, bus, recordIds } = ctx;
  const { enters, discovered } = trackArrivals(bus);
  const diag = {};

  // Mint exactly as _tickResidency does (world.js:3119-3127), dwell aside.
  const active = world._activeContinuousEnter = {
    toSectorId: HELIOS, world: state.world,
  };
  active.gen = world.enterSectorChunked(HELIOS, {
    continuous: true,
    noTeleport: true,
    fromSectorId: state.world.currentSectorId,
    ownsEnter: () => world._activeContinuousEnter === active && state.world === active.world
      && state.mode === 'flight' && state.jump?.state !== 'JUMPING'
      && state.jump?.state !== 'CHARGING',
  });
  const first = active.gen.next();
  diag.firstYield = first.value === undefined ? null : first.value;
  diag.firstDone = !!first.done;
  assert.equal(first.done, false, 'A0 precondition: staged gen suspends before acceptance');
  assert.equal(first.value, 'enter-pre-emit',
    'A0 precondition: staged lane real yield is enter-pre-emit (plan drains sync on resume)');
  assert.equal(seededCarrierCount(state, recordIds), 0,
    'A0 precondition: loser spawned nothing before acceptance');

  world.enterSector(TETHYS);
  drainArrivals(world);
  diag.entersAfterWinner = [...enters];
  diag.discoveredAfterWinner = [...discovered];
  diag.currentAfterWinner = state.world.currentSectorId;
  assert.equal(state.world.currentSectorId, TETHYS, 'A0: winner membership is Tethys');
  assert.deepEqual(enters, [TETHYS], 'A0: exactly one accepted arrival (the winner)');

  const resumed = resumeToCompletion(active.gen);
  diag.loserReturnValueIsNull = resumed.value === null;
  diag.entersAfterLoserResume = [...enters];
  diag.discoveredDelta = [...discovered];
  diag.activeContinuousEnter = world._activeContinuousEnter;
  diag.pendingResidencyLength = (world._pendingResidency || []).length;

  assert.equal(resumed.value, null, 'A0: superseded staged gen returns null, no bag');
  const facts = JSON.stringify(diag);
  assert.deepEqual(enters, [TETHYS],
    `A0: loser announces no second arrival. facts=${facts}`);
  // Tethys is a charted sector (_seedChartedDiscovery at init sets
  // discovered=true), so the winner emits no discovery either; the contract
  // is that the loser adds none.
  assert.deepEqual(discovered, diag.discoveredAfterWinner,
    `A0: loser adds no discovery beyond the winner's. facts=${facts}`);
  assert.equal(discovered.includes(HELIOS), false,
    `A0: loser announces no Helios discovery. facts=${facts}`);
  assert.equal(seededCarrierCount(state, recordIds), 0,
    `A0: loser spawned no Helios record bodies. facts=${facts}`);
  assert.equal(recordIds.filter((id) => aliveScanCount(state, id) > 0).length, 0,
    `A0: no live Helios record carrier by scan. facts=${facts}`);
  assert.equal(world._activeContinuousEnter, null,
    `A0: _activeContinuousEnter cleared for loser. facts=${facts}`);
  assert.equal(world._activeEnter, null, `A0: no deferred enter remains. facts=${facts}`);
  assert.equal((world._pendingResidency || []).length, 0,
    `A0: no old deferred residency job remains. facts=${facts}`);
  // Control: with no loser spawns to adopt, the winner Helios REDUCED bag
  // bodies are its own and alive (contrast Arm A).
  const heliosBag = state.world.sectorContents[HELIOS];
  const deadStructural = [...(heliosBag.stations || []), ...(heliosBag.gates || [])]
    .map(idOf).filter((id) => id != null)
    .filter((id) => { const e = state.entities.get(id); return !e || e.alive === false; });
  assert.deepEqual(deadStructural, [],
    `A0 control: winner Helios bag station/gate bodies alive. facts=${facts}`);
});

// ── Arm A: supersede-by-destination, mid-records ────────────────────────────
// Proves the non-staged enterSectorChunked + _ensureSectorMaterializedChunks +
// _rematerializeSectorRecordsChunks + _abandonSectorMaterialize path: loser
// suspended at a records-batch yield, winner enterSector(Tethys) completes,
// loser resumed to completion. Exactly one winner arrival; loser spawns
// reclaimed; Helios bag is the winner's completed bag, not the loser half-bag;
// no deferred job or continuous-enter ownership remains. Compared against a
// clean uninterrupted flight to Tethys (same seed/setup): same winner-sector
// body count and arrival count.
test('W4 A supersede-by-destination mid-records: loser reclaimed, one winner arrival, winner bag intact', () => {
  const SEED = 9202;
  const ctx = setupDenseDemoted(SEED);
  const { state, world, bus, recordIds } = ctx;
  const { enters, discovered } = trackArrivals(bus);
  const diag = {};

  const priorHeliosBag = state.world.sectorContents[HELIOS];
  const priorHeliosTier = state.world.residentSectors[HELIOS].tier;
  assert.equal(state.world.currentSectorId, HELIOS, 'A precondition: membership Helios');

  const gen = startLoserChunked(world);
  const stop = stepToRecordsYield(gen, state, recordIds);
  diag.stop = { sawBatch: stop.sawBatch, lastYield: stop.lastYield, carriers: stop.carriers };
  diag.loserUnpublished = state.world.sectorContents[HELIOS] === priorHeliosBag;
  diag.tierWhileSuspended = state.world.residentSectors[HELIOS].tier;
  diag.currentWhileSuspended = state.world.currentSectorId;
  diag.loserSeededEntityIds = recordIds.map((id) => liveBodyIdFor(state, id)).filter((v) => v != null);
  diag.loserStationIds = homedAliveTypeIds(state, HELIOS, 'station', false);
  diag.loserGateIds = homedAliveTypeIds(state, HELIOS, 'station', true);
  diag.entersBeforeWinner = [...enters];

  assert.equal(stop.sawBatch, true,
    `A precondition: real materialize:records-batch yield reached. facts=${JSON.stringify(diag)}`);
  assert.ok(stop.carriers >= 2,
    `A precondition: loser spawned >=2 seeded carriers before suspension. facts=${JSON.stringify(diag)}`);
  assert.equal(state.world.sectorContents[HELIOS], priorHeliosBag,
    'A precondition: loser bag unpublished while suspended');
  assert.equal(state.world.residentSectors[HELIOS].tier, priorHeliosTier,
    'A precondition: Helios tier still RECORD_ONLY while suspended');

  // Winner to completion (sync lane).
  world.enterSector(TETHYS);
  drainArrivals(world);
  const winnerHeliosBag = state.world.sectorContents[HELIOS];
  const winnerHeliosSnap = bagSnapshot(state, HELIOS);
  diag.winner = {
    current: state.world.currentSectorId,
    enters: [...enters],
    discovered: [...discovered],
    heliosTier: state.world.residentSectors[HELIOS].tier,
    heliosEpoch: state.world.residentSectors[HELIOS].epoch,
    adoptedStationIds: (winnerHeliosBag.stations || []).map(idOf)
      .filter((id) => diag.loserStationIds.includes(id)),
    adoptedGateIds: (winnerHeliosBag.gates || []).map(idOf)
      .filter((id) => diag.loserGateIds.includes(id)),
    tethysBodyCount: homedAlive(state, TETHYS).length,
  };
  assert.equal(state.world.currentSectorId, TETHYS, 'A: winner membership is Tethys');
  assert.deepEqual(enters, [TETHYS],
    `A: exactly one accepted arrival before loser resume. facts=${JSON.stringify(diag)}`);

  const resumed = resumeToCompletion(gen);
  diag.afterResume = {
    loserValueIsNull: resumed.value === null,
    loserSteps: resumed.steps,
    current: state.world.currentSectorId,
    enters: [...enters],
    discovered: [...discovered],
    heliosBagSameObject: state.world.sectorContents[HELIOS] === winnerHeliosBag,
    heliosSnapEqual: JSON.stringify(bagSnapshot(state, HELIOS)) === JSON.stringify(winnerHeliosSnap),
    seededCarriers: seededCarrierCount(state, recordIds),
    activeContinuousEnter: world._activeContinuousEnter,
    activeEnter: world._activeEnter,
    pendingResidencyLength: (world._pendingResidency || []).length,
  };
  const facts = () => JSON.stringify({ ...diag, afterResume: diag.afterResume });

  assert.equal(resumed.value, null,
    `A: superseded loser returns null (no bag). facts=${facts()}`);
  assert.equal(state.world.currentSectorId, TETHYS,
    `A: loser resume does not move membership. facts=${facts()}`);
  assert.deepEqual(enters, [TETHYS],
    `A: exactly one accepted arrival overall (winner); loser announces none. facts=${facts()}`);
  // Tethys is charted (discovered at init), so the winner emits no
  // discovery; the loser must add none either.
  assert.deepEqual(discovered, diag.winner.discovered,
    `A: loser adds no discovery beyond the winner's. facts=${facts()}`);
  assert.equal(discovered.includes(HELIOS), false,
    `A: loser announces no Helios discovery. facts=${facts()}`);
  assert.equal(seededCarrierCount(state, recordIds), 0,
    `A: no living body per seeded Helios record id after loser resume (REDUCED winner rematerializes none). facts=${facts()}`);
  assert.equal(recordIds.filter((id) => aliveScanCount(state, id) > 0).length, 0,
    `A: live-index and entity-list scan agree: zero seeded carriers alive. facts=${facts()}`);
  const loserSeededStillAlive = diag.loserSeededEntityIds.filter((id) => {
    const e = state.entities.get(id); return e && e.alive !== false;
  });
  assert.deepEqual(loserSeededStillAlive, [],
    `A: every loser-spawned seeded entity id reclaimed. facts=${facts()}`);
  assert.equal(world._activeContinuousEnter, null,
    `A: no continuous-enter ownership remains. facts=${facts()}`);
  assert.equal(world._activeEnter, null,
    `A: no deferred enter remains. facts=${facts()}`);
  assert.equal((world._pendingResidency || []).length, 0,
    `A: no old deferred residency job remains. facts=${facts()}`);
  assert.equal(state.world.sectorContents[HELIOS], winnerHeliosBag,
    `A: Helios bag is the winner completed bag object, not loser half-published bag. facts=${facts()}`);
  assert.deepEqual(bagSnapshot(state, HELIOS), winnerHeliosSnap,
    `A: Helios bag tier/epoch/contents ids unchanged by loser resume. facts=${facts()}`);

  // Clean uninterrupted flight to Tethys, same seed + setup.
  const clean = setupDenseDemoted(SEED);
  const cleanArrivals = trackArrivals(clean.bus);
  clean.world.enterSector(TETHYS);
  drainArrivals(clean.world);
  diag.clean = {
    current: clean.state.world.currentSectorId,
    enters: [...cleanArrivals.enters],
    tethysBodyCount: homedAlive(clean.state, TETHYS).length,
  };
  assert.equal(clean.state.world.currentSectorId, TETHYS, 'A clean: membership Tethys');
  assert.equal(diag.clean.tethysBodyCount, diag.winner.tethysBodyCount,
    `A: interrupted winner-sector (Tethys) body count equals clean flight. facts=${facts()}`);
  assert.equal(cleanArrivals.enters.length, enters.length,
    `A: interrupted arrival count equals clean flight arrival count. facts=${facts()}`);

  // Final contract: the winner Helios bag's structural bodies must still be
  // alive after the loser teardown — an abandoned attempt may not remove a
  // newer owner's body. Winner materialization adopts live loser station/gate
  // bodies (_spawnStations/_spawnGates existing-body search); abandonment
  // despawns by tracked spawn id.
  const heliosBag = state.world.sectorContents[HELIOS];
  const structuralRows = [
    ...(heliosBag.stations || []).map((row) => ['station', idOf(row)]),
    ...(heliosBag.gates || []).map((row) => ['gate', idOf(row)]),
  ].filter(([, id]) => id != null);
  const deadStructural = structuralRows.filter(([, id]) => {
    const e = state.entities.get(id); return !e || e.alive === false;
  });
  diag.deadWinnerStructural = deadStructural;
  assert.deepEqual(deadStructural, [],
    `A: winner Helios bag station/gate bodies survive loser abandonment (no newer-owner body removed). facts=${facts()}`);
});

// ── Arm B: supersede-by-restore ─────────────────────────────────────────────
// Same mid-records loser, superseded by a restore instead of a destination:
// mint a fresh enter epoch exactly as saveSystem._restore does before the
// world deserialize (saveSystem.js:3292-3293: enterSerialSeq++ and
// world.enterSerial = seq, "the world object itself survives deserialize;
// only its bags are reset"), then world.deserialize with a fresh empty
// records bag (suite idiom: test/world-residency.test.mjs save/load test).
// Proves the deserializeChunked fence (world object + enterSerial) and the
// _pendingResidency clear (world.js:8917) against a resumed stale producer:
// loser writes nothing into the restored state, announces no arrival, and
// the restored sector bags stay intact.
test('W4 B supersede-by-restore mid-records: loser writes nothing into restored state', () => {
  const ctx = setupDenseDemoted(9203);
  const { state, world, bus, recordIds } = ctx;
  const { enters, discovered } = trackArrivals(bus);
  const diag = {};

  const gen = startLoserChunked(world);
  const stop = stepToRecordsYield(gen, state, recordIds);
  diag.stop = { sawBatch: stop.sawBatch, lastYield: stop.lastYield, carriers: stop.carriers };
  diag.loserSeededEntityIds = recordIds.map((id) => liveBodyIdFor(state, id)).filter((v) => v != null);
  assert.equal(stop.sawBatch, true,
    `B precondition: real records-batch yield reached. facts=${JSON.stringify(diag)}`);
  assert.ok(stop.carriers >= 2,
    `B precondition: loser spawned >=2 seeded carriers. facts=${JSON.stringify(diag)}`);
  assert.deepEqual(enters, [], 'B precondition: loser announced no arrival before suspension');

  // Restore supersession: production epoch mint + deserialize fresh bag.
  state.enterSerialSeq = (Number(state.enterSerialSeq) || 0) + 1;
  state.world.enterSerial = state.enterSerialSeq;
  world.deserialize({
    currentSectorId: TETHYS,
    coordinateSchema: 'global_v1',
    records: serializeRecordsBag(createEmptyRecordsBag()),
    discovery: {},
  });
  diag.afterRestore = {
    current: state.world.currentSectorId,
    sectorContentKeys: Object.keys(state.world.sectorContents || {}),
    residentKeys: Object.keys(state.world.residentSectors || {}),
    recordKeys: Object.keys(ensureWorldRecords(state.world).byId),
    pendingResidencyLength: (world._pendingResidency || []).length,
    enters: [...enters],
  };
  assert.equal(state.world.currentSectorId, TETHYS, 'B: restored membership is Tethys');
  assert.deepEqual(Object.keys(state.world.sectorContents || {}), [],
    `B precondition: deserialize cleared sector bags. facts=${JSON.stringify(diag.afterRestore)}`);

  const resumed = resumeToCompletion(gen);
  diag.afterResume = {
    loserValueIsNull: resumed.value === null,
    loserSteps: resumed.steps,
    current: state.world.currentSectorId,
    sectorContentKeys: Object.keys(state.world.sectorContents || {}),
    residentKeys: Object.keys(state.world.residentSectors || {}),
    recordKeys: Object.keys(ensureWorldRecords(state.world).byId),
    enters: [...enters],
    discovered: [...discovered],
    seededCarriers: seededCarrierCount(state, recordIds),
    pendingResidencyLength: (world._pendingResidency || []).length,
    activeEnter: world._activeEnter,
  };
  const facts = JSON.stringify({ stop: diag.stop, afterRestore: diag.afterRestore, afterResume: diag.afterResume, loserSeededEntityIds: diag.loserSeededEntityIds });

  assert.equal(resumed.value, null,
    `B: superseded loser returns null under restored world. facts=${facts}`);
  assert.deepEqual(enters, [],
    `B: loser announces no arrival into restored state. facts=${facts}`);
  assert.deepEqual(discovered, [],
    `B: loser announces no discovery into restored state. facts=${facts}`);
  assert.equal(state.world.currentSectorId, TETHYS,
    `B: loser resume does not move restored membership. facts=${facts}`);
  assert.equal(HELIOS in (state.world.sectorContents || {}), false,
    `B: loser publishes no Helios bag into restored state. facts=${facts}`);
  assert.equal(HELIOS in (state.world.residentSectors || {}), false,
    `B: loser writes no Helios resident tier into restored state. facts=${facts}`);
  assert.deepEqual(Object.keys(ensureWorldRecords(state.world).byId), [],
    `B: restored records bag intact (empty); loser upserts no old records. facts=${facts}`);
  assert.equal(seededCarrierCount(state, recordIds), 0,
    `B: no entities spawned for old Helios records remain live in restored state. facts=${facts}`);
  assert.equal(recordIds.filter((id) => aliveScanCount(state, id) > 0).length, 0,
    `B: entity scan agrees: zero old-record carriers alive. facts=${facts}`);
  const loserSeededStillAlive = diag.loserSeededEntityIds.filter((id) => {
    const e = state.entities.get(id); return e && e.alive !== false;
  });
  assert.deepEqual(loserSeededStillAlive, [],
    `B: loser pre-restore spawns reclaimed by abandonment. facts=${facts}`);
  assert.equal((world._pendingResidency || []).length, 0,
    `B: no old deferred residency job remains after restore. facts=${facts}`);
});

// ── Arm C: preparation failure ──────────────────────────────────────────────
// Force a throw mid-materialize via the throwing helper seam the code
// exposes: helpers.spawnEntity wrapped to throw on a ship spawn once >=2
// seeded record carriers are live (i.e. inside _rematerializeSectorRecordsChunks,
// after earlier records spawned). The natural corruption seams do not throw:
// a pos-less record is stripped by ensureWorldRecords/normalizeRecordsBag
// before the loop (bag no longer normalized), and an unknown enemyTypeId
// falls back loudly in makeEnemySpawnSpec without throwing; and
// _spawnFromDurableRecord rethrows spawn errors after releasing its budget
// reservation (world.js:2710-2714). The prior completed Helios bag
// (RECORD_ONLY demoted bag) and the current completed Tethys bag must be
// byte-identical afterwards (tier/epoch/contents ids), no Helios arrival
// announced, pre-throw loser spawns reclaimed by the finally teardown
// (_abandonSectorMaterialize).
test('W4 C preparation failure mid-records: prior completed bags byte-identical', () => {
  const ctx = setupDenseDemoted(9204, 16);
  const { state, world, bus, helpers, recordIds } = ctx;
  const { enters, discovered } = trackArrivals(bus);
  const diag = {};

  // Establish a prior completed current sector (Tethys FULL), then re-demote
  // Helios so its prior completed bag is the RECORD_ONLY bag preparation
  // must not clobber.
  world.enterSector(TETHYS);
  drainArrivals(world);
  assert.equal(state.world.currentSectorId, TETHYS, 'C precondition: membership Tethys');
  world._setSectorTier(HELIOS, RESIDENCY_TIER.RECORD_ONLY, { reason: 'w4-c-redemote' });
  const priorHeliosBag = state.world.sectorContents[HELIOS];
  const priorHeliosSnap = bagSnapshot(state, HELIOS);
  const priorTethysBag = state.world.sectorContents[TETHYS];
  const priorTethysSnap = bagSnapshot(state, TETHYS);
  assert.equal(priorHeliosSnap.tier, RESIDENCY_TIER.RECORD_ONLY, 'C precondition: Helios RECORD_ONLY');
  enters.length = 0;
  discovered.length = 0;

  const injected = new Error('w4-injected-mid-records-spawn-failure');
  diag.injectedMessage = injected.message;
  const baseSpawnEntity = helpers.spawnEntity;
  let injectedFired = false;
  let carriersAtThrow = 0;
  helpers.spawnEntity = function (spec) {
    if (!injectedFired && spec && spec.type === 'ship') {
      const carriers = seededCarrierCount(state, recordIds);
      if (carriers >= 2) {
        injectedFired = true;
        carriersAtThrow = carriers;
        throw injected;
      }
    }
    return baseSpawnEntity.call(helpers, spec);
  };

  const gen = world.enterSectorChunked(HELIOS, { continuous: true, noTeleport: true });
  const preThrowSeededIds = new Set();
  const preThrowHeliosStationIds = new Set();
  let thrown = null;
  let steps = 0;
  let doneValue;
  let done = false;
  for (let i = 0; i < 8000 && !done && !thrown; i++) {
    for (const id of recordIds) {
      const liveId = liveBodyIdFor(state, id);
      if (liveId != null) preThrowSeededIds.add(liveId);
    }
    for (const id of homedAliveTypeIds(state, HELIOS, 'station')) preThrowHeliosStationIds.add(id);
    let s;
    try {
      s = gen.next();
    } catch (error) {
      thrown = error;
      break;
    }
    steps++;
    if (s.done) { done = true; doneValue = s.value; }
  }
  helpers.spawnEntity = baseSpawnEntity;
  diag.drive = {
    steps,
    done,
    doneValueIsNull: doneValue === null,
    thrownIsInjected: thrown === injected,
    thrownMessage: thrown && thrown.message,
    carriersAtThrow,
    preThrowSeededCount: preThrowSeededIds.size,
    preThrowHeliosStations: [...preThrowHeliosStationIds],
    current: state.world.currentSectorId,
    enters: [...enters],
    discovered: [...discovered],
  };
  const facts = () => JSON.stringify({
    ...diag,
    heliosSameObject: state.world.sectorContents[HELIOS] === priorHeliosBag,
    heliosSnapAfter: bagSnapshot(state, HELIOS),
    tethysSameObject: state.world.sectorContents[TETHYS] === priorTethysBag,
    tethysSnapAfter: bagSnapshot(state, TETHYS),
    pendingResidencyLength: (world._pendingResidency || []).length,
  });

  assert.equal(thrown, injected,
    `C: injected spawn failure propagates mid-materialize (not completion). facts=${facts()}`);
  assert.ok(carriersAtThrow >= 2,
    `C precondition: throw happens mid-records after >=2 seeded carriers live (observed inside seam; loop-top snapshots miss same-batch spawns). facts=${facts()}`);
  assert.equal(state.world.sectorContents[HELIOS], priorHeliosBag,
    `C: prior completed Helios bag object preserved (not half-published). facts=${facts()}`);
  assert.deepEqual(bagSnapshot(state, HELIOS), priorHeliosSnap,
    `C: Helios bag tier/epoch/contents ids byte-identical after failure. facts=${facts()}`);
  assert.equal(
    JSON.stringify(bagSnapshot(state, HELIOS)), JSON.stringify(priorHeliosSnap),
    `C: Helios bag snapshot JSON identical. facts=${facts()}`);
  assert.equal(state.world.sectorContents[TETHYS], priorTethysBag,
    `C: prior completed current-sector (Tethys) bag object preserved. facts=${facts()}`);
  // The plan's early strip despawned Tethys FULL extras before the failing
  // materialize; rollback rebuilds them from durable records/recipes, so
  // the bag object and FULL tier survive with rebuilt contents (entity ids
  // of the stripped bodies cannot un-despawn).
  assert.equal(bagSnapshot(state, TETHYS).tier, priorTethysSnap.tier,
    `C: Tethys stays FULL-meta after rollback. facts=${facts()}`);
  assert.equal(bagSnapshot(state, TETHYS).bag.fullExtrasBuilt, true,
    `C: Tethys FULL extras rebuilt, not left stripped. facts=${facts()}`);
  assert.ok(bagSnapshot(state, TETHYS).bag.dressing.length > 0 && bagSnapshot(state, TETHYS).bag.enemies.length > 0,
    `C: Tethys contents rebuilt after failure. facts=${facts()}`);
  assert.equal(state.world.currentSectorId, TETHYS,
    `C: failed preparation does not move membership. facts=${facts()}`);
  assert.equal(enters.includes(HELIOS), false,
    `C: failed preparation announces no Helios arrival. facts=${facts()}`);
  const preThrowStillAlive = [...preThrowSeededIds].filter((id) => {
    const e = state.entities.get(id); return e && e.alive !== false;
  });
  assert.deepEqual(preThrowStillAlive, [],
    `C: pre-throw loser seeded spawns reclaimed by abandonment finally. facts=${facts()}`);
  assert.equal(seededCarrierCount(state, recordIds), 0,
    `C: zero seeded carriers alive after failure (was >=2 at throw). facts=${facts()}`);
  // Id-based reclaim checks are invalid here: the rollback rebuild reuses
  // freed entity ids for Tethys bodies. Assert by homing instead — no live
  // Helios station may remain (prior Helios bag held none: RECORD_ONLY).
  assert.deepEqual(homedAliveTypeIds(state, HELIOS, 'station'), [],
    `C: no live loser Helios station bodies remain. facts=${facts()}`);
  assert.equal((world._pendingResidency || []).length, 0,
    `C: no deferred residency job minted by failed preparation. facts=${facts()}`);
});
