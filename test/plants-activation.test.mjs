// plants-activation — the sector activation lists in plantsRuntime (lean-sim D1).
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
// The anchor-station plants answer their per-tick station lookup from a cached stations-lane
// query; 3. pins that answer to the old full scan through random lane histories.
// A declared plant's leaving cleanup lives in its sector:exit listener, never in the skipped
// guard; the travel test drives that through the runtime hub with world.js's exit payload.

import test from 'node:test';
import assert from 'node:assert/strict';

import { plantsRuntime, FLIGHT_PLANT_STRIDE, flightPlantPhase } from '../src/systems/plants/plantsRuntime.js';
import { loadPlants } from '../src/runtime/plantRuntime.js';
import { pl151NoPapers } from '../src/systems/plants/pl151NoPapers.js';
import { createBus } from '../src/core/eventBus.js';
import { SECTORS } from '../src/data/sectors.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { plantStationById } from '../src/systems/plantEntityViews.js';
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
  const { rt, emits, helperCalls } = bootRuntime();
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
        try { plant.update(DT, probe.state); } catch (err) { threw = err; }
        const outside = [...probe.reads].filter((k) => !GUARD_READS.has(k));
        const worldOutside = [...probe.worldReads].filter((k) => k !== 'currentSectorId');
        if (plant.sectors.includes(sectorId)) {
          const went = threw || outside.length > 0 || worldOutside.length > 0 || probe.writes.length > 0
            || emits.length > emitsBefore || helperCalls.length > helpersBefore
            || JSON.stringify(plantFields(plant)) !== JSON.stringify(before);
          assert.ok(went, `${plant.name}: its guard admits declared sector ${sectorId}`);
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
    assert.equal(kind('colm_winch').length, 1, 'Deep Colm’s winch is in the Well');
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

function oldNearest(state, match) {
  const player = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  if (!player || !player.pos) return null;
  const idx = state.entityIndex;
  const list = (idx && Array.isArray(idx.stations) && idx.stations.length)
    ? idx.stations
    : (Array.isArray(state.entityList) ? state.entityList : [...(state.entities ? state.entities.values() : [])]);
  let best = null;
  let bestD2 = Infinity;
  for (const st of list) {
    if (!st || st.alive === false || st.type !== 'station') continue;
    if (!match((st.data && st.data.stationId) || st.id)) continue;
    const d2 = (st.pos.x - player.pos.x) ** 2 + (st.pos.z - player.pos.z) ** 2;
    if (d2 < bestD2) { bestD2 = d2; best = st; }
  }
  return best;
}

function oldFirst(state, stationId) {
  const player = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  if (!player || !player.pos) return null;
  return plantStationById(state, stationId);
}

const ANCHOR_PLANTS = [
  ['pl106', createPl106PartsSled, (id) => id === PARTS_SLED_TUNING.anchorStationId, PARTS_SLED_TUNING.anchorStationId],
  ['pl107', createPl107EmptySlot, (id) => id === EMPTY_SLOT_TUNING.anchorStationId, EMPTY_SLOT_TUNING.anchorStationId],
  ['pl128', createPl128TheSurge, (id) => id === SURGE_TUNING.anchorStationId, SURGE_TUNING.anchorStationId],
  ['pl178', createPl178SlingshotHour, (id) => id === SLINGSHOT_TUNING.anchorStationId, SLINGSHOT_TUNING.anchorStationId],
  ['pl180', createPl180ChalkThief, (id) => id === CHALK_THIEF_TUNING.anchorStationId, CHALK_THIEF_TUNING.anchorStationId],
  ['pl182', createPl182FlagTruce, (id) => FLAG_TRUCE_TUNING.sideStationIds.includes(id), FLAG_TRUCE_TUNING.sideStationIds[1]],
  ['pl183', createPl183TheWeather, (id) => id === WEATHER_TUNING.anchorStationId, WEATHER_TUNING.anchorStationId],
  ['pl199', createPl199TheJug, (id) => id === THE_JUG_TUNING.anchorStationId, THE_JUG_TUNING.anchorStationId],
];

// A stations lane kept the way coreSystem keeps it: every push and removal bumps
// laneVersions.stations, a clear swaps laneVersions and bumps laneEpoch, byStationId holds the
// first pushed row per stationId and re-points to the next live one when that row leaves.
function makeWorld(anchorIds, seed) {
  const rng = lcg(seed);
  const entities = new Map();
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 } };
  entities.set(1, player);
  const index = {
    __spacefaceEntityIndexV1: true, ready: true, stations: [], byStationId: new Map(),
    laneVersions: Object.create(null), laneEpoch: 1,
  };
  const state = { playerId: 1, entities, entityList: [player], entityIndex: index };
  let nextId = 100;
  const pickId = () => {
    const r = rng();
    if (r < 0.45) return anchorIds[Math.floor(rng() * anchorIds.length)];
    if (r < 0.55) return null;                                       // no data.stationId at all
    return ['station_far', 'station_other', 'station_misc'][Math.floor(rng() * 3)];
  };
  const bump = () => { index.laneVersions.stations = (index.laneVersions.stations || 0) + 1; };
  const repoint = (stationId) => {
    index.byStationId.delete(stationId);
    const next = index.stations.find((s) => s.alive && s.data && s.data.stationId === stationId);
    if (next) index.byStationId.set(stationId, next);
  };
  const ops = {
    push() {
      const sid = pickId();
      const asEntityId = sid === null && rng() < 0.5;
      const e = {
        id: asEntityId ? anchorIds[0] : nextId++, type: 'station', alive: true,
        pos: { x: Math.round((rng() - 0.5) * 4000), z: Math.round((rng() - 0.5) * 4000) },
        data: sid === null ? (rng() < 0.5 ? undefined : {}) : { stationId: sid },
      };
      entities.set(e.id, e);
      state.entityList.push(e);
      index.stations.push(e);
      bump();
      if (sid && !index.byStationId.has(sid)) index.byStationId.set(sid, e);
    },
    remove() {
      if (!index.stations.length) return;
      const at = Math.floor(rng() * index.stations.length);
      const [e] = index.stations.splice(at, 1);
      bump();
      const sid = e.data && e.data.stationId;
      if (sid && index.byStationId.get(sid) === e) repoint(sid);
    },
    kill() { const e = index.stations[Math.floor(rng() * index.stations.length)]; if (e) e.alive = false; },
    revive() { const e = index.stations[Math.floor(rng() * index.stations.length)]; if (e) e.alive = true; },
    retype() { const e = index.stations[Math.floor(rng() * index.stations.length)]; if (e) e.type = e.type === 'station' ? 'wreck' : 'station'; },
    move() { player.pos = { x: Math.round((rng() - 0.5) * 4000), z: Math.round((rng() - 0.5) * 4000) }; },
    clear() {
      const keep = index.stations.slice();
      index.stations.length = 0;
      index.byStationId.clear();
      index.laneEpoch += 1;
      index.laneVersions = Object.create(null);
      for (const e of keep) {
        index.stations.push(e);
        bump();
        const sid = e.data && e.data.stationId;
        if (sid && !index.byStationId.has(sid)) index.byStationId.set(sid, e);
      }
    },
    unready() { index.ready = !index.ready; },
    noPlayer() { player.pos = player.pos ? null : { x: 0, z: 0 }; },
  };
  const weights = [['push', 5], ['remove', 2], ['kill', 2], ['revive', 2], ['retype', 1], ['move', 4],
    ['clear', 1], ['unready', 1], ['noPlayer', 1]];
  const total = weights.reduce((a, [, w]) => a + w, 0);
  const step = () => {
    let r = rng() * total;
    for (const [name, w] of weights) { if ((r -= w) < 0) { ops[name](); return name; } }
    return 'move';
  };
  return { state, step, index };
}

