// plants-activation â€” the sector activation lists in plantsRuntime (lean-sim D1).
//
// A plant may declare `sectors: [...]` only when its update() opens with a pure mode/sector
// guard. The runtime then walks, per tick, the door list narrowed to the live sector. Two
// facts make that exact:
//   1. every declaration equals its plant's own guard: off the declared sectors the real update
//      returns having read nothing but mode/run/world.currentSectorId and changed nothing; on
//      them it goes past the guard;
//   2. for random sector sequences the runtime's call sequence equals the door list filtered by
//      those declarations (so, by 1, the old full list filtered by each plant's own guard),
//      including a sector change in the middle of the pass.
// The anchor-station plants share one station owner (plantStationById): 3. drives real core
// spawn/kill/sweep/retype histories and pins each plant to the live port, the dock's row and a
// stable choice, with Flag Truce alone picking the nearer of its two sides.
// A declared plant's leaving cleanup lives in its sector:exit listener, never in the skipped
// guard; the travel test drives that through the runtime hub with world.js's exit payload.

import test from 'node:test';
import assert from 'node:assert/strict';

import { plantsRuntime, FLIGHT_PLANT_STRIDE, flightPlantPhase } from '../src/systems/plants/plantsRuntime.js';
import { loadPlants } from '../src/runtime/plantRuntime.js';
import { pl151NoPapers } from '../src/systems/plants/pl151NoPapers.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { createGameState } from '../src/core/gameState.js';
import { entityIndexFresh, setEntityType } from '../src/core/entityQuery.js';
import { SECTORS } from '../src/data/sectors.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { plantStationById, syncPlantAnchor } from '../src/systems/plantEntityViews.js';
import { anselsDishPlant, ANSELS_DISH_TUNING } from '../src/systems/plants/anselsDish.js';
import { twoRopesPlant, TWO_ROPES_TUNING } from '../src/systems/plants/twoRopes.js';
import { createPl106PartsSled, PARTS_SLED_TUNING } from '../src/systems/plants/pl106PartsSled.js';
import { createPl107EmptySlot, EMPTY_SLOT_TUNING } from '../src/systems/plants/pl107EmptySlot.js';
import { createPl128TheSurge, SURGE_TUNING } from '../src/systems/plants/pl128TheSurge.js';
import { createPl130TheStamp, THE_STAMP_TUNING } from '../src/systems/plants/pl130TheStamp.js';
import { createPl178SlingshotHour, SLINGSHOT_TUNING } from '../src/systems/plants/pl178SlingshotHour.js';
import { createPl180ChalkThief, CHALK_THIEF_TUNING } from '../src/systems/plants/pl180ChalkThief.js';
import { createPl182FlagTruce, FLAG_TRUCE_TUNING } from '../src/systems/plants/pl182FlagTruce.js';
import { createPl183TheWeather, WEATHER_TUNING } from '../src/systems/plants/pl183TheWeather.js';
import { createPl199TheJug, THE_JUG_TUNING } from '../src/systems/plants/pl199TheJug.js';

const DT = 1 / 60;

function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function bootRuntime(definition = plantsRuntime) {
  const emits = [];
  const bus = createBus();
  const emit = bus.emit.bind(bus);
  bus.emit = (event, payload) => { emits.push(event); return emit(event, payload); };
  const helperCalls = [];
  const helpers = new Proxy({}, {
    get: (_t, key) => (...args) => { helperCalls.push(String(key)); return key === 'spawnEntity' ? null : undefined; },
  });
  const state = {
    mode: 'flight',
    tick: 1,
    simTime: 1,
    playerId: 1,
    run: null,
    world: { currentSectorId: 'sector_helios_prime' },
    entities: new Map(),
    entityList: [],
  };
  const rt = Object.create(definition);
  rt.init({ state, bus, helpers });
  return { rt, state, bus, emits, helperCalls };
}

