// plants-sector-frame — every authored world scene plays in the sector it names.
//
// Live positions are galactic-global (sector origin + authored sector-local). A scene that hands
// its literal sector-local x/z to spawnEntity, or measures the player against it, lands at Helios
// whatever sector it names, and the player never meets it. This drives every child of the real
// flight and swarm plant doors, inside each sector its source names, and fails when:
//   - a body it spawns (or later moves) lies outside that sector;
//   - a distance it measures is longer than the sector is wide (one end is in another frame);
//   - a picture it paints there (no mass, nothing to hit) is given a solid body.
// Scenes that neither spawn nor measure here are printed with the reason; none is skipped quietly.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';

import { bindPlants, loadPlants, plantDoorOf } from '../src/runtime/plantRuntime.js';
import { createBus } from '../src/core/eventBus.js';
import { ensureFoundryHall, swarmArenaCenter } from '../src/systems/foundryHallRuntime.js';
import { ensureSwarmSpaceLevel } from '../src/systems/swarmSpaceLevelRuntime.js';
import { someonesCoursePlant, SWING_LINE_TUNING } from '../src/systems/plants/someonesCourse.js';
import { doorstopOps } from '../src/systems/plants/doorstop.js';
import { traffic } from '../src/systems/traffic.js';
import { plantStationById, plantStations } from '../src/systems/plantEntityViews.js';
import { SECTORS } from '../src/data/sectors.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { COMBAT_LAB_ARENAS } from '../src/data/combatLabSetups.js';
import {
  SECTOR_GLOBAL_ORIGINS,
  sectorGlobalOrigin,
  sectorLocalToGlobalForSector,
  globalToSectorLocalForSector,
  sectorMembershipAtGlobal,
} from '../src/data/sectorCoordinates.js';

const SECTOR_BY_ID = new Map(SECTORS.map((sector) => [sector.id, sector]));
const STATION_SECTOR = new Map(SECTORS.flatMap((s) => (s.stations || []).map((st) => [st.id, s.id])));
const FAR_SECTOR = 'sector_ceres_belt'; // where a scene that names no sector is flown
const CUSTOMS_SECTOR = 'sector_tethys_junction'; // the one customs post (toll and scan)
// Scenes that answer only to a cue (a dock, a thrown body, a round change). The guard is blind to
// them unless its cues reach them, so each must get as far as a spawn or a distance check.
const CUED = [
  'figureheadPlant.js', 'kindChecker.js', 'pl02FenderBender.js', 'pl15BoxSeat.js', 'pl359EscortsGift.js',
  'pl65LooseContainer.js', 'pl67TheGong.js', 'pl69KilnsTip.js', 'pl70HadEnough.js', 'sponsorshipPlant.js',
  'sweeperRoutePlant.js', 'waveBackPlant.js',
];
// A swarm scene plays in whichever arena the run launched in, so it is flown in every one.
const ARENAS = COMBAT_LAB_ARENAS.map((arena) => ({ sectorId: arena.sectorId, arenaId: arena.id }));
const NOT_SECTORS = new Set(['sector_enter', 'sector_exit']);
const PLANT_ID = 1;
const hypot = Math.hypot; // the harness's own distances are never recorded

/** plant object -> source file, read from the two generated door modules. */
async function plantSources() {
  const out = new Map();
  for (const door of ['flightPlants.js', 'swarmPlants.js']) {
    const url = new URL(`../src/runtime/${door}`, import.meta.url);
    for (const [, path] of fs.readFileSync(url, 'utf8').matchAll(/^import .* from '([^']+)';/gm)) {
      const file = new URL(path, url);
      const mod = await import(pathToFileURL(fileURLToPath(file)).href);
      for (const value of Object.values(mod)) {
        if (value && typeof value === 'object') out.set(value, { file: fileURLToPath(file), mod });
      }
    }
  }
  return out;
}

