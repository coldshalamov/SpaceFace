// Global-coordinate save contract: the sector-origin table and the current-version world frame policy.
// The pre-window v8→v9 coordinate migration was retired when the supported save window moved to v26;
// older saves are refused as older_version before any migration runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SECTOR_GLOBAL_ORIGINS,
  SECTOR_ORIGIN_LATTICE_WU,
  sectorGlobalOrigin,
  sectorLocalToGlobalForSector,
} from '../src/data/sectorCoordinates.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { MIGRATIONS, OLDEST_SUPPORTED_SAVE_VERSION } from '../src/save/migrations.js';
import { createGameState } from '../src/core/gameState.js';
import { world } from '../src/systems/world.js';

const HELIOS = 'sector_helios_prime';
const CERES = 'sector_ceres_belt';
const TETHYS = 'sector_tethys_junction';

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

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

// ── sector origin table ─────────────────────────────────────────────────────────────────────

test('explicit global-origin table covers all authored sector ids on 4096 lattice', () => {
  assert.equal(SECTOR_ORIGIN_LATTICE_WU, 4096);
  assert.ok(CURRENT_VERSION >= 9, `global-coordinate migration requires save version >=9, got ${CURRENT_VERSION}`);

  const authored = [
    HELIOS, CERES, TETHYS,
    'sector_vesta_forge', 'sector_pallas_drift', 'sector_io_reach',
    'sector_charon_expanse', 'sector_sker_haven', 'sector_veil_nebula', 'sector_ashfall_reach',
  ];
  for (const id of authored) {
    assert.ok(SECTOR_GLOBAL_ORIGINS[id], `missing origin for ${id}`);
    const o = SECTOR_GLOBAL_ORIGINS[id];
    assert.ok(Object.isFrozen(o), `origin for ${id} should be frozen`);
    // Lattice multiples only (use integer division — JS `%` yields -0 for negative multiples).
    assert.equal(o.x / SECTOR_ORIGIN_LATTICE_WU, Math.trunc(o.x / SECTOR_ORIGIN_LATTICE_WU));
    assert.equal(o.z / SECTOR_ORIGIN_LATTICE_WU, Math.trunc(o.z / SECTOR_ORIGIN_LATTICE_WU));
  }
  assert.ok(Object.isFrozen(SECTOR_GLOBAL_ORIGINS));

  // Topology: Helios/Ceres/Tethys must differ (map graph neighbors, not UI meters).
  const h = sectorGlobalOrigin(HELIOS);
  const c = sectorGlobalOrigin(CERES);
  const t = sectorGlobalOrigin(TETHYS);
  assert.deepEqual(h, { x: 0, z: 0 });
  assert.notDeepEqual(c, h);
  assert.notDeepEqual(t, h);
  assert.notDeepEqual(c, t);
  // Ceres is west of Helios, Tethys east (map x * lattice → global x).
  assert.ok(c.x < 0 && t.x > 0);
});

test('sectorLocalToGlobalForSector adds sector origin; unknown fails closed to Helios', () => {
  const local = { x: 100, z: -50 };
  const ceres = sectorLocalToGlobalForSector(local, CERES);
  assert.deepEqual(ceres, {
    x: 100 + SECTOR_GLOBAL_ORIGINS[CERES].x,
    z: -50 + SECTOR_GLOBAL_ORIGINS[CERES].z,
  });
  const unknown = sectorLocalToGlobalForSector(local, 'sector_does_not_exist');
  assert.deepEqual(unknown, { x: 100, z: -50 }); // Helios origin is 0,0
  assert.deepEqual(sectorGlobalOrigin('sector_does_not_exist'), sectorGlobalOrigin(HELIOS));
  assert.deepEqual(sectorGlobalOrigin(null), sectorGlobalOrigin(HELIOS));
});

test('the pre-window v8→v9 coordinate migration is retired outside the supported window', () => {
  assert.ok(CURRENT_VERSION >= 9);
  assert.equal(OLDEST_SUPPORTED_SAVE_VERSION, 26);
  assert.equal(MIGRATIONS.some((m) => m.from === 8 && m.to === 9), false,
    'pre-window v8→v9 coordinate migration is retired');
  assert.ok(MIGRATIONS.every((m) => m.from >= OLDEST_SUPPORTED_SAVE_VERSION));

  const data = {
    world: { currentSectorId: CERES, scanPings: {} },
    entities: { player: { type: 'ship', pos: { x: 120.5, z: -80 } } },
  };
  const before = deepClone(data);
  assert.equal(migrateChain(data, 8), 8, 'no migration step runs from a pre-window version');
  assert.deepEqual(data, before, 'a pre-window payload is never half-migrated');
  assert.equal(data.world.coordinateSchema, undefined);
});

// ── current-version serialize / load frame policy ────────────────────────────────────────────

test('world overlay persists coordinateSchema and resets frameOrigin on deserialize', () => {
  const state = createGameState(99);
  state.world.currentSectorId = CERES;
  state.world.coordinateSchema = 'global_v1';
  state.world.frameOrigin = { x: 12288, z: -4096 };
  state.world.frameOriginSeq = 4;
  state.world.scanPings = { [CERES]: [{ id: 'p', pos: { x: 1e6, z: 2e6 }, kind: 'unknown' }] };
  state.world.pendingSpawns = {};
  state.world.discovery = {};
  state.jump = { state: 'IDLE', targetSectorId: null, via: null, chargeT: 0, chargeNeeded: 0, cooldownT: 0 };
  state.fuel = { current: 80, max: 100 };

  // Prototype-chain host so serialize can call sibling methods (_ownerOverlay).
  const host = Object.assign(Object.create(world), { state });
  const serialized = host.serialize();
  assert.equal(serialized.coordinateSchema, 'global_v1');
  // frameOrigin is runtime-only — must not be trusted from disk as entity rebasing.
  assert.equal('frameOrigin' in serialized, false);
  assert.equal('frameOriginSeq' in serialized, false);
  // Global scan ping positions pass through unchanged (already global in v9).
  assert.deepEqual(serialized.scanPings[CERES][0].pos, { x: 1e6, z: 2e6 });

  // Stale frame on live state before deserialize
  state.world.frameOrigin = { x: 999, z: 999 };
  state.world.frameOriginSeq = 99;
  host.deserialize({
    ...serialized,
    // even if a corrupt save smuggled frame fields, load must reset them
    frameOrigin: { x: 55555, z: -55555 },
    frameOriginSeq: 12,
  });
  assert.equal(state.world.coordinateSchema, 'global_v1');
  assert.deepEqual(state.world.frameOrigin, { x: 0, z: 0 });
  assert.equal(state.world.frameOriginSeq, 0);
  assert.deepEqual(state.world.scanPings[CERES][0].pos, { x: 1e6, z: 2e6 });
});