test('door groups keep the unsplit listener effects, activation order and tick phases', async () => {
  function observe(definition, door) {
    const { rt, state, bus } = bootRuntime(definition);
    if (door === 'swarm') state.run = { kind: 'survival', ruleset: SWARM_RULESET };
    const calls = [];
    const originals = new Map();
    try {
      const roster = rt._plantsByDoor[door];
      for (const plant of roster) {
        originals.set(plant, plant.update);
        plant.update = dt => calls.push([state.tick, plant.name, dt]);
      }
      bus.emit('claim:moduleBuilt', { bodyId: 3, modId: 'ore' });
      const built = pl151NoPapers._modulesBuilt || 0;
      for (let i = 0; i < FLIGHT_PLANT_STRIDE * 2; i++) {
        state.tick++;
        rt.update(DT, state);
      }
      return { built, calls, order: roster.map(p => p.name) };
    } finally {
      for (const [plant, update] of originals) plant.update = update;
      rt.destroy();
    }
  }
  const title = await loadPlants();
  assert.deepEqual(title.children, plantsRuntime.children);
  for (const door of ['flight', 'swarm']) {
    const expected = observe(plantsRuntime, door);
    assert.equal(expected.built, door === 'flight' ? 1 : 0);
    assert.ok(expected.calls.length);
    assert.deepEqual(observe(await loadPlants(door), door), expected);
  }
  for (const door of ['campaign', 'adventure', 'lab']) {
    assert.deepEqual((await loadPlants(door)).children, (await loadPlants('flight')).children);
  }
});

function sectorUniverse(lists) {
  const ids = new Set(SECTORS.map((s) => s.id));
  for (const list of lists) for (const p of list) for (const id of p.sectors || []) ids.add(id);
  return [...ids, 'sector_helios_prime', 'sector_not_on_any_chart', '', undefined, null];
}

const declaredOf = (list) => list.filter((p) => Array.isArray(p.sectors) && p.sectors.length > 0);

// A shallow picture of a plant's own data: what a skipped call must leave untouched.
function plantFields(plant) {
  const out = {};
  for (const key of Object.keys(plant)) {
    if (key === 'state' || key === 'bus' || key === 'helpers' || key === 'ctx') continue;
    const v = plant[key];
    if (typeof v === 'function') continue;
    let shot;
    try { shot = JSON.stringify(v); } catch { shot = String(v); }
    out[key] = shot;
  }
  return out;
}

// A probe state that records every top-level and world read and refuses no write but logs it.
function probeState(sectorId) {
  const reads = new Set();
  const worldReads = new Set();
  const writes = [];
  const worldBase = { currentSectorId: sectorId };
  const world = new Proxy(worldBase, {
    get(t, k) { worldReads.add(String(k)); return t[k]; },
    set(t, k, v) { writes.push('world.' + String(k)); t[k] = v; return true; },
    deleteProperty(t, k) { writes.push('delete world.' + String(k)); delete t[k]; return true; },
  });
  const base = {
    mode: 'flight', run: null, world, tick: 600, simTime: 10, playerId: 1,
    entities: new Map(), entityList: [], meta: { seed: 7 },
  };
  const state = new Proxy(base, {
    get(t, k) { reads.add(String(k)); return t[k]; },
    set(t, k, v) { writes.push(String(k)); t[k] = v; return true; },
    deleteProperty(t, k) { writes.push('delete ' + String(k)); delete t[k]; return true; },
  });
  return { state, reads, worldReads, writes };
}

const GUARD_READS = new Set(['mode', 'run', 'world']);

