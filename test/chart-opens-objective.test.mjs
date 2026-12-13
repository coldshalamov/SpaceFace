// The chart opens on your objective: a plain (targetless) chart open centres on the live
// objective the flight HUD paints — waypoint position, then the tracked job's station,
// then the ship — while explicit pos/mission/station/sector intent always wins. Drives the
// real producer stack (flightObjectiveWords -> command.waypoint, tracked mission, nav
// waypoint) through applyMapOpenIntentToView; nothing here hand-sets the view's answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMapOpenIntentToView, levelForZoom } from '../src/ui/chart/chartScreen.js';
import { MAP_FOCUS } from '../src/ui/mapAuthority.js';

function makeView() {
  return {
    zoom: 1,
    targetZoom: 1,
    cams: {
      galaxy: { cx: 999, cy: 888 },
      system: { cx: 777, cy: 666 },
      local: { cx: 555, cy: 444 },
    },
  };
}

function baseState(overrides = {}) {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 10, z: 20 } };
  return {
    playerId: 1,
    entities: new Map([[1, player]]),
    entityList: [player],
    world: { currentSectorId: 'sector_helios_prime' },
    ui: { trackedMissionId: null },
    nav: { waypoint: null, route: null },
    missions: { active: [] },
    content: {
      sectors: [
        {
          id: 'sector_helios_prime',
          position: { x: 0, y: 0 },
          stations: [{ id: 'station_helios', name: 'HELIOS DOCK', pos: { x: 180, z: -40 } }],
        },
        {
          id: 'sector_tethys_junction',
          position: { x: 400, y: -200 },
          stations: [{ id: 'station_tethys', name: 'TETHYS', pos: { x: 50, z: 10 } }],
        },
      ],
    },
    ...overrides,
  };
}

const deliveryMission = {
  id: 'm_delivery',
  status: 'active',
  type: 'cargo_delivery',
  title: 'Deliver provisions',
  destStationId: 'station_helios',
  destSectorId: 'sector_helios_prime',
};

test('plain LOCAL open centres on the live local waypoint, inventing no target', () => {
  const state = baseState({
    ui: { trackedMissionId: 'm_delivery' },
    missions: { active: [deliveryMission] },
    nav: {
      waypoint: {
        kind: 'mission',
        missionId: 'm_delivery',
        sectorId: 'sector_helios_prime',
        pos: { x: 180, z: -40 },
        reason: 'Deliver the provisions',
      },
      route: null,
    },
  });
  const view = applyMapOpenIntentToView(makeView(), { focus: MAP_FOCUS.LOCAL, source: 'keyboard' }, state);
  assert.equal(levelForZoom(view.zoom), 'local');
  assert.equal(view.cams.local.cx, 180, 'local cam centres on the waypoint');
  assert.equal(view.cams.local.cy, -40);
  assert.equal(view.cams.system.cx, 180, 'system cam centres on the same fix (Helios origin frame)');
  assert.equal(view.cams.system.cy, -40);
  assert.equal(view.openTarget, null, 'a plain open must not invent a selection');
});

test('plain SYSTEM open (station Chart door shape) centres on the tracked job station', () => {
  const station = {
    id: 2, type: 'station', alive: true, pos: { x: 180, z: -40 },
    data: { stationId: 'station_helios', name: 'HELIOS DOCK' },
  };
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 10, z: 20 } };
  const state = baseState({
    entities: new Map([[1, player], [2, station]]),
    entityList: [player, station],
    ui: { trackedMissionId: 'm_delivery' },
    missions: { active: [deliveryMission] },
    nav: { waypoint: null, route: null },
  });
  const view = applyMapOpenIntentToView(makeView(), { focus: MAP_FOCUS.SYSTEM, source: 'station-chart-door' }, state);
  assert.equal(levelForZoom(view.zoom), 'system');
  assert.equal(view.cams.system.cx, 180, 'system cam centres on the tracked station');
  assert.equal(view.cams.system.cy, -40);
  assert.equal(view.cams.local.cx, 180);
  assert.equal(view.openTarget, null, 'camera-only fallback: no invented selection');
});

