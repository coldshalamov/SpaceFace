import test from 'node:test';
import assert from 'node:assert/strict';

import { travelLanes } from '../src/systems/travelLanes.js';
import { onboarding } from '../src/systems/onboarding.js';
import { TRAVEL_FLAGS } from '../src/data/featureFlags.js';
import { LANE_HELIOS_CERES, buildLaneGeometry } from '../src/data/travelLaneRoutes.js';
import { SECTORS } from '../src/data/sectors.js';
import { ENCOUNTERS } from '../src/data/encounters/index.generated.js';
import { planAuthoredEncounterItem } from '../src/data/encounters/planning.js';
import { sectorMembershipAtGlobal } from '../src/data/sectorCoordinates.js';

const GEOMETRY = buildLaneGeometry(LANE_HELIOS_CERES);
const DEAD = GEOMETRY.segments.find((segment) => segment.disrupted);

function makeBus() {
  const handlers = new Map();
  const events = [];
  return {
    handlers,
    events,
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(fn);
      return () => {};
    },
    emit(name, payload) {
      events.push({ name, payload });
      for (const fn of handlers.get(name) || []) fn(payload);
    },
  };
}

function laneState(pos) {
  const player = {
    id: 1,
    pos: { x: pos.x, z: pos.z },
    vel: { x: 0, z: 0 },
    rot: 0,
    angVel: 0,
    mass: 1000,
    inertia: 1000,
    propulsion: { id: 'drive_reaction_m' },
  };
  return {
    playerId: 1,
    simTime: 100,
    entities: new Map([[1, player]]),
    player: {},
    input: { travelDrive: { state: 'engaged', cap: 0 } },
    world: { currentSectorId: 'sector_helios_prime' },
  };
}

function withTravelFlags(fn) {
  const priorBoost = TRAVEL_FLAGS.laneBoost;
  const priorBurn = TRAVEL_FLAGS.travelBurn;
  TRAVEL_FLAGS.laneBoost = true;
  TRAVEL_FLAGS.travelBurn = true;
  try { return fn(); } finally {
    TRAVEL_FLAGS.laneBoost = priorBoost;
    TRAVEL_FLAGS.travelBurn = priorBurn;
  }
}

test('the first freight lane dead segment requests the small mass-lesson ambush once', () => {
  withTravelFlags(() => {
    const at = {
      x: DEAD.midpoint.x,
      z: DEAD.midpoint.z,
    };
    const state = laneState(at);
    const bus = makeBus();
    const calls = [];
    const sys = Object.create(travelLanes);
    sys.init({
      state,
      bus,
      helpers: { spawnEntity(spec) { return { id: 99, ...spec, pos: { ...spec.pos } }; } },
      registry: {
        get(name) {
          return name === 'encounterDirector' ? {
            requestAuthoredEncounter(payload) {
              calls.push(payload);
              return { ok: true, encounterId: payload.encounterId };
            },
          } : null;
        },
      },
    });

    sys.update(1 / 60, state);
    sys.update(1 / 60, state);

    assert.equal(calls.length, 1, 'the dead beacon requests one ambush, not one per tick');
    assert.equal(calls[0].shapeId, 'first_haul_ambush');
    assert.equal(calls[0].sectorId, 'sector_helios_prime');
    assert.equal(calls[0].zoneType, 'ambush_lane');
    assert.equal(calls[0].threat, 0, 'the teaching fight stays below the generic lane threat band');
    assert.deepEqual(calls[0].anchor, { x: DEAD.midpoint.x, z: DEAD.midpoint.z });
    assert.equal(state.travelLanes.laneId, 'lane_helios_ceres');
    assert.equal(state.travelLanes.disrupted, true);
  });
});

test('the dead segment is anchored inside Helios beside real asteroid mass', () => {
  assert.equal(sectorMembershipAtGlobal(DEAD.midpoint), 'sector_helios_prime');
  const helios = SECTORS.find((sector) => sector.id === 'sector_helios_prime');
  const field = helios.fields.find((row) => row.id === 'f_helios_gate_shadow');
  assert.ok(field, 'the lane shadow has a real asteroid field, not only copy about rocks');
  const dist = Math.hypot(field.center.x - DEAD.midpoint.x, field.center.z - DEAD.midpoint.z);
  assert.ok(dist < field.clusterRadius + 180,
    `rock mass is at the ambush anchor (${dist.toFixed(1)} WU)`);
});

