// M2-C2 durable world records + deterministic rematerialization.
// Adversarial fixtures: demote/promote, eviction, repeat load, absent/old records,
// stable IDs, no frame serialization, no duplicate live entities.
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
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { MIGRATIONS, OLDEST_SUPPORTED_SAVE_VERSION } from '../src/save/migrations.js';
import { WORLD_SITE_MANIFESTS } from '../src/data/worldSiteManifests.js';
import {
  RECORD_KIND,
  WORLD_RECORDS_SCHEMA_ID,
  captureEntityRecord,
  createEmptyRecordsBag,
  deserializeRecordsBag,
  entityHasDurableMarkers,
  entityIsDurableCandidate,
  ensureWorldRecords,
  findLiveEntityForRecord,
  isAmbientTombstoneWorldRecord,
  normalizeRecordsBag,
  recordsForSector,
  serializeRecordsBag,
  spawnSpecFromRecord,
  stableRecordId,
} from '../src/world/worldRecords.js';
import { asteroidSites } from '../src/systems/asteroidSites.js';

const HELIOS = 'sector_helios_prime';
const CERES = 'sector_ceres_belt';
const TETHYS = 'sector_tethys_junction';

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

function deepClone(v) {
  return JSON.parse(JSON.stringify(v));
}

function migrateChain(data, fromVer) {
  let v = fromVer | 0;
  let guard = 0;
  while (v < CURRENT_VERSION && guard++ < 64) {
    const step = MIGRATIONS.find((m) => m.from === v);
    if (!step) break;
    step.fn(data);
    v = step.to;
  }
  return v;
}

function entitiesWithRecord(state, recordId) {
  return state.entityList.filter((e) => e && e.alive && e.data && e.data.worldRecordId === recordId);
}

function liveShipsForSector(state, sectorId) {
  return state.entityList.filter((e) => {
    if (!e || !e.alive || e.type !== 'ship' || e.isPlayer) return false;
    const home = e.homeSectorId || (e.data && e.data.homeSectorId);
    return home === sectorId;
  });
}

// ── pure schema ─────────────────────────────────────────────────────────────────────────────

test('stableRecordId is deterministic and independent of live entity ids', () => {
  const a = stableRecordId(42, CERES, RECORD_KIND.NPC, 'reaver:1');
  const b = stableRecordId(42, CERES, RECORD_KIND.NPC, 'reaver:1');
  const c = stableRecordId(42, CERES, RECORD_KIND.NPC, 'reaver:2');
  const d = stableRecordId(99, CERES, RECORD_KIND.NPC, 'reaver:1');
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.notEqual(a, d);
  assert.match(a, /^wr_npc_[0-9a-f]+$/);
});

test('an explicit foreign persistence owner fails closed before wreck/worldRecord markers', () => {
  const siteProxy = {
    id: 99,
    type: 'wreck',
    alive: true,
    data: {
      worldRecordId: 'world_site_helios_relay/component/relay_core',
      persistenceOwner: 'asteroidSites',
      wreckClass: 'world-site-proxy',
    },
  };
  assert.equal(entityHasDurableMarkers(siteProxy, 1), false);
  assert.equal(entityIsDurableCandidate(siteProxy, 1), false);
  siteProxy.data.persistenceOwner = 'worldRecords';
  assert.equal(entityHasDurableMarkers(siteProxy, 1), true);
});

test('world capture excludes every PQ-017 runtime entity while asteroidSites keeps one authority record', () => {
  const { state, bus, helpers, world } = bootWorld(117);
  const sites = Object.assign(Object.create(asteroidSites), {});
  sites.init({ state, bus, helpers, registry: { get() { return null; } } });
  world.enterSector(HELIOS);
  const live = state.entityList.filter((entity) => entity && entity.alive && entity.data
    && entity.data.worldSiteId === 'world_site_helios_relay');
  assert.ok(live.length >= 7);
  assert.ok(live.every((entity) => entity.data.persistenceOwner === 'asteroidSites'));

  world._commitSectorDurableRecords(HELIOS, { reason: 'pq017-owner-proof' });
  assert.equal(Object.keys(state.world.records.byId).some((id) => id.startsWith('world_site_helios_relay')), false);
  const serialized = sites.serialize();
  // Every authored World Site serializes exactly once, in manifest order, with no duplicates and
  // no extra records. Derived from the manifest list so a new authored site cannot silently pass.
  assert.deepEqual(serialized.worldOrder, WORLD_SITE_MANIFESTS.map((manifest) => manifest.id));
  assert.equal(Object.keys(serialized.worldById).length, WORLD_SITE_MANIFESTS.length);
  assert.ok(serialized.worldOrder.includes('world_site_helios_relay'));
});

test('normalizeRecordsBag fails closed on absent/corrupt and strips runtime fields', () => {
  assert.deepEqual(normalizeRecordsBag(null).byId, {});
  assert.deepEqual(normalizeRecordsBag(undefined).byId, {});
  assert.deepEqual(normalizeRecordsBag([]).byId, {});
  assert.deepEqual(normalizeRecordsBag('x').byId, {});

  const bag = normalizeRecordsBag({
    schemaId: WORLD_RECORDS_SCHEMA_ID,
    byId: {
      good: {
        recordId: 'good',
        kind: RECORD_KIND.CONVOY,
        sectorId: HELIOS,
        homeSectorId: HELIOS,
        pos: { x: 10, z: -20 },
        liveEntityId: 999,
        rematerializedTick: 7,
      },
      bad_kind: { recordId: 'bad_kind', kind: 'spaceship', sectorId: HELIOS, pos: { x: 0, z: 0 } },
      bad_pos: { recordId: 'bad_pos', kind: RECORD_KIND.NPC, sectorId: HELIOS, pos: { x: NaN, z: 1 } },
    },
  });
  assert.ok(bag.byId.good);
  assert.equal(bag.byId.good.kind, RECORD_KIND.CONVOY);
  assert.equal('liveEntityId' in bag.byId.good, false);
  assert.equal(bag.byId.bad_kind, undefined);
  assert.equal(bag.byId.bad_pos, undefined);
});

test('serializeRecordsBag never emits frameOrigin / residentSectors / sectorContents', () => {
  const bag = createEmptyRecordsBag();
  bag.byId.wr_test = {
    recordId: 'wr_test',
    kind: RECORD_KIND.NPC,
    sectorId: CERES,
    homeSectorId: CERES,
    pos: { x: sectorGlobalOrigin(CERES).x + 50, z: sectorGlobalOrigin(CERES).z - 10 },
    alive: true,
    outcome: 'active',
    liveEntityId: 12,
  };
  const ser = serializeRecordsBag(bag);
  assert.equal(ser.schemaId, WORLD_RECORDS_SCHEMA_ID);
  assert.equal('frameOrigin' in ser, false);
  assert.equal('residentSectors' in ser, false);
  assert.equal('sectorContents' in ser, false);
  assert.equal('liveEntityId' in ser.byId.wr_test, false);
  assert.equal(ser.byId.wr_test.pos.x, sectorGlobalOrigin(CERES).x + 50);
});

