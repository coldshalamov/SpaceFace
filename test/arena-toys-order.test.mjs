// fh2-engine-sim-34 — arena toy pass keeps the old String(id) body order.
//
// The Lagrange throat crushes every pilot-thrown hull dwelling inside it, in
// liveArenaBodies order, and says so per hull on `combat:crushed`. The
// ids are chosen so insertion order, numeric order and lexicographic
// String(id) order all differ; two different spawn orders must both emit
// the String order ("100"<"11"<"20"<"3") — the order the old
// compareEntityIds comparator produced on every replay — proving the
// decorate-once sort changed the cost, not the sequence.
import test from 'node:test';
import assert from 'node:assert/strict';

import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { createBus } from '../src/core/eventBus.js';
import { entityListWalkCount } from '../src/core/entityQuery.js';
import { createRunState } from '../src/core/runState.js';
import { foundryEscapementToy } from '../src/data/foundryArenaPlan.js';
import { LAGRANGE_ARENA_ID, planLagrangeInstall } from '../src/systems/lagrangeCrucible.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';

const SEED = 17501;
const ANCHOR = { x: 400, z: -120 };
const DT = 1 / 60;

function makeFakeFields() {
  const live = new Map();
  return {
    name: 'fields',
    live,
    registerEnvironmental(spec) {
      const id = String(spec && spec.id != null ? spec.id : 'field');
      const record = { ...spec, id, tag: 'environmental', durationS: Infinity };
      live.set(id, record);
      return record;
    },
    registerExternal(spec) { return this.registerEnvironmental(spec); },
    unregisterExternal(id) { return live.delete(String(id)); },
    updateExternal(id, patch) {
      const record = live.get(String(id));
      if (!record || !patch) return null;
      Object.assign(record, patch);
      return record;
    },
    hasExternal(id) { return live.has(String(id)); },
  };
}

function boot() {
  const plan = planWave({ seed: SEED, arenaId: LAGRANGE_ARENA_ID, wave: 1, ruleset: 'swarm' });
  assert.notEqual(plan.ok, false, 'lagrange wave 1 must plan');
  const state = {
    run: null,
    tick: 0,
    simTime: 0,
    playerId: 1,
    nextEntityId: 2,
    entities: new Map(),
    entityList: [],
  };
  const player = {
    id: 1, type: 'ship', alive: true, team: 0,
    pos: { ...ANCHOR }, vel: { x: 0, z: 0 }, mass: 16, radius: 6,
  };
  state.entities.set(1, player);
  state.entityList.push(player);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off ? raw.off.bind(raw) : () => {},
    once: raw.once ? raw.once.bind(raw) : () => {},
    emit(event, payload) {
      emitted.push({ event, payload });
      raw.emit(event, payload);
    },
  };
  const fakeFields = makeFakeFields();
  const registry = { get: (name) => (name === 'fields' ? fakeFields : null) };
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: SEED });
  run.arenaId = LAGRANGE_ARENA_ID;
  run.phase = 'active';
  run.wave = 1;
  state.run = run;
  const system = Object.create(survivalArena);
  system.init({ state, bus, registry, helpers: {} });
  bus.emit('run:wavePlanned', { wave: 1, plan, tick: 0 });
  return { system, state, emitted };
}

function crushedOrder(insertionIds) {
  const h = boot();
  try {
    const throat = h.system._toys.find((toy) => toy.fieldKind === 'well');
    assert.ok(throat, `lagrange throat installed, toys=${JSON.stringify(h.system._toys.map((t) => t.kind))}`);
    const offsets = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    insertionIds.forEach((id, i) => {
      const [ux, uz] = offsets[i % offsets.length];
      const ship = {
        id, type: 'ship', team: 3, alive: true, data: {},
        pos: { x: throat.pos.x + ux * throat.radius, z: throat.pos.z + uz * throat.radius },
        vel: { x: -ux * 60, z: -uz * 60 }, vx: 0, vz: 0,
        mass: 16, radius: 6, hull: 300, hullMax: 300,
      };
      // In Swarm the machines only take hulls the pilot moved: give every
      // hull the same player-caused throw, exactly as a rope throw would.
      recordImpulseProvenance(ship, {
        actorId: h.state.playerId, tag: 'massline_throw', appliedTick: 0, magnitude: 960,
      });
      h.state.entities.set(id, ship);
      h.state.entityList.push(ship);
    });
    h.system._deferredFields = null;
    for (let i = 0; i < 20; i++) {
      h.system._tickToys(DT, h.state);
      h.state.tick += 1;
      h.state.simTime += DT;
    }
    const order = [];
    for (const e of h.emitted) {
      if (e.event !== 'combat:crushed') continue;
      if (!order.includes(e.payload.entityId)) order.push(e.payload.entityId);
    }
    return { order, events: h.emitted.map((e) => e.event) };
  } finally {
    h.system.destroy();
  }
}