test('the authored plan is two or three light wasps at the lane anchor, never a heavy anchor hull', () => {
  const payload = {
    shapeId: 'first_haul_ambush',
    encounterId: 'lane_ambush_lane_helios_ceres_1',
    sectorId: 'sector_helios_prime',
    anchor: { x: DEAD.midpoint.x, z: DEAD.midpoint.z },
    zoneId: 'lane_helios_ceres_seg1',
    zoneName: 'Helios–Ceres Ore Run — dead segment 1',
    zoneType: 'ambush_lane',
    zoneRadius: GEOMETRY.radiusWU,
    threat: 0,
    force: true,
    data: {},
  };
  const planned = planAuthoredEncounterItem({
    state: { meta: { seed: 1 }, simTime: 100 },
    payload,
    playerPos: payload.anchor,
    encounters: ENCOUNTERS,
  });
  assert.ok(planned && planned.item, 'the authored request resolves to a spawnable plan');
  assert.ok(planned.item.ships.length >= 2 && planned.item.ships.length <= 3);
  assert.ok(planned.item.ships.every((ship) => ship.archetype === 'wasp_swarmer'));
  assert.ok(planned.item.ships.every((ship) => ship.level <= 3), 'starter-fight levels stay light');
  assert.equal(planned.item.terrain, 'lee');
  assert.equal(planned.item.bark, 'first_haul_ambush_tele');
  for (const ship of planned.item.ships) {
    assert.ok(Math.hypot(ship.pos.x - payload.anchor.x, ship.pos.z - payload.anchor.z) <= GEOMETRY.radiusWU + 1,
      'the pack springs in the lane shadow');
  }
});

function fakeDom() {
  class FakeClassList {
    constructor() { this.values = new Set(); }
    add(...values) { values.forEach((value) => this.values.add(value)); }
    remove(...values) { values.forEach((value) => this.values.delete(value)); }
    toggle(value, force) {
      if (force === undefined ? !this.values.has(value) : force) this.values.add(value);
      else this.values.delete(value);
    }
    contains(value) { return this.values.has(value); }
  }
  class FakeElement {
    constructor(document, tagName) {
      this.ownerDocument = document;
      this.tagName = String(tagName).toUpperCase();
      this.children = [];
      this.attributes = new Map();
      this.classList = new FakeClassList();
      this.className = '';
      this.style = {};
      this.textContent = '';
      this.id = '';
      this.innerHTML = '';
    }
    appendChild(child) { this.children.push(child); return child; }
    setAttribute(name, value) { this.attributes.set(name, String(value)); }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    addEventListener() {}
    removeEventListener() {}
    querySelector() { return null; }
    querySelectorAll() { return []; }
  }
  class FakeDocument {
    constructor() { this.head = new FakeElement(this, 'head'); this.body = new FakeElement(this, 'body'); }
    createElement(tagName) { return new FakeElement(this, tagName); }
    getElementById() { return null; }
  }
  return new FakeDocument();
}

test('the ambush telegraph teaches the mass answer once and persists it in player hints', () => {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  globalThis.document = fakeDom();
  globalThis.window = { innerWidth: 1280, innerHeight: 720, addEventListener() {}, removeEventListener() {} };
  const bus = makeBus();
  const state = {
    playerId: 1,
    tick: 0,
    simTime: 0,
    entities: new Map([[1, { id: 1, alive: true }]]),
    entityList: [],
    player: { hints: {}, flags: {} },
    settings: {},
  };
  const system = Object.create(onboarding);
  try {
    system.init({ state, bus, helpers: {} });
    const fire = () => bus.emit('encounter:telegraph', {
      kind: 'first_haul_ambush',
      encounterId: 'lane_ambush_lane_helios_ceres_1',
    });
    fire();
    fire();
    const hints = bus.events.filter((event) => event.name === 'hud:firstUse');
    assert.equal(hints.length, 1, 'the lesson is spoken once even if the telegraph repeats');
    assert.equal(hints[0].payload.verbId, 'firstHaulMassAmbush');
    assert.match(hints[0].payload.text, /Latch one|loose rock/i);
    assert.equal(state.player.hints.firstHaulMassAmbush, true);
  } finally {
    try { system.destroy(); } catch {}
    globalThis.document = previousDocument;
    globalThis.window = previousWindow;
  }
});