// ── demote / promote identity ───────────────────────────────────────────────────────────────

test('a save observes both resident tiers and eviction commits the same reduced wreck once', () => {
  const { state, world, helpers } = bootWorld(110);
  world.enterSector(HELIOS);
  world._setSectorTier(CERES, RESIDENCY_TIER.REDUCED);
  assert.equal(state.world.residentSectors[HELIOS].tier, RESIDENCY_TIER.FULL);
  assert.equal(state.world.residentSectors[CERES].tier, RESIDENCY_TIER.REDUCED);
  const spawn = sectorId => {
    const wreck = helpers.spawnEntity({
      type: 'wreck', pos: world._toGlobal({ x: 107, z: 81 }, sectorId),
      radius: 7, mass: 12, hull: 39, hullMax: 70, data: { wreckClass: 'hauler' },
    });
    world._stampHomeSector(wreck, sectorId);
    return wreck;
  };
  const full = spawn(HELIOS), reduced = spawn(CERES);
  const before = structuredClone(state.world.records);
  const snapshot = world.serialize().records;
  const ids = Object.keys(snapshot.byId);
  assert.deepEqual(ids, [...ids].sort());
  assert.deepEqual(state.world.records, before);
  for (const wreck of [full, reduced]) {
    assert.equal(wreck.data.worldRecordId, undefined);
    const rows = recordsForSector(snapshot, wreck.homeSectorId).filter(row =>
      row.kind === RECORD_KIND.WRECK && row.pos.x === wreck.pos.x && row.pos.z === wreck.pos.z);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].hull, 39);
  }
  world._setSectorTier(CERES, RESIDENCY_TIER.RECORD_ONLY);
  assert.equal(full.data.worldRecordId, undefined);
  assert.equal(state.entities.has(reduced.id), false);
  const committed = serializeRecordsBag(state.world.records).byId[reduced.data.worldRecordId];
  assert.equal(committed.durableReason, 'evict');
  assert.deepEqual({ ...committed, durableReason: 'serialize' }, snapshot.byId[reduced.data.worldRecordId]);
});

test('demote to RECORD_ONLY captures durable NPCs; promote restores same record ids without reroll', () => {
  const { state, world, helpers } = bootWorld(101);
  world.enterSector(HELIOS);

  const ceresO = sectorGlobalOrigin(CERES);
  // Force Ceres FULL so ambient enemies exist, then inject a known durable NPC.
  world._setSectorTier(CERES, RESIDENCY_TIER.FULL, { reason: 'test' });
  const npc = helpers.spawnEntity({
    type: 'ship',
    team: 1,
    factionId: 'faction_reach',
    pos: { x: ceresO.x + 200, z: ceresO.z + 100 },
    vel: { x: 1.5, z: -0.5 },
    rot: 0.4,
    radius: 6,
    mass: 15,
    hull: 40,
    hullMax: 80,
    shield: 5,
    shieldMax: 20,
    collides: true,
    data: {
      defId: 'ship_hornet',
      lootTableId: 'reaver_pirate',
      enemyTypeId: 'reaver_pirate',
      level: 3,
      homeSectorId: CERES,
      ai: { archetype: 'pirate' },
    },
  });
  npc.homeSectorId = CERES;
  world._assignDurableRecordId(npc, CERES, RECORD_KIND.NPC, 'reaver_pirate:fixture', state.world.sectorContents[CERES]);
  const recordId = npc.data.worldRecordId;
  assert.ok(recordId);
  const active = state.world.sectorContents[CERES];
  active.enemies = active.enemies || [];
  active.enemies.push(npc.id);

  // Demote → records written, live entity gone (not mission-pinned).
  world._setSectorTier(CERES, RESIDENCY_TIER.RECORD_ONLY, { reason: 'test_demote' });
  assert.equal(state.entities.get(npc.id), undefined);
  const bag = ensureWorldRecords(state.world);
  assert.ok(bag.byId[recordId], 'record captured on demote');
  assert.equal(bag.byId[recordId].hull, 40);
  assert.equal(bag.byId[recordId].pos.x, ceresO.x + 200);
  assert.equal(bag.byId[recordId].alive, true);

  // Promote FULL → rematerialize same identity, vitals preserved.
  world._setSectorTier(CERES, RESIDENCY_TIER.FULL, { reason: 'test_promote' });
  const live = findLiveEntityForRecord(state.entityList, recordId);
  assert.ok(live, 'rematerialized live entity');
  assert.notEqual(live.id, npc.id, 'live entity id may change; record id is identity');
  assert.equal(live.data.worldRecordId, recordId);
  assert.equal(live.hull, 40);
  assert.equal(live.pos.x, ceresO.x + 200);
  assert.equal(live.pos.z, ceresO.z + 100);
  assert.equal(entitiesWithRecord(state, recordId).length, 1, 'no duplicate live entities');
});

test('destroyed outcome is not re-rolled on rematerialize', () => {
  const { state, world, helpers } = bootWorld(202);
  world.enterSector(HELIOS);
  world._setSectorTier(CERES, RESIDENCY_TIER.FULL, { reason: 'test' });
  const ceresO = sectorGlobalOrigin(CERES);
  const npc = helpers.spawnEntity({
    type: 'ship',
    pos: { x: ceresO.x + 10, z: ceresO.z + 10 },
    hull: 10,
    hullMax: 50,
    collides: true,
    data: { lootTableId: 'wasp_swarmer', enemyTypeId: 'wasp_swarmer', level: 2, homeSectorId: CERES },
  });
  npc.homeSectorId = CERES;
  world._assignDurableRecordId(npc, CERES, RECORD_KIND.NPC, 'wasp:kill', state.world.sectorContents[CERES]);
  const recordId = npc.data.worldRecordId;
  state.world.sectorContents[CERES].enemies.push(npc.id);

  world._setSectorTier(CERES, RESIDENCY_TIER.RECORD_ONLY, { reason: 'evict' });
  world.markWorldRecordDestroyed(recordId, { outcome: 'destroyed' });
  assert.equal(state.world.records.byId[recordId].alive, false);

  world._setSectorTier(CERES, RESIDENCY_TIER.FULL, { reason: 'promote' });
  assert.equal(findLiveEntityForRecord(state.entityList, recordId), null, 'destroyed must not rematerialize');
  assert.equal(entitiesWithRecord(state, recordId).length, 0);
});

