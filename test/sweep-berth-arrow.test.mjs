import { HudDocument } from './helpers/hud-fake-dom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

import { createHud } from '../src/ui/hud.js';
import { createBus } from '../src/core/eventBus.js';
import { FIRST_TRADE_CONTRACT_SOURCE } from '../src/data/economyContractTemplates.js';

// The onboarding "Dock at Helios" course is authored at the berth anchor, and docking is measured
// to that anchor (within 20 units, at 12 m/s or less). updateObjectiveArrow used to swap every
// station-bound waypoint's own fix for the station's live centre, so a player hand-flying the
// diamond stopped against the hull ~65 units out, outside the dock gate, with no prompt. These
// tests drive the real flight HUD and read the arrow the player meets: its projected seat and its
// accessible distance must both come from the authored berth anchor, while a station-bound
// waypoint with no fix of its own still follows the live station centre.


// Mounts the real flight HUD at 1920x1080 with the player at the world origin. worldToScreen is a
// north-up chase stand-in: world +X is screen right, world +Z is screen down, everything projects
// on screen, so an in-camera arrow's transform is the projected waypoint exactly.
function mountArrowFixture() {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevPerf = globalThis.performance;
  const prevGetComputedStyle = globalThis.getComputedStyle;

  const doc = new HudDocument({ layout: 'plates' });
  const hudRoot = doc.createElement('div');
  hudRoot.id = 'hud';
  doc.body.appendChild(hudRoot);
  const toastsLane = doc.createElement('div');
  toastsLane.id = 'toasts';
  doc.body.appendChild(toastsLane);

  globalThis.document = doc;
  globalThis.window = {
    innerWidth: 1920,
    innerHeight: 1080,
    devicePixelRatio: 1,
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  let clockMs = 1000;
  globalThis.performance = { now: () => clockMs };
  globalThis.getComputedStyle = (element) => ({
    display: element?.style?.display === 'none' ? 'none' : (element?.style?.display || 'block'),
    visibility: element?.style?.visibility || 'visible',
    opacity: element?.style?.opacity || '1',
    getPropertyValue: () => '',
  });

  const player = {
    id: 'player',
    type: 'ship',
    team: 1,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    angle: 0,
    angVel: 0,
    hull: 100,
    hullMax: 100,
    shield: 60,
    shieldMax: 60,
    cap: 100,
    capMax: 100,
    data: { defId: 'hitch', weapons: [], combat: { lockProgress: 0, lockTarget: null } },
  };

  const state = {
    mode: 'flight',
    playerId: 'player',
    simTime: 0,
    tick: 0,
    entities: new Map([[player.id, player]]),
    entityList: [player],
    player: {
      targetId: null,
      credits: 0,
      cargo: { items: {}, usedVolume: 0, capVolume: 40 },
      weaponRange: 900,
      heat: 0,
    },
    settings: {
      ui: { overviewOpen: false },
      accessibility: { colorblindMode: 'none', reducedMotion: true, reducedFlash: true },
      gameplay: {}, controls: {}, audio: {}, graphics: {},
    },
    ui: { radarRange: 4000, trackedMissionId: null },
    input: { actions: {}, pointerScreen: { active: true, x: 960, y: 540 } },
    missions: { active: [] },
    story: { beatIndex: -1 },
    nav: {},
    world: { currentSectorId: 'sector_helios_prime', scanPings: {} },
    fuel: { current: 100, max: 100 },
  };

  const helpers = {
    worldToScreen: (point, out) => {
      const o = out || {};
      o.x = 960 + (point?.x || 0);
      o.y = 540 + (point?.z || 0);
      o.onScreen = true;
      return o;
    },
  };

  const bus = createBus();
  const hud = createHud({ bus, state, helpers });

  return {
    doc,
    player,
    state,
    hud,
    bus,
    arrow: () => hudRoot.querySelector('.sf-objarrow'),
    addStation(stationId, pos, name = 'Helios Station') {
      const station = {
        id: `entity:${stationId}`, type: 'station', alive: true, pos: { ...pos },
        data: { stationId, name },
      };
      state.entities.set(station.id, station);
      state.entityList.push(station);
      return station;
    },
    step(dt = 1 / 60) {
      clockMs += dt * 1000;
      state.simTime += dt;
      state.tick += 1;
      hud.frame(dt);
    },
    restore() {
      if (typeof hud.destroy === 'function') hud.destroy();
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.performance = prevPerf;
      globalThis.getComputedStyle = prevGetComputedStyle;
    },
  };
}

function arrowSeat(arrow) {
  const transform = arrow.style.transform || '';
  const match = /translate3d\((-?[\d.]+)px,(-?[\d.]+)px,0\)/.exec(transform);
  assert.ok(match, `the arrow carries a projected seat, got ${transform}`);
  return { x: Number(match[1]), y: Number(match[2]) };
}

// The real berth offset for the opening Helios hull: the authored anchor sits 65 units off the
// station centre. Centre (0, 300) -> anchor (0, 235), player at the origin.
const STATION_CENTRE = { x: 0, z: 300 };
const BERTH_ANCHOR = { x: 0, z: 235 };

test('the onboarding "Dock at Helios" arrow points at the berth anchor, not the station centre', () => {
  const fx = mountArrowFixture();
  try {
    fx.addStation('station_helios', STATION_CENTRE);
    assert.equal(Math.hypot(BERTH_ANCHOR.x - STATION_CENTRE.x, BERTH_ANCHOR.z - STATION_CENTRE.z), 65,
      'fixture models the 65-unit hull stop the player met');
    // Exactly the waypoint src/systems/onboarding.js buildOnboardingObjectiveWaypoint authors for
    // the dock beat: onboarding:true, stationId, markerId 'onboarding:berth', pos = berth anchor.
    fx.state.nav.waypoint = {
      onboarding: true,
      pos: { ...BERTH_ANCHOR },
      label: 'Helios Station',
      reason: 'Dock at Helios Station.',
      markerId: 'onboarding:berth',
      markerKind: 'mission-objective',
      mapLabel: '◆ Objective',
      stationId: 'station_helios',
    };
    fx.step();
    fx.step();
    const arrow = fx.arrow();
    assert.ok(arrow, 'the objective arrow mounts');
    assert.equal(arrow.style.display, 'block', 'the berth objective is painted');
    assert.deepEqual(arrowSeat(arrow), { x: 960, y: 540 + BERTH_ANCHOR.z },
      'the arrow rides the authored berth anchor, where the dock gate is measured');
    assert.notDeepEqual(arrowSeat(arrow), { x: 960, y: 540 + STATION_CENTRE.z },
      'the arrow no longer swaps the berth anchor for the live station centre');
    const caption = arrow.querySelector('.sf-objarrow__label');
    assert.equal(caption.textContent, 'GOAL · HELIOS STATION',
      'the desktop bearing leaves the berth range on the tracker');
    assert.equal(arrow.getAttribute('aria-label'),
      'Current objective: HELIOS STATION, 235 m',
      'the accessible objective names the berth distance with no placeholder ETA');
    document.documentElement.dataset.sfMobileFlight = '1';
    fx.step();
    fx.step();
    assert.equal(caption.textContent, 'GOAL · HELIOS STATION · 235 m',
      'the phone hides tracker readings, so the bearing carries the berth range');
    assert.equal(arrow.getAttribute('aria-label'), 'Current objective: HELIOS STATION, 235 m');
    assert.deepEqual(arrowSeat(arrow), { x: 960, y: 540 + BERTH_ANCHOR.z });
    delete document.documentElement.dataset.sfMobileFlight;
    fx.step();
    fx.step();
    assert.equal(caption.textContent, 'GOAL · HELIOS STATION', 'returning to desktop clears the duplicate range');
  } finally {
    fx.restore();
  }
});

test('the first-trade freight course keeps its authored dock anchor too', () => {
  const fx = mountArrowFixture();
  try {
    fx.addStation('station_helios', STATION_CENTRE);
    fx.state.missions.active = [{
      id: 'freight-1', status: 'active', source: FIRST_TRADE_CONTRACT_SOURCE,
      title: 'Haul the sealed freight', destStationId: 'station_helios',
    }];
    fx.state.ui.trackedMissionId = 'freight-1';
    // src/systems/missions.js _missionWaypoint authors the freight fix at the dock anchor.
    fx.state.nav.waypoint = {
      kind: 'mission',
      missionId: 'freight-1',
      label: 'Helios Station',
      reason: 'Deliver the sealed freight. Dock at the berth.',
      stationId: 'station_helios',
      pos: { ...BERTH_ANCHOR },
    };
    fx.step();
    fx.step();
    const arrow = fx.arrow();
    assert.deepEqual(arrowSeat(arrow), { x: 960, y: 540 + BERTH_ANCHOR.z },
      'the freight arrow keeps the dock anchor the mission authored');
    assert.equal(arrow.getAttribute('aria-label'),
      'Current objective: HELIOS STATION, 235 m',
      'the accessible objective hides the unknown ETA');
  } finally {
    fx.restore();
  }
});

test('a station-bound waypoint with no own fix still follows the live station centre', () => {
  const fx = mountArrowFixture();
  try {
    fx.addStation('station_helios', STATION_CENTRE);
    // Ordinary station-bound mission waypoints may carry no own pos at all.
    fx.state.nav.waypoint = {
      kind: 'mission',
      missionId: 'delivery-9',
      label: 'Helios Station',
      reason: 'Deliver the cargo.',
      stationId: 'station_helios',
    };
    fx.step();
    fx.step();
    const arrow = fx.arrow();
    assert.deepEqual(arrowSeat(arrow), { x: 960, y: 540 + STATION_CENTRE.z },
      'a waypoint with no authored fix follows the station entity');
    assert.equal(arrow.getAttribute('aria-label'),
      'Current objective: HELIOS STATION, 300 m',
      'the distance is measured to the live station centre, with the unknown ETA hidden');
  } finally {
    fx.restore();
  }
});
