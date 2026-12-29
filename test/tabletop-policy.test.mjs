import assert from 'node:assert/strict';
import test from 'node:test';

import {
  shouldSubmitEntityMesh,
} from '../src/render/entityMeshVisibility.js';
import {
  shouldInstanceChunkCastShadow,
} from '../src/render/instanceChunkSubmitPolicy.js';
import {
  allowRealtimeShadowCast,
  shadowCastAxisDistance,
} from '../src/render/shadowCasterPolicy.js';
import {
  CAMERA_ZOOM_MAX,
  TABLE_BAND,
  TABLE_HEARING_FAR_WU,
  TABLE_REFERENCE_SPEED_WU,
  authoredImmediateRadius,
  authoredPrefetchRadius,
  glassCornerWu,
  censusTableBands,
  classifyTableBand,
  glassHalfExtents,
  isCriticalHubInCurrentSector,
  isCriticalStartingHub,
  residencyEvictRadius,
  residencyPrefetchRadius,
  isPersistentLandmark,
  shouldKeepPersistentLandmarkResident,
  submitCullHalfExtents,
  submitRunwayWu,
  lootMagnetFocusDelta,
  shouldDrawLootMagnetTrail,
  shouldDrawTableVfx,
  tableLookAtDelta,
  tableInstanceFarCullWu,
  frameScaleAt,
  tableNpcTrailTier,
  TABLE_TRAIL_TIER,
  TABLE_LOOT_MAGNET_CAP_WU,
  TABLE_DOCTRINE_TELL_CUE_WU,
  tableDoctrineTellCueWu,
  tableShadowCastRadius,
  tableShadowCasterRadius,
  isOpeningStoryActor,
  tableOpeningCompositionWu,
  tableSimAuthorityWuFromState,
  tableTravelSpeed,
  tableVfxDrawWuFromState,
} from '../src/render/tabletopPolicy.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { FOUNDRY_FLOOR_TOP_Y } from '../src/data/foundryHall.js';
import {
  isEntityAuthoredUpgradeRelevant,
  isEntityRenderRelevant,
} from '../src/render/renderer.js';
import {
  authoredUpgradePriority,
  shouldAutoTriggerAuthoredUpgrade,
} from '../src/render/partsLibrary.js';

test('frame scale measures a 100 WU Foundry floor line through the player at the actual viewport', () => {
  const viewport = { width: 1280, height: 720 };
  const pos = { x: 0, y: 2, z: 0 };
  const state = {
    playerId: 1,
    entities: new Map([[1, { id: 1, pos }]]),
    run: { arenaId: FOUNDRY_ARENA_ID },
    camera: { displayedZoom: 235, tilt: 60, focusX: 0, focusZ: 0 },
  };
  const focal720 = 360 / Math.tan(25 * Math.PI / 180);
  const fallbackDepth = 235 - FOUNDRY_FLOOR_TOP_Y * Math.sin(Math.PI / 3);
  assert.ok(Math.abs(frameScaleAt(state, viewport) - focal720 * 100 / fallbackDepth) < 1e-8);

  pos.x = 100_025;
  pos.z = -200_040;
  state.world = { frameOrigin: { x: 800_000, z: 600_000 } };
  Object.assign(state.camera, {
    frameOriginX: 100_000, frameOriginZ: -200_000,
    eyeX: 25, eyeY: 300, eyeZ: -40,
    quatX: -Math.SQRT1_2, quatY: 0, quatZ: 0, quatW: Math.SQRT1_2,
    displayFov: 50,
  });
  const poseScale720 = focal720 * 100 / (300 - FOUNDRY_FLOOR_TOP_Y);
  assert.ok(Math.abs(frameScaleAt(state, viewport) - poseScale720) < 1e-8);
  assert.ok(Math.abs(frameScaleAt(state, { width: 640, height: 360 }) - poseScale720 / 2) < 1e-8);
  assert.equal(frameScaleAt(state, { width: 0, height: 0 }), null);
});

test('default glass is a table, not a thousand-unit fake-visible box', () => {
  const glass = glassHalfExtents(144, 50, 16 / 9, 60);
  assert.ok(glass.halfX < 280, `default halfX ${glass.halfX} should stay table-sized`);
  assert.ok(glass.halfZ < 220, `default halfZ ${glass.halfZ} should stay table-sized`);
  const submit = submitCullHalfExtents(144, 50, 16 / 9);
  assert.ok(submit.runway <= TABLE_REFERENCE_SPEED_WU,
    'submit runway is one second of travel or less');
  assert.ok(submit.halfX < 420, `submit halfX ${submit.halfX} must beat the old 900 WU margin`);
  assert.ok(submit.halfZ < 360, `submit halfZ ${submit.halfZ} must beat the old 900 WU margin`);
  assert.ok(residencyPrefetchRadius() < 800,
    `prefetch ${residencyPrefetchRadius().toFixed(0)} is the 3.5 s owner-widened runway, not a sector load`);
  assert.ok(residencyEvictRadius() < 1000,
    `evict ${residencyEvictRadius().toFixed(0)} is the 5 s hysteresis lip, not a whole-sector pin`);
  assert.ok(residencyEvictRadius() > residencyPrefetchRadius());
  assert.ok(residencyPrefetchRadius() > glassCornerWu(144, 50, 16 / 9, 60));
  assert.ok(authoredPrefetchRadius() < 1000,
    `authored prefetch ${authoredPrefetchRadius().toFixed(0)} is the 6 s decode runway, not a sector load`);
  assert.ok(authoredImmediateRadius() < 300);
  const maxZoom = submitCullHalfExtents(330, 50, 16 / 9);
  assert.ok(maxZoom.halfX < 700, `max-zoom submit ${maxZoom.halfX} is still a table`);
});

