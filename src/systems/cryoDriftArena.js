// Cryo Drift — arena law. The room FREEZES CONTROL, not velocity.
//
// Three warm hulks shelter the pilot between straight deep-freeze channels. The level owns
// their geometry and the ruptured exhaust plume; this system reads that same map at the run's
// fixed anchor. Cold copies momentum and scales the helm to 0.35. Thermal Shock spends the
// freeze through the shared resolver, never by zeroing velocity first.
//
// This is not Helios ricochet, not Lagrange pull, and not Cinder current. The two kernel slots
// are occupancy markers for the coolant tank and heat manifold (strength 0), so the freeze cannot
// be a damping well. Boss role is data; no hull.

import {
  CRYO_LOCK_STATUS_ID,
  applyCryoLock,
} from '../combat/cryoLock.js';
import {
  BURNING_STATUS_ID,
  resolveThermalShock,
  thermalShockEligible,
} from '../combat/thermalShock.js';
import { createLineage, DEFAULT_CONSTRAINTS } from '../combat/attackLineage.js';
import {
  CRYO_CHANNELS,
  CRYO_HALF_X,
  CRYO_HALF_Z,
  CRYO_ISLANDS,
  CRYO_PLUME,
  CRYO_PROP_DOCKS,
  cryoLevelZoneAt,
} from '../data/cryoLevel.js';
import { SURVIVAL_ARENA_PHASES } from '../data/survivalWaves.js';

export const CRYO_ARENA_ID = 'cryo_drift';

// The head and tail begin on the liner's clear warm lip. The eastbound line
// crosses the west channel, then skims the hot plume short of the reactor hull.
export function cryoDeliveryLane(at) {
  const x0 = CRYO_ISLANDS.liner.x - 120;
  const x1 = CRYO_ISLANDS.reactor.x - 240;
  return {
    at: { x: finite(at?.x) + (x0 + x1) / 2, z: finite(at?.z) + CRYO_PLUME.from.z - 45 },
    halfLength: (x1 - x0) / 2,
  };
}

/** Cross the nearest warm lip, then resume hunting. Aim short of the solid
 * wreck inside the warm region. A scout already in shelter stalks outwards. */
export function cryoScoutCrossing(room, pos) {
  if (!room?.islands || !pos) return null;
  let best = Infinity;
  let destination = null;
  for (const wreck of Object.values(room.islands)) {
    const dx = pos.x - wreck.x;
    const dz = pos.z - wreck.z;
    const distance = Math.hypot(dx, dz);
    const margin = distance - wreck.warmRadius;
    if (Math.abs(margin) >= best) continue;
    best = Math.abs(margin);
    const radius = wreck.warmRadius + (margin <= 0 ? 140 : -100);
    destination = {
      x: wreck.x + (distance ? dx / distance : 1) * radius,
      z: wreck.z + (distance ? dz / distance : 0) * radius,
    };
  }
  return destination;
}

/** Wave-10 boss is a role over the existing dreadnought hull, not a new model. */
export const CRYO_BOSS_ROLE = Object.freeze({
  id: 'manifold_warden',
  hullId: 'dreadnought_boss',
  role: 'elite',
  law: CRYO_ARENA_ID,
  arms: 4,
  method: 'tumbling_subsystems',
  invulnerable: false,
});

// Compatibility bound for callers that display the room's reach. Zone admission uses the
// authored rectangle below, not a circular 420-WU field or an origin-centered warm island.
export const CRYO_FIELD_RADIUS = Math.hypot(CRYO_HALF_X, CRYO_HALF_Z);
export const CRYO_PROP_RADIUS = 70;

// FB-022: the coolant tank and heat manifold are real dynamic bodies — throwable, shootable.
// The pocket follows the body: a tank thrown into the exhaust keeps cooling a window of it
// (a vented charge, bounded while away from its dock); a dead prop's pocket is gone.
export const CRYO_PROP_MASS = 140;
export const CRYO_PROP_BODY_RADIUS = 12;
export const CRYO_PROP_VENT_TICKS = 480;
export const CRYO_PROP_HOME_EPS = 8;

function translate(spot, at) {
  return { ...spot, x: spot.x + at.x, z: spot.z + at.z };
}