test('kill while FULL (before demote) still writes destroyed bag entry — no re-roll', () => {
  const { state, world, helpers, bus } = bootWorld(212);
  world.enterSector(HELIOS);
  world._setSectorTier(CERES, RESIDENCY_TIER.FULL, { reason: 'test' });
  const ceresO = sectorGlobalOrigin(CERES);
  const npc = helpers.spawnEntity({
    type: 'ship',
    pos: { x: ceresO.x + 22, z: ceresO.z + 11 },
    hull: 8,
    hullMax: 40,
    collides: true,
    data: { lootTableId: 'wasp_swarmer', enemyTypeId: 'wasp_swarmer', level: 2, homeSectorId: CERES },
  });
  npc.homeSectorId = CERES;
  world._assignDurableRecordId(npc, CERES, RECORD_KIND.NPC, 'wasp:live-kill', state.world.sectorContents[CERES]);
  const recordId = npc.data.worldRecordId;
  assert.ok(recordId);
  // Bag intentionally empty before kill (spawn only stamped id).
  assert.equal(state.world.records.byId[recordId], undefined);

  // Kill while still FULL — must upsert destroyed stub without prior demote.
  npc.alive = false;
  bus.emit('entity:killed', { id: npc.id, type: 'ship', killerId: state.playerId });
  assert.ok(state.world.records.byId[recordId], 'kill path must write bag even before demote');
  assert.equal(state.world.records.byId[recordId].alive, false);
  assert.equal(state.world.records.byId[recordId].outcome, 'destroyed');

  // Evict + rematerialize must not resurrect the kill.
  world._setSectorTier(CERES, RESIDENCY_TIER.RECORD_ONLY, { reason: 'evict' });
  world._setSectorTier(CERES, RESIDENCY_TIER.FULL, { reason: 'promote' });
  assert.equal(findLiveEntityForRecord(state.entityList, recordId), null);
  assert.equal(entitiesWithRecord(state, recordId).length, 0);

  // Continue-style cycle also keeps the outcome.
  const ser = world.serialize();
  assert.equal(ser.records.byId[recordId].alive, false);
  world.deserialize({
    currentSectorId: CERES,
    coordinateSchema: 'global_v1',
    records: ser.records,
    discovery: ser.discovery,
  });
  world.enterSector(CERES);
  assert.equal(findLiveEntityForRecord(state.entityList, recordId), null);
});

test('convoy + mission_target + aftermath records rematerialize with stable ids', () => {
  const { state, world } = bootWorld(303);
  world.enterSector(HELIOS);
  const o = sectorGlobalOrigin(HELIOS);

  const convoyRec = world.upsertWorldRecord({
    recordId: stableRecordId(303, HELIOS, RECORD_KIND.CONVOY, 'hauler-a'),
    kind: RECORD_KIND.CONVOY,
    sectorId: HELIOS,
    homeSectorId: HELIOS,
    pos: { x: o.x + 300, z: o.z - 50 },
    vel: { x: 2, z: 0 },
    rot: 0.1,
    type: 'ship',
    shipDefId: 'ship_mule',
    team: 2,
    trafficRole: 'hauler',
    trafficLabel: 'Cargo Hauler',
    itinerary: { targetStationId: 'st_helios_prime' },
    alive: true,
    outcome: 'active',
  });
  const missionRec = world.upsertWorldRecord({
    recordId: stableRecordId(303, HELIOS, RECORD_KIND.MISSION_TARGET, 'm1'),
    kind: RECORD_KIND.MISSION_TARGET,
    sectorId: HELIOS,
    homeSectorId: HELIOS,
    pos: { x: o.x + 80, z: o.z + 40 },
    type: 'ship',
    enemyTypeId: 'corsair_raider',
    shipDefId: 'ship_hornet',
    missionId: 'mission_fixture_1',
    level: 4,
    hull: 55,
    hullMax: 90,
    alive: true,
    outcome: 'active',
  });
  const wreckRec = world.upsertWorldRecord({
    recordId: stableRecordId(303, HELIOS, RECORD_KIND.AFTERMATH, 'mk1'),
    kind: RECORD_KIND.AFTERMATH,
    sectorId: HELIOS,
    homeSectorId: HELIOS,
    pos: { x: o.x - 120, z: o.z + 90 },
    type: 'wreck',
    wreckClass: 'battlefield',
    markerId: 'mk1',
    victimClass: 'ship',
    alive: true,
    outcome: 'active',
  });
  assert.ok(convoyRec && missionRec && wreckRec);

  // Evict then rematerialize FULL.
  world._setSectorTier(HELIOS, RESIDENCY_TIER.RECORD_ONLY, { reason: 'test' });
  // Helios is membership — re-enter to rematerialize via materializer path.
  world.enterSector(HELIOS, { noTeleport: true, continuous: true });

  const liveConvoy = findLiveEntityForRecord(state.entityList, convoyRec.recordId);
  const liveMission = findLiveEntityForRecord(state.entityList, missionRec.recordId);
  const liveWreck = findLiveEntityForRecord(state.entityList, wreckRec.recordId);
  assert.ok(liveConvoy, 'convoy rematerializes');
  assert.ok(liveMission, 'mission target rematerializes');
  assert.ok(liveWreck, 'aftermath wreck rematerializes');
  assert.equal(liveConvoy.data.trafficRole, 'hauler');
  assert.equal(liveMission.data.missionId, 'mission_fixture_1');
  assert.equal(liveMission.hull, 55);
  assert.equal(liveWreck.data.markerId, 'mk1');
  assert.equal(entitiesWithRecord(state, convoyRec.recordId).length, 1);
  assert.equal(entitiesWithRecord(state, missionRec.recordId).length, 1);
});

test('rematerialize is idempotent — second promote does not duplicate live entities', () => {
  const { state, world } = bootWorld(404);
  world.enterSector(HELIOS);
  const o = sectorGlobalOrigin(CERES);
  const id = stableRecordId(404, CERES, RECORD_KIND.NPC, 'idem');
  world.upsertWorldRecord({
    recordId: id,
    kind: RECORD_KIND.NPC,
    sectorId: CERES,
    homeSectorId: CERES,
    pos: { x: o.x + 5, z: o.z + 5 },
    enemyTypeId: 'patrol_lawman',
    level: 2,
    hull: 70,
    hullMax: 70,
    alive: true,
    outcome: 'active',
  });

  world._setSectorTier(CERES, RESIDENCY_TIER.FULL, { reason: 'a' });
  const first = entitiesWithRecord(state, id);
  assert.equal(first.length, 1);
  const firstLiveId = first[0].id;

  // Promote again / rematerialize again — still one live entity.
  world._rematerializeSectorRecords(CERES, state.world.sectorContents[CERES], RESIDENCY_TIER.FULL);
  world._rematerializeSectorRecords(CERES, state.world.sectorContents[CERES], RESIDENCY_TIER.FULL);
  const second = entitiesWithRecord(state, id);
  assert.equal(second.length, 1);
  assert.equal(second[0].id, firstLiveId);
});

// ── save / Continue / migration ─────────────────────────────────────────────────────────────

