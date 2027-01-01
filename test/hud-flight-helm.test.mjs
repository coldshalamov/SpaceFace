// HUD-2 items 12-13: one flight-mode chip names whatever steers the ship that is not the pilot,
// and "[E] Fly to berth" names exactly the station E flies to (berthOffer.js is the one pick).
import test from 'node:test';
import assert from 'node:assert/strict';
import { berthOfferStation, berthAutopilotStation, isDockableStation, nearestDockableStation, refreshFlightPose } from '../src/ui/berthOffer.js';
import { resolveFlightSteerer, resolveBerthOffer, createFlightHelm } from '../src/ui/flightHelm.js';
import { berthAnchorFor } from '../src/data/collisionProxyManifests.js';
import { formatDistance } from '../src/ui/units.js';
import { createHud, resolveFlightGuidance } from '../src/ui/hud.js';
import { createUiInput } from '../src/ui/input.js';
import { world as navigation } from '../src/systems/world.js';
import { createBus } from '../src/core/eventBus.js';
import { resolveDockRange } from '../src/core/dockRange.js';
import { buildOnboardingObjectiveWaypoint, taughtVerbLine } from '../src/systems/onboarding.js';
import { installDom as installHud } from './helpers/hud-fake-dom.mjs';
import { installDom } from './helpers/mini-dom.mjs';

function world({ stations = [], targetId = null, autopilot = null, berthRun = null, extra = {} } = {}) {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, _flightFrame: extra.frame || null };
  const entities = new Map([[1, player]]);
  for (const s of stations) entities.set(s.id, s);
  return {
    mode: 'flight', playerId: 1, simTime: 10, tick: 600,
    entities, entityList: [...entities.values()],
    player: { targetId },
    nav: { autopilot, waypoint: null },
    ui: { berthAutopilotStationId: berthRun },
    ...extra.state,
  };
}
const station = (id, x, z, data = {}) => ({ id, type: 'station', alive: true, name: `Station ${id}`, pos: { x, z }, data });

test('E flies to the selected station first, else the tracked objective, else the nearest dockable one', () => {
  const near = station(10, 6600, 0);
  const far = station(11, 20000, 0, { name: 'Helios Station', stationId: 'station_helios' });
  const hostile = station(12, 100, 0, { hostile: true });
  assert.equal(isDockableStation(hostile), false, 'a hostile station is never offered');
  assert.equal(berthOfferStation(world({ stations: [near, far, hostile] })).station, near, '6.6 km is in reach');
  const picked = berthOfferStation(world({ stations: [near, far], targetId: 11 }));
  assert.equal(picked.station, far);
  assert.equal(picked.chosen, true);
  const trackedObjective = berthOfferStation(world({
    stations: [near, far],
    extra: { state: { nav: { autopilot: null, waypoint: { stationId: 'station_helios', pos: { x: 20000, z: 0 }, reason: 'Dock at Helios Station.' } } } },
  }));
  assert.equal(trackedObjective.station, far, 'a tracked berth objective is chosen when the pilot has selected nothing');
  assert.equal(trackedObjective.chosen, true);
  const pilotPickWins = berthOfferStation(world({
    stations: [near, far],
    targetId: 10,
    extra: { state: { nav: { autopilot: null, waypoint: { stationId: 'station_helios', pos: { x: 20000, z: 0 } } } } },
  }));
  assert.equal(pilotPickWins.station, near, 'the pilot\'s own selection outranks a tracked objective, so E flies where they looked');
});

test('a mission that sends the pilot to Customs Gate still offers that berth', () => {
  const hub = station(10, 900, 0, { name: 'Helios Station', stationId: 'station_helios' });
  hub.homeSectorId = 'sector_helios_prime';
  const customs = station(13, 50, 0, { stationId: 'station_customs', name: 'Customs Gate', services: ['toll', 'scan', 'refuel'] });
  customs.homeSectorId = 'sector_helios_prime';
  const state = world({
    stations: [hub, customs],
    extra: { state: {
      world: { currentSectorId: 'sector_helios_prime' },
      missions: { active: [{ id: 'inspection-1', status: 'active', destStationId: 'station_customs' }] },
    } },
  });
  assert.equal(isDockableStation(customs), true, 'a Customs Gate is a dockable body with real doors');
  const offer = berthOfferStation(state);
  assert.equal(offer.station, customs, 'the tracked mission\'s own destination is the berth, not a different station');
  assert.equal(offer.chosen, false,
    'a job\'s destination outranks a nearer station but is a suggestion, not the pilot\'s pick');
});