test('throat crush order is the String(id) order for both spawn orders', () => {
  const expected = [100, 11, 20, 3];
  const first = crushedOrder([11, 3, 100, 20]);
  assert.deepEqual(first.order, expected,
    `first spawn order still delivers in the old comparator order (events: ${first.events.join(',')})`);
  const second = crushedOrder([20, 100, 3, 11]);
  assert.deepEqual(second.order, expected,
    'a different spawn order delivers the identical sequence — insertion order is not behaviour');
});

// GP01 — a projectile whose pos throws while `guard.armed`: liveProjectiles reads pos
// of every projectile row before sorting, so a tick that gathers the projectile lane
// throws here instead of silently sorting it.
function guardedShot(id, pos, vel, guard) {
  const shot = { id, type: 'projectile', alive: true, vel: { ...vel } };
  Object.defineProperty(shot, 'pos', {
    enumerable: true,
    get() {
      if (guard.armed) throw new Error(`guarded projectile ${id} lane was gathered`);
      return pos;
    },
  });
  return shot;
}

function addEntity(h, entity) {
  h.state.entities.set(entity.id, entity);
  h.state.entityList.push(entity);
  return entity;
}

test('a room with no shutter never gathers or sorts the projectile lane (guarded lane)', () => {
  const h = boot();
  const guard = { armed: true };
  try {
    assert.ok(!h.system._toys.some((toy) => toy.kind === 'shutter'),
      'the live Lagrange room carries no shutter');
    assert.ok(h.system._toys.some((toy) => toy.fieldKind === 'well'),
      'the swallowing throat is installed, so the body snapshot is still gathered');
    const shot = addEntity(h, guardedShot(9001, { x: 0, z: 0 }, { x: 10, z: 0 }, guard));
    h.system._deferredFields = null;
    const walks0 = entityListWalkCount();
    assert.doesNotThrow(() => h.system._tickToys(DT, h.state),
      'gathering projectiles would read the guarded pos and throw');
    // Exactly two counter increments, both traced by name — neither is the projectile lane:
    // (1) liveArenaBodies -> queryTypes walkInto (MAP): the body snapshot this room still needs.
    // (2) the furnace branch's first getCombatKernel -> createCombatKernel syncRoster ->
    //     activeCombatants walkInto (LIST): one-time roster sync when the kernel is created
    //     for this fixture state (pre-existing at HEAD, unrelated to projectiles).
    // A projectile gather would add a third walk and throw on the guarded pos before sorting.
    assert.equal(entityListWalkCount() - walks0, 2,
      'bodies walk + first-kernel roster sync only; the projectile lane was neither walked nor sorted');
    assert.equal(shot.alive, true);
  } finally {
    guard.armed = false;
    h.system.destroy();
  }
});