test('every sectors declaration equals its plant\'s own opening guard', () => {
  const { rt, bus, emits, helperCalls } = bootRuntime();
  try {
    const flight = rt._plantsByDoor.flight;
    const declared = declaredOf(flight);
    assert.ok(declared.length >= 30, `batch 1 declares at least 30 plants (found ${declared.length})`);
    assert.equal(declaredOf(rt._plantsByDoor.swarm).length, 0, 'no Swarm-door plant declares sectors');
    const universe = sectorUniverse([flight]);
    for (const plant of declared) {
      assert.ok(Object.isFrozen(plant.sectors), `${plant.name}: sectors list is frozen`);
      for (const sectorId of universe) {
        const probe = probeState(sectorId);
        const before = plantFields(plant);
        const emitsBefore = emits.length;
        const helpersBefore = helperCalls.length;
        let threw = null;
        // The live host passes the same world at init and update. Some scenes
        // read the bound one, including when resolving a station or landmark.
        const bound = plant.state;
        if (bound) plant.state = probe.state;
        try { plant.update(DT, probe.state); } catch (err) { threw = err; }
        finally { if (bound) plant.state = bound; }
        const outside = [...probe.reads].filter((k) => !GUARD_READS.has(k));
        const worldOutside = [...probe.worldReads].filter((k) => k !== 'currentSectorId');
        if (plant.sectors.includes(sectorId)) {
          const went = threw || outside.length > 0 || worldOutside.length > 0 || probe.writes.length > 0
            || emits.length > emitsBefore || helperCalls.length > helpersBefore
            || JSON.stringify(plantFields(plant)) !== JSON.stringify(before);
          assert.ok(went, `${plant.name}: its guard admits declared sector ${sectorId}`);
          // Leave as the real host does before testing a different sector.
          bus.emit('sector:exit', { sectorId });
        } else {
          assert.equal(threw, null, `${plant.name}: off-sector call ${String(sectorId)} returns cleanly`);
          assert.deepEqual(outside, [], `${plant.name}: off-sector ${String(sectorId)} reads only the guard`);
          assert.deepEqual(worldOutside, [], `${plant.name}: off-sector ${String(sectorId)} reads only world.currentSectorId`);
          assert.deepEqual(probe.writes, [], `${plant.name}: off-sector ${String(sectorId)} writes nothing`);
          assert.equal(emits.length, emitsBefore, `${plant.name}: off-sector ${String(sectorId)} emits nothing`);
          assert.equal(helperCalls.length, helpersBefore, `${plant.name}: off-sector ${String(sectorId)} spawns nothing`);
          assert.deepEqual(plantFields(plant), before, `${plant.name}: off-sector ${String(sectorId)} leaves its fields alone`);
        }
      }
    }
  } finally {
    rt.destroy();
  }
});