function placeCryoToys(props) {
  const coolant = props.coolant && props.coolant[0];
  const heat = props.heat && props.heat[0];
  // A prop is verb-less like a gate: the pocket it anchors does the work, not the tank.
  const propToy = (id, propRole, spot) => ({
    id,
    kind: 'prop',
    propRole,
    ...(propRole === 'heat' ? { entityType: 'prop' } : {}),
    hazardType: 'debris',
    usable: true,
    // FB-022: materializes as a dynamic room solid; the pocket rides its body.
    solid: true,
    dynamic: true,
    pos: { x: spot.x, z: spot.z },
    radius: CRYO_PROP_BODY_RADIUS,
    mass: propRole === 'heat' ? 70 : CRYO_PROP_MASS,
  });
  return [
    ...(coolant ? [propToy('coolant_tank', 'coolant', coolant)] : []),
    ...(heat ? [propToy('heat_manifold', 'heat', heat)] : []),
  ];
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function statusList(value) {
  if (Array.isArray(value)) return value.slice();
  if (value && typeof value === 'object') {
    return Object.keys(value).filter((key) => value[key]);
  }
  return [];
}

function occupancyField(kind, center, extra = {}) {
  return {
    kind,
    center,
    radius: CRYO_PROP_RADIUS,
    strength: 0,
    falloff: 1.2,
    ...extra,
  };
}

/**
 * Legacy compass adapter for existing external callers. It is not the room's thermal map:
 * neither installation nor cryoZoneAt reads these retired quadrant keys.
 */
export function cryoThermalMap(phase, spin = 0) {
  const map = { nw: 'cold', ne: 'hot', sw: 'cold', se: 'hot' };
  switch (phase) {
    case 'furnace_active':
      map.nw = 'cold';
      map.ne = 'hot';
      map.sw = 'hot';
      map.se = 'hot';
      break;
    case 'shutter_alternating':
      map.nw = 'cold';
      map.ne = 'cold';
      map.sw = 'hot';
      map.se = 'hot';
      break;
    case 'boss': {
      const hotWestHalf = Math.cos(spin) >= 0;
      map.nw = 'cold';
      map.sw = 'cold';
      map.ne = hotWestHalf ? 'hot' : 'cold';
      map.se = hotWestHalf ? 'hot' : 'cold';
      break;
    }
    default:
      break;
  }
  return map;
}

export function cryoQuadrantKey(at, pos) {
  const dx = finite(pos && pos.x) - finite(at && at.x);
  const dz = finite(pos && pos.z) - finite(at && at.z);
  if (dx >= 0 && dz >= 0) return 'ne';
  if (dx < 0 && dz >= 0) return 'nw';
  if (dx < 0 && dz < 0) return 'sw';
  return 'se';
}

function nearProp(pos, spots, radius) {
  for (let i = 0; i < spots.length; i++) {
    const spot = spots[i];
    const reach = Number.isFinite(spot.radius) ? spot.radius : radius;
    const r2 = reach * reach;
    const dx = finite(pos.x) - finite(spot.x);
    const dz = finite(pos.z) - finite(spot.z);
    if (dx * dx + dz * dz <= r2) return true;
  }
  return false;
}

/**
 * The authored thermal map at a world point. Warm hulls shelter every portable pocket;
 * away from them the live props overlay the channels/plume. 'shock' is the existing internal
 * signal for overlapping portable sources, consumed once per exposure by survivalArena.
 */
export function cryoZoneAt(room, pos, friendly = false) {
  const at = room && room.at ? room.at : { x: 0, z: 0 };
  const dx = finite(pos && pos.x) - at.x;
  const dz = finite(pos && pos.z) - at.z;
  if (room && room.active === false) return 'outside';
  if (Math.abs(dx) > CRYO_HALF_X || Math.abs(dz) > CRYO_HALF_Z) return 'outside';
  const zone = cryoLevelZoneAt(dx, dz);
  const props = room && room.props ? room.props : { coolant: [], heat: [] };
  const onCoolant = nearProp(pos, props.coolant || [], CRYO_PROP_RADIUS);
  const onHeat = nearProp(pos, props.heat || [], CRYO_PROP_RADIUS);
  if (onHeat && friendly) return 'insulated';
  if (onHeat && zone === 'insulated') return 'hot';
  if (zone === 'insulated') return zone;
  if (onCoolant && onHeat) return 'shock';
  if (onCoolant) return 'cold';
  if (onHeat) return 'hot';
  return zone;
}

export function createCryoRoomLineage(tick = 0, state) {
  const spec = {
    digest: 'cryo_drift_room',
    constraints: {
      lineageProcBudget: DEFAULT_CONSTRAINTS.lineageProcBudget,
      generationMax: DEFAULT_CONSTRAINTS.generationMax,
      childMax: DEFAULT_CONSTRAINTS.childMax,
      sameTargetCooldownTicks: DEFAULT_CONSTRAINTS.sameTargetCooldownTicks,
      activeFamilyCap: DEFAULT_CONSTRAINTS.activeFamilyCap,
      descendantsPerTickMax: DEFAULT_CONSTRAINTS.descendantsPerTickMax,
    },
    trajectory: {},
    propagation: {},
  };
  return createLineage({ state, spec, createdTick: Number.isInteger(tick) ? tick : 0, sourceEntityId: CRYO_ARENA_ID });
}

/**
 * PURE thermal step for one body. Cryo Lock copies velocity. Thermal Shock adds impulse.
 * Never writes the caller's object.
 */
export function applyCryoDrift(body, room, options = {}) {
  const vx = finite(body && body.vx);
  const vz = finite(body && body.vz);
  const statuses = statusList(body && body.statuses);
  const zone = cryoZoneAt(room, body && body.pos, options.friendly === true);
  if (zone === 'outside' || zone === 'insulated') {
    return {
      ok: true,
      zone,
      vx,
      vz,
      controlScale: 1,
      statuses,
      shock: null,
    };
  }

  let next = statuses.slice();
  const wantsCold = zone === 'cold' || zone === 'shock';
  const wantsHot = zone === 'hot' || zone === 'shock';
  if (wantsCold && !next.includes(CRYO_LOCK_STATUS_ID)) next.push(CRYO_LOCK_STATUS_ID);
  if (wantsHot && !next.includes(BURNING_STATUS_ID)) next.push(BURNING_STATUS_ID);

  let controlScale = 1;
  let outVx = vx;
  let outVz = vz;
  if (wantsCold) {
    const locked = applyCryoLock({ vx, vz }, 1);
    outVx = locked.vx;
    outVz = locked.vz;
    controlScale = locked.controlScale;
  }

  let shock = null;
  if (thermalShockEligible(next)) {
    shock = resolveThermalShock(
      { id: body && body.id, pos: body && body.pos, vx: outVx, vz: outVz, statuses: next },
      { lineage: options.lineage || null, sourcePos: room && room.at ? room.at : { x: 0, z: 0 } },
    );
    if (shock && shock.ok) {
      outVx = shock.vx;
      outVz = shock.vz;
      next = shock.statuses.slice();
      controlScale = shock.controlScale;
    }
  }

  return {
    ok: true,
    zone: zone === 'shock' ? 'cold' : zone,
    vx: outVx,
    vz: outVz,
    controlScale,
    statuses: next,
    shock,
  };
}

/**
 * One fixed thermal map for every authored wave. The two kernel fields only mark the live
 * prop pockets; zero strength cannot pull the boulders or damp a drifting hull. The shared
 * level runtime places the static wrecks once, so the wave install owns only the two props.
 */
export function planCryoSpaceInstall({
  arenaPhase,
  at = { x: 0, z: 0 },
  lane = { x: 1, z: 0 },
  across = { x: 0, z: 1 },
  spin = 0,
} = {}) {
  // Arrival bearing and boss spin cannot rotate a room whose wrecks stay fixed for the run.
  void lane;
  void across;
  void spin;
  const phase = typeof arenaPhase === 'string' ? arenaPhase : 'idle';
  const active = SURVIVAL_ARENA_PHASES.includes(phase);
  const anchor = { x: finite(at && at.x), z: finite(at && at.z) };
  const islands = Object.fromEntries(Object.entries(CRYO_ISLANDS)
    .map(([id, island]) => [id, translate(island, anchor)]));
  const channels = CRYO_CHANNELS.map((channel) => ({
    ...translate(channel, anchor), dir: { ...channel.dir },
  }));
  const plume = {
    ...CRYO_PLUME,
    from: translate(CRYO_PLUME.from, anchor),
    to: translate(CRYO_PLUME.to, anchor),
  };
  const propDocks = {
    coolant: translate(CRYO_PROP_DOCKS.coolant, anchor),
    heat: translate(CRYO_PROP_DOCKS.heat, anchor),
  };
  // Separate dock records from the mutable pocket positions that follow live prop bodies.
  const props = {
    coolant: active ? [{ ...propDocks.coolant }] : [],
    heat: active ? [{ ...propDocks.heat }] : [],
  };
  return {
    phase,
    active,
    note: active
      ? 'cold channels keep momentum and weaken steering; warm wrecks shelter you from the cold'
      : 'inert room',
    fields: active ? [
      occupancyField('well', props.coolant[0]),
      occupancyField('repulsor', props.heat[0]),
    ] : [],
    mines: [],
    cover: false,
    toys: active ? placeCryoToys(props) : [],
    at: anchor,
    halfX: CRYO_HALF_X,
    halfZ: CRYO_HALF_Z,
    omitDeck: true,
    floorGravity: false,
    thermal: { defaultZone: 'cold', islands, channels, plume },
    islands,
    channels,
    plume,
    propDocks,
    props,
  };
}

/** The ordinary runtime and the pure space-level audit install the same room law. */
export function planCryoInstall({ arenaPhase, at, lane, across, spin } = {}) {
  return planCryoSpaceInstall({ arenaPhase, at, lane, across, spin });
}