test('a fight hides the berth chip even while the tracked job ends at a local station', () => {
  // The 47-A contract names Helios for the whole opening. Counting that as "chosen" kept
  // '[E] Fly to berth Helios Station' on the glass through the raid fight.
  const helios = station(10, 900, 0, { stationId: 'station_helios', name: 'Helios Station' });
  helios.homeSectorId = 'sector_helios_prime';
  const raider = { id: 20, type: 'ship', alive: true, pos: { x: 200, z: 0 }, data: { hostile: true } };
  const state = world({
    stations: [helios, raider],
    targetId: 20,
    extra: { state: {
      world: { currentSectorId: 'sector_helios_prime' },
      nav: { autopilot: null, waypoint: { kind: 'mission', label: 'Drive off the raider', pos: { x: 200, z: 0 }, targetEntityId: 20 } },
      missions: { active: [{ id: 'contract_47a', status: 'active', destStationId: 'station_helios' }] },
    } },
  });
  assert.equal(resolveBerthOffer(state, { fight: true }), null, 'a fight is not the moment to suggest leaving');
  const calm = resolveBerthOffer(state, { fight: false });
  assert.equal(calm && calm.station, helios, 'out of the fight the job\'s station is the berth E flies to');
});

test('a mission waypoint in another sector never offers a berth here', () => {
  // The trade job's tracker says to jump to Tethys; Tethys Trade Hub is a station body in the
  // tree (a resident neighbour), so a stationId/name match alone offered 'Fly to berth Tethys'.
  const helios = station(10, 900, 0, { stationId: 'station_helios', name: 'Helios Station', sectorId: 'sector_helios_prime' });
  helios.homeSectorId = 'sector_helios_prime';
  const tethys = station(11, 40000, 0, { stationId: 'station_tethys', name: 'Tethys Trade Hub' });
  tethys.homeSectorId = 'sector_tethys_junction';
  const state = world({
    stations: [helios, tethys],
    extra: { state: {
      world: { currentSectorId: 'sector_helios_prime' },
      missions: { active: [{ id: 'job-1', status: 'active', destStationId: 'station_tethys' }] },
      nav: { autopilot: null, waypoint: null },
    } },
  });
  const offer = berthOfferStation(state);
  assert.equal(offer.station, helios, 'the local berth is offered, not the jump target');
  assert.equal(offer.chosen, false, 'the far station is no longer an objective pick here');
});

test('with no dockable station in this sector, E offers no berth rather than a jump target', () => {
  // The chip must never promise a berth run the autopilot cannot make: a body another sector owns
  // is a jump destination. Before this rule the nearest-station pick fell back to it anyway.
  const tethys = station(11, 40000, 0, { stationId: 'station_tethys', name: 'Tethys Trade Hub' });
  tethys.homeSectorId = 'sector_tethys_junction';
  const state = world({
    stations: [tethys],
    extra: { state: {
      world: { currentSectorId: 'sector_helios_prime' },
      missions: { active: [{ id: 'job-1', status: 'active', destStationId: 'station_tethys' }] },
    } },
  });
  assert.equal(nearestDockableStation(state), null);
  assert.equal(berthOfferStation(state), null);
  assert.equal(resolveBerthOffer(state), null);
});

test('the berth chip measures to the same berth anchor the objective does', () => {
  // A size-L hub berthed from 456 m out: the tracker quotes the distance to the berth anchor,
  // so the chip must quote that fix too, not the shorter station-centre one.
  const hub = station(10, 0, 0, { stationId: 'station_helios', dockRadius: 90, collisionProxy: 'station_ring_hub', corridorBearingDeg: 135 });
  hub.radius = 90;
  hub.rot = 0;
  const hull = { id: 1, type: 'ship', alive: true, pos: { x: -456, z: 0 }, radius: 14 };
  const anchor = berthAnchorFor(hub, hull);
  assert.ok(anchor, 'the berth anchor resolves');
  const toAnchor = Math.hypot(anchor.x - hull.pos.x, anchor.z - hull.pos.z);
  const toCentre = Math.hypot(hub.pos.x - hull.pos.x, hub.pos.z - hull.pos.z);
  assert.notEqual(Math.round(toAnchor), Math.round(toCentre),
    'the berth sits off the station centre, so the two measurements differ');
  assert.ok(toAnchor > 0);

  const plain = station(11, 500, 0, {});
  const plainAnchor = berthAnchorFor(plain, hull);
  assert.deepEqual(plainAnchor, { x: 500, z: 0 },
    'a station with no proxy anchor is measured to its centre');
  assert.equal(berthAnchorFor(null, hull), null);
});