test('the runtime walks the flight door filtered by sector, one hashed slot per tick, in order, through random sector sequences; Swarm walks every tick', () => {
  const { rt, state } = bootRuntime();
  const flight = rt._plantsByDoor.flight;
  const swarm = rt._plantsByDoor.swarm;
  const calls = [];
  const originals = new Map();
  const hooks = new Map();
  for (const plant of new Set([...flight, ...swarm])) {
    originals.set(plant, plant.update);
    plant.update = function recordedUpdate(dt, s) {
      calls.push(plant);
      const hook = hooks.get(plant);
      if (hook) hook(s);
    };
  }
  const expectedFor = (list, sectorId) => list.filter((p) => !p.sectors || p.sectors.includes(sectorId));
  // Flight plants run hashed: a tick walks only its slot's bucket of the sector list, in door order.
  const slotOf = (tick) => ((tick % FLIGHT_PLANT_STRIDE) + FLIGHT_PLANT_STRIDE) % FLIGHT_PLANT_STRIDE;
  const expectedFlight = (sectorId, tick) => expectedFor(flight, sectorId)
    .filter((p) => flightPlantPhase(p, flight.indexOf(p)) === slotOf(tick));
  try {
    // Profiler rows keep the door-list index for nameless plants, exactly as before.
    for (const door of ['flight', 'swarm']) {
      assert.deepEqual(rt._profileKeysByDoor[door],
        rt._plantsByDoor[door].map((p, i) => `plants.${p.name || i}`), `${door} profiler keys`);
    }
    const universe = sectorUniverse([flight]);
    const rng = lcg(0x5eed);
    let sectorId = 'sector_helios_prime';
    let skippedSomewhere = 0;
    for (let tick = 0; tick < 600; tick++) {
      const roll = rng();
      if (roll < 0.15) sectorId = universe[Math.floor(rng() * universe.length)];
      if (roll > 0.97) state.world = { currentSectorId: sectorId };      // a fresh world record
      else if (roll > 0.955) state.world = undefined;                   // no world at all
      else if (!state.world) state.world = { currentSectorId: sectorId };
      if (state.world) state.world.currentSectorId = sectorId;
      const live = state.world ? state.world.currentSectorId : undefined;
      calls.length = 0;
      state.tick = 1000 + tick;
      rt.update(DT, state);
      const expected = expectedFlight(live, state.tick);
      assert.deepEqual(calls.map((p) => p.name), expected.map((p) => p.name), `tick ${tick} sector ${String(live)}`);
      skippedSomewhere += flight.length - calls.length;
    }
    assert.ok(skippedSomewhere > 0, 'the sequence visited sectors where declared plants were skipped');

    // A plant that moves the sector mid-pass: every later plant gets its call, as the full
    // list did, so its own guard reads the new sector.
    const from = 'sector_tethys_junction';
    const to = 'sector_ceres_belt';
    const startList = expectedFor(flight, from);
    const moverAt = startList.findIndex((p, k) => !p.sectors && k > 3 && k < startList.length - 5);
    assert.ok(moverAt > 0, 'an undeclared plant sits inside the Tethys list');
    const mover = startList[moverAt];
    const moverSlot = flightPlantPhase(mover, flight.indexOf(mover));
    const inSlot = (list) => list.filter((p) => flightPlantPhase(p, flight.indexOf(p)) === moverSlot);
    for (const mode of ['sector', 'world']) {
      state.tick = 5000 + moverSlot + FLIGHT_PLANT_STRIDE * (mode === 'sector' ? 0 : 7);
      state.world = { currentSectorId: from };
      hooks.set(mover, (s) => {
        if (mode === 'sector') s.world.currentSectorId = to;
        else s.world = { currentSectorId: to };
      });
      calls.length = 0;
      rt.update(DT, state);
      hooks.delete(mover);
      const doorAt = flight.indexOf(mover);
      const expected = [...inSlot(startList).filter((p) => flight.indexOf(p) <= doorAt), ...inSlot(flight.slice(doorAt + 1))];
      assert.deepEqual(calls.map((p) => p.name), expected.map((p) => p.name), `mid-pass ${mode} change`);
      calls.length = 0;
      state.tick++;
      rt.update(DT, state);
      assert.deepEqual(calls.map((p) => p.name), expectedFlight(to, state.tick).map((p) => p.name), `next tick after ${mode} change`);
    }

    // A Swarm run walks the Swarm list whatever the sector says.
    state.run = { kind: 'survival', ruleset: SWARM_RULESET };
    state.world = { currentSectorId: 'sector_pallas_drift' };
    calls.length = 0;
    rt.update(DT, state);
    assert.deepEqual(calls.map((p) => p.name), expectedFor(swarm, 'sector_pallas_drift').map((p) => p.name), 'swarm door');
    assert.deepEqual(calls.map((p) => p.name), swarm.map((p) => p.name), 'swarm door is unfiltered');
  } finally {
    for (const [plant, fn] of originals) plant.update = fn;
    rt.destroy();
  }
});

// ---- leaving a sector: the exit listener owns the cleanup ------------------------------