test('world.serialize persists records in global space and never frame/residency bags', () => {
  const { state, world } = bootWorld(505);
  world.enterSector(HELIOS);
  const o = sectorGlobalOrigin(TETHYS);
  const id = stableRecordId(505, TETHYS, RECORD_KIND.NPC, 'save');
  world.upsertWorldRecord({
    recordId: id,
    kind: RECORD_KIND.NPC,
    sectorId: TETHYS,
    homeSectorId: TETHYS,
    pos: { x: o.x + 12, z: o.z - 8 },
    enemyTypeId: 'corsair_raider',
    level: 5,
    hull: 33,
    hullMax: 60,
    alive: true,
    outcome: 'active',
  });
  state.world.frameOrigin = { x: 8192, z: -4096 };
  state.world.frameOriginSeq = 3;
  state.world.residentSectors[TETHYS] = { tier: RESIDENCY_TIER.FULL, epoch: 0 };
  state.world.sectorContents[TETHYS] = { stations: [], enemies: [1] };
  state.world.pendingSpawns[TETHYS] = [{ entityType: 'pirate', position: { x: 4, z: 8 }, tags: ['fixture'] }];

  const ser = world.serialize();
  assert.ok(ser.records);
  assert.ok(ser.records.byId[id]);
  assert.equal(ser.records.byId[id].pos.x, o.x + 12);
  assert.equal('frameOrigin' in ser, false);
  assert.equal('frameOriginSeq' in ser, false);
  assert.equal('residentSectors' in ser, false);
  assert.equal('sectorContents' in ser, false);
  assert.equal(ser.coordinateSchema, 'global_v1');
  const liveDiscovery = state.world.discovery[HELIOS].discovered;
  ser.discovery[HELIOS].discovered = !liveDiscovery;
  ser.pendingSpawns[TETHYS][0].position.x = 999;
  assert.equal(state.world.discovery[HELIOS].discovered, liveDiscovery,
    'snapshot-owned world serialization must not retain discovery references');
  assert.equal(state.world.pendingSpawns[TETHYS][0].position.x, 4,
    'snapshot-owned world serialization must not retain pending-spawn references');
});

test('deserialize + enterSector rematerializes records once; no double sector-origin offset', () => {
  const { state, world } = bootWorld(606);
  const o = sectorGlobalOrigin(CERES);
  const globalPos = { x: o.x + 77, z: o.z + 33 };
  const id = stableRecordId(606, CERES, RECORD_KIND.NPC, 'load');

  const payload = {
    currentSectorId: CERES,
    coordinateSchema: 'global_v1',
    discovery: { [CERES]: { charted: true, discovered: true } },
    records: {
      schemaId: WORLD_RECORDS_SCHEMA_ID,
      schemaVersion: 1,
      byId: {
        [id]: {
          recordId: id,
          kind: RECORD_KIND.NPC,
          sectorId: CERES,
          homeSectorId: CERES,
          pos: globalPos,
          enemyTypeId: 'reaver_pirate',
          level: 2,
          hull: 22,
          hullMax: 50,
          alive: true,
          outcome: 'active',
        },
      },
    },
    // Smuggled runtime must be ignored.
    frameOrigin: { x: 99999, z: -99999 },
    frameOriginSeq: 9,
    residentSectors: { [CERES]: { tier: 'FULL' } },
    sectorContents: { [CERES]: { enemies: [1, 2, 3] } },
  };

  world.deserialize(payload);
  assert.deepEqual(state.world.frameOrigin, { x: 0, z: 0 });
  assert.equal(state.world.frameOriginSeq, 0);
  assert.ok(state.world.records.byId[id]);
  assert.deepEqual(Object.keys(state.world.residentSectors), []);

  world.enterSector(CERES);
  const live = findLiveEntityForRecord(state.entityList, id);
  assert.ok(live);
  // Pose must equal saved global — not global+origin (double offset).
  assert.equal(live.pos.x, globalPos.x);
  assert.equal(live.pos.z, globalPos.z);
  assert.equal(live.hull, 22);

  // Repeat enter must not duplicate.
  world.enterSector(CERES, { continuous: true, noTeleport: true });
  assert.equal(entitiesWithRecord(state, id).length, 1);

  // Second full deserialize+enter cycle (repeat load).
  world.deserialize(payload);
  world.enterSector(CERES);
  assert.equal(entitiesWithRecord(state, id).length, 1);
  const live2 = findLiveEntityForRecord(state.entityList, id);
  assert.equal(live2.pos.x, globalPos.x);
});

test('the pre-window v10→v11 world-records migration is retired; supported chain lands on current', () => {
  assert.ok(CURRENT_VERSION >= 11, `expected CURRENT_VERSION >= 11, got ${CURRENT_VERSION}`);
  assert.equal(OLDEST_SUPPORTED_SAVE_VERSION, 26);
  assert.equal(MIGRATIONS.some((m) => m.from === 10 && m.to === 11), false,
    'pre-window v10→v11 world-records step is retired');
  assert.ok(MIGRATIONS.every((m) => m.from >= OLDEST_SUPPORTED_SAVE_VERSION));
  const data = {};
  const to = migrateChain(data, OLDEST_SUPPORTED_SAVE_VERSION);
  assert.equal(to, CURRENT_VERSION);
  assert.ok(data.player.practiceYard && typeof data.player.practiceYard === 'object');
});

test('pre-window v9 payloads never enter the migration chain or receive records', () => {
  const data = {
    world: {
      currentSectorId: HELIOS,
      coordinateSchema: 'global_v1',
      frameOrigin: { x: 0, z: 0 },
      frameOriginSeq: 0,
    },
    entities: {
      player: { type: 'ship', pos: { x: 1, z: 2 } },
    },
  };
  const before = deepClone(data);
  const to = migrateChain(data, 9);
  assert.equal(to, 9, 'no migration step runs from a pre-window version');
  assert.deepEqual(data, before, 'a pre-window payload is not half-migrated');
  assert.equal(MIGRATIONS.some((m) => m.from <= 9), false);
  assert.equal('records' in data.world, false);
});

test('FULL→REDUCED strip captures durable combat records without killing structural anchors', () => {
  const { state, world, helpers } = bootWorld(707);
  world.enterSector(HELIOS);
  world._setSectorTier(CERES, RESIDENCY_TIER.FULL, { reason: 'test' });
  const stationsBefore = (state.world.sectorContents[CERES].stations || []).map((s) => s.stationId).sort();
  assert.ok(stationsBefore.length >= 1);

  const o = sectorGlobalOrigin(CERES);
  const npc = helpers.spawnEntity({
    type: 'ship',
    pos: { x: o.x + 40, z: o.z },
    hull: 12,
    hullMax: 40,
    collides: true,
    data: { lootTableId: 'reaver_pirate', enemyTypeId: 'reaver_pirate', homeSectorId: CERES },
  });
  npc.homeSectorId = CERES;
  world._assignDurableRecordId(npc, CERES, RECORD_KIND.NPC, 'strip', state.world.sectorContents[CERES]);
  const rid = npc.data.worldRecordId;
  state.world.sectorContents[CERES].enemies.push(npc.id);

  world._setSectorTier(CERES, RESIDENCY_TIER.REDUCED, { reason: 'strip' });
  assert.ok(state.world.records.byId[rid]);
  assert.equal(state.entities.get(npc.id), undefined);
  const stationsAfter = (state.world.sectorContents[CERES].stations || []).map((s) => s.stationId).sort();
  assert.deepEqual(stationsAfter, stationsBefore);
});