test('the [E] chip prints the distance to the berth anchor, not to the station centre', () => {
  // The wiring, not just the helper: mount the real helm over a minimal document and read the
  // distance it paints. The tracker and the chip must quote one distance to one berth.
  const dom = installDom();
  try {
    const hub = station(10, 0, 0, { stationId: 'station_helios', dockRadius: 90, collisionProxy: 'station_ring_hub', corridorBearingDeg: 135 });
    hub.radius = 90;
    hub.rot = 0;
    const state = world({ stations: [hub] });
    const player = state.entities.get(state.playerId);
    player.pos = { x: -456, z: 0 };
    player.radius = 14;
    const root = dom.document.createElement('div');
    const helm = createFlightHelm(root, state, {
      worldToScreen: () => ({ x: 640, y: 300, onScreen: true }),
    });
    helm.frame(1 / 60, 1280, 720);
    const distEl = root.querySelector('.sf-helm-offer__dist');
    assert.ok(distEl, 'the chip is on the glass');
    const anchor = berthAnchorFor(hub, player);
    const toAnchor = Math.hypot(anchor.x - player.pos.x, anchor.z - player.pos.z);
    const toCentre = Math.hypot(hub.pos.x - player.pos.x, hub.pos.z - player.pos.z);
    assert.notEqual(formatDistance(toAnchor), formatDistance(toCentre),
      'the two readings differ, so this proves which one the chip paints');
    assert.equal(distEl.textContent, formatDistance(toAnchor),
      'the chip quotes the berth-berth distance the tracker quotes');
    helm.destroy();
  } finally {
    dom.restore();
  }
});

test('the nearest-station offer steps aside in a fight; a station the pilot picked stays offered', () => {
  const st = station(10, 3000, 0);
  assert.equal(resolveBerthOffer(world({ stations: [st] }), { fight: true }), null);
  assert.ok(resolveBerthOffer(world({ stations: [st] }), { fight: false }));
  assert.ok(resolveBerthOffer(world({ stations: [st], targetId: 10 }), { fight: true }));
  assert.equal(resolveBerthOffer(world({ stations: [st] }), { dockInRange: true }), null, 'in range the Dock prompt owns E');
});

test('an unrelated objective marker near a station does not make that berth "chosen" in a fight', () => {
  // A "Mine the seam" marker can sit within a few hundred metres of a station without being a
  // berth order. It must not defeat the rule that a fight does not suggest leaving.
  const st = station(10, 3000, 0);
  const state = world({
    stations: [st],
    extra: { state: { nav: { autopilot: null, waypoint: { pos: { x: 3000, z: 100 }, label: 'Mine the seam' } } } },
  });
  assert.equal(resolveBerthOffer(state, { fight: true }), null);
  assert.ok(resolveBerthOffer(state, { fight: false }), 'out of a fight the nearest berth is still suggested');
});

test('the opening asks one thing at a time: no berth chip until the loose rock is latched and thrown', () => {
  const st = station(10, 340, 0);
  const opening = (beatDoneAt) => world({ stations: [st],
    extra: { state: { onboarding: { active: true, finished: false, beatDoneAt } } } });
  assert.equal(resolveBerthOffer(opening({})), null, 'the rock is the first instruction');
  assert.ok(resolveBerthOffer(opening({ rope: 5 })), 'the throw landed: the berth is next');
  assert.ok(resolveBerthOffer(opening({ dock: 3 })), 'a pilot who already docked keeps the offer');
  const picked = world({ stations: [st], targetId: 10,
    extra: { state: { onboarding: { active: true, finished: false, beatDoneAt: {} } } } });
  assert.ok(resolveBerthOffer(picked), 'a station the pilot picked is always offered');
});

test('a completed berth capture never leaves the Fly to berth offer standing after DOCKED', () => {
  const st = station(10, 300, 0);
  const state = world({
    stations: [st],
    extra: { state: { dockingCorridor: { stationId: 10, phase: 'berthed', berthed: true } } },
  });
  assert.equal(resolveBerthOffer(state), null);
});