test('table bands keep on-glass ships submitted and drop true off-table roots', () => {
  const glass = glassHalfExtents(144, 50, 16 / 9);
  const runway = submitRunwayWu();
  assert.equal(classifyTableBand({
    dx: glass.halfX * 0.5,
    dz: 0,
    glassHalfX: glass.halfX,
    glassHalfZ: glass.halfZ,
    runwayWu: runway,
  }), TABLE_BAND.GLASS);
  assert.equal(classifyTableBand({
    dx: glass.halfX + runway * 0.5,
    dz: 0,
    glassHalfX: glass.halfX,
    glassHalfZ: glass.halfZ,
    runwayWu: runway,
  }), TABLE_BAND.RUNWAY);
  assert.equal(classifyTableBand({
    dx: glass.halfX + runway + 40,
    dz: 0,
    glassHalfX: glass.halfX,
    glassHalfZ: glass.halfZ,
    runwayWu: runway,
  }), TABLE_BAND.BEYOND);
  assert.equal(shouldSubmitEntityMesh({ hidden: false }), true);
  assert.equal(shouldSubmitEntityMesh({ hidden: true }), false);
  assert.equal(shouldSubmitEntityMesh({ isPlayer: true, hidden: true }), true);
});

test('a planet filling the glass stays meshed at the skim band', () => {
  const state = {
    playerId: 1,
    camera: { zoom: 144, tilt: 60 },
    entities: new Map([[1, { id: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, maxSpeed: 160 }]]),
  };
  const planet = {
    id: 'planet_tethys_anvil',
    type: 'planet',
    alive: true,
    pos: { x: 960, z: 0 },
    radius: 700,
  };
  assert.equal(
    isEntityRenderRelevant(planet, state),
    true,
    'The Anvil at the 960 WU skim band must keep its mesh — the limb is already on the glass',
  );
  const farSpeck = {
    id: 'planet_far',
    type: 'planet',
    alive: true,
    pos: { x: 9000, z: 0 },
    radius: 700,
  };
  assert.equal(isEntityRenderRelevant(farSpeck, state), false,
    'a planet across the belt is still a map fact');
});

test('residency grows with live camera zoom so director-zoom objects stay meshed', () => {
  const player = { id: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, maxSpeed: 160 };
  const ship = { id: 2, type: 'ship', alive: true, pos: { x: 990, z: 0 }, radius: 8 };
  const tight = {
    playerId: 1,
    camera: { zoom: 144, tilt: 60 },
    entities: new Map([[1, player]]),
  };
  const wide = {
    playerId: 1,
    camera: { zoom: 330, tilt: 60 },
    entities: new Map([[1, player]]),
  };
  assert.equal(isEntityRenderRelevant(ship, tight), false,
    'at default zoom a ship past the 3.5 s prefetch runway is off the table');
  assert.equal(isEntityRenderRelevant(ship, wide), true,
    'at max legal zoom that same ship is on the glass and must stay meshed');
  const director = {
    playerId: 1,
    camera: { zoom: 45, liveZoom: 330, tilt: 60 },
    entities: new Map([[1, player]]),
  };
  assert.equal(isEntityRenderRelevant(ship, director), true,
    'director-owned live zoom, not the manual target, sizes residency');
});

test('far current-sector landmarks are map facts until they can enter the table', () => {
  const state = {
    playerId: 1,
    player: { targetId: 9 },
    entities: new Map([[1, { id: 1, pos: { x: 0, z: 0 }, vel: { x: 160, z: 0 }, maxSpeed: 160 }]]),
    world: { currentSectorId: 'sector_helios_prime' },
  };
  const player = { id: 1, type: 'ship', pos: { x: 0, z: 0 } };
  const nearbyStation = {
    id: 11, type: 'station', homeSectorId: 'sector_helios_prime', pos: { x: 200, z: 0 },
  };
  const currentFar = {
    id: 2, type: 'station', homeSectorId: 'sector_helios_prime', pos: { x: 9000, z: 0 },
  };
  const neighborNear = {
    id: 3, type: 'station', homeSectorId: 'sector_ceres_belt', pos: { x: 4900, z: 0 },
  };
  const neighborFar = {
    id: 4, type: 'station', homeSectorId: 'sector_ceres_belt', pos: { x: 14000, z: 0 },
  };
  const targetedFar = {
    id: 9, type: 'ship', homeSectorId: 'sector_ceres_belt', pos: { x: 14000, z: 0 },
  };
  const helios = {
    id: 'station_helios',
    type: 'station',
    data: { stationId: 'station_helios', sectorId: 'sector_helios_prime' },
    pos: { x: 1347, z: 0 },
  };

  assert.equal(tableTravelSpeed(state), 160);
  assert.equal(isEntityRenderRelevant(player, state), true);
  assert.equal(isEntityRenderRelevant(nearbyStation, state), true,
    'a station on the approach runway stays meshed');
  assert.equal(isEntityRenderRelevant(currentFar, state), false,
    'a station across the belt is not a live 3D resident');
  assert.equal(isEntityRenderRelevant(neighborNear, state), false,
    'thirty seconds of travel is not an approach runway');
  assert.equal(isEntityRenderRelevant(neighborFar, state), false);
  assert.equal(isEntityRenderRelevant(targetedFar, state), true);
  assert.equal(isCriticalStartingHub(helios), true);
  assert.equal(shouldKeepPersistentLandmarkResident(helios, { mode: 'flight' }), false);
  assert.equal(shouldKeepPersistentLandmarkResident(helios, { mode: 'loading' }), true);

  // An admitted landmark is a different question from a far one — but only inside the decode
  // runway (TABLE_DECODE_RUNWAY_SECONDS × tableTravelSpeed = 2160 WU at the 160 WU/s floor).
  // The opening hub finishes authored admission behind the loading screen while the player is
  // 1347 WU away; the first flight reconcile used to apply the distance rule alone and throw
  // that decode away at tick 16, leaving a dock prompt over empty space. Keep what was already
  // paid for, in this sector only, inside the runway.
  assert.equal(shouldKeepPersistentLandmarkResident(helios, {
    mode: 'flight', currentSectorId: 'sector_helios_prime', authoredResident: true,
    distanceWu: 1347, travelSpeedWu: 160,
  }), true, 'an authored landmark inside the decode runway is not re-decoded on approach');
  assert.equal(shouldKeepPersistentLandmarkResident(helios, {
    mode: 'flight', currentSectorId: 'sector_ceres_belt', authoredResident: true,
    distanceWu: 1347, travelSpeedWu: 160,
  }), false, 'leaving the sector still drops the landmark');
  assert.equal(shouldKeepPersistentLandmarkResident(currentFar, {
    mode: 'flight', currentSectorId: 'sector_helios_prime', authoredResident: true,
    distanceWu: 1347, travelSpeedWu: 160,
  }), true, 'an authored station standing inside the bound is kept without the landmark flag');
  assert.equal(shouldKeepPersistentLandmarkResident(currentFar, {
    mode: 'flight', currentSectorId: 'sector_helios_prime', authoredResident: true,
    distanceWu: 2673, travelSpeedWu: 160,
  }), false, 'past the decode runway an authored place demotes to a map fact');
  assert.equal(shouldKeepPersistentLandmarkResident(helios, {
    mode: 'flight', currentSectorId: 'sector_helios_prime',
    distanceWu: 1347, travelSpeedWu: 160,
  }), false, 'a landmark that never finished authored admission earns no residency');
  assert.equal(shouldKeepPersistentLandmarkResident(currentFar, {
    mode: 'flight', currentSectorId: 'sector_helios_prime', authoredPending: true,
    distanceWu: 1347, travelSpeedWu: 160,
  }), true, 'a root mid-admission inside the runway counts as resident — no decode restart');
  assert.equal(shouldKeepPersistentLandmarkResident(currentFar, {
    mode: 'flight', currentSectorId: 'sector_helios_prime', authoredPending: true,
    distanceWu: 2673, travelSpeedWu: 160,
  }), false, 'a pending root outside the runway still demotes');
  assert.equal(isPersistentLandmark({
    type: 'station', data: { landmark: true, sectorId: 'sector_tethys_junction' },
  }), true, 'the authored landmark flag the sector table already carries is the signal');
  assert.equal(isPersistentLandmark({ type: 'ship', data: { landmark: true } }), false);
});