test('anchor-station plants answer exactly as the full stations scan through random lane histories', () => {
  for (const [label, create, match, anchorId] of ANCHOR_PLANTS) {
    for (const seed of [1, 2, 3, 4]) {
      const plant = create();
      const anchors = label === 'pl182' ? [...FLAG_TRUCE_TUNING.sideStationIds] : [anchorId];
      const { state, step } = makeWorld(anchors, seed * 7919 + label.length);
      let hits = 0;
      for (let i = 0; i < 400; i++) {
        const op = step();
        const want = oldNearest(state, match);
        const got = plant._station(state);
        assert.equal(got, want, `${label} seed ${seed} step ${i} after ${op}`);
        if (want) hits++;
      }
      assert.ok(hits > 20, `${label} seed ${seed}: the history found the anchor often (${hits})`);
    }
  }
  // pl130 keeps plantStationById's answer: the byStationId row, else the first live lane row.
  for (const seed of [11, 12, 13, 14]) {
    const plant = createPl130TheStamp();
    const { state, step } = makeWorld([THE_STAMP_TUNING.anchorStationId], seed);
    let hits = 0;
    for (let i = 0; i < 400; i++) {
      const op = step();
      const want = oldFirst(state, THE_STAMP_TUNING.anchorStationId);
      const got = plant._station(state);
      assert.equal(got, want, `pl130 seed ${seed} step ${i} after ${op}`);
      if (want) hits++;
    }
    assert.ok(hits > 20, `pl130 seed ${seed}: the history found the anchor often (${hits})`);
  }
});

test('the anchor query re-reads the lane only when the lane changes', () => {
  const plant = createPl106PartsSled();
  const { state, index } = makeWorld([PARTS_SLED_TUNING.anchorStationId], 99);
  const anchor = { id: 500, type: 'station', alive: true, pos: { x: 10, z: 0 }, data: { stationId: PARTS_SLED_TUNING.anchorStationId } };
  const other = { id: 501, type: 'station', alive: true, pos: { x: 5, z: 0 }, data: { stationId: 'station_other' } };
  index.stations.push(other, anchor);
  index.laneVersions.stations = 2;
  assert.equal(plant._station(state), anchor);
  const rows = plant._anchorCache.rows;
  assert.deepEqual(rows, [anchor], 'only the anchor row is kept');
  assert.equal(plant._station(state), anchor);
  assert.equal(plant._anchorCache.rows, rows, 'an unchanged lane reuses the rows');
  const nearer = { id: 502, type: 'station', alive: true, pos: { x: 1, z: 0 }, data: { stationId: PARTS_SLED_TUNING.anchorStationId } };
  index.stations.push(nearer);
  index.laneVersions.stations += 1;
  assert.equal(plant._station(state), nearer, 'a pushed station is seen on the next call');
  nearer.alive = false;
  assert.equal(plant._station(state), anchor, 'a dead row is skipped before the sweep');
});