test('the berth run is live only while the autopilot flies that station; a stale marker never counts', () => {
  const st = station(10, 3000, 0);
  const flying = world({ stations: [st], berthRun: 10, autopilot: { active: true, targetEntityId: 10, label: 'Station 10' } });
  assert.equal(berthAutopilotStation(flying), st);
  const stale = world({ stations: [st], berthRun: 10, autopilot: { active: false, targetEntityId: 10 } });
  assert.equal(berthAutopilotStation(stale), null);
  assert.equal(resolveBerthOffer(flying), null, 'no offer while the run flies');
});

test('one chip, one answer: the berth autopilot outranks every other assist', () => {
  const st = station(10, 3000, 0);
  const s = world({
    stations: [st], berthRun: 10, autopilot: { active: true, targetEntityId: 10, label: 'Station 10' },
    extra: { frame: { orbitAssist: { active: true } } },
  });
  const who = resolveFlightSteerer(s);
  assert.equal(who.id, 'berth');
  assert.equal(who.title, 'Autopilot');
  assert.match(who.detail, /Station 10 berth/);
  assert.match(who.takeover, /steer/);
});

test('each assist that steers is named in plain words, and the pilot flying alone shows nothing', () => {
  assert.equal(resolveFlightSteerer(world()), null);
  assert.equal(resolveFlightSteerer(world({ autopilot: { active: true, label: 'Ceres Gate' } })).detail, 'to Ceres Gate');
  const swing = resolveFlightSteerer(world({ extra: { frame: { orbitAssist: { active: true } } } }));
  assert.equal(swing.title, 'Orbit assist');
  assert.equal(swing.takeover, 'brake to take over', 'a turn keeps a swing going, so steering cannot end it');
  assert.equal(resolveFlightSteerer(world({ extra: { state: { heroManeuverReadModel: { mode: 'boomerang', phase: 'bank' } } } })).title, 'Boomerang run');
  assert.equal(resolveFlightSteerer(world({ extra: { state: { heroManeuverReadModel: { mode: 'boomerang', phase: 'ready' } } } })), null,
    'a manoeuvre that is only ready is not steering');
  assert.equal(resolveFlightSteerer(world({ extra: { state: { dockingCorridor: { inCapture: true, assist: { ax: 0.4, az: 0 } } } } })).title, 'Docking guide');
  assert.equal(resolveFlightSteerer(world({ extra: { state: { dockingCorridor: { inCapture: true, assist: null } } } })), null,
    'sitting in the capture volume with no tug applied is the pilot flying');
  const docked = world({ autopilot: { active: true, label: 'x' } });
  docked.ui.docked = true;
  assert.equal(resolveFlightSteerer(docked), null);
});

