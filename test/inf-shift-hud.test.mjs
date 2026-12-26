// SHIFT-15 (Reserve) + SHIFT-58 (Arrival) through the live HUD producer.
// Fuel: a real createHud mount driven across the reserve edge (the fb-fuel-voice
// crossing/rearm shape) — the standing pill and the spoken one-shot must name the
// nearest already-known refuel berth from the live entityIndex station lanes
// intersected with authored 'refuel' sector services, and stay bare when none is known.
// Roster: the keyed contact rows from hud-contact-roster-keyed-rows — a contact docked
// at the player's own berth drops its distance suffix (visible and spoken) even at an
// unchanged range, and undocking brings the reading back.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createHud } from '../src/ui/hud.js';
import { installDom } from './helpers/hud-fake-dom.mjs';

function ship(id, team, x, callsign, vel = { x: 0, z: 0 }) {
  return {
    id, type: 'ship', alive: true, team, factionId: team === 3 ? 'faction_vael' : null,
    pos: { x, y: 0, z: 0 }, vel, radius: 12,
    hull: 100, hullMax: 100, shield: 30, shieldMax: 30, armorHp: 20, armorMax: 20,
    data: { callsign, ai: { lawful: false }, weapons: [] },
  };
}

function stationEntity(stationId, x, alive = true) {
  return {
    id: `ent_${stationId}`, type: 'station', alive,
    pos: { x, y: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 40,
    data: { stationId },
  };
}

function mountFixture({ stations = [], contacts = [], targetId = null } = {}) {
  const dom = installDom({ advanceClock: true });
  const doc = dom.doc;
  const aimReticle = doc.createElement('div');
  aimReticle.id = 'aim-reticle';
  aimReticle.appendChild(doc.createElement('svg'));
  doc.body.appendChild(aimReticle);
  const alertsRoot = doc.createElement('div');
  alertsRoot.id = 'alerts';
  doc.body.appendChild(alertsRoot);

  const player = ship('player', 1, 0, 'Player');
  player.hull = player.hullMax = 140;
  player.shield = player.shieldMax = 55;
  player.armorHp = player.armorMax = 30;
  player.energy = player.energyMax = 80;
  player.fuel = player.fuelMax = 100;
  player.maxSpeed = 140;
  player.data.defId = 'hitch';

  const entityList = [player, ...contacts, ...stations];
  const state = {
    mode: 'flight', playerId: player.id,
    entities: new Map(entityList.map((e) => [e.id, e])), entityList,
    entityIndex: {
      __spacefaceEntityIndexV1: true, ready: true, version: 1,
      stations, dockStations: [], shipLike: [player, ...contacts], wrecks: [],
    },
    player: {
      targetId, credits: 0,
      cargo: { items: {}, usedVolume: 0, capVolume: 40 },
      weaponRange: 900, heat: 0,
    },
    settings: {
      ui: { overviewOpen: false },
      video: { motionReduce: false, flashReduce: false },
      accessibility: { colorblindMode: 'none', reducedMotion: true, reducedFlash: true },
      gameplay: {}, controls: {}, audio: {}, graphics: {},
    },
    ui: { radarRange: 4000, trackedMissionId: null, docked: false, dockedStationId: null },
    input: { actions: {}, autoFire: false },
    missions: { active: [] }, story: { beatIndex: -1 }, nav: {},
    world: { currentSectorId: 'helios', scanPings: {} },
    fuel: { current: 100, max: 100 },
    simTime: 0, tick: 0,
  };
  const bus = createBus();
  const raises = [];
  const clears = [];
  const alertEmits = [];
  bus.on('alert', (payload) => alertEmits.push(payload));
  const alerts = {
    raise(rec) { raises.push({ ...rec }); },
    clear(key) { clears.push(key); },
    tick() {},
  };
  const hud = createHud({
    state, bus,
    helpers: { worldToScreen: () => ({ x: 960, y: 540, onScreen: true }) },
  }, alerts);

  const fx = {
    dom, doc, hud, state, bus, player, raises, clears, alertEmits,
    lowFuelRaises() { return raises.filter((r) => r.key === 'low-fuel'); },
    fuelSpeaks() { return alertEmits.filter((r) => r.key === 'fuel-low'); },
    step(frames = 1, fps = 60) {
      for (let i = 0; i < frames; i++) {
        dom.advanceTime(1000 / fps);
        state.simTime += 1 / fps;
        state.tick += 1;
        for (const c of contacts) {
          c.pos.x += (c.vel?.x || 0) / fps;
          c.pos.z += (c.vel?.z || 0) / fps;
        }
        hud.frame(1 / fps);
      }
    },
    restore() {
      hud.destroy();
      dom.restore();
    },
  };
  return fx;
}

function rowByName(fx, name) {
  const rows = fx.doc.querySelectorAll('.sf-overview-row');
  return rows.find((row) => row.querySelector('.sf-overview-row__name')?.textContent === name) || null;
}

function distElOf(row) {
  // right cluster order: state word, tier segments, distance, speed.
  return row.querySelector('.sf-overview-row__right').children[2];
}

test('SHIFT-15: the reserve crossing names the nearest known refuel berth, once', () => {
  const beltOut = stationEntity('station_beltout', 100);        // authored services: no 'refuel'
  const ceres = stationEntity('station_ceres', 500);            // authored 'refuel', nearer refuel berth
  const helios = stationEntity('station_helios', 2000);         // authored 'refuel', farther
  const deadCoalition = stationEntity('station_coalition', 50, false); // 'refuel' but not alive
  const fx = mountFixture({ stations: [beltOut, ceres, helios, deadCoalition] });
  try {
    fx.step(3); // armed baseline above reserve: silent
    assert.equal(fx.lowFuelRaises().length, 0);
    assert.equal(fx.fuelSpeaks().length, 0);

    fx.state.fuel.current = 20; // crossing under the 25% reserve
    fx.step(3);
    assert.deepEqual(fx.lowFuelRaises().map((r) => r.text), ['FUEL LOW · Ceres Refinery'],
      'the pill names the nearest live refuel berth, skipping the nearer non-refuel and dead stations');
    assert.deepEqual(fx.fuelSpeaks().map((r) => r.text), ['FUEL LOW · Ceres Refinery'],
      'the spoken crossing carries the same named warning, exactly once while staying low');

    // The nearest known berth changes while low: the standing pill follows it.
    ceres.pos.x = 5000;
    helios.pos.x = 800;
    fx.step(2);
    assert.equal(fx.lowFuelRaises().at(-1).text, 'FUEL LOW · Helios Station',
      'a nearer refuel berth takes over the standing warning');
    assert.equal(fx.fuelSpeaks().length, 1, 'following the berth does not re-speak the crossing');

    // Refuel clears and rearms: the next crossing speaks again with the live nearest.
    fx.state.fuel.current = 80;
    fx.step(2);
    assert.ok(fx.clears.includes('low-fuel'), 'refuelling clears the standing pill');
    fx.state.fuel.current = 10;
    fx.step(2);
    assert.equal(fx.fuelSpeaks().length, 2, 'a fresh crossing after refuel speaks again');
    assert.equal(fx.fuelSpeaks().at(-1).text, 'FUEL LOW · Helios Station');
  } finally {
    fx.restore();
  }
});

test('SHIFT-15: with no known refuel berth the bare FUEL LOW fallback stands', () => {
  const beltOut = stationEntity('station_beltout', 100); // known station, but no 'refuel' service
  const fx = mountFixture({ stations: [beltOut] });
  try {
    fx.step(3);
    fx.state.fuel.current = 20;
    fx.step(3);
    assert.deepEqual(fx.lowFuelRaises().map((r) => r.text), ['FUEL LOW'],
      'no known refuel berth: the empty-route fallback is the bare warning');
    assert.deepEqual(fx.fuelSpeaks().map((r) => r.text), ['FUEL LOW']);
  } finally {
    fx.restore();
  }
});

test('SHIFT-58: a contact docked at the player berth drops its distance suffix', () => {
  const berthmate = ship('berthmate', 1, 300, 'Berth Mate');
  // 8a985e58d4: the target panel owns the locked subject, so the roster row is
  // exercised via a pinned overview with no lock instead of a locked target.
  const fx = mountFixture({ contacts: [berthmate] });
  fx.state.settings.ui.overviewOpen = true;
  try {
    fx.step(24);
    const row = rowByName(fx, 'Berth Mate');
    assert.ok(row, 'the roster row is mounted for the locked contact');
    const distEl = distElOf(row);
    assert.equal(distEl.textContent, '300 m', 'in flight the row reports the live range');

    // Both hulls docked at the same berth, contact stationary at the same range:
    // the suffix must go even though the numeric distance never changes.
    berthmate.flags = { docked: true };
    fx.player.flags = { docked: true };
    fx.state.ui.docked = true;
    fx.state.ui.dockedStationId = 'station_helios';
    fx.step(24);
    assert.equal(distEl.textContent, '', 'docked at the current berth: no distance suffix');
    assert.equal(distEl.getAttribute('aria-label'), null, 'the spoken distance is cleared too');
    assert.equal(distEl.title, '', 'the distance title is cleared too');

    // Undocking the contact at the same unchanged range brings the reading back.
    berthmate.flags = { docked: false };
    fx.step(24);
    assert.equal(distEl.textContent, '300 m', 'undocked: the live range returns');
    assert.equal(distEl.getAttribute('aria-label'), '300 meters');
  } finally {
    fx.restore();
  }
});

test('SHIFT-58: docked elsewhere, or player not docked, keeps the distance', () => {
  const berthmate = ship('berthmate', 1, 300, 'Berth Mate');
  const fx = mountFixture({ contacts: [berthmate] });
  fx.state.settings.ui.overviewOpen = true;
  try {
    fx.step(24);
    const row = rowByName(fx, 'Berth Mate');
    assert.ok(row, 'the roster row is mounted');
    const distEl = distElOf(row);
    assert.equal(distEl.textContent, '300 m');

    // Contact docked, player in flight: the range to that berth is real news.
    berthmate.flags = { docked: true };
    fx.step(24);
    assert.equal(distEl.textContent, '300 m',
      'a docked contact while the player flies still reports its range');

    // Both docked but at different berths: still a real range.
    fx.player.flags = { docked: true };
    fx.state.ui.docked = true;
    fx.state.ui.dockedStationId = 'station_helios';
    berthmate.data.stationId = 'station_ceres';
    fx.step(24);
    assert.equal(distEl.textContent, '300 m',
      'docked at a different berth does not drop the suffix');

    // Same berth again drops it (the berth id now agrees).
    berthmate.data.stationId = 'station_helios';
    fx.step(24);
    assert.equal(distEl.textContent, '', 'matching berth ids drop the suffix');
  } finally {
    fx.restore();
  }
});