test('Ansel\'s dish and Colm\'s winch leave with their sector on sector:exit, are not called elsewhere, and come back on return', () => {
  const bus = createBus();
  const state = {
    mode: 'flight', tick: 1, simTime: 185, playerId: 1, run: null, // 185 s: the galley night
    world: { currentSectorId: 'sector_helios_prime' },
    entities: new Map(), entityList: [], meta: { seed: 7 },
  };
  let nextId = 100;
  const add = (e) => { state.entities.set(e.id, e); state.entityList.push(e); return e; };
  const remove = (id) => {
    const e = state.entities.get(id);
    if (!e) return false;
    state.entities.delete(id);
    state.entityList.splice(state.entityList.indexOf(e), 1);
    e.alive = false;
    return true;
  };
  add({ id: 1, type: 'ship', alive: true, pos: { x: 90000, z: 90000 }, vel: { x: 0, z: 0 }, data: {} });
  add({ id: 2, type: 'station', alive: true, size: 'M', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    data: { stationId: ANSELS_DISH_TUNING.stationId, dockRadius: 72 } });
  add({ id: 3, type: 'beacon', alive: true, pos: { x: 40000, z: 0 }, vel: { x: 0, z: 0 },
    data: { poiId: TWO_ROPES_TUNING.poiId } });
  const real = {
    spawnEntity: (spec) => add({ ...spec, id: nextId++, alive: true, pos: { ...(spec.pos || { x: 0, z: 0 }) },
      vel: { ...(spec.vel || { x: 0, z: 0 }) }, data: { ...(spec.data || {}) } }),
    removeEntity: remove,
    despawnEntity: remove,
  };
  const helpers = new Proxy(real, { get: (t, k) => (k in t ? t[k] : () => undefined) });
  const rt = Object.create(plantsRuntime);
  rt.init({ state, bus, helpers });
  const calls = { dish: 0, ropes: 0 };
  const dishUpdate = anselsDishPlant.update;
  const ropesUpdate = twoRopesPlant.update;
  anselsDishPlant.update = function countedDish(...args) { calls.dish++; return dishUpdate.apply(this, args); };
  twoRopesPlant.update = function countedRopes(...args) { calls.ropes++; return ropesUpdate.apply(this, args); };
  const run = () => {
    calls.dish = 0;
    calls.ropes = 0;
    for (let i = 0; i < FLIGHT_PLANT_STRIDE * 2; i++) {
      state.tick += 1;
      state.simTime += DT;
      rt.update(DT, state);
    }
  };
  // The sector change as world.enterSectorChunked makes it: sector:exit for the old sector,
  // then the new currentSectorId and sector:enter (the Helios leg below also drains ticks
  // in between, as free flight and jump tunnels do).
  const travel = (to) => {
    bus.emit('sector:exit', { sectorId: state.world.currentSectorId, continuous: false, noTeleport: false });
    state.world.currentSectorId = to;
    bus.emit('sector:enter', { sectorId: to, continuous: false, noTeleport: false });
  };
  const live = (flag) => state.entityList.filter((e) => e.data && e.data[flag] === true);
  const kind = (k) => state.entityList.filter((e) => e.data && e.data.storyPropKind === k);
  try {
    run();
    assert.ok(calls.dish > 0, 'Helios calls the dish plant');
    assert.equal(calls.ropes, 0, 'Helios never calls the Proteus winch');
    const sill = live('plantsPl273Sill')[0];
    assert.ok(sill, 'the sill stands in Helios');
    assert.equal(live('plantsPl273Bell').length, 1, 'the bell stands by the sill');
    assert.equal(live('plantsPl273Dish').length, 1, 'the night dish is on the sill');

    bus.emit('sector:exit', { sectorId: 'sector_helios_prime', continuous: false, noTeleport: false });
    assert.equal(live('plantsPl273Sill').length + live('plantsPl273Bell').length + live('plantsPl273Dish').length, 0,
      'sector:exit takes the sill, bell and dish away with you');
    run(); // a free-flight handoff drains for a while still inside Helios
    assert.equal(live('plantsPl273Sill').length, 1, 'still in Helios while the enter drains: the sill is set back out');
    state.world.currentSectorId = TWO_ROPES_TUNING.sectorId;
    bus.emit('sector:enter', { sectorId: TWO_ROPES_TUNING.sectorId, continuous: true, noTeleport: true });
    assert.equal(live('plantsPl273Sill').length + live('plantsPl273Bell').length + live('plantsPl273Dish').length, 0,
      'arriving anywhere else takes them away again');
    run();
    assert.equal(calls.dish, 0, 'out of Helios the dish plant is not called');
    assert.ok(calls.ropes > 0, 'the Well calls the winch plant');
    assert.equal(kind('colm_winch').length, 1, 'Deep Colmâ€™s winch is in the Well');
    assert.equal(kind('colm_catch').length, 1, 'his catch is in the Well');

    travel('sector_ceres_belt');
    assert.equal(kind('colm_winch').length + kind('colm_catch').length, 0, 'sector:exit takes the winch and catch away');
    run();
    assert.equal(calls.dish + calls.ropes, 0, 'elsewhere neither plant is called');

    travel('sector_helios_prime');
    run();
    const back = live('plantsPl273Sill');
    assert.equal(back.length, 1, 'coming back to Helios rebuilds the sill');
    assert.notEqual(back[0].id, sill.id, 'a fresh sill, not a stale id');
    assert.equal(live('plantsPl273Dish').length, 1, 'and the night dish is set out again');
  } finally {
    anselsDishPlant.update = dishUpdate;
    twoRopesPlant.update = ropesUpdate;
    rt.destroy();
  }
});

