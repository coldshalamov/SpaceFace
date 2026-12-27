// Native damage-port presentation planning.
//
// Combat owns whether a subsystem is destroyed or dependency-disabled. This module only maps
// that live state to a measured port release for the existing ActionVfx and gas-volume owners.
// It creates no Three.js objects, subscribes to no events, and never changes combat state.

import { SUBSYSTEM_BY_ID } from '../../data/combatDefs.js';
import { modelTruthHitVolume } from '../../data/modelTruth.js';

import { seed01, sleepingHull, tierEmitRates } from './bodyHitRead.js';
import { resolveDyingDrive } from '../thruster/systems/dyingDrive.js';
import { projectHullSocket, unprojectHullSocket } from '../instanceLayer/poseOffsets.js';
import { globalShipMicroMotion } from '../shipMicroMotion.js';
import { finite } from '../../core/math.js';

const TICK_HZ = 60;
const DEFAULT_CADENCE_TICKS = 9;
const DEFAULT_MAX_DURATION_TICKS = 216;
const DEFAULT_MAX_TRACKED = 48;
const DEFAULT_MAX_EMITS = 8;
const EPSILON = 1e-6;

const PORT_SOCKET_BY_SUBSYSTEM = Object.freeze({
  subsystem_tether_spool: 'socket_tether_spool',
  subsystem_transport_clamp: 'socket_transport_clamp',
});

function clamp(value, lo = 0, hi = 1) {
  return Math.max(lo, Math.min(hi, finite(value, lo)));
}

function entityFor(state, id) {
  if (!state || !state.entities) return null;
  if (typeof state.entities.get === 'function') {
    return state.entities.get(id) || state.entities.get(String(id))
      || (/^-?\d+$/.test(String(id)) ? state.entities.get(Number(id)) : null) || null;
  }
  if (typeof state.entities === 'object') return state.entities[id] || state.entities[String(id)] || null;
  return null;
}

function seatKey(entity, id) {
  return `${entity.id}:${entity.occupantGeneration ?? entity.id}:${id}`;
}

function damagePose(entity, row) {
  const motion = globalShipMicroMotion.peekRecord(entity.id);
  return row?.localPose ?? entity.localPose
    ?? (motion?.generation == null || motion.generation === entity.occupantGeneration ? motion?.localPose : null);
}

export function captureDamagePoint(out, entity, pos) {
  return unprojectHullSocket(out, pos.x - entity.pos.x, finite(pos.y, finite(entity.pos.y)) - finite(entity.pos.y),
    pos.z - entity.pos.z, finite(entity.rot), entity, damagePose(entity));
}

export function projectDamagePoint(out, entity, x, z, row = null, y = 0) {
  projectHullSocket(out, x, z, row?.rot ?? finite(entity.rot), entity, damagePose(entity, row), y);
  out.x += row?.x ?? entity.pos.x;
  out.y += finite(entity.pos.y);
  out.z += row?.z ?? entity.pos.z;
  const vel = out.vel ||= {};
  vel.x = finite(entity.vel?.x); vel.y = finite(entity.vel?.y); vel.z = finite(entity.vel?.z);
  return out;
}

function fract(value) {
  return value - Math.floor(value);
}

function normalizedPortFromVolume(volume) {
  if (!volume || !Array.isArray(volume.center) || volume.center.length < 2) return null;
  const x = finite(volume.center[0]);
  const z = finite(volume.center[1]);
  let extent = 0.14;
  if (Array.isArray(volume.halfExtents)) {
    extent = Math.max(finite(volume.halfExtents[0], 0), finite(volume.halfExtents[1], 0));
  } else if (Number.isFinite(volume.radius)) {
    extent = Math.max(0, volume.radius);
  }
  return { x, z, extent, box: volume.halfExtents, measured: volume.measured === true };
}

function normalizedPortFromSocket(runtime, subsystemId) {
  const socketId = PORT_SOCKET_BY_SUBSYSTEM[subsystemId];
  if (!socketId || !runtime || !runtime.sockets) return null;
  const socket = runtime.sockets[socketId];
  if (!socket || !Array.isArray(socket.localPos)) return null;
  return {
    x: finite(socket.localPos[0]),
    z: finite(socket.localPos[1]),
    extent: 0.16,
    measured: false,
    source: 'combatSocket',
  };
}

