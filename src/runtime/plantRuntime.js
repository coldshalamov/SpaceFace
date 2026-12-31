// One scheduled system owns the selected children. A same-realm tool can
// fork the definition, but cannot steal another live runtime's listeners.
import { eventOnly } from '../systems/plantSupport.js';
import { noteSceneBody } from '../systems/sceneGround.js';
import { isRacingCorridorSession } from '../world/racingCorridor.js';
import { isSwarmRun } from '../core/runState.js';
import { ROADSIDE_PLANTS } from '../data/roadsideJobs.js';
import { getSimStepProfiler, nowNs } from '../core/simStepProfiler.js';
import { dedupError } from '../core/warnDedup.js';
import { RESIDENCY_TIER, sectorMembershipAtGlobal } from '../data/sectorCoordinates.js';

// A scene body this close to the pilot when the world lets its sector go is with him, not left behind.
// Sectors sit more than 10,000 wu apart, so nothing leaves the world where he could see it go.
export const SCENE_KEEP_WU = 2500;

// Integer keys are canonical subscription ranks. Combining the two groups
// interleaves them by rank and visits each shared child exactly once.
export function bindPlants(...groups) {
  const children = Object.freeze(Object.values(Object.assign({}, ...groups)));
  return Object.assign(Object.create(plantLifecycle), { children });
}

export async function loadPlants(door) {
  const flight = () => import('./flightPlants.js');
  const swarm = () => import('./swarmPlants.js');
  switch (door) {
    case 'swarm': return bindPlants((await swarm()).default);
    case 'adventure':
    case 'campaign':
    case 'lab':
    case 'flight': return bindPlants((await flight()).default);
    case null:
    case undefined: {
      // The current title still starts a world before the player chooses.
      const [a, b] = await Promise.all([flight(), swarm()]);
      return bindPlants(a.default, b.default);
    }
    default: throw new Error('Unknown plant door: ' + door);
  }
}

const CHILD_OWNERS = new WeakMap();
const ownsContext = (runtime) => Object.hasOwn(runtime, '_ctx') && runtime._ctx != null;
// Every door hears these. New Game (newGame()) and a load (save:restoring) restart each moment
// here, so no moment listens for either to forget what it held.
const RESET_EVENTS = new Set(['save:loaded', 'sector:exit', 'run:ended']);

export function plantDoorOf(plant) {
  const modes = plant && plant.modes;
  if (Array.isArray(modes)) {
    const hasSwarm = modes.includes('swarm');
    const hasFlight = modes.includes('flight');
    if (hasSwarm && !hasFlight) return 'swarm';
    if (hasSwarm && hasFlight) return 'all';
  }
  return 'flight';
}

function liveDoorFor(state) {
  return isSwarmRun(state?.run) ? 'swarm' : 'flight';
}

// Sector activation (lean-sim D1). A plant may declare `sectors: [...]` only when its update()
// opens with a pure mode/sector guard that returns for every other sector: no write, timer,
// spawn or emit before that return. The guard stays in the plant as the source of truth; the
// declaration only lets the runtime skip a call that would have returned untouched. Plants
// without a declaration are on every sector's list. test/plants-activation.test.mjs checks
// each declaration against its plant's own guard.
function plantSectorsOf(plant) {
  const sectors = plant && plant.sectors;
  return Array.isArray(sectors) && sectors.length > 0 ? sectors : null;
}

// Adventure (flight) plants are ambient vignettes: weather, wildlife, drift. They run hashed at
// 6 Hz, each plant on one fixed tick slot out of FLIGHT_PLANT_STRIDE, handed the dt of every
// tick since its last turn. Swarm plants and event listeners stay at full rate.
export const FLIGHT_PLANT_STRIDE = 10;

/** The tick slot a flight plant runs on: FNV-1a of its name (its door index if nameless). */
export function flightPlantPhase(plant, idx) {
  const text = String((plant && plant.name) || idx);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h % FLIGHT_PLANT_STRIDE;
}

// Cache each active door index once. A Swarm tick owns one list, a flight tick
// owns one hashed bucket. Both reference the same door roster and profiler keys.
function sectorListFor(doorList, sectorId, phases) {
  const slots = Array.from({ length: phases ? FLIGHT_PLANT_STRIDE : 1 }, () => []);
  for (let i = 0; i < doorList.length; i++) {
    // Keep the bound roster and its slot numbers stable even for listeners
    // that have no scheduled work. Only the dispatch list drops empty turns.
    if (doorList[i].update === eventOnly) continue;
    const sectors = plantSectorsOf(doorList[i]);
    if (!sectors || sectors.includes(sectorId)) slots[phases ? phases[i] : 0].push(i);
  }
  return slots;
}

// The profiler row id for a walked plant, built once per list instead of per call.
function profileKeysFor(list) {
  return list.map((plant, i) => `plants.${plant.name || i}`);
}