// ---- anchor-station lookups -------------------------------------------------------------
//
// Every anchor plant reads its port through plantStationById, the same owner the dock and the
// other station readers use. A stationId names one port; while a replacement and its
// predecessor overlap, the plant keeps the dock's row and never hops between duplicates as
// the player flies (a hop would retire the running challenge). Only Flag Truce chooses by
// distance, between its two different sides. The worlds below are made by the live core
// spawn/remove helpers and setEntityType; the oracle reads only the entity Map.

const SINGLE_ANCHOR_PLANTS = [
  ['pl106', createPl106PartsSled, PARTS_SLED_TUNING.anchorStationId],
  ['pl107', createPl107EmptySlot, EMPTY_SLOT_TUNING.anchorStationId],
  ['pl128', createPl128TheSurge, SURGE_TUNING.anchorStationId],
  ['pl130', createPl130TheStamp, THE_STAMP_TUNING.anchorStationId],
  ['pl178', createPl178SlingshotHour, SLINGSHOT_TUNING.anchorStationId],
  ['pl180', createPl180ChalkThief, CHALK_THIEF_TUNING.anchorStationId],
  ['pl183', createPl183TheWeather, WEATHER_TUNING.anchorStationId],
  ['pl199', createPl199TheJug, THE_JUG_TUNING.anchorStationId],
];
const FLAG_SIDES = FLAG_TRUCE_TUNING.sideStationIds;

function coreWorld(seed = 4242) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.tick = 1;
  state.simTime = 1 / 60;
  state.world.currentSectorId = 'sector_helios_prime';
  const ctx = { state, bus: createBus(), helpers: {}, registry: null };
  core.init(ctx);
  const { helpers } = ctx;
  const player = helpers.spawnEntity({
    type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 10,
    mass: 60, hull: 100, hullMax: 100, collides: false, team: 1,
  });
  state.playerId = player.id;
  const spec = (stationId, x, z, extra = {}) => ({
    type: 'station', pos: { x, z }, vel: { x: 0, z: 0 }, radius: 60,
    mass: 1e6, hull: 1e6, hullMax: 1e6, collides: false, team: 0, data: { stationId, ...extra },
  });
  const port = (stationId, x, z, extra) => helpers.spawnEntity(spec(stationId, x, z, extra));
  return { state, helpers, player, spec, port };
}

// The oracle: every live port the entity Map owns under this stationId.
function livePorts(state, stationId) {
  const out = [];
  for (const e of state.entities.values()) {
    if (e?.type !== 'station' || e.alive === false || e.data?.isGate || e.data?.isWormhole) continue;
    if ((e.data?.stationId || e.id) === stationId) out.push(e);
  }
  return out;
}

const d2 = (a, b) => (a.pos.x - b.pos.x) ** 2 + (a.pos.z - b.pos.z) ** 2;

function stationHistory(anchorIds, seed) {
  const rng = lcg(seed);
  const w = coreWorld(seed);
  const bodies = [];
  const owned = () => bodies.filter((e) => w.state.entities.get(e.id) === e);
  const pick = (list) => list[Math.floor(rng() * list.length)];
  const ops = {
    spawnAnchor() {
      const gate = rng() < 0.1;
      bodies.push(w.port(pick(anchorIds), Math.round((rng() - 0.5) * 4000), Math.round((rng() - 0.5) * 4000),
        gate ? { isGate: true } : {}));
    },
    spawnOther() {
      bodies.push(w.port(pick(['station_far', 'station_misc']), Math.round((rng() - 0.5) * 4000), 0));
    },
    // A port destroyed this tick: dead in the list, the Map and the lanes until the sweep.
    kill() { const e = pick(owned()); if (e) w.helpers.removeEntity(e.id); },
    // The sweep or a despawn: the body leaves the list, the Map and the lanes; its id recycles.
    sweep() { const e = pick(owned()); if (e) w.helpers.removeEntity(e.id, { immediate: true }); },
    // A wrecked station is no port; it never turns back.
    retype() {
      const e = pick(owned().filter((b) => b.alive !== false && b.type === 'station'));
      if (e) setEntityType(w.state, e, 'wreck');
    },
    move() {
      w.player.pos.x = Math.round((rng() - 0.5) * 4000);
      w.player.pos.z = Math.round((rng() - 0.5) * 4000);
    },
    // The core's lost-freshness stamp: readers fall back to the list until the next spawn rebuilds.
    stale() { w.state.entityIndex._sourceLength = -1; },
    // The respawn gap: no pilot body.
    pilot() { w.state.playerId = w.state.playerId === w.player.id ? -1 : w.player.id; },
  };
  const weights = [['spawnAnchor', 5], ['spawnOther', 2], ['kill', 2], ['sweep', 2], ['retype', 1],
    ['move', 4], ['stale', 1], ['pilot', 1]];
  const total = weights.reduce((a, [, n]) => a + n, 0);
  const step = () => {
    let r = rng() * total;
    for (const [name, n] of weights) { if ((r -= n) < 0) { ops[name](); return name; } }
    ops.move();
    return 'move';
  };
  return { ...w, step };
}