test('an authored-resident station survives a complete activity frame that omits it', () => {
  // Regression: a station shelved while the player flew past reach leaves the frame's glass/runway
  // sets entirely, so the complete-frame deny used to evict its mesh on the away leg — and the
  // return leg paid a multi-second authored reload while its hull sat rootHidden on the glass.
  const state = {
    playerId: 1,
    mode: 'flight',
    camera: { zoom: 144, tilt: 60 },
    entities: new Map([[1, { id: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, maxSpeed: 160 }]]),
    world: { currentSectorId: 'sector_helios_prime' },
    render: {
      activityFrame: {
        complete: true,
        renderGlassIds: new Set(),
        renderRunwayIds: new Set(),
      },
    },
  };
  const authoredStation = {
    id: 20,
    type: 'station',
    alive: true,
    homeSectorId: 'sector_helios_prime',
    pos: { x: 1347, z: 0 },
    radius: 42,
    mesh: { userData: { authoredAssetState: 'authored' } },
  };
  assert.equal(isEntityRenderRelevant(authoredStation, state), true,
    'an authored station body already standing in the live sector is kept even when a complete'
    + ' activity frame omits it and it sits inside the decode runway');

  const stillLoading = {
    ...authoredStation,
    id: 21,
    mesh: { userData: { authoredAssetState: 'loading' } },
  };
  assert.equal(isEntityRenderRelevant(stillLoading, state), true,
    'a paid decode mid-compose inside the runway counts as resident — evicting it would'
    + ' restart the decode');

  const pendingPastRunway = {
    ...authoredStation,
    id: 23,
    pos: { x: 2673, z: 0 },
    mesh: { userData: { authoredAssetState: 'loading' } },
  };
  assert.equal(isEntityRenderRelevant(pendingPastRunway, state), false,
    'a pending root outside the runway still demotes');

  const authoredPastRunway = {
    ...authoredStation,
    id: 24,
    pos: { x: 2673, z: 0 },
  };
  assert.equal(isEntityRenderRelevant(authoredPastRunway, state), false,
    'past the decode runway even a finished authored body demotes to a map fact');

  const otherSector = {
    ...authoredStation,
    id: 22,
    homeSectorId: 'sector_ceres_belt',
  };
  assert.equal(isEntityRenderRelevant(otherSector, state), false,
    'leaving the sector still drops the station');
});

test('opening compose follows the table, not a 2400 WU leftover horizon', () => {
  const opening = tableOpeningCompositionWu({
    camera: { zoom: 144, fov: 50, aspect: 16 / 9 },
  });
  assert.ok(opening < 800, `opening compose ${opening} stays on the table`);
  assert.ok(opening < 2400, 'opening compose is not the leftover 2400 WU ship horizon');
  assert.equal(isOpeningStoryActor(
    { data: { ai: { liveColdStartSafe: true } } },
    { mode: 'loading', world: { currentSectorId: 'sector_helios_prime' } },
  ), true);
  assert.equal(isOpeningStoryActor({ data: { ai: {} } }, { mode: 'loading' }), false);
  assert.equal(isOpeningStoryActor(
    { data: { ai: { liveColdStartSafe: true }, _liveColdStartActivated: true } },
    { mode: 'loading', world: { currentSectorId: 'sector_helios_prime' } },
  ), false);
  assert.equal(isOpeningStoryActor(
    { data: { ai: { liveColdStartSafe: true } } },
    { mode: 'flight', world: { currentSectorId: 'sector_helios_prime' } },
  ), false);
  assert.equal(isOpeningStoryActor(
    { data: { ai: { liveColdStartSafe: true } } },
    { mode: 'loading', world: { currentSectorId: 'sector_ceres_belt' } },
  ), false);
});

