import test from 'node:test';
import assert from 'node:assert/strict';
import { isThrowableRock } from '../src/systems/masslineThrow.js';

import { travelLanes } from '../src/systems/travelLanes.js';
import { onboarding } from '../src/systems/onboarding.js';
import { terrainAnchors } from '../src/systems/terrainAnchors.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { ENCOUNTER_SCRIPTS } from '../src/systems/encounterScripts.js';
import { pirateDisengage } from '../src/systems/pirateDisengage.js';
import { TRAVEL_FLAGS, MASSLINE2_FLAGS } from '../src/data/featureFlags.js';
import { LANE_HELIOS_CERES, buildLaneGeometry } from '../src/data/travelLaneRoutes.js';
import { SECTORS } from '../src/data/sectors.js';
import { ENCOUNTERS } from '../src/data/encounters/index.generated.js';
import { planAuthoredEncounterItem } from '../src/data/encounters/planning.js';
import { sectorMembershipAtGlobal } from '../src/data/sectorCoordinates.js';
import { hash32, mulberry32 } from '../src/core/rng.js';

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

test('the first freight lane arms its ambush approach before the dead segment', () => {
  withTravelFlags(() => {
    // Segment 0, 1100 WU along the lane: inside the corridor, 1460 WU short of the dead
    // segment's midpoint. The generic lane arm radius (2400) covers it; the first haul lane must
    // publish the same approach tell or the squad's decode gets no runway on the ordinary road.
    const along = 1100;
    const at = {
      x: GEOMETRY.from.x + GEOMETRY.axis.x * along,
      z: GEOMETRY.from.z + GEOMETRY.axis.z * along,
    };
    const state = laneState(at);
    const bus = makeBus();
    const sys = Object.create(travelLanes);
    sys.init({
      state,
      bus,
      helpers: { spawnEntity(spec) { return { id: 99, ...spec, pos: { ...spec.pos } }; } },
      registry: { get() { return null; } },
    });

    sys.update(1 / 60, state);

    const armed = bus.events.filter((event) => event.name === 'lane:ambushArmed');
    assert.equal(armed.length, 1, 'the first haul lane publishes one approach arm');
    assert.equal(armed[0].payload.laneId, 'lane_helios_ceres');
    assert.equal(armed[0].payload.shapeId, 'first_haul_ambush');
    assert.equal(armed[0].payload.zoneType, 'ambush_lane');
    assert.deepEqual(armed[0].payload.anchor, { x: DEAD.midpoint.x, z: DEAD.midpoint.z });
    assert.ok(armed[0].payload.zoneRadius > 0);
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

test('the authored plan is three or four light wasps at the lane anchor, never a heavy anchor hull', () => {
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
  assert.ok(planned.item.ships.length >= 3 && planned.item.ships.length <= 4,
    "the first-haul teaching fight fields at least three attackers so the road's lesson reads");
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

test('driving the last first-haul Wasp off with Massline clears the lane', () => {
  const state = laneState(DEAD.midpoint);
  state.meta = { seed: 73311 };
  state.entityList = [...state.entities.values()];
  const bus = makeBus();
  const director = Object.create(encounterDirector);
  const morale = Object.create(pirateDisengage);
  director.init({ state, bus, helpers: {
    spawnEntity(spec) {
      const entity = { ...spec, id: state.entities.size + 1, alive: true };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  } });
  morale.init({ state, bus });
  const encounterId = 'lane_ambush_lane_helios_ceres_1';
  assert.equal(director.requestAuthoredEncounter({
    encounterId, shapeId: 'first_haul_ambush', sectorId: state.world.currentSectorId,
    anchor: DEAD.midpoint, zoneType: 'ambush_lane', threat: 0, force: true,
  }).ok, true);
  const dir = state.encounterDirector;
  const live = dir.live[encounterId];
  const tickEncounter = () => director._tickLive(dir, state, state.simTime);
  const resolutions = () => bus.events.filter(({ name }) => name === 'encounter:resolved');
  state.simTime = live.data.springAt;
  tickEncounter();
  assert.equal(live.phase, 'conflict');

  const [survivor, ...defeated] = director.entsOf(live);
  for (const entity of defeated) entity.alive = false;
  const standDown = { squadId: encounterId, memberIds: [survivor.id], reason: 'massline-tumbled', outcome: 'fled' };
  bus.emit('pirateDisengage:triggered', { ...standDown, reason: 'lawful-patrol-nearby' });
  bus.emit('pirateDisengage:triggered', { ...standDown, squadId: 'another-squad' });
  bus.emit('pirateDisengage:triggered', { ...standDown, memberIds: [defeated[0].id] });
  tickEncounter();
  assert.equal(resolutions().length, 0);

  const priorMassline = MASSLINE2_FLAGS.enabled;
  const priorTumble = MASSLINE2_FLAGS.tumble;
  MASSLINE2_FLAGS.enabled = true;
  MASSLINE2_FLAGS.tumble = true;
  const beforeMorale = bus.events.length;
  try {
    survivor.hull = survivor.hullMax * 0.7;
    survivor.data.tumbledAt = state.simTime;
    morale.update(1 / 60, state);
    state.simTime += 1;
    morale.update(1 / 60, state);
  } finally {
    MASSLINE2_FLAGS.enabled = priorMassline;
    MASSLINE2_FLAGS.tumble = priorTumble;
  }
  const retreat = bus.events.slice(beforeMorale).find(({ name }) => name === 'pirateDisengage:triggered');
  assert.ok(retreat, 'the real morale owner publishes the stand-down');
  assert.deepEqual(retreat.payload, { ...standDown, patrolId: null, t: state.simTime });
  assert.equal(survivor.data.ai.pirateDisengaged, true);
  assert.equal(resolutions().length, 0, 'the stand-down publishes before the encounter closes');

  tickEncounter();
  tickEncounter();
  assert.deepEqual(resolutions().map(({ payload }) => [payload.encounterId, payload.outcome]), [[encounterId, 'cleared']]);
  assert.equal(state.story.depthProgramEncounters.completed.first_haul_ambush.outcome, 'cleared');
  assert.equal(survivor.alive, true, 'the surviving Wasp gets to flee');
});

test('the first haul speaks its own teaching line, not the generic ambush bark', () => {
  const said = [];
  const live = {
    id: 'lane_ambush_lane_helios_ceres_1',
    shapeId: 'first_haul_ambush',
    shape: {
      id: 'first_haul_ambush',
      bark: 'first_haul_ambush_tele',
      springBark: null,
      claimVictim: null,
      shape: { situation: 'ambush', place: ['ambush_lane'], twist: 'none', actor: 'faction_reach' },
    },
    plan: { ships: [{ archetype: 'wasp_swarmer', pos: { x: 0, z: 0 } }], zoneType: 'ambush_lane' },
    data: {},
    vars: {},
    phase: 'offer',
    ids: [],
    roles: {},
    factionId: 'faction_reach',
    lastBarkAt: -999,
    primarySaid: false,
    deadlineAt: 0,
  };
  const d = {
    now: () => 10,
    spawnShips: () => [1],
    setPassive: () => {},
    say: (l, channel, bark, vars, o) => { said.push({ channel, bark, primary: !!(o && o.primary) }); return true; },
    aliveCount: () => 1,
    minDist2ToSquad: () => 0,
    playerNearZone: () => false,
    emit: () => {},
    stream: () => mulberry32(1),
  };
  const state = {
    simTime: 10,
    entities: new Map(),
    player: { id: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } },
    meta: { seed: 1 },
    encounterDirector: {},
  };
  ENCOUNTER_SCRIPTS.ambush.fire(d, live, state);
  assert.equal(said.length, 1, 'the telegraph says one primary line');
  assert.equal(said[0].bark, 'first_haul_ambush_tele',
    'the first haul uses the line authored for it ("Light hulls are mass"), not the generic lane bark');
  assert.equal(said[0].primary, true);

  // A shape whose authored bark id has no line must still speak the generic ambush bark, not go
  // silent. This is the guard the first-haul fix needs: the bark table is not a guarantee.
  said.length = 0;
  const unresolved = { ...live, primarySaid: false, lastBarkAt: -999,
    shape: { ...live.shape, bark: 'attack' } };
  ENCOUNTER_SCRIPTS.ambush.fire(d, unresolved, state);
  assert.equal(said.length, 1);
  assert.equal(said[0].bark, 'ambush_tele', 'an unresolvable authored bark falls back to the lane bark');
});

test('the first haul furnishes three throwable loose rocks in the lane shadow', () => {
  const bus = makeBus();
  const entities = new Map();
  const entityList = [];
  let nextId = 100;
  const spawnEntity = (spec) => {
    const ent = {
      id: nextId++,
      type: spec.type,
      pos: { ...spec.pos },
      vel: { x: 0, z: 0 },
      radius: spec.radius,
      mass: spec.mass,
      hull: spec.hull,
      hullMax: spec.hullMax,
      collides: true,
      data: { ...(spec.data || {}) },
      physicsBody: spec.physicsBody ? { ...spec.physicsBody } : undefined,
    };
    entities.set(ent.id, ent);
    entityList.push(ent);
    return ent;
  };
  // One real field rock already in the shadow: the fix must arm it, not ignore it.
  const existing = spawnEntity({
    type: 'asteroid', pos: { x: 60, z: 20 }, radius: 6.5, mass: 460,
    hull: 400, hullMax: 400, data: { typeId: 'ast_common_rock', size: 6.5, fieldId: 'f_helios_gate_shadow' },
  });
  const state = {
    simTime: 100,
    meta: { seed: 4242 },
    entities,
    entityList,
    world: { currentSectorId: 'sector_helios_prime' },
  };
  const system = Object.create(terrainAnchors);
  system.init({ state, bus, helpers: { spawnEntity, hash32, mulberry32 }, registry: { get: () => null } });
  const priorEnabled = MASSLINE2_FLAGS.enabled;
  const priorAnchors = MASSLINE2_FLAGS.terrainAnchors;
  MASSLINE2_FLAGS.enabled = true;
  MASSLINE2_FLAGS.terrainAnchors = true;
  try {
    system._onTelegraph({
      encounterId: 'lane_ambush_lane_helios_ceres_1',
      kind: 'first_haul_ambush',
      pos: { x: 0, z: 0 },
      zoneRadius: 512,
      teaching: {
        armLooseRocksWithinWU: 250,
        throwableRocks: { min: 3, radiusWU: 220, size: [8, 10], mass: 220 },
      },
    });
    const inReach = entityList.filter((e) => e.type === 'asteroid'
      && Math.hypot(e.pos.x, e.pos.z) <= 250);
    const throwable = inReach.filter((e) => isThrowableRock(e));
    assert.ok(throwable.length >= 3,
      `the fight must offer at least three throwable rocks in reach (found ${throwable.length})`);
    assert.ok(isThrowableRock(existing), 'an existing field rock in the shadow is light enough to throw');
    const pocketRocks = throwable.filter((e) => e !== existing);
    assert.ok(pocketRocks.length >= 2, 'the shortfall is filled with authored loose rocks');
    assert.ok(pocketRocks.every((e) => !(e.mass > 300)), 'the pocket is light enough to throw, not another cover anchor');
  } finally {
    MASSLINE2_FLAGS.enabled = priorEnabled;
    MASSLINE2_FLAGS.terrainAnchors = priorAnchors;
    system.destroy();
  }
});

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
    assert.equal(hints[0].payload.text, 'Latch a raider or a loose rock. Whip it into the pack.');
    assert.equal(state.player.hints.firstHaulMassAmbush, true);
  } finally {
    try { system.destroy(); } catch {}
    globalThis.document = previousDocument;
    globalThis.window = previousWindow;
  }
});


test('the first-haul receipt tells the truth for either clear route', async () => {
  const { default: firstHaul } = await import('../src/data/encounters/587-first-haul-ambush.js');
  assert.equal(firstHaul.receipts?.cleared, 'AMBUSH BROKEN — no Wasp is left fighting.');
  assert.equal(firstHaul.receipts?.escaped, undefined,
    'the family escaped line is not overwritten; only the formerly false destroyed line is');
});