test('recordsForSector ordering is deterministic by recordId', () => {
  const bag = createEmptyRecordsBag();
  for (const key of ['b', 'a', 'c']) {
    bag.byId[`wr_${key}`] = {
      recordId: `wr_${key}`,
      kind: RECORD_KIND.NPC,
      sectorId: HELIOS,
      homeSectorId: HELIOS,
      pos: { x: 0, z: 0 },
      alive: true,
      outcome: 'active',
    };
  }
  const list = recordsForSector(bag, HELIOS).map((r) => r.recordId);
  assert.deepEqual(list, ['wr_a', 'wr_b', 'wr_c']);
});

test('deserializeRecordsBag round-trip preserves global poses', () => {
  const o = sectorGlobalOrigin(TETHYS);
  const ser = serializeRecordsBag({
    byId: {
      wr_x: {
        recordId: 'wr_x',
        kind: RECORD_KIND.CONVOY,
        sectorId: TETHYS,
        homeSectorId: TETHYS,
        pos: { x: o.x + 1, z: o.z + 2 },
        trafficRole: 'courier',
        alive: true,
        outcome: 'active',
      },
    },
  });
  const bag = deserializeRecordsBag(ser);
  assert.equal(bag.byId.wr_x.pos.x, o.x + 1);
  assert.equal(bag.byId.wr_x.trafficRole, 'courier');
});

test('durable convoy records preserve scanned cargo and the next delivery sequence', () => {
  const manifest = {
    schemaId: 'spaceface.freightCausality.v1',
    schemaVersion: 1,
    manifestId: 'fm_fixture_ore',
    freighterKey: 'wr_freight_fixture',
    role: 'hauler',
    lines: [{ commodityId: 'cmdty_ore_iron', qty: 8 }],
    totalQty: 8,
  };
  const entity = {
    id: 77,
    type: 'ship',
    alive: true,
    team: 2,
    pos: { x: 120, z: -80 },
    vel: { x: 3, z: 1 },
    rot: 0.25,
    data: {
      worldRecordId: 'wr_freight_fixture',
      defId: 'ship_mule',
      trafficRole: 'hauler',
      trafficLabel: 'Cargo Hauler',
      cargoManifest: manifest,
      freightDockSeq: 19,
    },
  };
  const captured = captureEntityRecord(entity, {
    seed: 44,
    sectorId: TETHYS,
    kind: RECORD_KIND.CONVOY,
    tick: 100,
  });
  assert.deepEqual(captured.cargoManifest, manifest);
  assert.notEqual(captured.cargoManifest, manifest, 'record owns a detached cargo snapshot');
  assert.equal(captured.freightDockSeq, 19);

  const restored = deserializeRecordsBag(serializeRecordsBag({
    byId: { [captured.recordId]: captured },
  })).byId[captured.recordId];
  const spec = spawnSpecFromRecord(restored);
  assert.deepEqual(spec.data.cargoManifest, manifest);
  assert.equal(spec.data.freightDockSeq, 19);

  spec.data.cargoManifest.lines[0].qty = 999;
  assert.equal(restored.cargoManifest.lines[0].qty, 8,
    'rematerialized cargo cannot mutate the durable record through aliasing');
});
// ── adversarial: traffic / mission pre-demotion identity + Continue adoption ────────────────

test('traffic freighter kill while FULL (empty bag) persists destroyed convoy record', async () => {
  const { traffic } = await import('../src/systems/traffic.js');
  const { state, world, bus, helpers } = bootWorld(801);
  world.enterSector(HELIOS);

  // Mimic traffic spawn stamps: homeSectorId + worldRecordId before any demote.
  const o = sectorGlobalOrigin(HELIOS);
  const freighter = helpers.spawnEntity({
    type: 'ship',
    team: 2,
    pos: { x: o.x + 150, z: o.z - 40 },
    hull: 60,
    hullMax: 60,
    collides: true,
    data: {
      defId: 'ship_mule',
      trafficRole: 'hauler',
      trafficLabel: 'Cargo Hauler',
      ai: { archetype: 'fleeing_trader', passive: true },
    },
  });
  // Use traffic system's stamp helper when available; otherwise stamp as traffic does.
  const trafficSys = Object.assign(Object.create(traffic), {});
  trafficSys.init({ state, bus, helpers, registry: null });
  trafficSys._stampTrafficDurableIdentity(freighter, HELIOS, 'hauler', { label: 'Cargo Hauler' }, 0);
  assert.ok(freighter.homeSectorId === HELIOS || freighter.data.homeSectorId === HELIOS);
  assert.ok(freighter.data.worldRecordId, 'traffic must stamp worldRecordId before demote');
  const rid = freighter.data.worldRecordId;
  assert.equal(state.world.records.byId[rid], undefined, 'bag empty before kill');

  freighter.alive = false;
  bus.emit('entity:killed', { id: freighter.id, type: 'ship', killerId: state.playerId });
  assert.ok(state.world.records.byId[rid], 'traffic kill must write bag stub even when empty');
  assert.equal(state.world.records.byId[rid].alive, false);
  assert.equal(state.world.records.byId[rid].outcome, 'destroyed');
  assert.equal(state.world.records.byId[rid].kind, RECORD_KIND.CONVOY);
  assert.equal(state.world.records.byId[rid].homeSectorId, HELIOS);

  // Rematerialize must not resurrect killed freighter.
  world._setSectorTier(HELIOS, RESIDENCY_TIER.RECORD_ONLY, { reason: 'evict' });
  world.enterSector(HELIOS, { continuous: true, noTeleport: true });
  assert.equal(findLiveEntityForRecord(state.entityList, rid), null);
});

test('missionTag-only kill while FULL (empty bag) persists destroyed mission_target', async () => {
  const { missions } = await import('../src/systems/missions.js');
  const { state, world, bus, helpers } = bootWorld(802);
  world.enterSector(HELIOS);
  const o = sectorGlobalOrigin(HELIOS);

  // Missions historically stamp missionTag only (not missionId/missionPinned).
  const target = helpers.spawnEntity({
    type: 'ship',
    team: 1,
    pos: { x: o.x + 90, z: o.z + 30 },
    hull: 25,
    hullMax: 50,
    collides: true,
    data: {
      lootTableId: 'reaver_pirate',
      enemyTypeId: 'reaver_pirate',
      level: 3,
      missionTag: 'm_bounty_802',
    },
  });
  const missionsSys = Object.assign(Object.create(missions), {});
  missionsSys.init({ state, bus, helpers, registry: null });
  missionsSys._stampMissionTargetIdentity(target, {
    id: 'm_bounty_802',
    destSectorId: HELIOS,
  }, 0);
  assert.equal(target.data.missionTag, 'm_bounty_802');
  assert.equal(target.data.missionId, 'm_bounty_802');
  assert.ok(target.data.worldRecordId);
  assert.equal(target.homeSectorId || target.data.homeSectorId, HELIOS);
  const rid = target.data.worldRecordId;
  assert.equal(state.world.records.byId[rid], undefined);

  target.alive = false;
  bus.emit('entity:killed', { id: target.id, type: 'ship', killerId: state.playerId });
  assert.ok(state.world.records.byId[rid], 'mission kill must persist even when bag was empty');
  assert.equal(state.world.records.byId[rid].alive, false);
  assert.equal(state.world.records.byId[rid].outcome, 'destroyed');
  assert.equal(state.world.records.byId[rid].kind, RECORD_KIND.MISSION_TARGET);
  assert.equal(state.world.records.byId[rid].missionId, 'm_bounty_802');

  world._setSectorTier(HELIOS, RESIDENCY_TIER.RECORD_ONLY, { reason: 'evict' });
  world.enterSector(HELIOS, { continuous: true, noTeleport: true });
  assert.equal(findLiveEntityForRecord(state.entityList, rid), null);
});