test('authored decode follows the table, not a 2400-unit horizon', () => {
  const state = {
    playerId: 1,
    player: { targetId: null },
    entities: new Map([[1, { id: 1, pos: { x: 0, z: 0 }, vel: { x: 160, z: 0 } }]]),
    world: { currentSectorId: 'sector_helios_prime' },
  };
  const immediate = { id: 2, type: 'station', homeSectorId: 'sector_helios_prime', pos: { x: 150, z: 0 } };
  const approaching = { id: 3, type: 'station', homeSectorId: 'sector_helios_prime', pos: { x: 500, z: 0 } };
  // Inside the 4 s decode circle a body decodes even with zero closing speed (crossing traffic
  // otherwise popped late); the speculative-decode rule bites only outside that circle.
  const offAxisInside = { id: 4, type: 'station', homeSectorId: 'sector_helios_prime', pos: { x: 0, z: 500 } };
  const offAxisOutside = {
    id: 11, type: 'station', homeSectorId: 'sector_helios_prime', pos: { x: 0, z: authoredPrefetchRadius(160) + 60 },
  };
  const far = { id: 5, type: 'station', homeSectorId: 'sector_helios_prime', pos: { x: 3000, z: 0 } };
  const inboundTraffic = {
    id: 6,
    type: 'ship',
    homeSectorId: 'sector_helios_prime',
    pos: { x: 500, z: 0 },
    vel: { x: -160, z: 0 },
  };
  assert.equal(isEntityAuthoredUpgradeRelevant(immediate, state), true);
  assert.equal(isEntityAuthoredUpgradeRelevant(approaching, state), true);
  assert.equal(isEntityAuthoredUpgradeRelevant(offAxisInside, state), true);
  assert.equal(isEntityAuthoredUpgradeRelevant(offAxisOutside, state), false);
  assert.equal(isEntityAuthoredUpgradeRelevant(far, state), false);
  state.entities.get(1).vel.x = 0;
  assert.equal(isEntityAuthoredUpgradeRelevant(inboundTraffic, state), true);
  state.camera = { zoom: 330, tilt: 60 };
  const visibleStationary = {
    id: 7,
    type: 'station',
    alive: true,
    pos: { x: 300, z: 0 },
    radius: 40,
    vel: { x: 0, z: 0 },
  };
  assert.equal(isEntityAuthoredUpgradeRelevant(visibleStationary, state), true,
    'a stationary station already on the max-zoom glass must start authored decode');
  state.camera = { zoom: 330, tilt: 60, fov: 70 };
  const wideFovStation = {
    id: 8,
    type: 'station',
    alive: true,
    pos: { x: 520, z: 0 },
    radius: 40,
    vel: { x: 0, z: 0 },
  };
  assert.equal(isEntityAuthoredUpgradeRelevant(wideFovStation, state), true,
    'authored glass must honor the live FOV the player actually set');
  state.camera = { zoom: 144, tilt: 60, fov: 50, aspect: 32 / 9 };
  const ultrawideStation = {
    id: 9,
    type: 'station',
    alive: true,
    pos: { x: 300, z: 0 },
    radius: 40,
    vel: { x: 0, z: 0 },
  };
  assert.equal(isEntityAuthoredUpgradeRelevant(ultrawideStation, state), true,
    'authored glass must honor the live viewport aspect');
  state.camera = { zoom: 330, liveZoom: 144, tilt: 60, fov: 50 };
  const pendingZoomOut = {
    id: 10,
    type: 'station',
    alive: true,
    pos: { x: 300, z: 0 },
    radius: 40,
    vel: { x: 0, z: 0 },
  };
  assert.equal(isEntityAuthoredUpgradeRelevant(pendingZoomOut, state), true,
    'outward zoom must prefetch authored glass at the requested zoom, not only the easing live zoom');
});

test('census splits glass, runway, and beyond without collapsing the table', () => {
  const glass = glassHalfExtents(144, 50, 16 / 9);
  const runway = submitRunwayWu();
  const entities = [
    { id: 1, type: 'ship', pos: { x: 0, z: 0 }, radius: 6 },
    { id: 2, type: 'ship', pos: { x: glass.halfX * 0.2, z: 0 }, radius: 6 },
    { id: 3, type: 'ship', pos: { x: glass.halfX + runway * 0.4, z: 0 }, radius: 6 },
    { id: 4, type: 'station', pos: { x: 4000, z: 0 }, radius: 40 },
  ];
  const census = censusTableBands(entities, {
    glassHalfX: glass.halfX,
    glassHalfZ: glass.halfZ,
    runwayWu: runway,
    originX: 0,
    originZ: 0,
    playerId: 1,
    residentIds: new Set([1, 2, 3]),
  });
  assert.equal(census.glass, 2);
  assert.equal(census.runway, 1);
  assert.equal(census.beyond, 1);
  assert.equal(census.submitted, 3);
  assert.equal(census.resident, 3);
  assert.equal(census.landmarks, 1);
});

test('audio hearing follows the table, not a 900 WU horizon', () => {
  const maxSubmit = submitCullHalfExtents(CAMERA_ZOOM_MAX, 50, 16 / 9, 160, 60);
  const onGlassCorner = Math.hypot(maxSubmit.halfX, maxSubmit.halfZ);
  assert.ok(TABLE_HEARING_FAR_WU < 1600,
    'hearing follows the 720 WU manual-zoom table, not an unbounded horizon');
  assert.ok(TABLE_HEARING_FAR_WU >= onGlassCorner - 1e-6,
    'max-zoom on-glass ships must still be audible');
});

