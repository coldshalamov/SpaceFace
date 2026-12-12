// fh2-u-sector-landmarks — four named wreck zones draw their own hero landmark.
//
// The producer is the real one: SECTORS POI records through systems/world.js
// _spawnPOIs (the same spawn the live sector load runs), then the renderer's
// buildAuthoredPlaceProp over the spawned marker. Nothing sets the landmark
// field by hand — resolution goes through resolveSectorWreckLandmark.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { SECTORS } from '../src/data/sectors.js';
import { world as worldProto } from '../src/systems/world.js';
import { buildAuthoredPlaceProp } from '../src/render/partsLibrary.js';
import {
  SECTOR_WRECK_LANDMARKS,
  resolveSectorWreckLandmark,
} from '../src/data/sectorVisualProfiles.js';

const CASES = [
  { poiId: 'poi_driller', sectorId: 'sector_ceres_belt', shape: 'driller' },
  { poiId: 'poi_freighter', sectorId: 'sector_vesta_forge', shape: 'freighter' },
  { poiId: 'poi_nyx_wreck', sectorId: 'sector_nyx_march', shape: 'cut_runner' },
  { poiId: 'poi_nereid_wreck', sectorId: 'sector_nereid_shoal', shape: 'ice_hull' },
];

function spawnSectorPois(sectorId) {
  const spawned = [];
  const state = { world: {}, entities: new Map(), nextEntityId: 1 };
  const system = Object.assign({}, worldProto, {
    helpers: {
      spawnEntity(spec) {
        const entity = { id: spawned.length + 1, alive: true, ...spec };
        spawned.push(entity);
        return entity;
      },
    },
    _toGlobal: (point) => ({ ...point }),
    _stampHomeSector: () => {},
    state,
  });
  system._spawnPOIs(
    SECTORS.find((sector) => sector.id === sectorId),
    { id: sectorId, pois: [] },
    { pois: {} },
    () => 0.5,
  );
  return spawned;
}

function findGroup(root, name) {
  let found = null;
  root?.traverse((object) => { if (object.name === name) found = object; });
  return found;
}

test('exactly four wreck landmarks are assigned, one per shape-promising zone', () => {
  assert.equal(SECTOR_WRECK_LANDMARKS.length, 4);
  assert.deepEqual(
    SECTOR_WRECK_LANDMARKS.map((l) => l.poiId).sort(),
    CASES.map((c) => c.poiId).sort(),
  );
  const shapes = new Set(SECTOR_WRECK_LANDMARKS.map((l) => l.shape));
  const placeIds = new Set(SECTOR_WRECK_LANDMARKS.map((l) => l.placeId));
  assert.equal(shapes.size, 4, 'each zone gets a distinct shape');
  assert.equal(placeIds.size, 4, 'each zone gets a distinct part id');
  for (const landmark of SECTOR_WRECK_LANDMARKS) {
    const sector = SECTORS.find((s) => s.id === landmark.sectorId);
    const poi = sector?.pois.find((p) => p.id === landmark.poiId);
    assert.ok(poi, `${landmark.poiId} exists in ${landmark.sectorId}`);
    assert.equal(poi.landmark, true, `${landmark.poiId} is a landmark POI (real body)`);
    assert.equal(poi.landmarkGlb, 'place_dead_hulk', `${landmark.poiId} currently shares the dead hulk`);
    assert.deepEqual(
      { x: poi.pos.x, z: poi.pos.z }, landmark.local,
      `${landmark.poiId} landmark sits at the POI's authored place, every visit`,
    );
  }
});

for (const { poiId, sectorId, shape } of CASES) {
  test(`${poiId} spawns live with a collider and draws its ${shape} landmark`, () => {
    const spawned = spawnSectorPois(sectorId);
    const marker = spawned.find((e) => e.data?.poiId === poiId);
    assert.ok(marker, `${poiId} spawned by the real _spawnPOIs producer`);

    const landmark = resolveSectorWreckLandmark(marker);
    assert.ok(landmark, `${poiId} resolves a sector wreck landmark`);
    assert.equal(landmark.shape, shape);
    assert.equal(landmark.sectorId, sectorId);

    // The collider is the body the sim already gave this landmark POI: a fixed
    // physics body with the measured-skin proxy, so ramming hits a real object.
    assert.equal(marker.collides, true, `${poiId} marker collides`);
    assert.equal(marker.physicsBody?.dynamic, false, `${poiId} body is fixed`);
    assert.match(String(marker.data.collisionProxy || ''), /^skin:/, `${poiId} carries a skin collider`);

    const visual = buildAuthoredPlaceProp(marker);
    assert.ok(visual, `${poiId} builds a visual through the live render path`);
    const landmarkRoot = findGroup(visual, `SF_SectorLandmark_${shape}`);
    assert.ok(landmarkRoot, `${poiId} visual contains its ${shape} landmark body`);
    let meshes = 0;
    landmarkRoot.traverse((object) => { if (object.isMesh) meshes += 1; });
    assert.ok(meshes >= 10, `${poiId} landmark is composed geometry (${meshes} meshes), not a card`);

    visual.updateMatrixWorld(true);
    const span = new THREE.Box3().setFromObject(visual).getSize(new THREE.Vector3());
    const longest = Math.max(span.x, span.z);
    assert.ok(
      longest > landmark.radius * 1.2 && longest < landmark.radius * 2.8,
      `${poiId} drawn span ${longest.toFixed(1)} reads at landmark scale (radius ${landmark.radius})`,
    );
  });
}

