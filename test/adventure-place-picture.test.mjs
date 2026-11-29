import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SECTORS } from '../src/data/sectors.js';
import { createAdventurePlacePictureCollector } from '../src/runtime/adventurePlacePicture.js';
import { insertDressingRow, markDressingRowPoseDirty } from '../src/world/dressingTable.js';

const sectorId = 'sector_helios_prime';

test('Adventure place packet keeps the exact Candle Fleet identity and follows its native owner', () => {
  const anchor = SECTORS.find(sector => sector.id === sectorId).pois.find(poi => poi.id === 'poi_memorial');
  const state = { run: { kind: 'adventure' }, world: { currentSectorId: sectorId, enterSerial: 1 }, entityList: [] };
  const live = {
    id: 11, occupantGeneration: 3, type: 'fx', alive: true, homeSectorId: sectorId,
    pos: { ...anchor.pos }, rot: 0.7, radius: anchor.visualRadius,
    data: {
      placeId: anchor.landmarkGlb, landmarkGlb: anchor.landmarkGlb, placeTargetRadius: anchor.placeTargetRadius,
      poi: true, poiId: anchor.id, landmark: true, appearance: { accentColor: '#12ab34', inventory: 'private' },
      gameplay: { skip: true },
    },
  };
  state.entityIndex = {
    ready: true, classifiableVersion: 1, laneVersions: { sectorMemberships: 1 },
    bySectorId: new Map([[sectorId, new Set([live])]]),
  };
  const row = insertDressingRow(state, {
    homeSectorId: sectorId, pos: { x: 22, z: 15 }, radius: 4,
    data: { placeId: 'place_nav_buoy', paletteClass: 'core', worldDressing: true },
  });
  const collect = createAdventurePlacePictureCollector();
  const first = collect(state);
  assert.equal(first.status, 'ready');
  assert.equal(collect(state), first);
  assert.equal(first.places[0].source, 'dressing');
  assert.equal(first.places[0].data.paletteClass, 'core');
  const candle = first.places[1];
  assert.equal(candle.source, 'entity');
  assert.equal(candle.occupantGeneration, 3);
  assert.equal(candle.data.landmarkGlb, 'place_landmark_candle_fleet');
  assert.equal(candle.data.placeTargetRadius, 100);
  assert.deepEqual(candle.data.appearance, { accentColor: '#12ab34' });
  assert.equal(candle.data.gameplay, undefined);
  live.pos.x += 25;
  row.rot = -0.4;
  markDressingRowPoseDirty(state, row.id);
  const moved = collect(state);
  assert.equal(moved.places[0].rot, -0.4);
  assert.equal(moved.places[1].pos.x, anchor.pos.x + 25);
  assert.equal(candle.pos.x, anchor.pos.x);
  live.alive = false;
  assert.equal(collect(state).places.length, 1);
});

test('Adventure place packet reports a required place with a separate pose owner', () => {
  const state = {
    run: { kind: 'adventure' }, world: { currentSectorId: sectorId, enterSerial: 1 },
    entityList: [{
      id: 42, type: 'prop', homeSectorId: sectorId, physicsBody: { dynamic: true },
      data: { placeId: 'place_calcified_collar', closedRefineryProp: true },
    }],
  };
  const result = createAdventurePlacePictureCollector()(state);
  assert.deepEqual(result, {
    status: 'unavailable', reason: 'Adventure place 42 requires a live presentation owner',
  });
  const row = state.entityList[0];
  row.physicsBody.dynamic = false;
  Object.assign(row, { occupantGeneration: 5, pos: { x: 2, z: 8 }, radius: 12 });
  const site = row.data.worldSitePresentation = { schemaVersion: 1, stageId: 'occupied', revision: 4,
    fixtures: [{ id: 'signal-lamp', kind: 'status-light', socketId: 'lamp', radius: 1 }], animations: [],
    componentStatuses: { beacon: 'active' }, payloadStatuses: {} };
  const place = createAdventurePlacePictureCollector()(state).places[0];
  assert.deepEqual(place.data.worldSitePresentation, site);
  site.componentStatuses.beacon = 'damaged';
  assert.equal(place.data.worldSitePresentation.componentStatuses.beacon, 'active');
});