test('anchor plants keep the live port the dock resolves, without hopping, through real station histories', () => {
  for (const [label, create, anchorId] of SINGLE_ANCHOR_PLANTS) {
    for (const seed of [1, 2, 3, 4]) {
      const plant = create();
      const { state, step } = stationHistory([anchorId], seed * 7919 + label.length);
      let prev = null;
      let prevFresh = false;
      let hits = 0;
      for (let i = 0; i < 400; i++) {
        const op = step();
        const at = `${label} seed ${seed} step ${i} after ${op}`;
        const ports = livePorts(state, anchorId);
        const got = plant._station(state);
        if (!ports.length) assert.equal(got, null, `${at}: no live port, no challenge`);
        else assert.ok(ports.includes(got), `${at}: the challenge sits on a live port the world owns`);
        const fresh = entityIndexFresh(state);
        const dock = fresh ? state.entityIndex.byStationId.get(anchorId) : null;
        if (ports.includes(dock)) assert.equal(got, dock, `${at}: the same port the dock resolves`);
        if (fresh && prevFresh && prev && ports.includes(prev)) {
          assert.equal(got, prev, `${at}: a live port keeps its challenge while the player flies`);
        }
        prev = got;
        prevFresh = fresh;
        if (got) hits++;
      }
      assert.ok(hits > 20, `${label} seed ${seed}: the history found the port often (${hits})`);
    }
  }
});

test('Flag Truce sits at the nearer side through real station histories, and needs a pilot', () => {
  for (const seed of [21, 22, 23, 24]) {
    const plant = createPl182FlagTruce();
    const { state, step } = stationHistory([...FLAG_SIDES], seed);
    let hits = 0;
    let nearest = 0;
    for (let i = 0; i < 400; i++) {
      const op = step();
      const at = `pl182 seed ${seed} step ${i} after ${op}`;
      const got = plant._station(state);
      const player = state.entities.get(state.playerId);
      const sides = FLAG_SIDES.map((id) => plantStationById(state, id, true)).filter(Boolean);
      if (!player || !sides.length) { assert.equal(got, null, `${at}: no pilot or no side, no truce`); continue; }
      sides.forEach((side, k) => assert.ok(livePorts(state, side.data.stationId).includes(side), `${at}: side ${k} is live`));
      const want = sides.reduce((best, s) => (d2(s, player) < d2(best, player) ? s : best));
      assert.equal(got, want, `${at}: the nearer side's port`);
      if (sides.length === 2 && sides[0] !== sides[1] && want !== sides[0]) nearest++;
      hits++;
    }
    assert.ok(hits > 20, `pl182 seed ${seed}: the history found a side often (${hits})`);
    assert.ok(nearest > 0, `pl182 seed ${seed}: the nearer side won over the first side at least once`);
  }
});