test('missionTag without prior stamp still derives kill outcome via durable markers', () => {
  // Kill path must derive identity from missionTag even if spawn forgot worldRecordId.
  const { state, world, bus, helpers } = bootWorld(803);
  world.enterSector(HELIOS);
  const o = sectorGlobalOrigin(HELIOS);
  const target = helpers.spawnEntity({
    type: 'ship',
    pos: { x: o.x + 11, z: o.z + 7 },
    hull: 10,
    hullMax: 40,
    collides: true,
    data: {
      enemyTypeId: 'corsair_raider',
      lootTableId: 'corsair_raider',
      missionTag: 'm_orphan_803',
      homeSectorId: HELIOS,
    },
  });
  target.homeSectorId = HELIOS;
  assert.equal(target.data.worldRecordId, undefined);

  target.alive = false;
  bus.emit('entity:killed', { id: target.id, type: 'ship', killerId: state.playerId });
  assert.ok(target.data.worldRecordId, 'kill path derives worldRecordId from missionTag markers');
  const rid = target.data.worldRecordId;
  assert.ok(state.world.records.byId[rid]);
  assert.equal(state.world.records.byId[rid].alive, false);
  assert.equal(state.world.records.byId[rid].kind, RECORD_KIND.MISSION_TARGET);
  assert.equal(state.world.records.byId[rid].missionId, 'm_orphan_803');
});

test('Continue adoption: rematerialized mission target is adopted — no duplicate spawn', async () => {
  const { missions } = await import('../src/systems/missions.js');
  const { state, world, bus, helpers } = bootWorld(804);
  const o = sectorGlobalOrigin(HELIOS);
  const missionId = 'm_continue_804';
  const recordId = stableRecordId(804, HELIOS, RECORD_KIND.MISSION_TARGET, 'mission:' + missionId + ':0');

  // Simulate save payload: durable mission_target in bag; missions restore with empty targetEntityIds.
  world.deserialize({
    currentSectorId: HELIOS,
    coordinateSchema: 'global_v1',
    discovery: { [HELIOS]: { charted: true, discovered: true } },
    records: {
      schemaId: WORLD_RECORDS_SCHEMA_ID,
      schemaVersion: 1,
      byId: {
        [recordId]: {
          recordId,
          kind: RECORD_KIND.MISSION_TARGET,
          sectorId: HELIOS,
          homeSectorId: HELIOS,
          pos: { x: o.x + 60, z: o.z + 20 },
          enemyTypeId: 'reaver_pirate',
          level: 3,
          hull: 44,
          hullMax: 80,
          missionId,
          alive: true,
          outcome: 'active',
        },
      },
    },
  });
  // World rematerializes before missions restore (saveSystem order).
  world.enterSector(HELIOS);
  const liveBefore = findLiveEntityForRecord(state.entityList, recordId);
  assert.ok(liveBefore, 'record rematerialized before missions restore');
  assert.equal(liveBefore.data.missionId || liveBefore.data.missionTag, missionId);
  assert.equal(liveBefore.data.missionTag, missionId, 'rematerialize stamps missionTag for adoption');
  const liveId = liveBefore.id;

  // Missions restore: active mission with empty targetEntityIds (runtime stripped on save).
  const missionsSys = Object.assign(Object.create(missions), {});
  missionsSys.init({ state, bus, helpers, registry: null });
  state.missions.active = [{
    id: missionId,
    type: 'bounty_hunt',
    status: 'active',
    needsTargets: true,
    destSectorId: HELIOS,
    objectiveProgress: 0,
    objectiveTarget: 1,
    targetEntityIds: [],
    factionId: 'faction_helios',
  }];

  // This is the Continue seam that previously double-spawned.
  missionsSys.spawnTargetsForSector(HELIOS);
  assert.deepEqual(state.missions.active[0].targetEntityIds, [liveId], 'must adopt rematerialized id');
  const tagged = state.entityList.filter(
    (e) => e && e.alive && e.data && (e.data.missionTag === missionId || e.data.missionId === missionId),
  );
  assert.equal(tagged.length, 1, 'no duplicate mission target after Continue adoption');
  assert.equal(tagged[0].id, liveId);
  assert.equal(tagged[0].data.worldRecordId, recordId);
  assert.equal(tagged[0].hull, 44, 'adopted host keeps rematerialized vitals');
});

test('missionTag is recognized as durable mission identity for capture', () => {
  const { state, world, helpers } = bootWorld(805);
  world.enterSector(HELIOS);
  const o = sectorGlobalOrigin(HELIOS);
  const ent = helpers.spawnEntity({
    type: 'ship',
    pos: { x: o.x + 5, z: o.z + 5 },
    hull: 30,
    hullMax: 30,
    collides: true,
    data: {
      missionTag: 'm_capture_805',
      homeSectorId: HELIOS,
      enemyTypeId: 'wasp_swarmer',
    },
  });
  ent.homeSectorId = HELIOS;
  // No worldRecordId yet — capture on demote must still classify as mission_target.
  const projected = world.serialize().records;
  assert.equal(ent.data.worldRecordId, undefined);
  world._demoteSectorToRecordOnly(HELIOS);
  const bag = ensureWorldRecords(state.world);
  const ids = Object.keys(bag.byId).filter((id) => bag.byId[id].missionId === 'm_capture_805');
  assert.equal(ids.length, 1);
  assert.equal(bag.byId[ids[0]].kind, RECORD_KIND.MISSION_TARGET);
  assert.equal(ent.data.worldRecordId, ids[0]);
  assert.deepEqual(projected.byId[ids[0]], { ...serializeRecordsBag(bag).byId[ids[0]], durableReason: 'serialize' });
});