function normalizedPortFromCombatDef(subsystemId) {
  const row = SUBSYSTEM_BY_ID.get(subsystemId);
  const volume = row && row.volume;
  if (!volume || !Array.isArray(volume.center)) return null;
  const port = normalizedPortFromVolume(volume);
  if (port) port.source = 'combatVolume';
  return port;
}

function portLocalPosition(entity, runtime, subsystemId) {
  // Model truth names the authored engine/weapon/sensor sockets when a renderable has them.
  // Combat sockets and the combat volume remain deterministic fallbacks for ships without a
  // measured GLB row, so the release never falls back to an arbitrary hull centre.
  const measured = normalizedPortFromVolume(modelTruthHitVolume(entity, subsystemId));
  if (measured) {
    measured.source = 'modelTruthHitVolume';
    return measured;
  }
  return normalizedPortFromSocket(runtime, subsystemId) || normalizedPortFromCombatDef(subsystemId);
}

// The planner lends the scar reader the fitted geometry only while ports are active.
// Condition is always read through the combat row, never copied into scar slots.
const activeHulls = new WeakMap();

function layout(entity, runtime) {
  const seats = new Map();
  let nose = 0;
  for (const id in runtime.subsystems) {
    const port = portLocalPosition(entity, runtime, id);
    if (!port) continue;
    seats.set(id, port);
    nose = Math.max(nose, port.x);
  }
  return { seats, nose, runtime, bindings: new WeakMap(), life: entity.occupantGeneration };
}

export function woundSeat(slot, entity, runtime = null) {
  const fit = runtime ? layout(entity, runtime) : activeHulls.get(entity);
  // Cached and fresh seats both require a live failure below.
  if (!fit || fit.life !== entity.occupantGeneration || sleepingHull(entity, true)
    || slot.hullId !== entity.id || (slot.hullGeneration ?? null) !== (entity.occupantGeneration ?? null)) return null;
  const prior = fit.bindings.get(slot);
  if (prior && prior.serial === slot.serial) {
    return prior.seat && stateMode(fit.runtime.subsystems[prior.seat]) ? prior.seat : null;
  }
  const radius = Math.max(0.5, finite(entity.radius, 6));
  let best = Infinity, seat = null;
  for (const [id, port] of fit.seats) {
    const dx = slot.lx / radius - port.x, dz = slot.lz / radius - port.z;
    const dist = dx * dx + dz * dz;
    if (port.box ? Math.abs(dx) > port.box[0] || Math.abs(dz) > port.box[1] : dist > port.extent ** 2) continue;
    if (dist < best) {
      best = dist;
      seat = port.x > 0 && port.x === fit.nose ? null : id;
    }
  }
  fit.bindings.set(slot, { serial: slot.serial, seat });
  return seat && stateMode(fit.runtime.subsystems[seat]) ? seat : null;
}

function stateMode(subsystem) {
  if (!subsystem) return null;
  if (subsystem.destroyed === true) return 'rupture';
  // A dependency-disabled child is real state, but it did not itself rupture. It gets a brief
  // low-energy cooling release so a power failure reads as a cascade instead of five identical
  // bright vents.
  if (subsystem.effectiveDisabled === true) return 'dependencyCooling';
  return null;
}

function entityHullFraction(entity) {
  const hp = finite(entity.hull ?? entity.hp, NaN);
  const maxHp = finite(entity.hullMax ?? entity.maxHp, NaN);
  return Number.isFinite(hp) && maxHp > EPSILON ? clamp(hp / maxHp) : 1;
}

/**
 * Resolve one live subsystem to a world-space release port.
 *
 * The returned object is intentionally renderer-neutral. `contactPoint` and `direction` can be
 * passed directly to ActionVfx.emit('salvage:reactorVented', ...)`, while the same coordinates
 * feed GasVolumeField.emitVent({ world: true, ... }).
 */