test('shadow radius follows the table plus a short skirt', () => {
  const atDefault = tableShadowCastRadius(144, 50, 16 / 9);
  const atMax = tableShadowCastRadius(330, 50, 16 / 9);
  assert.ok(atDefault < 280, `default shadow ${atDefault} must beat the old 280 WU box`);
  assert.ok(atMax < 700);
  assert.ok(atMax > atDefault);
  const leftover = (atDefault + 280) * 0.5;
  const leftoverSq = leftover * leftover;
  const nearSq = (atDefault * 0.5) * (atDefault * 0.5);
  assert.equal(allowRealtimeShadowCast({
    lodLevel: 'lod0',
    distanceSq: leftoverSq,
    castRadius: atDefault,
  }), false);
  assert.equal(allowRealtimeShadowCast({
    lodLevel: 'lod0',
    distanceSq: leftoverSq,
  }), true);
  assert.equal(allowRealtimeShadowCast({
    lodLevel: 'lod0',
    distanceSq: nearSq,
    castRadius: atDefault,
  }), true);
  assert.equal(shouldInstanceChunkCastShadow({
    opaque: true,
    submittedCount: 1,
    nearestDistanceSq: leftoverSq,
    castRadiusSq: atDefault * atDefault,
  }), false);
});

test('max-zoom casters cannot sit outside the key-light box', () => {
  const uncapped = tableShadowCastRadius(330, 50, 16 / 9);
  const capped = tableShadowCasterRadius(330, 50, 16 / 9, 60, 300);
  assert.ok(uncapped > 300, `uncapped max-zoom radius ${uncapped} outgrows the 300 WU ortho`);
  assert.equal(capped, 300);
  const outsideBox = 320 * 320;
  const insideBox = 200 * 200;
  assert.equal(allowRealtimeShadowCast({
    lodLevel: 'lod0',
    distanceSq: outsideBox,
    castRadius: capped,
  }), false);
  assert.equal(allowRealtimeShadowCast({
    lodLevel: 'lod0',
    distanceSq: insideBox,
    castRadius: capped,
  }), true);
  assert.equal(shouldInstanceChunkCastShadow({
    opaque: true,
    submittedCount: 1,
    nearestDistanceSq: outsideBox,
    castRadiusSq: capped * capped,
  }), false);
});

test('a hull inside the square light box still casts on the diagonal', () => {
  const extent = 300;
  const corner = { x: 250, y: 0, z: 250 };
  const hypot = Math.hypot(250, 250);
  assert.ok(hypot > extent, 'the old circle would drop this on-box hull');
  assert.equal(shadowCastAxisDistance(corner, 0, 0), 250);
  assert.equal(allowRealtimeShadowCast({
    lodLevel: 'lod0',
    axisDistance: shadowCastAxisDistance(corner, 0, 0),
    castRadius: extent,
  }), true);
  assert.equal(allowRealtimeShadowCast({
    lodLevel: 'lod0',
    axisDistance: 320,
    castRadius: extent,
  }), false);
  assert.equal(tableShadowCasterRadius(330, 50, 16 / 9, 60, 300), 300);
  assert.equal(shouldInstanceChunkCastShadow({
    opaque: true,
    submittedCount: 1,
    nearestAxisDistance: 250,
    castRadius: extent,
  }), true);
});

test('cosmetic VFX follow the live table, not a 1500 WU horizon', () => {
  const defaultDraw = tableVfxDrawWuFromState({
    camera: { zoom: 144, fov: 50, aspect: 16 / 9 },
  });
  assert.ok(defaultDraw < 800, `default VFX ${defaultDraw} stays on the table`);
  assert.ok(defaultDraw < TABLE_LOOT_MAGNET_CAP_WU,
    `default table ${defaultDraw} is tighter than the leftover ${TABLE_LOOT_MAGNET_CAP_WU} WU magnet horizon`);
  assert.equal(shouldDrawTableVfx(200, 0, defaultDraw), true);
  assert.equal(shouldDrawTableVfx(1500, 0, defaultDraw), false);
  const wide = tableVfxDrawWuFromState({
    camera: { zoom: 330, fov: 90, aspect: 16 / 9 },
  });
  assert.ok(wide > 1500, `wide-lens VFX ${wide} still covers the live glass`);
  assert.equal(shouldDrawTableVfx(800, 0, wide), true);
  const closeShot = tableVfxDrawWuFromState({
    camera: { zoom: 330, liveZoom: 58, fov: 50, aspect: 16 / 9 },
  });
  assert.ok(closeShot < 400, `live close-up VFX ${closeShot} follows the actual table, not the pending zoom-out`);
  const sim = tableSimAuthorityWuFromState({
    camera: { zoom: 144, liveZoom: 330, fov: 90, aspect: 16 / 9 },
    settings: { video: { fov: 50 } },
  });
  assert.ok(sim > 400 && sim < 1100,
    'sim cadence uses a conservative 48:9 table, not the render camera');
});