test('real entity:killed path mints an ambient-classifiable tombstone', () => {
  // The retention bound's production guard: an ambient kill must produce a record the
  // tombstone lane can evict — positional mint identity, no authored markers, wr_* id.
  const { state, world, helpers, bus } = bootWorld(313);
  world.enterSector(HELIOS);
  world._setSectorTier(CERES, RESIDENCY_TIER.FULL, { reason: 'test' });
  const ceresO = sectorGlobalOrigin(CERES);
  const npc = helpers.spawnEntity({
    type: 'ship',
    pos: { x: ceresO.x + 9, z: ceresO.z + 9 },
    hull: 6,
    hullMax: 40,
    collides: true,
    data: { lootTableId: 'wasp_swarmer', enemyTypeId: 'wasp_swarmer', level: 1, homeSectorId: CERES },
  });
  npc.homeSectorId = CERES;
  npc.alive = false;
  bus.emit('entity:killed', { id: npc.id, type: 'ship', killerId: state.playerId });
  const tombstone = Object.values(state.world.records.byId).find((r) => (
    r.sectorId === CERES && r.alive === false && r.outcome === 'destroyed'
  ));
  assert.ok(tombstone, 'the real kill path wrote a destroyed tombstone');
  assert.ok(tombstone.recordId && tombstone.recordId.startsWith('wr_'),
    'the tombstone keeps the stable wr_* join id');
  assert.ok(tombstone.identityKey, 'the tombstone carries the semantic mint identity');
  assert.equal(isAmbientTombstoneWorldRecord(tombstone), true,
    'the real kill path produces a record the tombstone lane can bound');
});

// ── D2: actor lifecycle permutation test ────────────────────────────────────────────────────
// Legal sequences of mark / shelve / revisit / transfer / unload / kill / Continue over two
// named actors, checked against a tiny independent model after EVERY action. No production
// behaviour is modelled here beyond the action contracts below; each action drives a real
// world funnel:
//   mark     world.upsertWorldRecord(live)        src/systems/world.js:2803
//   shelve   world._setSectorTier(RECORD_ONLY)    src/systems/world.js:2987 -> 2467
//   revisit  enterSector(CERES) + enterSector(HELIOS) (leave-and-return materialization)
//   transfer world.transferRecordToVesselCustody  src/systems/world.js:2963 (shipjack stamps
//            data.vesselId first, as src/systems/shipjack.js:268's registry does)
//   unload   helpers.removeEntity(id,{immediate,reason:'virtualize'}) src/core/coreSystem.js:687
//   kill     live: bus 'entity:killed' -> world._onDurableEntityKilled src/systems/world.js:946
//            shelved: world.markWorldRecordDestroyed       src/systems/world.js:2953
//   continue world.serialize -> JSON -> world.deserialize -> enterSector(HELIOS)
// Model per actor: {owner: world|record|shipjack, status: live|terminal,
// terminalReason: destroyed|custody_transferred, lastAcceptedTransfer}. Invariants compared
// after every action: at most one live carrier per recordId; owner changes only where the
// model transitions it; a terminal actor never resurrects and its terminal triple
// (outcome/alive/custodyOutcome) never changes again (the no-second-terminal-payment proxy
// in this bare world harness, which pays no economy reward).