export function resolveDamagedPort(entity, runtime, subsystemId, options = {}) {
  if (!runtime?.subsystems) return null;
  const subsystem = runtime.subsystems[subsystemId];
  const mode = options.sweep ? 'sweep' : stateMode(subsystem);
  if (!mode || sleepingHull(entity, !options.sweep) || !entity.pos) return null;
  const fit = options.fit ?? layout(entity, runtime);
  const port = fit.seats.get(subsystemId);
  if (!port || (port.x > 0 && port.x === fit.nose)) return null;

  const radius = Math.max(0.5, finite(entity.radius, 6));
  const rotation = finite(entity.rot);
  const localX = port.x * radius;
  const localZ = port.z * radius;
  const length = Math.hypot(localX, localZ);
  let localHeading;
  if (length > 0.08) {
    localHeading = Math.atan2(localZ, localX);
  } else if (subsystemId === 'subsystem_drive') {
    localHeading = Math.PI;
  } else if (subsystemId === 'subsystem_power' || subsystemId === 'subsystem_tether_spool') {
    localHeading = Math.PI * 0.5;
  } else {
    localHeading = 0;
  }
  const heading = rotation + localHeading;
  const outwardX = Math.cos(heading);
  const outwardZ = Math.sin(heading);
  const contactPoint = projectDamagePoint({}, entity, localX, localZ, options.row);
  const hull = entityHullFraction(entity);
  const destruction = mode === 'rupture';
  const ageTicks = Math.max(0, Math.floor(finite(options.ageTicks)));
  const dependencyDisabled = mode === 'dependencyCooling';
  const key = seatKey(entity, subsystemId);
  const seedBase = seed01(key);
  const pulse = Math.max(0, Math.floor(finite(options.pulse)));
  const drive = subsystemId === 'subsystem_drive';
  const power = subsystemId === 'subsystem_power';
  const fault = !options.sweep && (drive || power) && ageTicks >= 18;
  // No definition sets fuelFed yet. Assume drive and power are fed until defs carry fuel truth.
  const fuelFed = destruction && (drive || power) && subsystem.fuelFed !== false;
  const ageS = ageTicks / TICK_HZ;
  const rates = tierEmitRates(0, { subsystemId, destroyed: destruction, effectiveDisabled: dependencyDisabled,
    fault, fuelFed, ageS });
  const dying = fault && drive
    ? resolveDyingDrive(hull, options.simTime ?? ageS, seedBase, options.accessibility, subsystem) : null;
  const flicker = dying?.sputter ?? (fault && !options.accessibility?.reducedFlash
    && !options.accessibility?.reducedMotion ? seed01(key, pulse) * 0.55 : 0);
  const phase = options.sweep ? 'sweep' : dependencyDisabled ? 'cooling'
    : ageTicks < 15 ? 'release' : rates.fire ? 'flame' : 'sustain';
  const severity = options.sweep ? 0.035 : (dependencyDisabled ? 0.10 : rates.fire ? 0.48 : 0.23) * (1 - flicker);

  return {
    key, vel: contactPoint.vel, fault, dying, fuelFed, rates, flame: rates.fire > 0,
    entityId: entity.id,
    subsystemId,
    // vfx.js adds the hot orange ActionVfx fan only to rupture rows.
    // Keep the preceding thin release and unfed leaks on its gas-only path.
    mode: destruction && !rates.fire ? 'coolant' : mode,
    dependencyDisabled,
    destroyed: destruction,
    portSource: port.source || 'combatVolume',
    contactPoint,
    direction: { x: outwardX, z: outwardZ },
    heading,
    occluder: {
      x: finite(entity.pos.x), y: finite(entity.pos.y, 0), z: finite(entity.pos.z),
      radius: radius * 0.78,
    },
    radius: Math.max(2.5, radius * (0.30 + port.extent * 0.35)),
    scale: Math.max(2.8, radius * (rates.fire ? 0.62 : 0.28)),
    severity,
    phase,
    ageS,
    lifeScale: options.sweep ? 0.16 : rates.fire ? 0.85 : 0.42,
    seed: fract(seedBase + pulse * 0.38196601125),
    hullFraction: hull,
    pulse,
  };
}

/**
 * Bounded, deterministic cadence owner for damaged-port releases. Call once per render update;
 * it returns only due pulses, so callers can feed the existing native surface and gas pools
 * without creating a new renderer or repeatedly replaying the same event.
 */
export class DamagedPortVfxPlanner {
  constructor({ cadenceTicks = DEFAULT_CADENCE_TICKS, maxDurationTicks = DEFAULT_MAX_DURATION_TICKS,
    maxTracked = DEFAULT_MAX_TRACKED, maxEmits = DEFAULT_MAX_EMITS } = {}) {
    this.cadenceTicks = Math.max(1, Math.floor(finite(cadenceTicks, DEFAULT_CADENCE_TICKS)));
    this.maxDurationTicks = Math.max(this.cadenceTicks, Math.floor(finite(maxDurationTicks, DEFAULT_MAX_DURATION_TICKS)));
    this.maxTracked = Math.max(1, Math.floor(finite(maxTracked, DEFAULT_MAX_TRACKED)));
    this.maxEmits = Math.max(1, Math.floor(finite(maxEmits, DEFAULT_MAX_EMITS)));
    this._records = new Map();
    this._activeKeys = new Set();
  }