test('VFX owners use the live table for station work, seams, jobs and loot wakes', async () => {
  const { readFile } = await import('node:fs/promises');
  const [host, station, jobs, loot, worldUpdates, ropeUpdates, trailUpdates] = await Promise.all([
    'vfx.js', 'vfx/stationOperationVfx.js', 'vfx/npcJobSignatureMethods.js', 'vfx/lootWake.js',
    'vfx/updates/worldUpdates.js', 'vfx/updates/ropeUpdates.js', 'vfx/updates/trailUpdates.js',
  ].map(path => readFile(new URL(`../src/render/${path}`, import.meta.url), 'utf8')));
  const seams = worldUpdates.slice(worldUpdates.indexOf('updateSeamMarkers(vfx, dt) {'), worldUpdates.indexOf('const seamLocked'));
  assert.match(seams, /tableVfxDrawWuFromState\(/);
  assert.match(seams, /tableLookAtOrigin\(/);
  assert.match(seams, /shouldDrawTableVfx\(/);
  for (const owner of [station, jobs]) {
    assert.match(owner, /tableLookAtDelta\(/);
    assert.match(owner, /shouldDrawTableVfx\(/);
    assert.doesNotMatch(owner, /frame\.x - player\.pos\.x/);
  }
  assert.doesNotMatch(station, /VFX_STATION_SIDE_EVENT_DRAW_RANGE = 1500/);
  assert.doesNotMatch(jobs, /NPC_JOB_SIGNATURE_DRAW_RANGE \* NPC_JOB_SIGNATURE_DRAW_RANGE/);
  assert.match(ropeUpdates, /drawLootWake\(vfx,/);
  assert.match(loot, /shouldDrawLootMagnetTrail\(/);
  assert.match(loot, /lootMagnetFocusDelta\(/);
  assert.doesNotMatch(loot, /LOOT_MAGNET_DRAW_RANGE \* LOOT_MAGNET_DRAW_RANGE/);
  assert.doesNotMatch(host, /Math\.min\(\s*this\._tableVfxDrawWu/);
  for (const updates of [worldUpdates, ropeUpdates, trailUpdates]) {
    assert.doesNotMatch(updates, /Math\.min\(\s*vfx\._tableVfxDrawWu/,
      'moved passes keep the live-table fallback, never a clamped field');
  }
});

test('instance far cull follows the table, not a 9000 WU horizon', async () => {
  const far = tableInstanceFarCullWu();
  assert.ok(far < 4000, `instance far cull ${far} must stay table-sized`);
  assert.ok(far > 1500, `default instance far cull ${far} must cover a 90° max-zoom 16:9 table`);
  const close = tableInstanceFarCullWu(144, 50, 16 / 9);
  assert.ok(close < far, 'a close table culls leaked chunks sooner than the wide default');
  const wide = tableInstanceFarCullWu(CAMERA_ZOOM_MAX, 90, 48 / 9);
  assert.ok(wide > far, 'a live ultrawide 90° table must not use the 16:9 default');
  assert.equal(tableInstanceFarCullWu(CAMERA_ZOOM_MAX, 90, 16 / 9), far, 'same lens must reuse the cached envelope');
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/render/partsLibrary.js', import.meta.url), 'utf8');
  assert.match(source, /tableInstanceFarCullWu/);
  assert.match(source, /instanceFarCullWuFromOpts/);
  assert.doesNotMatch(source, /INSTANCE_FAR_CULL_RADIUS = 9000/);
  // This contract concerns live instance culling. The standalone camera-dirty microbench
  // deliberately moves its private camera and does not take part in gameplay culling.
  const cullStart = source.indexOf('function instanceFarCullWuFromOpts(');
  const cullEnd = source.indexOf('function createInstanceCullContext(', cullStart);
  assert.ok(cullStart >= 0 && cullEnd > cullStart, 'inspect the actual live culling functions');
  assert.doesNotMatch(source.slice(cullStart, cullEnd), /camera\.position/);
  const renderer = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  assert.match(renderer, /authoredSyncOptions\.liveZoom/);
});

test('opening compose no longer hard-codes a 2400 WU ship horizon', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/render/partsLibrary.js', import.meta.url), 'utf8');
  assert.match(source, /tableOpeningCompositionWu/);
  assert.doesNotMatch(source, /INITIAL_SHIP_COMPOSITION_RADIUS = 2400/);
});

test('loot-magnet trails keep the tractor cap on the player and the glass on the look-at', () => {
  const tableWu = 360;
  // Pickup sits on the shoved glass, 365 WU from the player — still inside the 580 tractor band.
  assert.equal(shouldDrawLootMagnetTrail(365, 0, 180, 0, tableWu), true);
  // Same pickup with the two radii min()'d against the player would have dropped.
  assert.equal(shouldDrawTableVfx(365, 0, Math.min(tableWu, TABLE_LOOT_MAGNET_CAP_WU)), false);
  // Beyond the tractor inner band stays dim even if the glass is huge.
  assert.equal(shouldDrawLootMagnetTrail(600, 0, 100, 0, 2000), false);
  // Off the live glass stays dim even if the tractor can still pull.
  assert.equal(shouldDrawLootMagnetTrail(200, 0, 900, 0, tableWu), false);
});

test('loot-magnet look-at converts frame-local focus across a floating origin', () => {
  const scratch = { x: 0, z: 0 };
  const state = {
    camera: { focus: { x: 50, z: 10 } },
    world: { frameOrigin: { x: 10000, z: 4000 } },
  };
  const onGlass = lootMagnetFocusDelta(
    state, { x: 10000, z: 4000 }, { x: 10050, z: 4010 }, scratch,
  );
  assert.equal(onGlass.x, 0);
  assert.equal(onGlass.z, 0);
  const shoved = lootMagnetFocusDelta(
    state, { x: 10000, z: 4000 }, { x: 10230, z: 4010 }, scratch,
  );
  assert.equal(shoved.x, 180);
  assert.equal(shoved.z, 0);
  const noFocus = lootMagnetFocusDelta(
    { camera: {}, world: { frameOrigin: { x: 10000, z: 0 } } },
    { x: 10000, z: 0 }, { x: 10180, z: 0 }, scratch,
  );
  assert.equal(noFocus.x, 180);
});

test('seams, station lamps, and NPC lights share the look-at origin', () => {
  const scratch = { x: 0, z: 0 };
  const state = {
    camera: { focus: { x: 40, z: -20 } },
    world: { frameOrigin: { x: 8000, z: 2000 } },
  };
  const look = tableLookAtDelta(
    state, { x: 8000, z: 2000 }, { x: 8220, z: 1980 }, scratch,
  );
  assert.equal(look.x, 180);
  assert.equal(look.z, 0);
  assert.equal(
    lootMagnetFocusDelta(state, { x: 8000, z: 2000 }, { x: 8220, z: 1980 }).x,
    look.x,
  );
});

test('station side-events anchor on the sim table, not a 1400 WU horizon', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/systems/stationSideEventDirector.js', import.meta.url), 'utf8');
  assert.match(source, /tableSimAuthorityWuFromState/);
  assert.match(source, /stationSideEventReachWu/);
  assert.doesNotMatch(source, /ANCHOR_RANGE = 1400/);

  const { stationSideEventDirector, stationSideEventReachWu } = await import(
    '../src/systems/stationSideEventDirector.js'
  );
  const hub = {
    type: 'station',
    alive: true,
    pos: { x: 700, z: 0 },
    data: { dockRadius: 72, size: 'M', stationTypeId: 'trade_hub' },
  };
  const lab = {
    type: 'station',
    alive: true,
    pos: { x: 900, z: 0 },
    data: { dockRadius: 72, size: 'M', stationTypeId: 'research' },
  };
  const far = {
    type: 'station',
    alive: true,
    pos: { x: 2200, z: 0 },
    data: { dockRadius: 72, size: 'M', stationTypeId: 'trade_hub' },
  };
  const state = {
    playerId: 1,
    entities: { get: () => ({ pos: { x: 0, z: 0 } }) },
    entityList: [hub, far],
    camera: { zoom: 144 },
    settings: { video: { fov: 50 } },
  };
  assert.ok(stationSideEventReachWu(hub) > 400, 'a trade hub can send traffic past the pin');
  assert.ok(stationSideEventReachWu(lab) < 200, 'a research lab only crawls its hull');
  assert.equal(stationSideEventDirector._resolveAnchor(state), hub,
    'a hub 700 WU away still anchors because its path can enter the table');
  assert.equal(stationSideEventDirector._resolveAnchor({ ...state, entityList: [lab] }), null,
    'a short-path lab 900 WU away does not spend its day off-table');
  assert.equal(stationSideEventDirector._resolveAnchor({ ...state, entityList: [far] }), null,
    'a station whose path cannot reach the table stays a map fact');
});

test('NPC engine trails follow the table, not a 2200/3600 leftover horizon', () => {
  const state = {
    camera: { liveZoom: 144, zoom: 144, fov: 50, aspect: 16 / 9, tilt: 60, focus: { x: 40, z: -10 } },
    world: { frameOrigin: { x: 8000, z: 2000 } },
    player: { targetId: 7 },
  };
  const player = { id: 1, alive: true, pos: { x: 8040, z: 1990 } };
  const onGlass = { id: 2, alive: true, pos: { x: 8120, z: 1995 } };
  const offTable = { id: 3, alive: true, pos: { x: 11000, z: 1990 } };
  const target = { id: 7, alive: true, pos: { x: 11000, z: 4000 } };
  const dead = { id: 4, alive: false, pos: { x: 8120, z: 1995 } };
  const fallback = { x: 8040, z: 1990 };
  assert.equal(tableNpcTrailTier(state, player, 1, 7, fallback), TABLE_TRAIL_TIER.FULL);
  assert.equal(tableNpcTrailTier(state, onGlass, 1, 7, fallback), TABLE_TRAIL_TIER.NORMAL);
  assert.equal(tableNpcTrailTier(state, offTable, 1, 7, fallback), TABLE_TRAIL_TIER.SKIP);
  assert.equal(tableNpcTrailTier(state, target, 1, 7, fallback), TABLE_TRAIL_TIER.FULL);
  assert.equal(tableNpcTrailTier(state, dead, 1, 7, fallback), TABLE_TRAIL_TIER.SKIP);
  const shoved = {
    ...state,
    camera: { ...state.camera, focus: { x: 260, z: -10 } },
  };
  const stillOnGlass = { id: 5, alive: true, pos: { x: 8280, z: 1990 } };
  assert.equal(tableNpcTrailTier(shoved, stillOnGlass, 1, 7, fallback), TABLE_TRAIL_TIER.NORMAL,
    'a combat shove must not drop an on-glass NPC trail');
  const first = tableVfxDrawWuFromState(state);
  const again = tableVfxDrawWuFromState(state);
  assert.equal(again, first, 'same lens must reuse the cached VFX envelope');
  assert.equal(
    tableNpcTrailTier(state, offTable, 1, 7, fallback, null, 80),
    TABLE_TRAIL_TIER.SKIP,
    'a caller-supplied table radius must not recompute the envelope',
  );
});

test('off-screen doctrine cues stay on the glass at close zoom', () => {
  const defaultCue = tableDoctrineTellCueWu({ camera: { zoom: 144, fov: 50, aspect: 16 / 9, tilt: 60 } });
  assert.equal(defaultCue, TABLE_DOCTRINE_TELL_CUE_WU, 'default table keeps the 58 WU pin');
  const close = tableDoctrineTellCueWu({ camera: { zoom: 45, fov: 50, aspect: 16 / 9, tilt: 60 } });
  const glass = glassHalfExtents(45, 50, 16 / 9, 60);
  assert.ok(close < Math.min(glass.halfX, glass.halfZ),
    `close-zoom cue ${close} must sit inside the ${Math.min(glass.halfX, glass.halfZ)} glass`);
  assert.ok(close >= 18, 'close-zoom cue still has a readable offset');
});

test('NPC trail helper is the live VFX path', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/render/vfx.js', import.meta.url), 'utf8');
  assert.match(source, /tableNpcTrailTier/);
  assert.match(source, /ctx\.tableWu/);
  assert.doesNotMatch(source, /TRAIL_SKIP_PLAYER_DIST = 3600/);
  assert.doesNotMatch(source, /TRAIL_NORMAL_PLAYER_DIST = 2200/);
  assert.doesNotMatch(source, /d < 900/);
  // The hearing radius is owned by tabletopPolicy now: vfx.js feeds the draw distance in and the
  // policy decides. Pin the rule where it lives rather than the constant's old address.
  const policy = await readFile(new URL('../src/render/tabletopPolicy.js', import.meta.url), 'utf8');
  assert.match(policy, /export const TABLE_HEARING_FAR_WU/, 'the hearing radius has one owner');
  assert.match(policy, /export function tableNpcTrailTier/);
  assert.match(policy, /shouldDrawTableVfx\(delta\.x, delta\.z, drawWu\)/,
    'the NPC trail tier is gated by the shared table draw distance, not a hardcoded horizon');
});

test('the critical-hub rung is scoped to the hub\'s own sector', () => {
  // Measured (.devshots/landmark-diag): the ~82 MB Helios trade hub held the serial composition
  // queue at rung 1 for 57s+ after the player left Helios, and the destination sector's authored
  // bodies waited behind a station nobody could see. Outside its sector it queues like any
  // other station.
  const hub = {
    id: 'station_helios',
    type: 'station',
    data: { stationId: 'station_helios', sectorId: 'sector_helios_prime' },
    pos: { x: 9000, z: 0 },
  };
  const ceresLandmark = {
    id: 'world_site_wreck_cathedral',
    type: 'station',
    data: { landmark: true, sectorId: 'sector_ceres_belt' },
    pos: { x: 14000, z: 0 },
  };
  const player = { id: 1, isPlayer: true, type: 'ship', pos: { x: 13900, z: 0 } };
  const liveSector = (sectorId) => ({
    mode: 'flight',
    playerId: 1,
    world: { currentSectorId: sectorId },
    entities: new Map([[1, player]]),
  });
  // authoredUpgradePriority reads the live state through authoredRuntimeState
  // (globalThis.window.SF.state); pin it for the assertion and restore after.
  const withLive = (state, fn) => {
    const previous = globalThis.window;
    globalThis.window = { SF: { state } };
    try {
      return fn();
    } finally {
      globalThis.window = previous;
    }
  };

  withLive(liveSector('sector_helios_prime'), () => {
    assert.equal(authoredUpgradePriority({ entity: hub }), 1,
      'the hub in its own sector keeps rung 1');
  });

  withLive(liveSector('sector_ceres_belt'), () => {
    const hubRung = authoredUpgradePriority({ entity: hub });
    assert.notEqual(hubRung, 1, 'off-sector hub loses the critical rung');
    const landmarkRung = authoredUpgradePriority({
      entity: ceresLandmark,
      options: { sectorArrivalBody: true },
    });
    assert.ok(landmarkRung < hubRung,
      `a Ceres landmark (${landmarkRung}) must outrank the off-sector hub (${hubRung})`);
  });

  const scene = {};
  assert.equal(shouldAutoTriggerAuthoredUpgrade(hub, scene, {
    render: { scene }, mode: 'flight', world: { currentSectorId: 'sector_helios_prime' },
  }), true, 'the in-sector hub still auto-composes');
  assert.equal(shouldAutoTriggerAuthoredUpgrade(hub, scene, {
    render: { scene }, mode: 'flight', world: { currentSectorId: 'sector_ceres_belt' },
  }), false, 'the off-sector hub waits for the ordinary flight rules');

  assert.equal(isCriticalHubInCurrentSector(hub, 'sector_helios_prime'), true);
  assert.equal(isCriticalHubInCurrentSector(hub, 'sector_ceres_belt'), false);
  assert.equal(isCriticalHubInCurrentSector(hub, null), true,
    'before a live sector exists the startup behaviour stands');
  assert.equal(isCriticalHubInCurrentSector(ceresLandmark, 'sector_ceres_belt'), false,
    'an ordinary landmark was never critical');
});

test('travel speed stays finite on hostile inputs and keeps valid high speed', () => {
  const withPlayer = (vel, maxSpeed) => ({
    playerId: 1,
    entities: new Map([[1, { id: 1, vel, maxSpeed }]]),
  });
  assert.equal(tableTravelSpeed(withPlayer({ x: Infinity, z: 0 }, 160)), TABLE_REFERENCE_SPEED_WU,
    'a nonfinite velocity component cannot poison the runway estimate');
  const extreme = tableTravelSpeed(withPlayer({ x: 1e308, z: 1e308 }, 160));
  assert.ok(Number.isFinite(extreme) && extreme > TABLE_REFERENCE_SPEED_WU,
    'a finite hypot result is preserved even at extreme magnitude');
  assert.equal(tableTravelSpeed(withPlayer({ x: Number.NaN, z: 0 }, 160)), TABLE_REFERENCE_SPEED_WU);
  assert.equal(tableTravelSpeed(withPlayer({ x: 0, z: 0 }, Infinity)), TABLE_REFERENCE_SPEED_WU,
    'a nonfinite maxSpeed cannot poison the runway estimate');
  assert.equal(tableTravelSpeed(withPlayer({ x: 0, z: 0 }, Number.NaN)), TABLE_REFERENCE_SPEED_WU);
  assert.equal(tableTravelSpeed(withPlayer({ x: 0, z: 0 }, -50)), TABLE_REFERENCE_SPEED_WU);
  assert.equal(tableTravelSpeed(withPlayer({ x: 500, z: 0 }, 160)), 500,
    'a valid finite speed above the reference floor is preserved');
  assert.equal(tableTravelSpeed(withPlayer({ x: 0, z: 0 }, 900)), 900,
    'a valid finite maxSpeed above the reference floor is preserved');
});