// Returns true when the plant came up clean. Init failures are logged and the child is
// simply not owned; one bad plant never takes the boot down.
function safeRun(name, fn) {
  try {
    fn();
    return true;
  } catch (err) {
    reportPlantFailure(name, err);
    return false;
  }
}

function reportPlantFailure(name, err) {
  dedupError('plants/' + name, '[plants] ' + name + ' lifecycle failed:', err);
}

export const plantLifecycle = {
  name: 'plants',
  init(ctx) {
    if (ownsContext(this)) return;
    this._ctx = ctx;
    this._plantsByDoor = { flight: [], swarm: [] };
    this._boundPlants = [];
    this._owned = [];
    this._restarting = false;
    // Ahead of every moment's own listeners: the old world is still here, so no id has been reused,
    // and what a moment arms while the saved sector is rebuilt is kept.
    this._offRestore = ctx.bus.on('save:restoring', () => this._startOver());
    // The world lets sectors go before a jump has moved the pilot, so what goes with them is settled
    // on arrival, ahead of anything a moment sets out there, or on the next turn.
    this._sectorsLetGo = false;
    this._offSectors = [
      ctx.bus.on('sector:demoted', () => { this._sectorsLetGo = true; }),
      ctx.bus.on('sector:enter', () => this._leaveBehind()),
    ];
    // Multiplexed door-aware event hub: all 300+ plants share ONE ctx.bus subscription per
    // event name instead of ~90 individual closures on physics:impact and ~60 on entity:killed.
    // On emit, the racing-corridor check and active door ('swarm' vs 'flight') run once, and
    // only plants belonging to the active door (plus RESET_EVENTS / dual-door plants) run.
    const eventHub = new Map(); // event -> { all: [], swarm: [], flight: [], off: fn }
    this._eventHub = eventHub;

    const invokeList = (list, payload, event) => {
      for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        try {
          entry.fn(payload, event);
        } catch (err) {
          reportPlantFailure(entry.name, err);
        }
      }
    };

    const ensureChannel = (event) => {
      let channel = eventHub.get(event);
      if (channel) return channel;
      channel = { all: [], swarm: [], flight: [], off: null };
      const dispatcher = (payload, evName) => {
        if (channel.all.length > 0) invokeList(channel.all, payload, evName);
        if ((!channel.flight.length && !channel.swarm.length) || isRacingCorridorSession(ctx.state)) return;
        const doorList = liveDoorFor(ctx.state) === 'swarm' ? channel.swarm : channel.flight;
        if (doorList.length > 0) invokeList(doorList, payload, evName);
      };
      channel.off = ctx.bus.on(event, dispatcher);
      eventHub.set(event, channel);
      return channel;
    };

    const removeFromBucket = (event, channel, bucket, record) => {
      const idx = bucket.indexOf(record);
      if (idx >= 0) bucket.splice(idx, 1);
      // A restart empties and refills a channel; keeping it keeps its place on the bus.
      if (!this._restarting && channel.all.length === 0 && channel.swarm.length === 0 && channel.flight.length === 0) {
        if (typeof channel.off === 'function') channel.off();
        eventHub.delete(event);
      }
    };

    const makePlantBus = (door, plantName) => {
      const plantBus = Object.create(ctx.bus);
      plantBus.on = (event, listener, options) => {
        if (options != null) {
          return ctx.bus.on(event, RESET_EVENTS.has(event) ? listener : (payload) => {
            if (!isRacingCorridorSession(ctx.state)) return listener(payload);
            return undefined;
          }, options);
        }
        const channel = ensureChannel(event);
        const bucket = RESET_EVENTS.has(event) ? channel.all : channel[door];
        const record = { fn: listener, name: plantName };
        bucket.push(record);
        return () => removeFromBucket(event, channel, bucket, record);
      };
      return plantBus;
    };

    // Removal is gated per world, not per plant. Give each plant an
    // independent overlay so roadside spawns and local overrides stay local.
    const helpers = Object.create(ctx.helpers || null);
    for (const method of ['removeEntity', 'despawnEntity']) {
      const base = ctx.helpers?.[method];
      if (typeof base === 'function') {
        helpers[method] = (...args) => !this._suppressPlantEntityRemoval && base.apply(ctx.helpers, args);
      }
    }
    for (const plant of this.children) {
      if (typeof plant.init !== 'function' || CHILD_OWNERS.has(plant)) continue;
      const door = plantDoorOf(plant);
      const plantHelpers = Object.create(helpers);
      const bodies = new Set();
      const roadside = ROADSIDE_PLANTS.has(plant.name);
      if (door !== 'swarm' && ctx.helpers?.spawnEntity) {
        plantHelpers.spawnEntity = (...args) => {
          const body = ctx.helpers.spawnEntity(...args);
          if (body?.id == null) return body;
          noteSceneBody(body);
          if (body.type !== 'projectile' && (roadside || !isSwarmRun(ctx.state.run))) bodies.add(body);
          if (bodies.has(body) && body.data && this._leftToTheDoor(body)) body.data.sceneBody = true;
          return body;
        };
      }
      const plantContext = { ...ctx, bus: makePlantBus(door, plant.name || 'plant'), helpers: plantHelpers };
      // The moment as it stood before its first boot: what a restart puts back.
      const pristine = { ...plant };
      if (safeRun(plant.name, () => plant.init(plantContext))) {
        CHILD_OWNERS.set(plant, this);
        this._boundPlants.push(plant);
        this._owned.push({ plant, plantContext, pristine, bodies, roadside });
        if (typeof plant.update === 'function') {
          if (door !== 'swarm') this._plantsByDoor.flight.push(plant);
          if (door !== 'flight') this._plantsByDoor.swarm.push(plant);
        }
      }
    }
    this._initBoundPlants = this._boundPlants;
    this._profileKeysByDoor = {
      flight: profileKeysFor(this._plantsByDoor.flight),
      swarm: profileKeysFor(this._plantsByDoor.swarm),
    };
    // Per-(door, sectorId) activation lists, built the first time a sector is flown.
    this._sectorLists = { flight: new Map(), swarm: new Map() };
    this._flightPhases = this._plantsByDoor.flight.map((p, i) => flightPlantPhase(p, i));
    // dt owed to each slot since it last ran; zeroed whenever the world, sector or clock jumps.
    this._flightPhaseAccumDt = new Float64Array(FLIGHT_PLANT_STRIDE);
    this._flightLast = { world: null, sector: undefined, tick: -1 };
    this._flightTickFallback = 0;
    // Leaving the sector or ending a run clears a half-done roadside job off its mark.
    this._flightResetOffs = ['sector:exit', 'run:ended'].map((event) => ctx.bus.on(event, () => {
      this._resetFlightClock();
      this._rearmRoadside();
    }));
  },
  newGame() {
    this._startOver();
  },
  update(dt, state) {
    if (!ownsContext(this) || state !== this._ctx.state) return;
    if (this._sectorsLetGo) this._leaveBehind();
    if (isRacingCorridorSession(state)) return;
    const profiler = getSimStepProfiler();
    const custom = this._boundPlants !== this._initBoundPlants;
    const door = liveDoorFor(state);
    const roster = custom ? this._boundPlants : this._plantsByDoor[door];
    const keys = profiler.active && !custom ? this._profileKeysByDoor[door] : null;
    const world = state.world;
    const sectorId = world?.currentSectorId;
    const phases = !custom && door === 'flight' ? this._flightPhases : null;
    const slot = phases ? this._advanceFlightClock(dt, state, world, sectorId) : 0;
    let active = null;
    if (!custom) {
      const cache = this._sectorLists[door];
      let slots = cache.get(sectorId);
      if (!slots) {
        slots = sectorListFor(roster, sectorId, phases);
        cache.set(sectorId, slots);
      }
      active = slots[slot];
    }

    let elapsed = phases ? this._flightPhaseAccumDt[slot] : dt;
    const profiling = profiler.active;
    for (let k = 0; k < (active || roster).length; k++) {
      const index = active ? active[k] : k;
      if (!active && phases && phases[index] !== slot) continue;
      const plant = roster[index];
      if (custom && typeof plant.update !== 'function') continue;
      try {
        const start = profiling ? nowNs() : 0;
        plant.update(elapsed, state);
        if (profiling) profiler.record(keys ? keys[index] : `plants.${plant.name || index}`, nowNs() - start);
      } catch (err) {
        reportPlantFailure(plant.name, err);
      }
      if (active && (state.world !== world || world?.currentSectorId !== sectorId)) {
        // Sector changed mid-pass. The remaining entries in this slot must see
        // the new sector through their own guards, in original roster order.
        if (phases) this._flightPhaseAccumDt.fill(0);
        active = null;
        elapsed = dt;
        k = index;
      }
    }
    if (phases) this._flightPhaseAccumDt[slot] = 0;
  },
  // Nothing a moment held in memory belongs to the world that is arriving. What must outlive that
  // is in the save (plantSupport keep/kept, or the roadside jobs' world facts).
  _startOver() {
    if (!ownsContext(this)) return;
    const world = this._ctx.state.world;
    for (const key in world) if (/^pl\d/.test(key)) delete world[key];
    for (const owned of this._owned) this._restart(owned);
    this._resetFlightClock();
  },
  // Put a moment back exactly as it stood before its first boot.
  _retire({ plant, pristine, bodies }) {
    safeRun(plant.name, () => plant.destroy?.());
    for (const key of Object.keys(plant)) if (!(key in pristine)) delete plant[key];
    Object.assign(plant, pristine);
    bodies.clear();
  },
  // Its bodies are already gone, so it may remove none: an id it still holds may name another body.
  _restart(owned) {
    this._restarting = this._suppressPlantEntityRemoval = true;
    this._retire(owned);
    safeRun(owned.plant.name, () => owned.plant.init(owned.plantContext));
    this._restarting = this._suppressPlantEntityRemoval = false;
  },
  _rearmRoadside() {
    for (const owned of this._owned) {
      if (!owned.roadside || !owned.bodies.size) continue;
      for (const body of owned.bodies) if (this._isLive(body)) this._ctx.helpers.removeEntity?.(body.id);
      this._restart(owned);
    }
  },
  _isLive(body) {
    return this._ctx.state.entities?.get(body.id) === body;
  },
  // The world lets a sector go with every body that names it as home. Most scenes name none, so the
  // door keeps count of their bodies. `data.sceneBody` also keeps them off the far shelf,
  // which would hand back a stranger the scene no longer knows.
  _leftToTheDoor(body) {
    return !body.homeSectorId && !body.data?.homeSectorId
      && !body.flags?.persistent && !body.flags?.missionPinned && !body.data?.missionId;
  },
  // What stands in a sector the world has let go leaves with it, unless the pilot has it with him.
  // A scene with nothing left can be met again; one that still holds a body of its own goes on.
  _leaveBehind() {
    if (!this._sectorsLetGo) return;
    this._sectorsLetGo = false;
    const { state, helpers } = this._ctx;
    const pilot = state.entities?.get(state.playerId);
    const resident = state.world?.residentSectors || {};
    for (const owned of this._owned) {
      if (owned.roadside) continue;
      let left = false;
      for (const body of owned.bodies) {
        if (!this._isLive(body)) { owned.bodies.delete(body); continue; }
        if (!this._leftToTheDoor(body)) continue;
        if (resident[sectorMembershipAtGlobal(body.pos)]?.tier !== RESIDENCY_TIER.RECORD_ONLY) continue;
        if (pilot && Math.hypot(body.pos.x - pilot.pos.x, body.pos.z - pilot.pos.z) < SCENE_KEEP_WU) continue;
        helpers.removeEntity?.(body.id);
        owned.bodies.delete(body);
        left = true;
      }
      if (left && !owned.bodies.size) this._restart(owned);
    }
  },
  _resetFlightClock() {
    if (this._flightPhaseAccumDt) this._flightPhaseAccumDt.fill(0);
    if (this._flightLast) this._flightLast.tick = -1;
  },
  _advanceFlightClock(dt, state, world, sectorId) {
    const STRIDE = FLIGHT_PLANT_STRIDE;
    const owed = this._flightPhaseAccumDt;
    const last = this._flightLast;
    const tick = Number.isInteger(state.tick) ? state.tick : this._flightTickFallback++;
    const gap = tick - last.tick;
    if (last.world !== world || last.sector !== sectorId || last.tick < 0 || gap < 0 || gap > STRIDE) {
      owed.fill(dt);
    } else {
      const span = dt * Math.max(1, gap);
      for (let i = 0; i < STRIDE; i++) owed[i] += span;
    }
    // Some tool hosts replace the sector directly without a sector:exit.
    // Retire their old props once instead of dispatching every away plant.
    if (last.sector !== sectorId && last.world) {
      for (const plant of this._plantsByDoor.flight) {
        if (plant._visiting && !plant.sectors.includes(sectorId)) {
          safeRun(plant.name, () => plant._leaveVisit());
        }
      }
    }
    last.world = world;
    last.sector = sectorId;
    last.tick = tick;
    return ((tick % STRIDE) + STRIDE) % STRIDE;
  },
  destroy() {
    if (!ownsContext(this)) return;
    if (this._flightResetOffs) {
      for (const off of this._flightResetOffs) if (typeof off === 'function') off();
      this._flightResetOffs = null;
    }
    this._offRestore?.();
    this._offRestore = null;
    for (const off of this._offSectors || []) off();
    this._offSectors = null;
    this._flightPhaseAccumDt = null;
    this._flightLast = null;
    this._flightPhases = null;
    for (const owned of this._owned) {
      if (CHILD_OWNERS.get(owned.plant) !== this) continue;
      this._retire(owned);
      CHILD_OWNERS.delete(owned.plant);
    }
    if (this._eventHub) {
      for (const channel of this._eventHub.values()) {
        if (typeof channel.off === 'function') channel.off();
      }
      this._eventHub.clear();
      this._eventHub = null;
    }
    this._boundPlants = [];
    this._owned = [];
    this._initBoundPlants = null;
    this._plantsByDoor = null;
    this._sectorLists = null;
    this._profileKeysByDoor = null;
    this._ctx = null;
  },
};