  reset() {
    for (const rec of this._records.values()) activeHulls.delete(rec.entity);
    this._lastTick = null;
    this._records.clear();
    this._activeKeys.clear();
  }

  collect(state, out = []) {
    out.length = 0;
    const table = state && state.combat && state.combat.entities;
    if (!table || typeof table !== 'object') {
      this.reset();
      return out;
    }
    const tick = Number.isInteger(state.tick)
      ? state.tick
      : Math.max(0, Math.floor(finite(state.simTime) * TICK_HZ)); // one-clock: fallback tick key for a state with no integer tick; a sim-tick index, not motion
    if (tick < this._lastTick) this.reset();
    const fresh = this._lastTick == null;
    this._lastTick = tick;
    this._activeKeys.clear();
    const low = state.settings?.video?.particleQuality === 'low';
    const accessibility = { reducedFlash: low || state.settings?.accessibility?.flashReduce,
      reducedMotion: state.settings?.video?.motionReduce };
    for (const id of Object.keys(table).sort()) {
      const runtime = table[id];
      const entity = entityFor(state, id);
      if (!entity?.pos || !runtime?.subsystems) continue;
      const subsystemIds = Object.keys(runtime.subsystems);
      const damaged = subsystemIds.some(key => stateMode(runtime.subsystems[key]));
      if (sleepingHull(entity, damaged)) continue;
      let fit;
      for (const subsystemId of subsystemIds.sort()) {
        const subsystem = runtime.subsystems[subsystemId];
        const mode = stateMode(subsystem);
        if (!mode && !this._records.size) continue;
        const key = seatKey(entity, subsystemId);
        let tracked = this._records.get(key);
        if (!mode) {
          if (tracked?.live && subsystem?.health > 0) {
            fit ??= layout(entity, runtime);
            const sweep = resolveDamagedPort(entity, runtime, subsystemId, { fit, sweep: true });
            if (sweep) out.push(sweep);
          }
          continue;
        }
        fit ??= layout(entity, runtime);
        const port = fit.seats.get(subsystemId);
        if (!port || (port.x > 0 && port.x === fit.nose)) continue;
        if (!tracked && this._records.size >= this.maxTracked) continue;
        this._activeKeys.add(key);
        activeHulls.set(entity, fit);
        if (!tracked || tracked.mode !== mode) {
          // A load has no witnessed strike. Resume the seeded steady cadence.
          const age = fresh ? 36 + (tick + Math.floor(seed01(key) * 60)) % 60 : 0;
          tracked = { entity, mode, live: !fresh, startTick: tick - age,
            lastPulseTick: tick - this.cadenceTicks, pulse: Math.floor(age / this.cadenceTicks) };
          this._records.set(key, tracked);
        }
        if (tracked.entity !== entity && activeHulls.get(tracked.entity) === tracked.fit) {
          activeHulls.delete(tracked.entity);
        }
        tracked.entity = entity;
        tracked.fit = fit;
        const ageTicks = tick - tracked.startTick;
        if (ageTicks < 6 || (mode === 'dependencyCooling' && ageTicks > Math.min(72, this.maxDurationTicks))
          || tick - tracked.lastPulseTick < this.cadenceTicks) continue;
        tracked.lastPulseTick = tick;
        const record = resolveDamagedPort(entity, runtime, subsystemId, {
          fit, ageTicks, accessibility, simTime: state.simTime ?? tick / TICK_HZ, pulse: tracked.pulse++,
        });
        if (record) out.push(record);
      }
    }
    // Terminal sweeps are bounded by maxTracked and cannot be deferred after purge.
    if (out.length > this.maxEmits) {
      out.sort((a, b) => Number(b.mode === 'sweep') - Number(a.mode === 'sweep')
        || (Number(b.destroyed) - Number(a.destroyed))
        || (b.severity - a.severity) || a.key.localeCompare(b.key));
      let keep = this.maxEmits;
      while (out[keep]?.mode === 'sweep') keep++;
      out.length = keep;
    }
    for (const [key, rec] of this._records) {
      if (this._activeKeys.has(key)) continue;
      if (activeHulls.get(rec.entity) === rec.fit) activeHulls.delete(rec.entity);
      this._records.delete(key);
    }
    return out;
  }
}