test('the real port keeps its challenge through a replacement, a recycled id, a gate, the respawn gap and Continue', () => {
  const w = coreWorld();
  const sker = PARTS_SLED_TUNING.anchorStationId;
  assert.equal(WEATHER_TUNING.anchorStationId, sker, 'the parts sled and the weather share Sker');
  const sled = createPl106PartsSled();
  const weather = createPl183TheWeather();
  let retired = 0;
  const retire = () => { retired++; };
  const bind = () => syncPlantAnchor(weather, weather._station(w.state), retire);

  w.port('station_other', 5, 0);
  const old = w.port(sker, 400, 0);
  assert.equal(sled._station(w.state), old, 'Sker is found among other ports');
  assert.equal(bind(), old);
  assert.equal(retired, 0, 'the first bind retires nothing');

  // The replacement is placed before its predecessor goes, and nearer the pilot.
  const next = w.port(sker, 10, 0);
  assert.equal(w.state.entityIndex.byStationId.get(sker), old, 'the dock still resolves the standing port');
  assert.equal(sled._station(w.state), old, 'a nearer duplicate does not take the challenge from the dock\'s port');
  assert.equal(bind(), old);
  assert.equal(retired, 0, 'the overlap does not retire the running challenge');

  // Flag Truce is the one plant that chooses by distance, between two different sides.
  const truce = createPl182FlagTruce();
  const reach = w.port(FLAG_SIDES[0], 900, 0);
  const outpost = w.port(FLAG_SIDES[1], 60, 0);
  assert.equal(truce._station(w.state), outpost, 'the nearer side hosts the truce');
  w.player.pos.x = 880;
  assert.equal(truce._station(w.state), reach, 'flying across moves the truce to the other side');
  w.player.pos.x = 0;

  w.helpers.removeEntity(old.id);
  assert.equal(sled._station(w.state), next, 'the dead row is skipped before the sweep');
  assert.equal(bind(), next);
  assert.equal(retired, 1, 'the replacement retires the old challenge once');
  assert.equal(weather._anchorGeneration, next.occupantGeneration, 'and binds the new occupant');

  w.helpers.removeEntity(old.id, { immediate: true });
  assert.equal(w.state.entityIndex.byStationId.get(sker), next, 'the sweep re-points the dock');
  assert.equal(bind(), next);
  assert.equal(retired, 1, 'the sweep itself retires nothing');

  // A despawn frees the id; the next body may take it, and it is a new occupant.
  w.helpers.removeEntity(next.id, { immediate: true });
  assert.equal(sled._station(w.state), null, 'no port, no challenge');
  assert.equal(bind(), null);
  const reborn = w.port(sker, 30, 0);
  assert.notEqual(reborn, next);
  assert.equal(sled._station(w.state), reborn, 'the reborn port is found');
  assert.equal(bind(), reborn);
  assert.equal(retired, 2, 'losing the port retires once; the reborn port starts clean');

  w.port(sker, 0, 0, { isGate: true });
  assert.equal(sled._station(w.state), reborn, 'a gate sharing the id never hosts the challenge');

  w.state.playerId = -1;
  assert.equal(sled._station(w.state), reborn, 'the port keeps its challenge through the respawn gap');
  assert.equal(truce._station(w.state), null, 'the truce needs a pilot to pick a side');
  w.state.playerId = w.player.id;

  w.state.entityIndex._sourceLength = -1;
  assert.equal(entityIndexFresh(w.state), false);
  assert.equal(sled._station(w.state), reborn, 'a stale index still finds the port');

  // Continue: a new world, a dead leftover, and the saved station spawned back as the
  // catalog restore does (a fresh body, possibly a different id).
  const c = coreWorld(9001);
  c.port('station_other', 5, 0);
  const leftover = c.port(sker, 8, 0);
  c.helpers.removeEntity(leftover.id);
  const restored = c.helpers.spawnEntity(c.spec(sker, reborn.pos.x, reborn.pos.z));
  assert.equal(createPl106PartsSled()._station(c.state), restored, 'after Continue the parts sled is at the restored port');
  assert.equal(createPl183TheWeather()._station(c.state), restored, 'and so is the weather');
  const kept = retired;
  assert.equal(syncPlantAnchor(weather, weather._station(c.state), retire), restored,
    'a plant carried across the load binds the restored port');
  assert.equal(retired, kept + 1, 'and retires the old session once');
});