test('off-sector objective opens at galaxy zoom centred on the destination sector', () => {
  const farMission = {
    id: 'm_far', status: 'active', type: 'cargo_delivery', title: 'Deliver to Tethys',
    destStationId: 'station_tethys', destSectorId: 'sector_tethys_junction',
  };
  const state = baseState({
    ui: { trackedMissionId: 'm_far' },
    missions: { active: [farMission] },
    nav: {
      waypoint: {
        kind: 'mission', missionId: 'm_far', sectorId: 'sector_tethys_junction',
        pos: { x: 12400, z: -200 }, reason: 'Deliver to Tethys',
      },
      route: null,
    },
  });
  for (const focus of [MAP_FOCUS.LOCAL, MAP_FOCUS.SYSTEM, MAP_FOCUS.GALAXY]) {
    const view = applyMapOpenIntentToView(makeView(), { focus, source: 'keyboard' }, state);
    assert.equal(levelForZoom(view.zoom), 'galaxy', `${focus} plain open promotes to the sector that holds the job`);
    assert.equal(view.cams.galaxy.cx, 400, 'galaxy cam centres on the destination sector node');
    assert.equal(view.cams.galaxy.cy, -200);
    assert.equal(view.openTarget, null);
  }
});

test('position-less objective (kill count) falls through to the ship', () => {
  const killMission = { id: 'm_kill', status: 'active', type: 'bounty_hunt', title: 'Clear the lane' };
  const state = baseState({
    ui: { trackedMissionId: 'm_kill' },
    missions: { active: [killMission] },
    nav: { waypoint: null, route: null },
  });
  const local = applyMapOpenIntentToView(makeView(), { focus: MAP_FOCUS.LOCAL, source: 'keyboard' }, state);
  assert.equal(levelForZoom(local.zoom), 'local');
  assert.equal(local.cams.local.cx, 10, 'no objective position: opens on the ship');
  assert.equal(local.cams.local.cy, 20);

  const system = applyMapOpenIntentToView(makeView(), { focus: MAP_FOCUS.SYSTEM, source: 'station-chart-door' }, state);
  assert.equal(system.cams.system.cx, 10, 'system frame centres on the ship fix, not the sector origin');
  assert.equal(system.cams.system.cy, 20);
});

test('explicit intent always wins over the objective fallback', () => {
  const state = baseState({
    ui: { trackedMissionId: 'm_delivery' },
    missions: { active: [deliveryMission] },
    nav: {
      waypoint: {
        kind: 'mission', missionId: 'm_delivery', sectorId: 'sector_helios_prime',
        pos: { x: 180, z: -40 }, reason: 'Deliver the provisions',
      },
      route: null,
    },
  });
  const byPos = applyMapOpenIntentToView(makeView(), { focus: MAP_FOCUS.LOCAL, pos: { x: 5, z: 9 } }, state);
  assert.equal(byPos.cams.local.cx, 5, 'explicit pos wins');
  assert.equal(byPos.cams.local.cy, 9);

  const bySector = applyMapOpenIntentToView(
    makeView(), { focus: MAP_FOCUS.GALAXY, sectorId: 'sector_tethys_junction' }, state);
  assert.equal(levelForZoom(bySector.zoom), 'galaxy');
  assert.equal(bySector.cams.galaxy.cx, 400, 'explicit sector wins over the local objective');
  assert.equal(bySector.cams.galaxy.cy, -200);

  const station = {
    id: 2, type: 'station', alive: true, pos: { x: 180, z: -40 },
    data: { stationId: 'station_helios', name: 'HELIOS DOCK' },
  };
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 10, z: 20 } };
  const stationState = baseState({
    entities: new Map([[1, player], [2, station]]),
    entityList: [player, station],
    ui: { trackedMissionId: 'm_delivery' },
    missions: { active: [deliveryMission] },
  });
  const byStation = applyMapOpenIntentToView(
    makeView(),
    { focus: MAP_FOCUS.LOCAL, stationId: 'station_helios', sectorId: 'sector_helios_prime' },
    stationState,
  );
  assert.equal(byStation.openTarget && byStation.openTarget.stationId, 'station_helios',
    'explicit station intent still resolves a selection target');
  assert.equal(byStation.cams.local.cx, 180);
});

test('null intent (onShow default SYSTEM) centres on the objective too', () => {
  const state = baseState({
    ui: { trackedMissionId: 'm_delivery' },
    missions: { active: [deliveryMission] },
    nav: {
      waypoint: {
        kind: 'mission', missionId: 'm_delivery', sectorId: 'sector_helios_prime',
        pos: { x: 180, z: -40 }, reason: 'Deliver the provisions',
      },
      route: null,
    },
  });
  const view = applyMapOpenIntentToView(makeView(), null, state);
  assert.equal(levelForZoom(view.zoom), 'system');
  assert.equal(view.cams.system.cx, 180);
  assert.equal(view.cams.system.cy, -40);
});