test('the berth prompt seats from an observed border box, with no after-write layout query', () => {
  const dom = installDom();
  try {
    let deliver;
    const observed = new Set();
    dom.document.defaultView = { ResizeObserver: class {
      constructor(read) { deliver = read; }
      observe(node) { observed.add(node); }
      unobserve(node) { observed.delete(node); }
    } };
    const root = dom.document.createElement('div');
    const state = world({ stations: [{ ...station(10, 453, 0), name: 'Helios Station' }] });
    const at = { x: 1800, y: 318, onScreen: false };
    const helm = createFlightHelm(root, state, { worldToScreen: () => at });
    const chip = root.querySelector('.sf-helm-offer');
    for (const key of ['offsetWidth', 'offsetHeight']) {
      Object.defineProperty(chip, key, { get() { assert.fail('synchronous ' + key); } });
    }
    const draw = () => helm.frame(1 / 30, 1280, 720);
    draw();
    assert.equal(chip.style.visibility, 'hidden');
    assert.equal(observed.has(chip), true);
    deliver([{ target: chip, borderBoxSize: [{ inlineSize: 312, blockSize: 32 }] }]);
    assert.equal(chip.style.visibility, '');
    assert.match(chip.style.transform, /translate3d\(944px,/);
    draw();
    assert.equal(observed.size, 0, 'steady frames reuse the measured size');
    // A station behind and to the right projects left before the perspective correction.
    Object.assign(at, { x: 300, y: 360, behind: true });
    helm.resize();
    draw();
    deliver([{ target: chip, borderBoxSize: [{ inlineSize: 312, blockSize: 32 }] }]);
    assert.match(chip.style.transform, /translate3d\(944px,/);
    const arrow = root.querySelector('.sf-helm-offer__arrow');
    assert.equal(arrow.style.transform, 'rotate(0deg)');
    at.x = 640;
    draw();
    assert.equal(arrow.style.transform, 'rotate(90deg)', 'a station directly astern points down');
    helm.resize();
    draw();
    assert.equal(observed.size, 1);
    helm.destroy();
    assert.equal(observed.size, 0, 'teardown retires a pending prompt');
  } finally {
    dom.restore();
  }
});

test('the approach lane clears behind the camera and returns at the station height', () => {
  const dom = installDom();
  try {
    const root = dom.document.createElement('div');
    const hub = station(10, 3000, 0, { collisionProxy: 'station_ring_hub', corridorBearingDeg: 135 });
    hub.pos.y = 24;
    hub.radius = 90;
    hub.rot = 0;
    const state = world({ stations: [hub], berthRun: 10, autopilot: { active: true, targetEntityId: 10 } });
    let behind = true;
    const helm = createFlightHelm(root, state, {
      worldToScreen(pos, out) {
        const rear = pos.x > 1000 && behind;
        return Object.assign(out, { x: 640 + pos.x / 10, y: 360 - pos.y, behind: rear, onScreen: !rear });
      },
    });
    const lane = root.querySelector('.sf-helm-lane');
    helm.frame(1 / 60, 1280, 720);
    assert.ok(lane.hasAttribute('hidden'));
    behind = false;
    helm.frame(1 / 60, 1280, 720);
    assert.equal(lane.hasAttribute('hidden'), false);
    assert.equal(root.querySelector('.sf-helm-lane__berth').getAttribute('cy'), '336');
    assert.equal(root.querySelector('.sf-helm-lane__mouth').getAttribute('cy'), '336');
    helm.destroy();
  } finally {
    dom.restore();
  }
});

test('at 720p the full berth offer clears the Ceres replies and follows the station again when they close', () => {
  const dom = installDom();
  try {
    const state = world({ stations: [{ ...station(10, 453, 0), name: 'Helios Station' }] });
    const root = dom.document.createElement('div');
    const deck = { owner: 'decision', left: 902, top: 64, right: 1258, bottom: 440 };
    let open = true;
    const at = { x: 768, y: 318, onScreen: true };
    let roster = false;
    const helm = createFlightHelm(root, state, {
      worldToScreen: () => at, decisionRect: () => open ? deck : null, rosterMounted: () => roster,
    });
    const chip = root.querySelector('.sf-helm-offer');
    Object.defineProperty(chip, 'offsetWidth', { value: 312 });
    const place = () => {
      helm.frame(1 / 30, 1280, 720);
      assert.equal(chip.hidden, false);
      assert.match(chip.querySelector('.sf-helm-offer__name').textContent, /Helios Station/);
      return Number(/translate3d\((\d+)px/.exec(chip.style.transform)[1]);
    };
    assert.ok(place() + chip.offsetWidth < at.x);
    at.x = 1800;
    assert.ok(place() + chip.offsetWidth <= deck.left - 8, 'the edge arrow clears the whole reply stack');
    open = false;
    assert.ok(place() > deck.left, 'the edge is available again');
    roster = true;
    assert.ok(place() + chip.offsetWidth < 895, 'the edge arrow clears the mounted contacts');
    at.x = 744;
    at.y = 390;
    assert.ok(place() + chip.offsetWidth < 895, 'the Helios prompt clears the roster during a hail');
    at.x = 594;
    at.y = 364;
    helm.frame(1 / 30, 1024, 640);
    const position = /translate3d\((\d+)px,(\d+)px/.exec(chip.style.transform);
    assert.ok(Number(position[1]) + chip.offsetWidth <= 442 && Number(position[2]) >= 320,
      'the short-screen prompt clears both the central warning and the top-left readout');
    at.x = 744;
    roster = false;
    assert.ok(place() > at.x, 'an empty roster returns the preferred side');
    helm.destroy();
  } finally {
    dom.restore();
  }
});

test('a chip clamped toward the top-left column steps right of the furniture, never over it', () => {
  // Minutes-15-40 evidence: the hold readout wraps to a second line and the market wire grows
  // under it, so the old drop-to-y-200 still printed the chip over the hold text. The column is
  // bounded in width, not in depth — the chip must step beside it.
  const dom = installDom();
  try {
    const hub = station(10, 5000, 0, { stationId: 'station_helios' });
    const state = world({ stations: [hub] });
    const root = dom.document.createElement('div');
    const helm = createFlightHelm(root, state, {
      // The station sits off-screen toward the upper left: the chip edge-clamps into the column.
      worldToScreen: () => ({ x: -800, y: -400, onScreen: false }),
    });
    helm.frame(1 / 60, 1280, 720);
    const chip = root.querySelector('.sf-helm-offer');
    assert.ok(chip, 'the chip is on the glass');
    const m = /translate3d\((-?\d+)px,(-?\d+)px/.exec(chip.style.transform || '');
    assert.ok(m, 'the chip placement is written');
    const x = Number(m[1]);
    const y = Number(m[2]);
    assert.ok(x >= 388 || y >= 320,
      `the chip clears the top-left column: x ${x} steps right of it or y ${y} drops below the wire's reach`);
    assert.ok(!(x < 380 && y < 320), 'never inside the furniture column');
    helm.destroy();
  } finally {
    dom.restore();
  }
});

test('the live helm follows the current pilot and objective, then hands E to the range owner', () => {
  const dom = installHud();
  const { doc, hudRoot } = dom;
  const keys = new EventTarget();
  doc.addEventListener = keys.addEventListener.bind(keys);
  doc.removeEventListener = keys.removeEventListener.bind(keys);
  const port = { ...station(10, 1400, 200, {
    stationId: 'station_helios', collisionProxy: 'station_ring_hub', corridorBearingDeg: 135,
  }), name: 'Helios Station', radius: 90, rot: 0 };
  const other = { ...station(11, -200, 0, { stationId: 'other' }), name: port.name };
  const state = world({ stations: [port, other], extra: { state: {
    settings: { ui: {}, controls: {}, gameplay: {}, accessibility: { reducedMotion: true } },
    input: { actions: {}, pointerScreen: { active: false } },
    world: { currentSectorId: 'sector_helios_prime', scanPings: {} },
    missions: { active: [] }, story: { beatIndex: -1 },
  } } });
  const pilot = state.entities.get(1);
  Object.assign(pilot, { radius: 5, vel: { x: 60, z: 0 }, hull: 100, hullMax: 100,
    shield: 60, shieldMax: 60, data: { defId: 'hitch', weapons: [] } });
  const berth = berthAnchorFor(port, pilot);
  assert.notDeepEqual(berth, port.pos);
  const dockGoal = buildOnboardingObjectiveWaypoint({
    key: 'dock', line: taughtVerbLine(state, 'dock', 'Dock at Helios Station.'),
  }, { pos: berth, label: port.name, stationId: port.data.stationId });
  state.nav.waypoint = dockGoal;
  const bus = createBus();
  const ctx = { state, bus, helpers: { worldToScreen: (pos, out = {}) => Object.assign(out,
    { x: 640 - pos.x + pilot.pos.x, y: 360 - pos.z + pilot.pos.z, onScreen: false }) } };
  const law = doc.createElement('div');
  law.id = 'sf-sector-law';
  law.className = 'sf-law--danger';
  law.hidden = true;
  doc.body.appendChild(law);
  const courses = [], docks = [];
  bus.on('ui:setCourse', course => courses.push(course));
  bus.on('dock:docked', receipt => docks.push(receipt.stationId));
  const pressE = () => keys.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key: 'e', code: 'KeyE' }));
  let input, hud;
  try {
    input = createUiInput(ctx, { isOpen: () => false, top: () => null });
    hud = createHud(ctx);
    const step = () => {
      dom.advanceTime(60);
      state.simTime += 0.06;
      state.tick++;
      hud.frame(0.06);
    };
    const paint = () => { for (let i = 0; i < 6; i++) step(); };
    const tracker = hudRoot.querySelector('.sf-mission-tracker');
    const offer = hudRoot.querySelector('.sf-helm-offer');
    const edge = hudRoot.querySelector('.sf-objarrow');
    const distance = () => formatDistance(Math.hypot(berth.x - pilot.pos.x, berth.z - pilot.pos.z));
    paint();
    assert.equal(offer.parentNode, tracker);
    assert.match(offer.textContent, /EFly to berth/);
    assert.doesNotMatch(offer.textContent, /Helios/);
    assert.equal(tracker.querySelector('.sf-mt-compact-action').textContent, 'Dock at Helios Station');
    assert.equal(edge.style.display, 'block');
    assert.equal(edge.querySelector('.sf-objarrow__label').textContent, '');
    assert.equal(tracker.classList.contains('sf-mt--nobearing'), true);
    for (const x of [0, 278, 643]) {
      pilot.pos.x = x;
      paint();
      assert.ok(tracker.querySelector('.sf-mt-compact-readings').textContent.startsWith(distance()));
      assert.ok(edge.getAttribute('aria-label').includes(distance()));
      assert.ok(offer.getAttribute('aria-label').includes(distance()));
    }
    const old = resolveFlightGuidance(state);
    pilot.radius = 140;
    const mooring = resolveFlightGuidance(state);
    assert.notEqual(old.key, mooring.key);
    assert.deepEqual(mooring.goal.pos, berthAnchorFor(port, pilot));
    assert.notDeepEqual(mooring.goal.pos, old.goal.pos);
    pilot.radius = 5;
    state.nav.waypoint = { ...dockGoal, markerId: 'work', pos: { x: 1310, z: 209 } };
    const work = resolveFlightGuidance(state);
    assert.deepEqual(work.goal.pos, state.nav.waypoint.pos);
    assert.notEqual(work.goal, work.berth, 'a work point at the same station is not its berth');
    state.nav.waypoint = dockGoal;
    law.hidden = false;
    paint();
    assert.equal(offer.hidden, true);
    assert.equal(edge.style.display, 'none');
    law.hidden = true;
    bus.emit('hud:recallObjective');
    step();
    assert.equal(tracker.style.display, 'none');
    assert.equal(offer.parentNode, hudRoot);
    assert.equal(offer.hidden, false);
    assert.match(offer.textContent, /Helios Station/);
    assert.ok(offer.textContent.includes(distance()));
    pressE();
    assert.equal(courses.at(-1).targetEntityId, port.id);
    assert.deepEqual(courses.at(-1).pos, berth);
    navigation._onSetCourse.call(ctx, courses.at(-1));
    bus.emit('hud:recallObjective');
    paint();
    assert.equal(offer.hidden, true, 'the course owns the approach');
    assert.equal(hudRoot.querySelector('.sf-helm-lane').getAttribute('hidden'), null);
    assert.doesNotMatch(hudRoot.querySelector('.sf-helm-mode').textContent, /Helios/);
    assert.ok(edge.getAttribute('aria-label').includes(distance()));
    assert.equal(Number(hudRoot.querySelector('.sf-helm-lane__berth').getAttribute('cx')),
      Math.round(640 - berth.x + pilot.pos.x));
    state.nav.autopilot.active = false;
    bus.emit('nav:autopilot', state.nav.autopilot);
    state.player.targetId = other.id;
    paint();
    assert.equal(offer.parentNode, hudRoot, 'same name, different berth');
    for (const click of offer._listeners.get('click')) click();
    assert.equal(courses.at(-1).targetEntityId, other.id, 'the touch action uses the same selection');
    state.player.targetId = null;
    state.nav.waypoint = { ...dockGoal, stationId: 'other', pos: other.pos };
    paint();
    assert.equal(offer.parentNode, tracker);
    assert.ok(offer.getAttribute('aria-label').includes(formatDistance(pilot.pos.x - other.pos.x)));
    state.nav.waypoint = dockGoal;
    hudRoot.hidden = true;
    paint();
    assert.equal(offer.parentNode, doc.body);
    assert.equal(offer.hidden, false);
    hudRoot.hidden = false;
    pilot.pos = { ...berth };
    paint();
    assert.equal(resolveDockRange(state).stationId, null, 'speed gate still closed');
    assert.equal(offer.hidden, false);
    pilot.vel.x = 0;
    const range = resolveDockRange(state);
    assert.equal(range.station, port);
    bus.emit('dock:range', { stationId: range.stationId, shipId: pilot.id, inRange: true });
    paint();
    assert.equal(offer.hidden, true);
    assert.equal(edge.style.display, 'none');
    pressE();
    assert.deepEqual(docks, [port.data.stationId]);
    assert.equal(courses.length, 2, 'no third course when the station owns E');
  } finally {
    hud?.destroy();
    input?.dispose();
    dom.restore();
  }
});

test('a pilot running home on a damaged hull is still offered the berth', () => {
  const st = station(10, 2600, -1900, { stationId: 'station_helios' });
  const state = world({ stations: [st] });
  const hull = state.entities.get(state.playerId);
  hull.hull = 8;
  hull.hullMax = 100;
  assert.ok(resolveBerthOffer(state, { fight: false }), 'E still flies there, and the touch button is how');
});

test('a chosen berth destination keeps its berth button and edge arrow through a hull-hit fight', () => {
  // The live HUD attention word must flip to 'fight' on a real hull hit, not a hand-set attribute.
  const dom = installHud();
  const { doc, hudRoot } = dom;
  const port = { ...station(10, 1400, 200, { stationId: 'station_helios' }), name: 'Helios Station' };
  const state = world({ stations: [port], extra: { state: {
    settings: { ui: {}, controls: {}, gameplay: {}, accessibility: { reducedMotion: true } },
    input: { actions: {}, pointerScreen: { active: false } },
    world: { currentSectorId: 'sector_helios_prime', scanPings: {} },
    missions: { active: [] }, story: { beatIndex: -1 },
  } } });
  const pilot = state.entities.get(1);
  Object.assign(pilot, { radius: 5, vel: { x: 60, z: 0 }, hull: 100, hullMax: 100,
    shield: 60, shieldMax: 60, data: { defId: 'hitch', weapons: [] } });
  state.nav.waypoint = {
    kind: 'local', label: port.name, reason: 'Dock at Helios Station.',
    stationId: 'station_helios', pos: { x: port.pos.x, z: port.pos.z },
  };
  const bus = createBus();
  const ctx = { state, bus, helpers: { worldToScreen: (pos, out = {}) => Object.assign(out,
    { x: 640 - pos.x + pilot.pos.x, y: 360 - pos.z + pilot.pos.z, onScreen: false }) } };
  let hud;
  try {
    hud = createHud(ctx);
    const tracker = hudRoot.querySelector('.sf-mission-tracker');
    const offer = hudRoot.querySelector('.sf-helm-offer');
    const edge = hudRoot.querySelector('.sf-objarrow');
    const step = () => {
      dom.advanceTime(60);
      state.simTime += 0.06;
      state.tick++;
      hud.frame(0.06);
    };
    const paint = () => { for (let i = 0; i < 6; i++) step(); };
    paint();
    assert.notEqual(hudRoot.getAttribute('data-hud-attention'), 'fight');
    assert.equal(offer.hidden, false, 'the chosen berth is offered before the hit');
    assert.equal(edge.style.display, 'block', 'the chosen destination shows its arrow before the hit');
    assert.ok(tracker, 'the live HUD mounts the mission tracker');
    bus.emit('combat:damage', { targetId: state.playerId, attackerId: 99, hullDamage: 4, damage: 4 });
    paint();
    assert.equal(hudRoot.getAttribute('data-hud-attention'), 'fight',
      'a real hull hit puts the HUD attention into fight for the hit window');
    assert.equal(state.player.targetId, null, 'the destination was chosen by waypoint, not a target lock');
    assert.equal(offer.hidden, false, 'the chosen berth button stays on the glass through the fight');
    assert.equal(edge.style.display, 'block', 'the chosen destination keeps its edge arrow through the fight');
  } finally {
    hud?.destroy();
    dom.restore();
  }
});

test('the pose refresh follows a moving target without rebuilding the guidance view', () => {
  const runner = { id: 20, type: 'ship', alive: true, pos: { x: 400, z: 100 }, vel: { x: 0, z: 0 }, occupantGeneration: 3 };
  const st = station(10, 3000, 0);
  const state = world({
    stations: [st],
    extra: { state: { nav: { autopilot: null, waypoint: {
      kind: 'local', label: 'Marked runner', reason: 'Intercept the marked runner',
      pos: { x: runner.pos.x, z: runner.pos.z },
      presentationEntityId: runner.id, presentationEntityGeneration: runner.occupantGeneration,
    } } } },
  });
  state.entities.set(runner.id, runner);
  state.entityList.push(runner);
  const pilot = state.entities.get(state.playerId);
  pilot.vel = { x: 60, z: 0 };
  const view = resolveFlightGuidance(state);
  assert.equal(view.goal?.station, null, 'the objective is a live contact, not a station');
  const goal = view.goal;
  const goalPos = goal.pos;
  const travel = goal.travel;
  const beforeDistance = travel.distanceText;
  const beforeEta = travel.etaText;
  runner.pos.x = 2800;
  runner.pos.z = -1400;
  refreshFlightPose(view, pilot);
  assert.deepEqual(goalPos, { x: 2800, z: -1400 }, 'goal.pos follows the live target, not the authored fix');
  assert.equal(goal.pos, goalPos, 'the resolved point is updated in place');
  assert.equal(goal.travel, travel, 'the travel readout is updated in place');
  assert.equal(travel.distanceWu, Math.hypot(2800 - pilot.pos.x, -1400 - pilot.pos.z));
  assert.notEqual(travel.distanceText, beforeDistance, 'distance is measured to the live target');
  assert.notEqual(travel.etaText, beforeEta, 'ETA is measured to the live target');
});