function d2Prng(seed) {
  let a = (seed ^ 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function d2Drain(world) {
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

function d2Inject(ctx, key, dx, dz) {
  const { state, world, helpers } = ctx;
  world.enterSector(HELIOS);
  d2Drain(world);
  const o = sectorGlobalOrigin(HELIOS);
  const bag = state.world.sectorContents[HELIOS];
  const actor = helpers.spawnEntity({
    type: 'ship', team: 1, factionId: 'faction_reach',
    pos: { x: o.x + dx, z: o.z + dz }, vel: { x: 0, z: 0 }, rot: 0.2,
    radius: 6, mass: 15, hull: 55, hullMax: 80, collides: true,
    data: {
      defId: 'ship_hornet', enemyTypeId: 'reaver_pirate', level: 2, homeSectorId: HELIOS,
    },
  });
  actor.homeSectorId = HELIOS;
  world._assignDurableRecordId(actor, HELIOS, RECORD_KIND.NPC, `d2:${key}`, bag);
  bag.enemies.push(actor.id);
  return { key, recordId: actor.data.worldRecordId, vesselId: `vessel_d2_${key}` };
}

function d2ModelActor(injected) {
  return {
    ...injected,
    owner: 'world',
    status: 'live',
    terminalReason: null,
    terminalTriple: null,
    lastAcceptedTransfer: null,
  };
}

function d2Carriers(state, recordId) {
  return state.entityList.filter((e) => e && e.alive && e.data && e.data.worldRecordId === recordId);
}

// Returns null when real state matches the model, else a precise mismatch description.
function d2Compare(ctx, models, tier) {
  const bag = ensureWorldRecords(ctx.state.world);
  const realTier = ctx.state.world.residentSectors?.[HELIOS]?.tier;
  if (realTier !== tier) return `tier: expected ${tier}, actual ${realTier}`;
  for (const m of models) {
    const rec = bag.byId[m.recordId];
    if (!rec) return `${m.key}: record ${m.recordId} missing from bag`;
    const carriers = d2Carriers(ctx.state, m.recordId);
    if (carriers.length > 1) {
      return `${m.key}: ${carriers.length} live carriers (ids ${carriers.map((c) => c.id).join(',')}), expected at most 1`;
    }
    const custody = rec.extra?.custodyOutcome || null;
    if (m.status === 'live') {
      if (rec.alive !== true || rec.outcome !== 'active') {
        return `${m.key}: live actor record is ${rec.outcome}/alive=${rec.alive}, expected active/true`;
      }
      if (custody) return `${m.key}: live actor carries custodyOutcome=${custody}`;
      const expectedCarriers = m.owner === 'world' ? 1 : 0;
      if (carriers.length !== expectedCarriers) {
        return `${m.key}: owner=${m.owner} expects ${expectedCarriers} live carriers, actual ${carriers.length}`;
      }
      if (carriers.length === 1 && carriers[0].data.persistenceOwner === 'shipjack') {
        return `${m.key}: world-owned carrier stamped persistenceOwner=shipjack`;
      }
    } else {
      if (rec.alive !== false || rec.outcome !== 'destroyed') {
        return `${m.key}: terminal(${m.terminalReason}) record is ${rec.outcome}/alive=${rec.alive}, expected destroyed/false (resurrection)`;
      }
      const expectedCustody = m.terminalReason === 'custody_transferred' ? 'custody_transferred' : null;
      if (custody !== expectedCustody) {
        return `${m.key}: terminal custodyOutcome=${custody}, expected ${expectedCustody}`;
      }
      if (m.terminalReason === 'destroyed' && carriers.length !== 0) {
        return `${m.key}: destroyed actor has ${carriers.length} live carriers (resurrection)`;
      }
      if (m.terminalReason === 'custody_transferred') {
        for (const c of carriers) {
          if (c.data.persistenceOwner !== 'shipjack') {
            return `${m.key}: transferred slot has a non-shipjack carrier id=${c.id} own=${c.data.persistenceOwner}`;
          }
          if (m.lastAcceptedTransfer && c.data.vesselId !== m.lastAcceptedTransfer.vesselId) {
            return `${m.key}: shipjack carrier vesselId=${c.data.vesselId}, expected ${m.lastAcceptedTransfer.vesselId}`;
          }
        }
      }
      const triple = `${rec.outcome}/${rec.alive}/${custody}`;
      if (m.terminalTriple && triple !== m.terminalTriple) {
        return `${m.key}: terminal triple changed ${m.terminalTriple} -> ${triple} (second terminal payment)`;
      }
    }
  }
  return null;
}

function d2LegalActions(models, tier) {
  const legal = [];
  for (const m of models) {
    if (m.owner === 'world' && m.status === 'live') {
      legal.push(`mark:${m.key}`, `transfer:${m.key}`, `unload:${m.key}`, `kill:${m.key}`);
    } else if (m.owner === 'record' && m.status === 'live') {
      legal.push(`kill:${m.key}`);
    }
  }
  if (tier === RESIDENCY_TIER.FULL) legal.push('shelve');
  if (tier === RESIDENCY_TIER.RECORD_ONLY || models.some((m) => m.status === 'live' && m.owner === 'record')) {
    legal.push('revisit');
  }
  legal.push('continue');
  return legal;
}

// Applies one action to the real systems, then mirrors it in the model. Returns a mismatch
// string (refused transfer) or null; the caller compares model vs real after every action.
function d2Apply(ctx, models, tierBox, action, actionIndex) {
  const { state, world, helpers, bus } = ctx;
  const byKey = (key) => models.find((m) => m.key === key);
  const carrierOf = (m) => d2Carriers(state, m.recordId)[0] || null;
  const [verb, key] = action.split(':');
  if (verb === 'mark') {
    world.upsertWorldRecord(carrierOf(byKey(key)));
  } else if (verb === 'shelve') {
    world._setSectorTier(HELIOS, RESIDENCY_TIER.RECORD_ONLY, { reason: 'd2-shelve' });
    d2Drain(world);
    tierBox.tier = RESIDENCY_TIER.RECORD_ONLY;
    for (const m of models) if (m.owner === 'world') m.owner = 'record';
  } else if (verb === 'revisit') {
    world.enterSector(CERES);
    d2Drain(world);
    world.enterSector(HELIOS);
    d2Drain(world);
    tierBox.tier = RESIDENCY_TIER.FULL;
    for (const m of models) if (m.status === 'live' && m.owner === 'record') m.owner = 'world';
  } else if (verb === 'transfer') {
    const m = byKey(key);
    const carrier = carrierOf(m);
    carrier.data.vesselId = m.vesselId;
    const ok = world.transferRecordToVesselCustody(carrier.id, m.vesselId);
    if (ok !== true) return `${key}: transferRecordToVesselCustody returned ${ok}, expected true`;
    m.owner = 'shipjack';
    m.status = 'terminal';
    m.terminalReason = 'custody_transferred';
    m.terminalTriple = 'destroyed/false/custody_transferred';
    m.lastAcceptedTransfer = { vesselId: m.vesselId, actionIndex };
  } else if (verb === 'unload') {
    const m = byKey(key);
    helpers.removeEntity(carrierOf(m).id, { immediate: true, reason: 'virtualize' });
    m.owner = 'record';
  } else if (verb === 'kill') {
    const m = byKey(key);
    if (m.owner === 'world') {
      const carrier = carrierOf(m);
      carrier.alive = false;
      bus.emit('entity:killed', { id: carrier.id, type: 'ship', killerId: state.playerId });
    } else {
      world.markWorldRecordDestroyed(m.recordId, { outcome: 'destroyed' });
    }
    m.owner = 'record';
    m.status = 'terminal';
    m.terminalReason = 'destroyed';
    m.terminalTriple = 'destroyed/false/null';
  } else if (verb === 'continue') {
    const ser = world.serialize();
    const copy = JSON.parse(JSON.stringify(ser));
    world.deserialize({
      currentSectorId: HELIOS, coordinateSchema: 'global_v1', records: copy.records, discovery: copy.discovery,
    });
    world.enterSector(HELIOS);
    d2Drain(world);
    tierBox.tier = RESIDENCY_TIER.FULL;
    for (const m of models) if (m.status === 'live' && m.owner === 'record') m.owner = 'world';
  }
  return null;
}

function d2Run(seed, maxActions = 40) {
  const ctx = bootWorld(seed);
  const { state, world } = ctx;
  const alpha = d2ModelActor(d2Inject(ctx, 'alpha', 180, 90));
  const beta = d2ModelActor(d2Inject(ctx, 'beta', 260, 140));
  world._commitSectorDurableRecords(HELIOS, { reason: 'd2-setup' });
  const models = [alpha, beta];
  const tierBox = { tier: RESIDENCY_TIER.FULL };
  const prefix = [];
  const baseline = d2Compare(ctx, models, tierBox.tier);
  assert.equal(baseline, null, `D2 seed ${seed} baseline: ${baseline}`);
  const rng = d2Prng(seed);
  const seen = {};
  for (let step = 0; step < maxActions; step++) {
    // Terminal verbs wait until step 10 (a legal subset) so the walk first explores the
    // live-owned verbs; with no delay both actors die in the first draws on some seeds.
    const legal = d2LegalActions(models, tierBox.tier)
      .filter((a) => step >= 10 || !(a.startsWith('kill:') || a.startsWith('transfer:')));
    // Weight not-yet-used actions and terminal-capable verbs so each seed's walk exercises
    // the whole alphabet instead of degenerating into shelve/continue churn after a kill.
    const pool = [];
    for (const a of legal) {
      const weight = (seen[a] || 0) === 0 ? 4 : 1;
      for (let i = 0; i < weight; i++) pool.push(a);
      if (a.startsWith('kill:') || a.startsWith('transfer:')) pool.push(a, a);
    }
    const action = pool[Math.floor(rng() * pool.length)];
    prefix.push(action);
    seen[action] = (seen[action] || 0) + 1;
    const refused = d2Apply(ctx, models, tierBox, action, step + 1);
    const mismatch = refused || d2Compare(ctx, models, tierBox.tier);
    assert.equal(mismatch, null,
      `D2 seed ${seed} prefix ${JSON.stringify(prefix)} action=${action}: ${mismatch}`);
  }
  return { prefix, models, tier: tierBox.tier };
}

for (const seed of [47, 205, 4242, 73311]) {
  test(`D2 seed ${seed} prefix permutations match the independent model after every action`, (t) => {
    const { prefix, models } = d2Run(seed);
    const counts = {};
    for (const a of prefix) counts[a] = (counts[a] || 0) + 1;
    t.diagnostic(`seed=${seed} actions=${prefix.length} counts=${JSON.stringify(counts)}`
      + ` final=${models.map((m) => `${m.key}:${m.owner}/${m.status}${m.terminalReason ? `(${m.terminalReason})` : ''}`).join(' ')}`);
    t.diagnostic(`prefix=${JSON.stringify(prefix)}`);
  });
}
