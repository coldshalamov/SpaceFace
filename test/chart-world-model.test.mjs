// fh2-d-chart-data: the chart world model reads the published snapshot.
//
// Driven through the live producer: a real GameState booted by core + world
// newGame (the same seam m2-map-cutover boots), with rock/traffic entities
// spawned through the live spawn seam — no hand-set model fields.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { core } from '../src/core/coreSystem.js';
import { world as worldSystem } from '../src/systems/world.js';
import { ChartWorldModel } from '../src/ui/chart/chartWorldModel.js';
import { bandAllowsKind, bandForZoom } from '../src/ui/chart/chartLod.js';
import { galaxyMapScreen } from '../src/ui/galaxyMap.js';

const HELIOS = 'sector_helios_prime';

function bootWorld(seed = 21) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.meta.seed = seed;
  const bus = createBus();
  const helpers = {};
  const ctx = { state, bus, helpers, registry: null };
  core.init(ctx);
  const player = helpers.spawnEntity({
    type: 'ship',
    pos: { x: 120, z: -40 },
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
  world.newGame();
  state.world.currentSectorId = HELIOS;
  return { state, helpers, player };
}

test('chart world model carries features at every band; a sector rock is local-only', () => {
  const { state, helpers, player } = bootWorld();
  const rock = helpers.spawnEntity({
    type: 'asteroid',
    pos: { x: player.pos.x + 300, z: player.pos.z + 120 },
    radius: 18,
  });
  const traffic = helpers.spawnEntity({
    type: 'ship',
    team: 2,
    pos: { x: player.pos.x + 40, z: player.pos.z + 10 },
    vel: { x: 0, z: 0 },
    rot: 0,
    data: { name: 'Patrol', hostile: true },
    factionId: 'faction_outlaw',
  });

  const model = new ChartWorldModel();
  const stats = model.refresh(state);

  // System band: sector shapes, lanes, stations.
  const system = model.featuresForBand('system');
  assert.ok(system.some((f) => f.kind === 'sector' && f.sectorId === HELIOS), 'current sector shape at system band');
  assert.ok(system.some((f) => f.kind === 'lane'), 'lanes at system band');
  assert.ok(system.some((f) => f.kind === 'station'), 'stations at system band');

  // Mid band adds rock-field outlines and hazard zones.
  const mid = model.featuresForBand('mid');
  const rockfield = mid.find((f) => f.kind === 'rockfield' && f.sectorId === HELIOS);
  assert.ok(rockfield, 'rock-field outline for the ship sector at mid band');
  assert.ok(mid.some((f) => f.kind === 'hazard'), 'hazard zones at mid band');

  // Local band carries the individual rock and live traffic.
  const local = model.featuresForBand('local');
  const rockFeatureId = `rock:${rock.id}`;
  assert.ok(local.some((f) => f.id === rockFeatureId), 'spawned rock at local band');
  assert.ok(local.some((f) => f.id === `traffic:${traffic.id}`), 'spawned traffic at local band');

  // The individual rock appears at local zoom only — mid sees its field outline.
  assert.equal(system.some((f) => f.id === rockFeatureId), false);
  assert.equal(mid.some((f) => f.id === rockFeatureId), false);
  assert.equal(bandAllowsKind('system', 'rock'), false);
  assert.equal(bandAllowsKind('mid', 'rock'), false);
  assert.equal(bandAllowsKind('local', 'rock'), true);
  assert.equal(bandForZoom(3.2), 'local');

  // Incremental refresh: an unchanged snapshot changes no tiles and keeps the
  // existing tile objects; moving the rock re-tiles only what changed.
  const tileKey = model.tileKeys('local')[0];
  const tileBefore = model.tiles.get(tileKey);
  const again = model.refresh(state);
  assert.equal(again.changedTiles, 0, 'unchanged snapshot changes no tiles');
  assert.equal(model.tiles.get(tileKey), tileBefore, 'unchanged tile object retained');
  assert.ok(stats.featureCount > 0 && again.worldRevision === stats.worldRevision);

  rock.pos.x += 5000;
  const moved = model.refresh(state);
  assert.ok(moved.changedTiles > 0, 'moved rock changes tiles');
  assert.ok(model.featuresForBand('local').some((f) => f.id === rockFeatureId && f.x === rock.pos.x));
});

test('the chart screen syncs the new model on its live route', () => {
  const { state, helpers, player } = bootWorld(23);
  const traffic = helpers.spawnEntity({
    type: 'ship',
    team: 2,
    pos: { x: player.pos.x + 40, z: player.pos.z + 10 },
    vel: { x: 0, z: 0 },
    rot: 0,
    data: { name: 'Patrol', hostile: true },
    factionId: 'faction_outlaw',
  });

  galaxyMapScreen._localIntel = null;
  galaxyMapScreen._localIntelSectorId = null;
  galaxyMapScreen._localIntelSyncedAtS = -1;
  const intel = galaxyMapScreen._syncLocalIntel(state);
  try {
    assert.ok(intel instanceof ChartWorldModel, 'chart screen owns a ChartWorldModel');
    assert.ok(intel.getTrack(traffic.id), 'live chart sync still remembers the contact');
    assert.ok(
      intel.featuresForBand('local').some((f) => f.id === `traffic:${traffic.id}`),
      'the same sync refreshed the world-model tile index from the snapshot',
    );
    assert.ok(intel.lastRefresh && intel.lastRefresh.sectorId === HELIOS);
  } finally {
    galaxyMapScreen._localIntel = null;
    galaxyMapScreen._localIntelSectorId = null;
    galaxyMapScreen._localIntelSyncedAtS = -1;
  }
});