function sectorsNamedBy(plant, text) {
  const named = new Set(Array.isArray(plant.sectors) ? plant.sectors : []);
  for (const [, id] of text.matchAll(/['"`](sector_[a-z0-9_]+)['"`]/g)) {
    if (!NOT_SECTORS.has(id)) named.add(id);
  }
  for (const [, id] of text.matchAll(/['"`](station_[a-z0-9_]+)['"`]/g)) {
    if (STATION_SECTOR.has(id)) named.add(STATION_SECTOR.get(id));
  }
  return [...named];
}

/** Every authored {x,z} a module exports, so the pilot can be flown to it. */
function authoredPoints(value, out, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value) || out.length > 40) return out;
  seen.add(value);
  if (Number.isFinite(value.x) && Number.isFinite(value.z)) {
    if (Math.hypot(value.x, value.z) > 1 && Math.hypot(value.x, value.z) < 9000) out.push({ x: value.x, z: value.z });
    return out;
  }
  for (const child of Object.values(value)) authoredPoints(child, out, seen);
  return out;
}

function livePos(x, z) {
  return {
    x, y: 0, z,
    set(nx, ny, nz) { this.x = nx; this.y = ny; this.z = nz; return this; },
    copy(o) { this.x = o.x; this.z = o.z; return this; },
  };
}

function makeWorld(sectorId, swarm, arenaId) {
  const sector = SECTOR_BY_ID.get(sectorId) || { id: sectorId };
  const at = (local) => sectorLocalToGlobalForSector(local, sectorId);
  const state = {
    mode: 'flight', tick: 0, simTime: 100, playerId: PLANT_ID,
    meta: { seed: 4242 },
    run: swarm
      ? { kind: 'survival', ruleset: SWARM_RULESET, seed: 4242, arenaId, phase: 'active', wave: 3, waveIndex: 3, telemetry: {} }
      : null,
    story: { flags: {} },
    player: { credits: 100000, tether: {}, heat: {}, cargo: { used: 0, usedMass: 80, items: {} } },
    input: {}, ui: {}, settings: {},
    combat: { attachments: { byId: {} } },
    entities: new Map(), entityList: [],
    world: { currentSectorId: sectorId, sectors: { [sectorId]: sector } },
  };
  let nextId = 100;
  const spawned = [];
  const add = (spec) => {
    const e = {
      ...spec,
      id: spec.id ?? nextId++,
      alive: true,
      pos: livePos(spec.pos?.x ?? NaN, spec.pos?.z ?? NaN),
      vel: { x: spec.vel?.x || 0, z: spec.vel?.z || 0 },
      data: spec.data ? { ...spec.data } : {},
    };
    state.entities.set(e.id, e);
    state.entityList.push(e);
    return e;
  };
  const drop = (id) => {
    const e = state.entities.get(id);
    if (!e) return false;
    e.alive = false;
    state.entities.delete(id);
    state.entityList.splice(state.entityList.indexOf(e), 1);
    return true;
  };
  const origin = sectorGlobalOrigin(sectorId);
  const player = add({
    id: PLANT_ID, type: 'ship', team: 1, mass: 60, radius: 9, rot: 0, hull: 100, hullMax: 100,
    pos: { x: origin.x + 10, z: origin.z + 10 },
  });
  const stations = (sector.stations || []).map((st) => add({
    type: 'station', team: 0, radius: st.dockRadius || 80, mass: 1e7, pos: at(st.pos),
    factionId: st.factionId || sector.factionId,
    data: { stationId: st.id, name: st.name, size: st.size, dockRadius: st.dockRadius || 80 },
  }));
  state.world.activeSector = {
    id: sectorId,
    stations: stations.map((e) => ({ id: e.id, stationId: e.data.stationId, pos: { x: e.pos.x, z: e.pos.z } })),
    hazards: (sector.hazards || []).map((hz) => ({ ...hz, center: at(hz.center) })),
    fields: [], pois: [], gates: [], enemies: [], dressing: [],
  };
  state.entityIndex = { stations, ships: [], byStationId: new Map(stations.map((e) => [e.data.stationId, e])) };
  const helpers = {
    spawnEntity(spec) {
      const e = add(spec);
      spawned.push(e);
      return e;
    },
    removeEntity: drop,
    despawnEntity: drop,
    voice: { say() {} },
  };
  // Bodies the cued scenes answer to: a parked civilian by the first station, one wounded
  // straggler, a freight box with a loose latch.
  const home = stations[0]?.pos || origin;
  const cast = [
    add({ type: 'ship', team: 0, mass: 60, radius: 9, hull: 100, hullMax: 100, pos: { x: home.x + 150, z: home.z } }),
    add({
      type: 'ship', team: 2, mass: 30, radius: 7, hull: 20, hullMax: 100,
      pos: { x: origin.x + 300, z: origin.z + 200 }, data: { ai: { hostile: true } },
    }),
    add({
      type: 'container', team: 0, mass: 20, radius: 12,
      pos: { x: origin.x - 200, z: origin.z + 150 }, data: { looseContainer: true },
    }),
  ];
  // Round planning fixes the room, or the launch pocket, where the run launches.
  if (swarm) {
    ensureFoundryHall(state);
    ensureSwarmSpaceLevel(state);
    swarmArenaCenter(state);
  }
  return { state, helpers, player, stations, spawned, cast, add };
}

/** Fly one scene around one sector and report every position it used from outside it. */
function drive(plant, mod, sectorId, swarm, arenaId) {
  const origin = sectorGlobalOrigin(sectorId);
  const sector = SECTOR_BY_ID.get(sectorId);
  const radius = sector.worldRadius || 4000;
  const bound = radius + 500; // the sector's hard edge (world.js state.bounds.hardRadius)
  const span = bound * 2; // no two points of one sector are further apart
  const inside = (p) => Number.isFinite(p.x) && Number.isFinite(p.z)
    && sectorMembershipAtGlobal(p) === sectorId && hypot(p.x - origin.x, p.z - origin.z) <= bound;
  const local = (p) => {
    const l = globalToSectorLocalForSector(p, sectorId);
    return `(${Math.round(l.x)}, ${Math.round(l.z)}) from the sector centre`;
  };

  const problems = new Map();
  const report = (key, text) => { if (!problems.has(key)) problems.set(key, text); };
  let measures = 0;
  let spawnCount = 0;
  const listens = new Set();

  const queue = [{ x: origin.x + 10, z: origin.z + 10 }];
  const visited = [];
  // The pilot keeps off the hard edge, so a body placed a few hundred WU from him is not the edge's.
  const edge = bound - 600;
  const enqueue = (raw) => {
    if (!inside(raw) || visited.length + queue.length >= 40) return;
    const out = Math.max(1, hypot(raw.x - origin.x, raw.z - origin.z) / edge);
    const p = { x: origin.x + (raw.x - origin.x) / out, z: origin.z + (raw.z - origin.z) / out };
    if (visited.some((q) => hypot(q.x - p.x, q.z - p.z) < 60)) return;
    if (queue.some((q) => hypot(q.x - p.x, q.z - p.z) < 60)) return;
    queue.push({ x: p.x, z: p.z });
  };
  for (const st of sector.stations || []) enqueue(sectorLocalToGlobalForSector(st.pos, sectorId));
  for (const hz of sector.hazards || []) enqueue(sectorLocalToGlobalForSector(hz.center, sectorId));
  for (const point of authoredPoints(mod, [])) {
    enqueue(point); // already live
    enqueue(sectorLocalToGlobalForSector(point, sectorId)); // authored sector-local
  }

  // Each stop is a fresh flight, so a body that keeps drifting cannot drift out over many stops.
  const flyOneStop = (at) => {
    const world = makeWorld(sectorId, swarm, arenaId);
    const { state, helpers, player, spawned } = world;
    const bus = createBus();
    const on = bus.on.bind(bus);
    bus.on = (event, fn) => { listens.add(event); return on(event, fn); };
    const spawn = helpers.spawnEntity;
    helpers.spawnEntity = (spec) => {
      const e = spawn(spec);
      spawnCount += 1;
      // No weight and nothing to hit is a picture: the Rope would tow a chalk mark away.
      if (spec.collides === false && !(spec.mass > 0) && spec.type === 'prop' && !spec.data?.landmark && spec.physicsBody !== false) {
        report(`mark:${e.data.scanLabel || Object.keys(e.data).join()}`, `gives the picture "${e.data.scanLabel || Object.keys(e.data)[0]}" a body`);
      }
      if (!inside(e.pos)) {
        report(`body:${e.data.scanLabel || Object.keys(e.data).join()}`,
          `puts ${e.type} "${e.data.scanLabel || Object.keys(e.data)[0] || ''}" outside the sector, at ${local(e.pos)}`);
      }
      return e;
    };
    const runtime = Object.create(bindPlants({ 0: plant }));
    try {
      runtime.init({ state, bus, helpers, registry: { get: () => null } });
      player.pos.x = at.x;
      player.pos.z = at.z;
      Math.hypot = (...args) => {
        const length = hypot(...args);
        if (args.length === 2 && Number.isFinite(length)) {
          measures += 1;
          if (length > span) {
            const line = new Error().stack.split('\n').find((row) => row.includes('/systems/plants/'));
            if (line) report(line, `measures ${Math.round(length)} WU (another frame) ${line.trim()}`);
          } else if (length > 20) {
            // Either end of a short measurement can be the thing being watched: fly there too.
            enqueue({ x: player.pos.x - args[0], z: player.pos.z - args[1] });
          }
        }
        return length;
      };
      const step = (dt, count) => {
        for (let i = 0; i < count; i++) {
          state.tick += 1;
          state.simTime += dt;
          runtime.update(dt, state);
        }
      };
      const hit = () => {
        for (const e of [...world.cast, ...spawned]) {
          if (e.alive === false) continue;
          bus.emit('physics:impact', {
            aId: PLANT_ID, bId: e.id, preSolveClosingSpeed: 60, impulse: 400, dp: 400,
            playerInvolved: true, playerCaused: true, causalActorId: PLANT_ID, thrownBy: PLANT_ID,
            pos: { x: e.pos.x, z: e.pos.z },
          });
        }
      };
      const phaseTo = (phase) => {
        const previousPhase = state.run.phase;
        state.run.phase = phase;
        bus.emit('run:transitioned', { previousPhase, phase, reason: null, tick: state.tick });
      };
      bus.emit('sector:enter', { sectorId, sector });
      if (swarm) bus.emit('run:waveStarted', { wave: state.run.wave, tick: state.tick });
      for (const st of world.stations) {
        bus.emit('dock:range', { stationId: st.data.stationId, shipId: PLANT_ID, inRange: true });
      }
      step(0.5, 30);
      player.vel.x = 40;
      step(0.5, 20);
      player.vel.x = 0;
      hit();
      const stationId = world.stations[0]?.data.stationId;
      if (stationId) bus.emit('dock:docked', { stationId, sectorId });
      bus.emit('claim:moduleBuilt', { sectorId });
      if (swarm) {
        // A scarfed runaway comes back on a boss round; the gold Wasp crosses on round seven.
        state.run.telemetry.pl70ScarfSurvivor = { name: 'Patch', scarf: true, escapedWave: 1 };
        for (const wave of [5, 7]) {
          phaseTo('cleanup');
          step(0.5, 20);
          // Two shots at the stands rail between rounds.
          for (let shot = 0; shot < 2; shot++) {
            bus.emit('combat:fire', { ownerId: PLANT_ID, origin: { x: player.pos.x + 900, z: player.pos.z } });
          }
          hit();
          phaseTo('draft');
          step(0.5, 10);
          phaseTo('refit');
          step(0.5, 10);
          state.run.wave = wave;
          state.run.waveIndex = wave;
          phaseTo('wave_intro');
          phaseTo('active');
          bus.emit('run:waveStarted', { wave, tick: state.tick });
          step(0.5, 20);
          hit();
        }
      }
      step(0.5, 20);
      for (const e of spawned) {
        if (e.alive !== false && !inside(e.pos)) {
          report(`moved:${e.data.scanLabel || Object.keys(e.data).join()}`,
            `moves ${e.type} "${e.data.scanLabel || Object.keys(e.data)[0] || ''}" outside the sector, to ${local(e.pos)}`);
        }
      }
    } finally {
      Math.hypot = hypot;
      runtime.destroy?.();
    }
  };

  let failure = null;
  try {
    while (queue.length) {
      const at = queue.shift();
      visited.push(at);
      flyOneStop(at);
    }
  } catch (err) {
    failure = err;
  }
  return { problems: [...problems.values()], spawned: spawnCount, measures, listens: [...listens], failure };
}

test('every world scene spawns and watches inside its own sector', async () => {
  const sources = await plantSources();
  const [flight, swarm] = [await loadPlants('flight'), await loadPlants('swarm')];
  const children = [...new Set([...flight.children, ...swarm.children])];
  const offenders = [];
  const undriven = [];
  const driven = new Set();
  const realError = console.error;
  const lifecycleErrors = [];
  console.error = (...args) => lifecycleErrors.push(args.map(String).join(' '));
  try {
    for (const plant of children) {
      const source = sources.get(plant);
      assert.ok(source, `no source file found for ${plant.name}`);
      const short = source.file.replace(/^.*[\\/]systems[\\/]plants[\\/]/, '').replace(/\\/g, '/');
      const named = sectorsNamedBy(plant, fs.readFileSync(source.file, 'utf8'));
      for (const id of named) {
        if (!Object.hasOwn(SECTOR_GLOBAL_ORIGINS, id)) offenders.push(`${short}: names unknown sector '${id}'`);
      }
      const known = named.filter((id) => SECTOR_BY_ID.has(id));
      const swarmScene = plantDoorOf(plant) === 'swarm';
      // A scene that names no sector is flown far from Helios, where a literal (0, 0) is wrong.
      const places = swarmScene ? ARENAS
        : (known.length ? known : [FAR_SECTOR]).map((sectorId) => ({ sectorId }));
      const results = places.map(({ sectorId, arenaId }) => [
        arenaId || sectorId, drive(plant, source.mod, sectorId, swarmScene, arenaId)]);
      if (!swarmScene && !known.length && results.some(([, r]) => r.listens.includes('dock:range'))) {
        results.push([CUSTOMS_SECTOR, drive(plant, source.mod, CUSTOMS_SECTOR, false)]);
      }
      if (results.some(([, r]) => r.spawned || r.measures)) driven.add(short);
      for (const [sectorId, r] of results) {
        for (const problem of r.problems) offenders.push(`${short} [${sectorId}]: ${problem}`);
        if (r.failure) offenders.push(`${short} [${sectorId}]: threw ${r.failure.message}`);
      }
      if (results.every(([, r]) => !r.spawned && !r.measures)) {
        const events = [...new Set(results.flatMap(([, r]) => r.listens))].sort();
        const why = `${typeof plant.update === 'function' ? 'placed and measured nothing in flight' : 'has no update to fly'}; `
          + (events.length ? `waits on ${events.join(', ')}` : 'listens for nothing');
        undriven.push(`${short} [${results.map(([at]) => at).join(' ')}]: ${why}`);
      }
    }
  } finally {
    console.error = realError;
  }
  console.log(`${children.length} scenes; ${undriven.length} not driven to a spawn or a distance check:`);
  for (const row of undriven) console.log(`  not driven  ${row}`);
  assert.deepEqual(lifecycleErrors, [], 'scenes threw while flying');
  assert.deepEqual(offenders, [], `${offenders.length} findings:\n${offenders.join('\n')}`);
  assert.deepEqual(CUED.filter((file) => !driven.has(file)), [], 'cued scenes the guard never reached');
});

test('a live state without legacy state.stations still reaches its stations', () => {
  const world = makeWorld('sector_tethys_junction', false);
  assert.equal(world.state.stations, undefined, 'live state has no legacy station array');
  assert.deepEqual(plantStations(world.state), world.stations);
  const dock = world.stations[0];
  assert.equal(plantStationById(world.state, dock.data.stationId), dock);
  const stale = { ...dock, pos: { x: 0, z: 0 } };
  world.state.entityIndex = {
    __spacefaceEntityIndexV1: true, ready: false, version: 1,
    stations: [stale], byStationId: new Map([[dock.data.stationId, stale]]),
  };
  assert.equal(plantStations(world.state)[0], dock, 'rebuilding station lane cannot leak the previous sector');
  assert.equal(plantStationById(world.state, dock.data.stationId), dock);

  // A traffic-ops scene (the doorstop) jams its shutter at the live station, not at the origin.
  const bus = createBus();
  const host = Object.assign(Object.create(doorstopOps), doorstopOps, {
    bus, state: world.state, helpers: world.helpers,
  });
  host._initDoorstop();
  const id = dock.data.stationId;
  world.state.simTime = 10;
  bus.emit('dock:range', { stationId: id, shipId: PLANT_ID, inRange: true });
  world.state.simTime = 300;
  bus.emit('dock:range', { stationId: id, shipId: PLANT_ID, inRange: true });
  const shutter = world.state.entityList.find((e) => e.data && e.data.doorstopShutter === true);
  assert.ok(shutter, 'the shutter jams beside its station');
  assert.ok(hypot(shutter.pos.x - dock.pos.x, shutter.pos.z - dock.pos.z) < 500,
    'the shutter stands at its station in the sector, not at the sector origin');
});

// The scenes that ride on traffic answer to cues, so every cue any of them waits on is sent, around
// every hull and station of a sector far from Helios.
test('every traffic-hosted scene plays in the sector the pilot is in', () => {
  const placed = new Set();
  const strays = [];
  // Sker Haven has a single station, so a scene that wants two must still stay home.
  for (const sectorId of ['sector_ceres_belt', 'sector_tethys_junction', 'sector_sker_haven']) {
    const world = makeWorld(sectorId, false);
    const { state, player, spawned } = world;
    const origin = sectorGlobalOrigin(sectorId);
    const bus = createBus();
    const jobs = { claimControl: () => ({ granted: true }), releaseControl() {}, interrupt: () => true, resume: () => true, controlClaim: () => null };
    const host = Object.assign(Object.create(traffic), { bus, state, helpers: { ...world.helpers, npcJobs: jobs }, _unsubs: [] });
    const dock = world.stations[0];
    // The road out of town: a gate, traffic of each kind, and something to spill.
    world.add({ type: 'station', radius: 32, mass: 1e6, pos: { x: origin.x + 3000, z: origin.z }, data: { isGate: true, gateTo: 'x' } });
    const hulls = ['hauler', 'courier', 'tug', 'patrol', 'miner', 'express'].map((role, i) => world.add({
      type: 'ship', team: 2, mass: 90, radius: 12, rot: 0, hull: 100, hullMax: 100, vel: { x: 20, z: 0 },
      pos: { x: dock.pos.x + 260 + i * 40, z: dock.pos.z + 60 },
      data: { trafficRole: role, scanRadiusWu: 400, ai: { spawnContext: role === 'patrol' ? 'law_patrol' : 'traffic', lawful: role === 'patrol' } },
    }));
    state.simTime = 0;
    host._initMoments({ bus, state, helpers: host.helpers });
    bus.emit('sector:enter', { sectorId });
    for (let i = 0; i < 1200; i++) {
      state.tick += 1;
      state.simTime += 0.25;
      if (i % 40 === 0) {
        const inRange = i % 80 === 0;
        for (const st of world.stations) bus.emit('dock:range', { stationId: st.data.stationId, shipId: PLANT_ID, inRange });
        const at = hulls[(i / 40) % hulls.length];
        player.pos.x = at.pos.x - 60;
        player.pos.z = at.pos.z + 20;
        bus.emit('physics:impact', { aId: PLANT_ID, bId: at.id, preSolveClosingSpeed: 60, impulse: 400, dp: 400,
          playerInvolved: true, playerCaused: true, causalActorId: PLANT_ID, pos: { ...at.pos } });
        bus.emit('entity:killed', { id: `foe${i}`, killerId: PLANT_ID, type: 'ship', pos: { ...player.pos }, wasHostile: true });
        bus.emit('law:incidentOpened', { incidentId: `i${i}`, attackerId: PLANT_ID, sectorId });
        const box = world.add({ type: 'cargo', mass: 10, radius: 4, pos: { x: at.pos.x + 20, z: at.pos.z }, data: {} });
        bus.emit('freight:cargoSpilled', { carrierId: at.id, entityId: box.id, podIds: [box.id], pos: { ...at.pos }, t: state.simTime });
      }
      host._stepPl103Bus(state, 0.25);
      host._stepSweepingLine(state);
      host._stepFarBerthShadow(state, player);
      host._stepWrongWayTurnaround(state, player);
      host._stepPerspectiveFind(state, player);
      for (const e of hulls) host._runTrafficPlantReactions(e, { role: e.data.trafficRole }, world.stations, state, player);
    }
    for (const e of spawned) {
      for (const mark in e.data) placed.add(mark);
      if (hypot(e.pos.x - origin.x, e.pos.z - origin.z) > (SECTOR_BY_ID.get(sectorId).worldRadius || 4000) + 500) strays.push(`${sectorId} ${Object.keys(e.data).join()}`);
    }
  }
  assert.deepEqual(strays, [], 'bodies placed in another sector');
  for (const mark of ['orphanWreck', 'doorstopShutter', 'plantsPl103Bus', 'plantsSweepSquad', 'oneYankFalling', 'plantsWreckTug', 'paperTag']) {
    assert.ok(placed.has(mark), `${mark} never reached`);
  }
});

test('the swing line keeps its visit delay across Continue and restages just one course', () => {
  const sectorId = 'sector_helios_prime';
  function flight(restoreAt, lastEnterSimT = 0) {
    const { state, helpers } = makeWorld(sectorId, false);
    const bus = createBus();
    const runtime = Object.create(bindPlants({ 0: someonesCoursePlant }));
    runtime.init({ state, bus, helpers, registry: { get: () => null } });
    const planted = [];
    bus.on('plants:swingLinePlanted', () => planted.push(state.tick));
    const course = () => state.entityList.filter(e => e.data.swingLine || e.data.swingBuilder);
    state.simTime = 0;
    try {
      bus.emit('sector:enter', { sectorId });
      for (let tick = 1; tick <= 1100; tick++) {
        state.tick = tick;
        state.simTime += 1 / 60;
        runtime.update(1 / 60, state);
        if (tick === restoreAt) {
          bus.emit('save:restoring', {});
          bus.emit('sector:enter', { sectorId });
          state.sectorSim = { sectors: { [sectorId]: { lastEnterSimT } } };
          bus.emit('save:loaded', {});
        }
      }
      assert.equal(course().length, 6);
      return { planted, positions: course().map(e => [e.pos.x, e.pos.z]) };
    } finally {
      runtime.destroy();
    }
  }
  const straight = flight(null);
  assert.deepEqual(straight.planted, [607]);
  assert.deepEqual(flight(450), straight, '450 ticks of dwell are still credited on the original plant phase');
  assert.deepEqual(flight(750).planted, [607, 757], 'a mature course restages on the first eligible turn');
  assert.deepEqual(flight(450, null).planted, [1057], 'legacy saves without a visit clock wait the full delay');
  assert.deepEqual(flight(450, 90).planted, [1057], 'future stamps cannot extend the countdown');
});

test('the swing line starts clear of its station and only one line stands', () => {
  const world = makeWorld('sector_helios_prime', false);
  const bus = createBus();
  const runtime = Object.create(bindPlants({ 0: someonesCoursePlant }));
  runtime.init({ state: world.state, bus, helpers: world.helpers, registry: { get: () => null } });
  const line = () => world.state.entityList.filter((e) => e.data.swingLine || e.data.swingBuilder);
  try {
    for (let visit = 1; visit <= 3; visit++) {
      bus.emit('sector:enter', { sectorId: 'sector_helios_prime' });
      for (let i = 0; i < 60; i++) {
        world.state.tick += 1;
        world.state.simTime += 0.5;
        runtime.update(0.5, world.state);
      }
      assert.equal(line().length, 6, `visit ${visit}: five anchors and the builder`);
    }
    for (const body of line()) {
      for (const st of world.stations) {
        const gap = hypot(body.pos.x - st.pos.x, body.pos.z - st.pos.z);
        assert.ok(gap >= st.data.dockRadius + SWING_LINE_TUNING.passageRadiusWu,
          `${body.data.scanLabel} stands ${Math.round(gap)} WU from ${st.data.stationId}`);
      }
    }
  } finally {
    runtime.destroy?.();
  }
});