test('a fifth wreck POI keeps the shared hulk (no landmark assigned)', () => {
  const spawned = spawnSectorPois('sector_pallas_drift');
  const marker = spawned.find((e) => e.data?.poiId === 'poi_pwreck');
  assert.ok(marker, 'poi_pwreck spawned');
  assert.equal(resolveSectorWreckLandmark(marker), null, 'unassigned wreck resolves no landmark');
  const visual = buildAuthoredPlaceProp(marker);
  assert.ok(visual, 'poi_pwreck still builds its shared-hulk visual');
  let landmarkRoots = 0;
  visual.traverse((object) => { if (String(object.name).startsWith('SF_SectorLandmark_')) landmarkRoots += 1; });
  assert.equal(landmarkRoots, 0, 'unassigned wreck never draws a sector landmark');
});

test('leaving and returning spawns the landmark exactly once per load', () => {
  for (const { poiId, sectorId } of CASES) {
    const first = spawnSectorPois(sectorId).filter((e) => e.data?.poiId === poiId);
    const second = spawnSectorPois(sectorId).filter((e) => e.data?.poiId === poiId);
    assert.equal(first.length, 1, `${poiId}: one marker on first load`);
    assert.equal(second.length, 1, `${poiId}: one marker after leaving and returning (no duplicate)`);
    assert.equal(resolveSectorWreckLandmark(first[0]).placeId, resolveSectorWreckLandmark(second[0]).placeId);
  }
});

test('a ship rams the driller landmark body instead of flying through it (real physics step)', async () => {
  const { createSimulation } = await import('../src/core/sim.js');
  const { createBus } = await import('../src/core/eventBus.js');
  const { physics } = await import('../src/core/physics.js');

  const spawned = spawnSectorPois('sector_ceres_belt');
  const marker = spawned.find((e) => e.data?.poiId === 'poi_driller');
  assert.ok(marker, 'poi_driller spawned by the real producer');

  const sim = createSimulation({ seed: 7, bus: createBus(), systems: [physics] });
  sim.state.mode = 'flight';
  const ps = sim.registry.get('physics');
  assert.equal(await ps.prepareBackend(sim.state), true, 'physics backend prepares');
  try {
    sim.spawn({
      type: marker.type, pos: { x: 0, z: 0 }, radius: marker.radius, mass: 0,
      collides: marker.collides, physicsBody: marker.physicsBody,
      collisionMask: marker.collisionMask, ttl: Infinity,
      data: JSON.parse(JSON.stringify(marker.data)), alive: true,
    });
    const ship = sim.spawn({
      type: 'ship', pos: { x: -200, z: 0 }, vel: { x: 120, z: 0 }, radius: 12,
      mass: 100, collides: true, alive: true, hull: 500, hullMax: 500, flags: {},
      data: { combatProfileId: 'combat_profile_standard_ship' },
      physicsBody: {
        schemaVersion: 1, mass: 100, radius: 12, inertiaY: 1000, dynamic: true,
        material: 'ship', contact: { angularDamping: 0 }, revision: 0,
      },
    });
    sim.state.playerId = ship.id;
    let minDist = Infinity;
    for (let i = 0; i < 300; i += 1) {
      sim.step();
      minDist = Math.min(minDist, Math.hypot(ship.pos.x, ship.pos.z));
    }
    assert.ok(ship.pos.x < -20, `ship stayed on its approach side (x=${ship.pos.x.toFixed(1)}), never passed through the landmark`);
    assert.ok(minDist > 15, `ship never reached the landmark centre (closest ${minDist.toFixed(1)} WU)`);
    assert.ok(Math.hypot(ship.vel.x, ship.vel.z) < 60, 'contact stopped/bounced the ship (speed bled off)');
  } finally {
    try { ps._disableSg02DynamicAuthority(); } catch { /* harness cleanup */ }
  }
});