test('mixed room: roomStill transition, predictive cut, current carry, waiting ram and throat order', () => {
  const h = boot();
  const guard = { armed: true };
  try {
    // Live descriptors: shutter/current from the Lagrange planner, throat/furnace from
    // the installed room, and the authored Escapement ram (ram: true, still in its
    // first-warning calm for the whole test).
    const plan = planLagrangeInstall({
      arenaPhase: 'idle', at: { ...ANCHOR }, lane: { x: 1, z: 0 }, across: { x: 0, z: 1 },
    });
    const shutter = plan.toys.find((toy) => toy.kind === 'shutter');
    const current = plan.toys.find((toy) => toy.kind === 'current');
    const throat = h.system._toys.find((toy) => toy.fieldKind === 'well');
    const furnace = h.system._toys.find((toy) => toy.effect === 'reentry_burn');
    assert.ok(shutter && current && throat && furnace, 'live descriptors for every mixed-room toy');
    const ram = foundryEscapementToy({ ...ANCHOR });
    assert.equal(ram.ram, true, 'the Escapement descriptor is a waiting ram');
    // Current acts first and the throat crushes last: every consumer still reads the
    // snapshot taken before the loop, never a gather delayed until after a toy acts.
    h.system._toys = [current, ram, shutter, throat, furnace];

    const dir = current.dir;
    const carried = addEntity(h, {
      id: 3001, type: 'ship', team: 3, alive: true, data: {},
      pos: { x: current.center.x + dir.x * 8, z: current.center.z + dir.z * 8 },
      vel: { x: 0, z: 0 }, mass: 16, radius: 6, hull: 300, hullMax: 300,
    });
    const outsider = addEntity(h, {
      id: 3002, type: 'ship', team: 3, alive: true, data: {},
      pos: { x: current.center.x - dir.z * 400, z: current.center.z + dir.x * 400 },
      vel: { x: 0, z: 0 }, mass: 16, radius: 6, hull: 300, hullMax: 300,
    });

    // Shutter geometry exactly as the pq-175 cut test builds it.
    const seg = { x: shutter.b.x - shutter.a.x, z: shutter.b.z - shutter.a.z };
    const segLen = Math.hypot(seg.x, seg.z);
    const along = { x: seg.x / segLen, z: seg.z / segLen };
    const n = { x: -along.z, z: along.x };
    const mid = { x: (shutter.a.x + shutter.b.x) * 0.5, z: (shutter.a.z + shutter.b.z) * 0.5 };
    const shotPos = { x: mid.x + n.x * 20, z: mid.z + n.z * 20 };
    const shotVel = { x: -n.x * 80, z: -n.z * 80 };
    const crossing100 = addEntity(h, guardedShot(100, shotPos, shotVel, guard));
    const crossing20 = addEntity(h, guardedShot(20, shotPos, shotVel, guard));
    const parallel = addEntity(h, {
      id: 3003, type: 'projectile', alive: true,
      pos: { x: mid.x + along.x * (segLen * 0.5 + 60) + n.x * 20, z: mid.z + along.z * (segLen * 0.5 + 60) + n.z * 20 },
      vel: { ...shotVel },
    });

    // Throat hulls thrown in the pilot's name, spawned in reverse String(id) order.
    const throatShip = (id, ux, uz) => {
      const ship = addEntity(h, {
        id, type: 'ship', team: 3, alive: true, data: {},
        pos: { x: throat.pos.x + ux * throat.radius, z: throat.pos.z + uz * throat.radius },
        vel: { x: -ux * 60, z: -uz * 60 }, mass: 16, radius: 6, hull: 300, hullMax: 300,
      });
      recordImpulseProvenance(ship, {
        actorId: h.state.playerId, tag: 'massline_throw', appliedTick: 0, magnitude: 960,
      });
      return ship;
    };
    const ship5 = throatShip(5, 1, 0);
    const ship41 = throatShip(41, 0, 1);

    // Still room: roomStill skips shutter, current, throat and furnace this tick, so
    // neither snapshot is gathered (the armed guard would throw) and nothing publishes.
    h.system._deferredFields = [];
    const emittedBefore = h.emitted.length;
    assert.doesNotThrow(() => h.system._tickToys(DT, h.state),
      'roomStill skips every shutter, so the projectile lane must not be gathered');
    assert.equal(h.emitted.length, emittedBefore, 'a still room publishes no toy events');
    assert.equal(crossing100.alive, true, 'still shutter does not cut');
    assert.equal(crossing20.alive, true, 'still shutter does not cut');
    assert.deepEqual(carried.vel, { x: 0, z: 0 }, 'still current does not carry');
    assert.equal(ship41.hull, 300, 'still throat does not crush');
    assert.equal(ship5.hull, 300, 'still throat does not crush');

    guard.armed = false;
    h.system._deferredFields = null;
    for (let i = 0; i < 20; i++) {
      h.system._tickToys(DT, h.state);
      h.state.tick += 1;
      h.state.simTime += DT;
    }

    assert.equal(crossing100.alive, false, 'first crossing shot in String(id) order is cut by the predictive shutter');
    assert.equal(crossing20.alive, false, 'second crossing shot is cut on the same snapshot');
    assert.equal(parallel.alive, true, 'the parallel shot past the bar end passes');
    const carriedAlong = carried.vel.x * dir.x + carried.vel.z * dir.z;
    assert.ok(carriedAlong > 1, `uncovered current carries the resting body, got ${carriedAlong}`);
    assert.ok(Math.hypot(outsider.vel.x, outsider.vel.z) < 1e-6, 'outsider is not carried');
    assert.ok(carried.alive && outsider.alive && parallel.alive,
      'the waiting ram took nobody: it is still before its first surge');
    const order = [];
    for (const e of h.emitted) {
      if (e.event !== 'combat:crushed') continue;
      if (!order.includes(e.payload.entityId)) order.push(e.payload.entityId);
    }
    assert.deepEqual(order, [41, 5], 'throat crushes in the String(id) body order, not spawn order');
  } finally {
    guard.armed = false;
    h.system.destroy();
  }
});
