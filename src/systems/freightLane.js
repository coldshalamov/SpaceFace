// The Foundry and Cryo freight lane.
//
// A freight string crosses the Foundry on a deterministic timetable: five 400 t
// containers, 30 WU apart, west to east through the room's centre at 140 WU/s.
// Three seconds before each departure the lane lights blink amber and the west
// end sounds the hauler foghorn. The containers are real dynamic bodies driven
// through the physics membrane (force servo, never position writes), so the
// crush is a physical consequence: hulls at or under 32 t die outright, heavier
// ships lose 60% of max hull and are shoved perpendicular out of the lane at
// ~120 WU/s, the player loses 40% and is shoved the same way, and loose rocks /
// debris / loose containers get the perpendicular shove only. String kills are
// environment kills — unless impulse provenance says a player threw the body
// into the lane inside `contact.thrownProvenanceS`, in which case it is theirs.
//
// The Line can latch a container (type 'container' is attachable, 400 t is the
// Class III full-control ceiling). While any active attachment on a string
// member holds tension above the hold threshold for FREIGHT_HOLD_TICKS the
// container cuts loose from the string: it keeps its body and mass, becomes an
// ordinary heavy dynamic body, and stays the arena's heaviest throwable.
//
// The director is hosted on the survivalArena slot like the swarm event
// director: init() once, arm() from _onWavePlanned (Foundry only), update()
// every fixed tick, teardown() with the room. All scheduling keys off
// state.simTime — no wall time, no ambient randomness; a given seed/wave/anchor
// produces the same lane, the same timetable, and the same string ids.
//
// In a staged Foundry round (src/data/foundryStages.js) there is no timetable. The lane keeps one
// scripted train instead: it stands where the stage says, runs when it is told to, and is the pilot's
// own weapon while it runs. See "the scripted train" below for what it takes and what it tells.

import { finite } from '../core/math.js';
import { Masks } from '../core/entity.js';
import {
  writePhysicsControl,
  queuePhysicsImpulse,
} from '../core/physicsAuthority.js';
import { getCombatKernel } from '../combat/kernel.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { hasStepSpatialQuery, queryStepCandidates, STEP_MASK } from '../core/spatialQuery.js';
import { C_CRASH } from '../core/battle/battleLayout.js';
import { readPlayerAssistChain, readRecentImpulseProvenance, recordImpulseProvenance } from '../combat/impulseKernel.js';
import { FOUNDRY_WEIGHBRIDGE_SHUTTER } from '../data/foundryHall.js';
import { foundryLevelOf, foundryStagesOfRound, foundryTrainPlace } from '../data/foundryStages.js';
import { SWARM_FEEL_PROFILE } from '../data/swarmFeelProfile.js';
import { SWARM_RULESET } from '../data/swarmMode.js';
import { FOUNDRY_ARENA_ID, SWARM_DEBRIS_FIGHT_RADIUS } from '../data/swarmArenaLayout.js';
import { CRYO_ARENA_ID, cryoDeliveryLane } from './cryoDriftArena.js';
import { OUT_OF_SIGHT_WU } from './foundryEndings.js';
import { hearWorksHorn } from './foundryGate.js';
import { activeFoundryHall } from './foundryHallRuntime.js';

// ---- authored constants (packet A01-02 / Lane 2) ----------------------------

/** The lane spans the playable diameter: the same radius the debris ring marks as the fight. */
export const FREIGHT_LANE_HALF_LENGTH = SWARM_DEBRIS_FIGHT_RADIUS;
export const FREIGHT_FIRST_DEPART_S = 20;
// The Cryo delivery is already underway when its fight opens.
export const CRYO_DELIVERY_FIRST_DEPART_S = 8;
export const FREIGHT_PERIOD_S = 40;
/** Rush Hour — twice the cadence, and strings run back the other way between departures. */
export const FREIGHT_RUSH_PERIOD_S = 20;
export const FREIGHT_RUSH_FIRST_S = 8;
/**
 * PIT-01 — the lane debuts on 'Mind the Gap': the Foundry's fourth round is the
 * first one the lane runs at all ("the lane runs for the first time"). Earlier
 * rounds still arm the room beside it — they just send no traffic down it.
 */
export const FREIGHT_DEBUT_WAVE = 4;
export const FREIGHT_WARN_LEAD_S = 3;
export const FREIGHT_BLINK_HZ = 2;
export const FREIGHT_STRING_COUNT = 5;
export const FREIGHT_SPACING_WU = 30;
export const FREIGHT_SPEED_WU_S = 140;
export const FREIGHT_CONTAINER_MASS_T = 400;
export const FREIGHT_CONTAINER_RADIUS = 18;
export const FREIGHT_CONTAINER_HULL = 100000;
export const FREIGHT_LIGHT_KILL_MASS_T = 32;
export const FREIGHT_HEAVY_HULL_FRACTION = 0.6;
export const FREIGHT_PLAYER_HULL_FRACTION = 0.4;
export const FREIGHT_SHOVE_WU_S = 120;
/** Cut loose after this long held above the hold threshold — the packet's 0.5 s. */
export const FREIGHT_HOLD_TICKS = 30;
// A cargo clamp yields to a pull that would accelerate the box at 10 WU/s².
// A stronger spool must not make the same clamp harder to pull loose.
export const FREIGHT_CLAMP_FORCE = FREIGHT_CONTAINER_MASS_T * 10;
export const FREIGHT_HOLD_TENSION_RATIO = 0.75;
/** A reel counts as "active hauling" for this many ticks after the last reel step. */
export const FREIGHT_REEL_ACTIVE_TICKS = 15;
/** Anchor-side speed across the lane (a swing) or against it (a haul-back) that counts as active. */
export const FREIGHT_ACTIVE_SPEED_WU_S = 40;
const FREIGHT_THROW_PROVENANCE_TICKS = Math.round(SWARM_FEEL_PROFILE.contact.thrownProvenanceS * 60);
/** Velocity servo — the same law the shutters ride, tuned for a 400 t body at 140 WU/s. */
const FREIGHT_SERVO = Object.freeze({ gainPos: 6, gainVel: 2.5, maxSpeed: 200 });
/** The servo must out-force anything the room can throw at the string. */
const FREIGHT_SERVO_MAX_FORCE = 4000000;
/** Dynamic bodies the string pushes aside (ships/drones get the crush law instead). */
const FREIGHT_LOOSE_TYPES = new Set([
  'asteroid', 'wreck', 'debris', 'payload', 'container', 'pickup', 'mine',
]);
const FREIGHT_OWNER = 'survival-freight';
const FREIGHT_HORN = 'sfx_hauler_foghorn';

// ---- the scripted train -----------------------------------------------------
/** The least warning a scripted train gives between its horn and its first movement, in seconds. */
export const FREIGHT_TRAIN_WARN_S = 1.5;
/**
 * With the pilot on the rail this close ahead it holds its brakes for up to this much longer. A Hornet is off
 * the rail in half a second, a Leviathan in 3.3: warning, hold and run-up together leave each of them the time.
 */
export const FREIGHT_TRAIN_HOLD_S = 1.5;
const FREIGHT_TRAIN_HOLD_REACH = 210;
/** Pulls away and brakes at this rate: half a second to full speed. */
export const FREIGHT_TRAIN_ACCEL = 280;
/** From car to car. At the timetable's 30 the cars overlap, and at rest they push each other apart. */
export const FREIGHT_TRAIN_SPACING_WU = 100;
export const FREIGHT_TRAIN_RADIUS = 40;
/** Under this speed a scripted car is a wall: it hurts and shoves nobody. */
export const FREIGHT_TRAIN_HARM_SPEED = 40;
/** What a scripted train writes on whatever it hits. Being a cause word (swarmJuice.js) makes it room pay. */
const FREIGHT_TRAIN_TAG = 'freight_train';
const FREIGHT_TRAIN_MAX_SPEED = 260;
/** What a train that was held back may add to its speed to make up the distance. */
const FREIGHT_TRAIN_CATCH_UP = 16;
/** What the train stands through. The hall stays up for the same three. */
const FREIGHT_TRAIN_KEPT = new Set(['wave_cleared', 'rearm', 'run_ended']);
/** Sent with no place to stop. */
const OFF_THE_RAIL = Object.freeze({});
/** While a wall still stands in its way it asks again this often. */
const LEAVING_ASKS_TICKS = 30;
const FREIGHT_TRAIN_LAMP = Object.freeze({ standing: 'low', warned: 'flare', running: 'full', gone: 'off' });

/**
 * PURE: a train `t` seconds after it starts on a run of `dist` (Infinity: off the end of the rail).
 * It pulls away, cruises and brakes to rest. Writes { s, v, a }: how far it has come, its speed, its pull.
 */
export function freightTrainRun(t, dist, speed, out = {}) {
  const top = Math.min(speed, Math.sqrt(dist * FREIGHT_TRAIN_ACCEL));
  const ramp = top / FREIGHT_TRAIN_ACCEL;
  const brakeAt = dist / top;
  if (t <= 0) { out.s = 0; out.v = 0; out.a = 0; }
  else if (t < ramp) { out.s = FREIGHT_TRAIN_ACCEL * t * t / 2; out.v = FREIGHT_TRAIN_ACCEL * t; out.a = FREIGHT_TRAIN_ACCEL; }
  else if (t < brakeAt) { out.s = top * (t - ramp / 2); out.v = top; out.a = 0; }
  else if (t < brakeAt + ramp) {
    const left = brakeAt + ramp - t;
    out.s = dist - FREIGHT_TRAIN_ACCEL * left * left / 2; out.v = FREIGHT_TRAIN_ACCEL * left; out.a = -FREIGHT_TRAIN_ACCEL;
  } else { out.s = dist; out.v = 0; out.a = 0; }
  return out;
}

function simTimeOf(state) {
  return Number.isFinite(state && state.simTime)
    ? state.simTime
    : Math.max(0, Number(state && state.tick) || 0) / 60;
}

function positiveMass(entity) {
  const mass = finite(entity && entity.mass, 0);
  if (mass > 0) return mass;
  const body = entity && entity.physicsBody;
  return Math.max(1, finite(body && body.mass, 1));
}

/** PURE: the lane truth for one install — a west-to-east run through the room centre. */
export function planFreightLane({ at = null, halfLength = null } = {}) {
  const cx = finite(at && at.x, 0);
  const cz = finite(at && at.z, 0);
  // FOUNDRY-HALL-1: the closed hall hands its own length, so strings are born and retired
  // inside the freight tunnels beyond its portals rather than mid-floor.
  const half = Number.isFinite(halfLength) && halfLength > 0 ? halfLength : FREIGHT_LANE_HALF_LENGTH;
  return {
    kind: 'freightLane',
    x0: cx - half,
    z0: cz,
    x1: cx + half,
    z1: cz,
    dirX: 1,
    dirZ: 0,
    halfLength: half,
  };
}

/**
 * The hosted director. ctx is the system ctx ({ state, bus, helpers, registry });
 * update/teardown are called from the survivalArena slot.
 */
export function createFreightLaneDirector(ctx) {
  const bus = ctx && ctx.bus;
  const helpers = (ctx && ctx.helpers) || {};
  let armed = null;       // { lane, arenaId, installedAt, wave, seed, nextDepartAt, warnAt, dir }
  let strings = [];       // live strings: { id, departAt, members: [entity], dir }
  let stringSerial = 0;
  let runStrings = 0;      // strings sent since this run started
  // A staged round's rail { lane, wave, runToken }, and the one scripted train on it. Both outlive `armed`.
  let rail = null;
  // { id, wave, runToken, lane, arenaId, members, homes, facing, dir, move, told, scripted, sent, hitMark }
  let train = null;
  let trainSerial = 0;
  const runScratch = { s: 0, v: 0, a: 0 };
  let raiseShutter = null; // the staged level's keeper takes the Weighbridge's shutter out of the way
  let warnEmit = null;    // payload of the last warning, for tests/diag
  const contactScratch = [];
  const railStart = { x: 0, z: 0 }, railEnd = { x: 0, z: 0 };
  const contactMask = STEP_MASK.ENTITIES | STEP_MASK.COLLISION_FOOTPRINT;
  const contactReach = FREIGHT_CONTAINER_RADIUS + 2;
  const unsubs = [];

  function emit(name, payload) {
    if (bus && typeof bus.emit === 'function') bus.emit(name, payload);
  }

  function kernel() {
    try { return getCombatKernel(ctx); } catch (_) { return null; }
  }

  function arm({ arenaId = null, at = null, halfLength = null, installedAt = null, wave = 0, seed = 1 } = {}) {
    teardown('rearm');
    rail = null;
    const run = ctx.state?.run;
    const level = arenaId === FOUNDRY_ARENA_ID ? foundryLevelOf(run) : null;
    if (foundryStagesOfRound(level, wave).length) {
      rail = { lane: planFreightLane({ at, halfLength }), wave, runToken: run.retireToken };
      _setTrainForRound(foundryTrainPlace(level, wave));
      return;
    }
    _setTrainForRound(null);
    // Foundry traffic debuts in round four; the Cryo delivery runs in its own round.
    const cryoDelivery = arenaId === CRYO_ARENA_ID && wave === 12 && ctx.state?.run?.ruleset === SWARM_RULESET;
    if (!cryoDelivery && (arenaId !== FOUNDRY_ARENA_ID || wave < FREIGHT_DEBUT_WAVE)) return;
    const lane = planFreightLane(cryoDelivery ? cryoDeliveryLane(at) : { at, halfLength });
    const t0 = Number.isFinite(installedAt) ? installedAt : simTimeOf(ctx.state);
    const firstDeparture = cryoDelivery ? CRYO_DELIVERY_FIRST_DEPART_S : FREIGHT_FIRST_DEPART_S;
    armed = {
      lane,
      arenaId,
      installedAt: t0,
      wave,
      seed,
      nextDepartAt: t0 + firstDeparture,
      warnAt: t0 + firstDeparture - FREIGHT_WARN_LEAD_S,
      dir: 1,
      periodS: FREIGHT_PERIOD_S,
      alternateDir: false,
    };
  }

  /** One car on the rail. `extra` is what this kind of train adds to its data. */
  function _spawnCar(id, index, pos, vel, name, extra) {
    const radius = extra?.scriptedTrain ? FREIGHT_TRAIN_RADIUS : FREIGHT_CONTAINER_RADIUS;
    return helpers.spawnEntity({
      type: 'container',
      team: 0,
      pos,
      vel,
      rot: 0,
      angVel: 0,
      radius,
      mass: FREIGHT_CONTAINER_MASS_T,
      hull: FREIGHT_CONTAINER_HULL,
      hullMax: FREIGHT_CONTAINER_HULL,
      collides: true,
      collisionMask: Masks.SHIP | Masks.STATION | Masks.ASTEROID
        | Masks.PROJECTILE | Masks.DRONE | Masks.PAYLOAD,
      physicsBody: {
        schemaVersion: 1,
        radius,
        mass: FREIGHT_CONTAINER_MASS_T,
        inertiaY: Math.max(8, Math.round(FREIGHT_CONTAINER_MASS_T * radius ** 2 * 0.4)),
        dynamic: true,
        ccd: true,
        material: 'station',
        revision: 0,
      },
      data: {
        roomOwner: FREIGHT_OWNER,
        freightString: id,
        freightIndex: index,
        ...extra,
        masslineTetherable: true,
        // The line runs to its timetable whoever is looking. Without this pin a box born in a tunnel
        // far from the pilot is put to sleep by distance and stands at the portal, riders and all.
        transitCritical: true,
        ...(!extra?.scriptedTrain && {
          packagedPropFile: 'places/place_cargo_pod_standard.glb',
          packagedPropSlot: 'place',
          packagedPropRadius: radius,
        }),
        name,
      },
    });
  }

  function _spawnString(state, departAt) {
    if (typeof helpers.spawnEntity !== 'function') return null;
    const lane = armed.lane;
    // C01-05 — the Yardmaster reverses the lane: the string spawns at the trailing
    // edge of its travel direction and the exit poll flips with it.
    const dir = armed.dir === -1 ? -1 : 1;
    const id = `freight-w${armed.wave}-s${stringSerial++}`;
    runStrings += 1;
    const members = [];
    for (let i = 0; i < FREIGHT_STRING_COUNT; i++) {
      const e = _spawnCar(id, i,
        { x: dir === 1 ? lane.x0 - i * FREIGHT_SPACING_WU : lane.x1 + i * FREIGHT_SPACING_WU, z: lane.z0 },
        { x: lane.dirX * FREIGHT_SPEED_WU_S * dir, z: lane.dirZ * FREIGHT_SPEED_WU_S * dir },
        armed.arenaId === CRYO_ARENA_ID ? 'CRYO FREIGHT' : 'FOUNDRY FREIGHT',
        // The middle car carries the run's string count (1-based): pl65LooseContainer finds
        // its latch half-sprung on every tenth string.
        i === 2 ? { stringIndex: runStrings } : null);
      if (e) members.push(e);
    }
    if (!members.length) return null;
    const rec = { id, departAt, members, dir, lane, arenaId: armed.arenaId };
    strings.push(rec);
    emit('freight:departed', {
      stringId: id, wave: armed.wave, t: simTimeOf(state), count: members.length,
      ...(armed.arenaId === CRYO_ARENA_ID ? { emptyLead: 2 } : {}),
      x0: lane.x0, z0: lane.z0, x1: lane.x1, z1: lane.z1, dir: rec.dir,
      // Rider seats: which bodies the string is carrying, with their entry kinematics —
      // the wave owner reads this to drop Delivery bodies onto the moving boxes.
      members: members.map((m) => ({
        id: m.id,
        x: finite(m.pos && m.pos.x), z: finite(m.pos && m.pos.z),
        vx: finite(m.vel && m.vel.x), vz: finite(m.vel && m.vel.z),
      })),
    });
    return rec;
  }

  function _memberRailX(rec, member, t) {
    const d = rec.dir === -1 ? -1 : 1;
    return d === 1
      ? rec.lane.x0 + FREIGHT_SPEED_WU_S * (t - rec.departAt) - member.data.freightIndex * FREIGHT_SPACING_WU
      : rec.lane.x1 - FREIGHT_SPEED_WU_S * (t - rec.departAt) + member.data.freightIndex * FREIGHT_SPACING_WU;
  }

  function _driveMember(rec, member, t) {
    const lane = rec.lane;
    const targetX = _memberRailX(rec, member, t);
    const mass = positiveMass(member);
    const vx = finite(member.vel && member.vel.x);
    const vz = finite(member.vel && member.vel.z);
    // Commanded velocity: cruise + bounded position correction, capped by maxSpeed.
    const dir = rec.dir === -1 ? -1 : 1;
    const corrX = FREIGHT_SERVO.gainPos * (targetX - finite(member.pos && member.pos.x));
    const corrZ = FREIGHT_SERVO.gainPos * (lane.z1 - finite(member.pos && member.pos.z));
    let wantX = lane.dirX * FREIGHT_SPEED_WU_S * dir + corrX;
    let wantZ = lane.dirZ * FREIGHT_SPEED_WU_S * dir + corrZ;
    const wantMag = Math.hypot(wantX, wantZ);
    if (wantMag > FREIGHT_SERVO.maxSpeed) {
      const s = FREIGHT_SERVO.maxSpeed / wantMag;
      wantX *= s; wantZ *= s;
    }
    const gx = FREIGHT_SERVO.gainVel * (wantX - vx) + corrX;
    const gz = FREIGHT_SERVO.gainVel * (wantZ - vz) + corrZ;
    let fx = mass * gx, fz = mass * gz;
    const fm = Math.hypot(fx, fz);
    if (fm > FREIGHT_SERVO_MAX_FORCE) {
      const s = FREIGHT_SERVO_MAX_FORCE / fm;
      fx *= s; fz *= s;
    }
    writePhysicsControl(member, {
      mode: 'freight_string',
      force: { x: fx, z: fz },
      source: FREIGHT_OWNER,
      maxSpeed: FREIGHT_SERVO.maxSpeed,
    });
  }

  // ---- the scripted train ----------------------------------------------------
  // Requests, on the bus, taken only in a staged round and only after `survivalArena:installed`.
  // Every x is hall-local, and names the middle of the car that goes first.
  //   freight:trainStand  { x, facing = 1, cars = 5 }  a train stands here now, in place of any other
  //   freight:trainSend   { toX = null, afterS = 1.5, speed = 140, dir = its facing, cars = 5 }
  //     The standing train sounds its horn, waits `afterS` (never under FREIGHT_TRAIN_WARN_S, and up to
  //     FREIGHT_TRAIN_HOLD_S more while the pilot is on the rail close ahead of it), and runs to
  //     `toX`, or with no `toX` off the end of the rail the way `dir` points. With no train on the rail
  //     one comes in from the tunnel behind `dir`. A train already sent ignores this.
  // The answer is one event, `freight:train`, each time `phase` changes and after each swap (a swap tells no 'gone'):
  //   { trainId, phase, lamp, leadId, x, z, facing, dir, toX, departAt, count, wave, t }
  //   phase and lamp: standing/low, warned/flare, running/full, gone/off. x and z are the lead car's, in
  //   the world. For its place on any frame follow the entity `leadId` (data.trainLead).
  // Nothing here opens a door. Whoever sends a train opens its way first: with a wall of the staged level still
  // standing anywhere between the train and where it is sent, the request is dropped and no horn sounds. The
  // Weighbridge's shutter is no such wall: it goes up before the horn.

  function _placeTrain(x, facing, cars) {
    if (train) _retireTrain('replaced', false);
    if (typeof helpers.spawnEntity !== 'function') return;
    const { lane, wave, runToken } = rail;
    const at = (lane.x0 + lane.x1) / 2 + x;
    const id = `freight-train-w${wave}-${trainSerial++}`;
    train = { id, wave, runToken, lane, arenaId: FOUNDRY_ARENA_ID, members: [], homes: new Map(),
      facing, dir: facing, move: null, told: null, scripted: true, sent: 0, hitMark: id };
    for (let i = 0; i < cars; i++) {
      const home = at - facing * i * FREIGHT_TRAIN_SPACING_WU;
      const car = _spawnCar(id, i, { x: home, z: lane.z0 }, { x: 0, z: 0 }, 'FOUNDRY FREIGHT',
        { scriptedTrain: true, trainFacing: facing, ...(i === 0 && { trainLead: true }) });
      if (!car) continue;
      train.members.push(car);
      train.homes.set(car, home);
    }
    if (!train.members.length) train = null;
  }

  /**
   * A round is set up, or a run comes back: whatever stood on the rail makes way for a fresh train at the
   * stage's own place, within this call. A train still running to that place is left to arrive, and one that
   * the pilot can see when a round has no train of its own is left to leave.
   */
  function _setTrainForRound(place) {
    if (train?.move && train.runToken === ctx.state?.run?.retireToken && train.move.toX === (place ? place.x : null)
      && (!rail || (rail.lane.x0 === train.lane.x0 && rail.lane.z0 === train.lane.z0))) return;
    if (!place && train) {
      train.leaving = train.runToken === ctx.state?.run?.retireToken && _pilotSees(train);
      if (!train.leaving) _retireTrain('rearm');
    }
    // Take the same synchronous order as a mid-round replacement. A
    // through train above keeps its lead car instead of standing a second one.
    if (place) emit('freight:trainStand', place);
  }

  function _pilotSees(rec) {
    const pilot = ctx.state?.entities?.get?.(ctx.state.playerId);
    if (!pilot?.pos) return false;
    for (let i = 0; i < rec.members.length; i++) {
      const { pos } = rec.members[i];
      if (Math.hypot(pos.x - pilot.pos.x, pos.z - pilot.pos.z) <= OUT_OF_SIGHT_WU) return true;
    }
    return false;
  }

  /** Its last staged round is over: it runs to its place, then off the end of the rail, and is gone once out of his sight. */
  function _tickLeaving() {
    if (!_pilotSees(train)) _retireTrain('rearm');
    else if (!train.move && ctx.state.tick % LEAVING_ASKS_TICKS === 0) _onTrainSend(OFF_THE_RAIL);
  }

  function _retireTrain(reason, tell = true) {
    const gone = train;
    train = null;
    const t = simTimeOf(ctx && ctx.state);
    const lead = gone.members[0];
    for (const car of gone.members) if (car.alive !== false) _retireCar(car, gone, `freight-${reason}`, 'freight_teardown', t);
    if (tell) _tellTrain(gone, 'gone', lead, t);
  }

  function _tellTrain(rec, phase, lead, t) {
    if (rec.told === phase) return;
    rec.told = phase;
    emit('freight:train', {
      trainId: rec.id, phase, lamp: FREIGHT_TRAIN_LAMP[phase], leadId: lead ? lead.id : null,
      x: finite(lead?.pos?.x), z: finite(lead?.pos?.z), facing: rec.facing, dir: rec.dir,
      toX: rec.move ? rec.move.toX : null, departAt: rec.move ? rec.move.startAt : null,
      count: rec.members.length, wave: rec.wave, t,
    });
  }

  function _onTrainStand(payload) {
    if (!rail || !Number.isFinite(payload?.x)) return;
    _placeTrain(payload.x, payload.facing === -1 ? -1 : 1, _carCount(payload));
  }

  function _carCount(payload) {
    return Number.isInteger(payload?.cars) ? Math.max(1, Math.min(8, payload.cars)) : FREIGHT_STRING_COUNT;
  }

  /** Whether a wall of the staged level stands in the rail between two hall-local places. A shutter there goes up. */
  function _wayShut(from, to, z) {
    const hall = activeFoundryHall(ctx.state);
    let shutter = false;
    for (const { wallId, local, halfX, halfZ } of hall?.innerWalls ?? []) {
      if (Math.abs(hall.at.z + local.z - z) >= halfZ + FREIGHT_TRAIN_RADIUS
        || local.x + halfX <= Math.min(from, to) - FREIGHT_TRAIN_RADIUS
        || local.x - halfX >= Math.max(from, to) + FREIGHT_TRAIN_RADIUS) continue;
      if (wallId !== FOUNDRY_WEIGHBRIDGE_SHUTTER || !raiseShutter) return true;
      shutter = true;
    }
    if (shutter) raiseShutter();
    return false;
  }

  /** Is a train on its way over, or has it sounded its horn for, this stretch of the rail? Hall-local. */
  function railDue(from, to) {
    if (strings.length || (armed && armed.warnAt == null)) return true;
    if (!train?.move) return false;
    const { dir, move, lane, members } = train;
    const mid = (lane.x0 + lane.x1) / 2;
    let back = Infinity;
    for (const car of members) back = Math.min(back, dir * (car.pos.x - mid));
    const front = move.toX == null ? Infinity : dir * move.toX;
    return Math.max(dir * from, dir * to) > back - FREIGHT_TRAIN_RADIUS && Math.min(dir * from, dir * to) < front + FREIGHT_TRAIN_RADIUS;
  }

  function _onTrainSend(payload) {
    if (!(rail || train?.leaving) || train?.move) return;
    const { lane } = rail || train;
    const mid = (lane.x0 + lane.x1) / 2;
    const toX = Number.isFinite(payload?.toX) ? payload.toX : null;
    const asked = payload?.dir === -1 || payload?.dir === 1 ? payload.dir : train?.facing ?? 1;
    const tunnel = (asked === 1 ? lane.x0 : lane.x1) - mid;
    // Where the cars are, or would come in, the lead car first.
    const places = train ? train.members.map((car) => train.homes.get(car) - mid)
      : Array.from({ length: _carCount(payload) }, (_, i) => tunnel - asked * i * FREIGHT_TRAIN_SPACING_WU);
    const dir = toX == null ? asked : toX < places[0] ? -1 : 1;
    const along = places.map((x) => dir * x);
    const dist = toX == null ? Infinity : dir * toX - Math.max(...along);
    if (!(dist > 1) || _wayShut(dir * Math.min(...along), toX ?? (dir === 1 ? lane.x1 : lane.x0) - mid, lane.z0)) return;
    if (!train) _placeTrain(tunnel, asked, places.length);
    if (!train) return;
    train.hitMark = `${train.id}-${++train.sent}`;
    const speed = Number.isFinite(payload?.speed)
      ? Math.max(FREIGHT_TRAIN_HARM_SPEED, Math.min(FREIGHT_TRAIN_MAX_SPEED, payload.speed)) : FREIGHT_SPEED_WU_S;
    const afterS = Math.max(FREIGHT_TRAIN_WARN_S, finite(payload?.afterS, FREIGHT_TRAIN_WARN_S));
    train.dir = dir;
    const startAt = simTimeOf(ctx.state) + afterS;
    train.move = { toX, dist, speed, startAt, latest: startAt + FREIGHT_TRAIN_HOLD_S, away: false };
    const lead = train.members[0];
    hearWorksHorn(ctx.state, lead);
    emit('audio:cue', { id: 'sfx_hull_stress_groan', position: { ...lead.pos }, gain: .8, rate: .64 });
    // The first kick comes through the rails, before anything is moving.
    for (const scrap of ctx.state.entityList || []) {
      if (!scrap.alive || !scrap.pos || scrap.data?.freightString || scrap.physicsBody?.dynamic === false
        || !FREIGHT_LOOSE_TYPES.has(scrap.type) || Math.abs(scrap.pos.z - lane.z0) > FREIGHT_TRAIN_RADIUS
        || Math.abs(scrap.pos.x - lead.pos.x) > 1400 || positiveMass(scrap) > 65) continue;
      const mass = positiveMass(scrap);
      queuePhysicsImpulse(scrap, { x: dir * 9 * mass, z: (scrap.pos.z < lane.z0 ? -24 : 24) * mass },
        { tag: 'freight_shove', externalEffect: true });
    }
    emit('audio:cue', { id: FREIGHT_HORN, position: { x: lead.pos.x, z: lead.pos.z }, gain: 0.9 });
  }

  function _pilotAhead(st, rec) {
    const pilot = st.entities?.get?.(st.playerId);
    if (!pilot || pilot.alive === false || !pilot.pos) return false;
    const reach = FREIGHT_TRAIN_RADIUS + 2 + finite(pilot.radius, 4);
    if (Math.abs(pilot.pos.z - rec.lane.z0) >= reach) return false;
    return rec.members.some((car) => {
      const ahead = rec.dir * (pilot.pos.x - car.pos.x);
      return ahead > 0 && ahead < reach + FREIGHT_TRAIN_HOLD_REACH;
    });
  }

  /** Hold every car on its place in the run. Only a car on a run, and really moving, is a danger to anybody. */
  function _tickTrain(st, t) {
    const rec = train;
    for (let i = rec.members.length - 1; i >= 0; i--) if (rec.members[i].alive === false) rec.members.splice(i, 1);
    const { move, dir, lane } = rec;
    if (move && !move.away && t >= move.startAt) {
      if (t < move.latest && _pilotAhead(st, rec)) move.startAt = t;
      else move.away = true;
    }
    const run = move ? freightTrainRun(t - move.startAt, move.dist, move.speed, runScratch) : null;
    for (let i = rec.members.length - 1; i >= 0; i--) {
      const car = rec.members[i];
      // Slack travels back through the couplers. Zero at both stops so the
      // spring returns each body to its own berth, even on a short run.
      const travel = run ? run.v / move.speed : 0;
      const axle = car.data.freightIndex;
      const slack = travel * axle * 2.6;
      const x = rec.homes.get(car) + (run ? dir * (run.s - slack) : 0);
      const sway = travel * (2 + axle) * Math.sin(x / 32 + axle * .6);
      _driveCar(car, x, lane.z0 + sway, run ? dir * run.v : 0, run ? dir * run.a : 0, move ? move.speed : FREIGHT_SPEED_WU_S);
      if (move?.away && Math.abs(finite(car.vel?.x)) >= FREIGHT_TRAIN_HARM_SPEED) {
        _contactSweep(st, rec, car);
        _rowSweep(car);
      }
      // A contact can end the run and take the train with it.
      if (train !== rec) return;
      if (move && (dir === 1 ? car.pos.x >= lane.x1 : car.pos.x <= lane.x0)) {
        const west = dir === -1;
        _retireCar(car, rec, west ? 'freight-west-exit' : 'freight-east-exit', west ? 'freight_west_exit' : 'freight_east_exit', t);
        rec.members.splice(i, 1);
      }
    }
    const lead = rec.members[0];
    if (!lead) { train = null; _tellTrain(rec, 'gone', null, t); return; }
    if (move && run.v === 0 && run.s === move.dist
      && Math.abs(lead.pos.x - rec.homes.get(lead) - dir * move.dist) < 3) {
      for (const car of rec.members) rec.homes.set(car, rec.homes.get(car) + dir * move.dist);
      rec.move = null;
    }
    _tellTrain(rec, !rec.move ? 'standing' : rec.move.away ? 'running' : 'warned', lead, t);
  }

  function _driveCar(car, x, z, vx, ax, speed) {
    // A side impact needs a strong restoring force even as the engine brakes.
    // The body speed limit below still holds the whole car near cruise.
    const catchUp = (gap, limit) => Math.max(-limit, Math.min(limit, 4 * gap));
    let fx = ax + 12 * (vx + catchUp(x - car.pos.x, FREIGHT_TRAIN_CATCH_UP) - finite(car.vel?.x));
    // Across the rails the bogies have much less play than the couplings.
    let fz = 28 * (catchUp(2 * (z - car.pos.z), 60) - finite(car.vel?.z));
    const mass = positiveMass(car);
    fx *= mass; fz *= mass;
    const over = Math.hypot(fx, fz) / FREIGHT_SERVO_MAX_FORCE;
    if (over > 1) { fx /= over; fz /= over; }
    writePhysicsControl(car, {
      mode: 'freight_string', force: { x: fx, z: fz }, source: FREIGHT_OWNER, maxSpeed: speed + FREIGHT_TRAIN_CATCH_UP,
    });
  }

  /** The small insects are rows in the battle table, not entities. The timetable trains pass through them. */
  function _rowSweep(car) {
    helpers.pack?.visit(car.pos, FREIGHT_TRAIN_RADIUS + 2, (t, i) => {
      const body = t.world.body;
      if (1 / (body.INVM[i] || 1) > FREIGHT_LIGHT_KILL_MASS_T) return;
      t.hit(i, body.HULL[i] + body.SHIELD[i], C_CRASH, true);
    });
  }

  /** Take one car off the rail, and any Rope off the car. */
  function _retireCar(member, rec, reason, cut, t) {
    _cutLines(member, cut);
    member.alive = false;
    emit('entity:retired', {
      id: member.id, occupantGeneration: member.occupantGeneration,
      type: member.type, pos: member.pos ? { x: member.pos.x, z: member.pos.z } : null,
      reason, owner: FREIGHT_OWNER, freightString: rec.id, simTime: t,
    });
  }

  function _releaseMember(state, member, rec, reason, actorId) {
    member.data.freightString = null;
    member.data.freightReleased = true;
    // Adjacent cars start inside each other's sweep (30 apart, 38 reach).
    // Uncoupling isn't a side impact. Other trains can still strike the box.
    member.data.freightCutFromString = rec.id;
    member.data.transitCritical = false;
    writePhysicsControl(member, {
      mode: 'uncontrolled',
      force: { x: 0, z: 0 },
      source: FREIGHT_OWNER,
    });
    const i = rec.members.indexOf(member);
    if (i >= 0) rec.members.splice(i, 1);
    emit('freight:released', {
      stringId: rec.id, entityId: member.id, reason, actorId, t: simTimeOf(state),
      pos: { x: finite(member.pos && member.pos.x), z: finite(member.pos && member.pos.z) },
    });
  }

  function _shoveOut(entity, laneDirX, laneDirZ, relSign) {
    // Perpendicular exit: shove away from whichever side of the lane the body is on.
    const px = -laneDirZ, pz = laneDirX; // left normal of travel
    const body = entity;
    const mass = positiveMass(body);
    const bvx = finite(body.vel && body.vel.x);
    const bvz = finite(body.vel && body.vel.z);
    const alongN = bvx * px + bvz * pz;
    // Cancel existing normal motion and add the authored exit speed.
    const want = relSign * FREIGHT_SHOVE_WU_S;
    const dv = want - alongN;
    queuePhysicsImpulse(body, { x: px * dv * mass, z: pz * dv * mass },
      { tag: 'freight_shove', externalEffect: true });
  }

  function _crushEntity(state, member, target, rec) {
    const lane = rec.lane;
    const tick = Number.isInteger(state.tick) ? state.tick : 0;
    // Once per body per string, or per run of a scripted train — it grinds through, it does not stutter-hit.
    const data = target.data || (target.data = {});
    data.freightCrushedBy = rec.hitMark ?? rec.id;
    // A scripted train's hit mark changes on each pass. Damage names the train itself.
    data.freightHitString = rec.id;
    // The pilot let this train out, so what it hits, and what that hits in turn, is the pilot's.
    if (rec.scripted && target.id !== state.playerId) {
      recordImpulseProvenance(target, {
        actorId: state.playerId, tag: FREIGHT_TRAIN_TAG, appliedTick: tick,
        magnitude: positiveMass(target) * Math.abs(finite(member.vel?.x)),
        assistChain: { rootActorId: state.playerId, rootVerb: FREIGHT_TRAIN_TAG, startedAt: simTimeOf(state), startedTick: tick, hops: 0 },
      });
    }
    const relZ = finite(target.pos && target.pos.z) - lane.z0;
    // Dead-centre bodies pick a side by deterministic id parity, never by chance.
    const relSign = relZ === 0
      ? (((Number(target.id) || 0) & 1) ? 1 : -1)
      : Math.sign(relZ);
    const isPlayer = state.playerId != null && target.id === state.playerId;
    const isShip = target.type === 'ship' || target.type === 'drone';

    // Credit: a thrown/shoved body inside the provenance window belongs to the actor.
    const swarmRun = !!(state.run && state.run.kind === 'survival' && state.run.ruleset === SWARM_RULESET);
    const playerChain = !isPlayer ? readPlayerAssistChain(target, state, { observeOnly: true }) : null;
    const provenance = readRecentImpulseProvenance(target, tick, FREIGHT_THROW_PROVENANCE_TICKS);
    const attackerId = playerChain != null
      ? state.playerId
      : (provenance && provenance.actorId != null
        ? provenance.actorId
        : rec.arenaId || FOUNDRY_ARENA_ID);
    // SWARM-TRUTH-1: in Swarm, the freight lane is lethal to enemies ONLY when the player
    // put the body there (thrown, rammed, roped, fielded, shot within the assist-chain window).
    // Unplaced enemies are still shoved aside and take no hull damage.
    const unplacedSwarmEnemy = swarmRun && !isPlayer && !playerChain;

    const k = kernel();
    if (isShip && k && typeof k.routeDamage === 'function') {
      const mass = positiveMass(target);
      const hullMax = Math.max(1, finite(target.hullMax, finite(target.hull, 1)));
      const hullNow = Math.max(0, finite(target.hull, hullMax));
      let damage = isPlayer
        ? hullMax * FREIGHT_PLAYER_HULL_FRACTION
        : (mass <= FREIGHT_LIGHT_KILL_MASS_T
          ? Math.max(1, hullNow + 1)
          : hullMax * FREIGHT_HEAVY_HULL_FRACTION);
      if (unplacedSwarmEnemy) damage = 0;
      if (damage > 0) {
        const packet = scalarHitToDamagePacket({
          damage,
          damageType: 'kinetic',
          pos: { x: finite(target.pos && target.pos.x), z: finite(target.pos && target.pos.z) },
          // A container is a wall, not a warhead: the authored hull fraction lands on the hull,
          // nothing is diverted into a subsystem share.
          subsystemShare: 0,
          source: {
            kind: 'collision_freight',
            weaponId: null,
            impulseProvenance: playerChain ? playerChain.rootVerb : (provenance ? provenance.tag : null),
            freightString: rec.id,
          },
        });
        packet.shieldBypass = 1;
        packet.flags = { allowAnyTarget: true, ignoreFriendlyFire: true, structuralHull: true };
        k.routeDamage({
          attackerId,
          targetId: target.id,
          packet,
          origin: { kind: 'collision', id: rec.id },
        });
      }
    }
    if (isShip || (target.type && FREIGHT_LOOSE_TYPES.has(target.type))) {
      const sdir = rec && rec.dir === -1 ? -1 : 1;
      _shoveOut(target, lane.dirX * sdir, lane.dirZ * sdir, relSign);
      emit('freight:contact', {
        stringId: rec.id,
        containerId: member.id,
        targetId: target.id,
        targetType: target.type,
        killed: isShip && !isPlayer && !unplacedSwarmEnemy && (target.alive === false || target.hull <= 0),
        player: isPlayer,
        creditActorId: attackerId,
        t: simTimeOf(state),
      });
    }
  }

  function _impactRadius(e, rec, published) {
    // Only the published path historically required colliders.
    if (!e || e.alive === false || !e.pos || (published && !e.collides)) return 0;
    const data = e.data;
    if (data && (data.freightString === rec.id || data.freightCutFromString === rec.id
        || data.swarmFreightRider?.stringId === rec.id || data.freightCrushedBy === (rec.hitMark ?? rec.id)
        || (rec.arenaId === CRYO_ARENA_ID && data.swarmFreightRider))) return 0;
    const radius = Number.isFinite(e.radius) ? e.radius : finite(e.physicsBody?.radius, 4);
    return (rec.scripted ? FREIGHT_TRAIN_RADIUS + 2 : contactReach) + Math.max(2, radius);
  }

  function _touches(mx, mz, pos, radius) {
    const dx = finite(pos.x) - mx;
    if (dx * dx > radius * radius) return false;
    const dz = finite(pos.z) - mz;
    return dx * dx + dz * dz <= radius * radius;
  }

  // Process the string tail first. Before the first contact, cut or exit the
  // servo writes only force. Classify each rail candidate once and find the
  // first member that could cause an effect, skipping all earlier point queries.
  function _firstContact(state, rec) {
    const { members } = rec;
    if (members.length < 2 || !hasStepSpatialQuery(state)) return members.length;
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const member of members) {
      if (!member || member.alive === false) continue;
      const pos = member.pos;
      if (!Number.isFinite(pos?.x) || !Number.isFinite(pos.z)) return members.length;
      left = Math.min(left, pos.x);
      right = Math.max(right, pos.x);
      top = Math.min(top, pos.z);
      bottom = Math.max(bottom, pos.z);
    }
    if (left > right) return -1;
    railStart.x = left; railStart.z = top;
    railEnd.x = right; railEnd.z = bottom;
    // Four covers the radius fallback even when the proxy has no radius.
    const candidates = queryStepCandidates(state, railStart, contactReach + 4, contactScratch, contactMask, railEnd);
    let first = -1;
    for (const e of candidates) {
      const radius = _impactRadius(e, rec, true);
      if (!radius) continue;
      for (let i = members.length - 1; i > first; i--) {
        const m = members[i];
        if (m && m !== e && m.alive !== false && _touches(m.pos.x, m.pos.z, e.pos, radius)) {
          first = i;
          if (first === members.length - 1) return first;
          break;
        }
      }
    }
    return first;
  }

  // A contact can synchronously move, kill or spawn bodies. From the first
  // effect on, take each member's own ordered point snapshot before crushing.
  function _contactSweep(state, rec, member) {
    const mx = finite(member.pos?.x), mz = finite(member.pos?.z);
    const published = hasStepSpatialQuery(state);
    const entities = published
      ? queryStepCandidates(state, member.pos, member.radius + 6, contactScratch, contactMask)
      : typeof state.entities?.values === 'function' ? state.entities.values() : state.entityList || [];
    for (const e of entities) {
      if (e === member) continue;
      const radius = _impactRadius(e, rec, published);
      if (radius && _touches(mx, mz, e.pos, radius)) _crushEntity(state, member, e, rec);
    }
  }

  /** Riding is passive; only the other end's own reel, swing, or haul-back counts as hauling. */
  function _hauling(state, a, member, lane) {
    const tick = Number.isInteger(state.tick) ? state.tick : 0;
    if (Number.isFinite(a.lastReelTick) && tick - a.lastReelTick <= FREIGHT_REEL_ACTIVE_TICKS) return true;
    const otherId = a.ownerId === member.id ? a.targetId : a.ownerId;
    const other = state.entities && typeof state.entities.get === 'function' ? state.entities.get(otherId) : null;
    if (!other || !other.vel) return false;
    const along = finite(other.vel.x) * lane.dirX + finite(other.vel.z) * lane.dirZ;
    const across = finite(other.vel.x) * -lane.dirZ + finite(other.vel.z) * lane.dirX;
    return Math.abs(across) > FREIGHT_ACTIVE_SPEED_WU_S || along < 0;
  }

  function _cutLines(member, reason) {
    const k = kernel();
    const atts = k && k.attachments && typeof k.attachments.listForEntity === 'function'
      ? k.attachments.listForEntity(member.id, true) : null;
    if (!atts) return;
    for (const a of atts) {
      if (a && a.state === 'active' && typeof k.attachments.cut === 'function') k.attachments.cut(a.id, null, reason);
    }
  }

  function _lineTensionCut(state, rec, member) {
    // The weaker of the clamp and the Rope's warning threshold gives first.
    const k = kernel();
    const atts = k && k.attachments && typeof k.attachments.listForEntity === 'function'
      ? k.attachments.listForEntity(member.id, true)
      : null;
    let hauling = null;
    if (atts) {
      for (const a of atts) {
        if (!a || a.state !== 'active') continue;
        const policy = typeof k.attachments.breakPolicy === 'function'
          ? k.attachments.breakPolicy(a.id)
          : null;
        const maxT = policy && Number.isFinite(policy.maxTension) ? policy.maxTension : Infinity;
        if (!Number.isFinite(maxT) || !(maxT > 0)) continue;
        const threshold = Math.min(FREIGHT_CLAMP_FORCE, FREIGHT_HOLD_TENSION_RATIO * maxT);
        if (finite(a.lastTension) > threshold && _hauling(state, a, member, rec.lane)) { hauling = a; break; }
      }
    }
    if (hauling) {
      member.__freightHoldTicks = (member.__freightHoldTicks || 0) + 1;
      if (member.__freightHoldTicks >= FREIGHT_HOLD_TICKS) {
        const actorId = hauling.controllerId ?? (hauling.ownerId === member.id ? hauling.targetId : hauling.ownerId);
        _releaseMember(state, member, rec, 'line_tension', actorId);
        return true;
      }
    } else {
      member.__freightHoldTicks = 0;
    }
    return false;
  }

  function update(_dt, state) {
    const st = state || (ctx && ctx.state);
    if (!st) return;
    const t = simTimeOf(st);
    // The next run may be in a room with no rail, which never sets this one up again.
    if (train && (st.run?.arenaId !== FOUNDRY_ARENA_ID || !foundryLevelOf(st.run))) { rail = null; _retireTrain('run_over'); }
    if (train) _tickTrain(st, t);
    if (train?.leaving) _tickLeaving();
    if (!armed) return;
    const lane = armed.lane;
    // The last staged round's train may still be on its way out, or its walls still up. The first string waits for a
    // clear rail, and then gives its whole warning.
    if (armed.warnAt != null && t >= armed.warnAt && (train || _wayShut(-lane.halfLength, lane.halfLength, lane.z0))) {
      armed.nextDepartAt += t - armed.warnAt;
      armed.warnAt = t;
      return;
    }

    // Warning: exactly FREIGHT_WARN_LEAD_S before departure, once per string.
    if (t >= armed.warnAt && armed.warnAt != null) {
      const departAt = armed.nextDepartAt;
      warnEmit = {
        stringId: `freight-w${armed.wave}-s${stringSerial}`,
        wave: armed.wave,
        t,
        departAt,
        x0: lane.x0, z0: lane.z0, x1: lane.x1, z1: lane.z1,
        dir: armed.dir === -1 ? -1 : 1,
        blinkHz: FREIGHT_BLINK_HZ,
      };
      emit('freight:warning', warnEmit);
      // The one-voice floor carries the only HUD cue a muted or off-lane pilot gets; the
      // amber lane lights themselves are vfx's read of the warning above.
      emit('alert', {
        key: `freight:${warnEmit.stringId}`,
        sev: 'warn',
        text: armed.arenaId === CRYO_ARENA_ID ? 'Cut in the ice · throw at burning ships' : 'FREIGHT INBOUND — CLEAR THE LANE',
        ttl: FREIGHT_WARN_LEAD_S + 1,
      });
      const mouth = warnEmit.dir === -1 ? { x: lane.x1, z: lane.z1 } : { x: lane.x0, z: lane.z0 };
      emit('audio:cue', { id: FREIGHT_HORN, position: mouth, gain: 0.9 });
      armed.warnAt = null;
    }
    // Departure.
    if (t >= armed.nextDepartAt) {
      _spawnString(st, armed.nextDepartAt);
      armed.nextDepartAt += Number.isFinite(armed.periodS) && armed.periodS > 0
        ? armed.periodS : FREIGHT_PERIOD_S;
      // Rush Hour — the room runs both ways, so each new string enters from the other mouth.
      if (armed.alternateDir === true) armed.dir = armed.dir === -1 ? 1 : -1;
      armed.warnAt = armed.nextDepartAt - FREIGHT_WARN_LEAD_S;
    }

    // Tick live strings.
    for (let s = strings.length - 1; s >= 0; s--) {
      const rec = strings[s];
      let firstContact = _firstContact(st, rec);
      for (let i = rec.members.length - 1; i >= 0; i--) {
        const member = rec.members[i];
        if (!member || member.alive === false) { rec.members.splice(i, 1); continue; }
        if (_lineTensionCut(st, rec, member)) { firstContact = i; continue; }
        _driveMember(rec, member, t);
        if (i <= firstContact) _contactSweep(st, rec, member);
        // Lane-end exit — east for a forward string, west for a reversed one.
        const exits = rec.dir === -1
          ? finite(member.pos && member.pos.x) <= lane.x0
          : finite(member.pos && member.pos.x) >= lane.x1;
        if (exits) {
          firstContact = i;
          const west = rec.dir === -1;
          _retireCar(member, rec, west ? 'freight-west-exit' : 'freight-east-exit', west ? 'freight_west_exit' : 'freight_east_exit', t);
          rec.members.splice(i, 1);
        }
      }
      if (rec.members.length === 0) {
        strings.splice(s, 1);
        emit('freight:clear', { stringId: rec.id, t, reason: 'passed' });
      }
    }
  }

  function teardown(reason) {
    const st = ctx && ctx.state;
    for (const rec of strings) {
      for (const member of rec.members) {
        if (member && member.alive !== false) {
          _retireCar(member, rec, `freight-${reason}`, 'freight_teardown', simTimeOf(st));
        }
      }
      emit('freight:clear', { stringId: rec.id, t: simTimeOf(st), reason });
    }
    if (!FREIGHT_TRAIN_KEPT.has(reason)) {
      rail = null;
      if (train) _retireTrain(reason);
    }
    // Save/load mid-string: the director's records do not persist but the container bodies may.
    // Any freight body the live records do not own is an orphan; retire it with the room.
    const list = st && Array.isArray(st.entityList) ? st.entityList : null;
    if (list) {
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (e && e.alive !== false && e.data && e.data.roomOwner === FREIGHT_OWNER && e.data.freightString != null
          && e.data.freightString !== train?.id) {
          e.alive = false;
          emit('entity:retired', {
            id: e.id, occupantGeneration: e.occupantGeneration, type: e.type,
            pos: e.pos ? { x: e.pos.x, z: e.pos.z } : null,
            reason: `freight-${reason}`, owner: FREIGHT_OWNER, simTime: simTimeOf(st),
          });
        }
      }
    }
    strings = [];
    armed = null;
    warnEmit = null;
  }

  /**
   * C01-05 — the Yardmaster's lever. A request flips the lane's travel direction
   * for every subsequent string (a string already moving keeps its own heading)
   * and re-paints the amber at once so the reversal is never unwarned. Requests
   * while unarmed are dropped — the lane is the only writer of its direction.
   */
  function _onReverseRequested(payload) {
    if (!armed) return;
    const st = ctx && ctx.state;
    const lane = armed.lane;
    armed.dir = armed.dir === -1 ? 1 : -1;
    warnEmit = {
      stringId: `freight-w${armed.wave}-s${stringSerial}`,
      wave: armed.wave,
      t: simTimeOf(st),
      departAt: armed.nextDepartAt,
      x0: lane.x0, z0: lane.z0, x1: lane.x1, z1: lane.z1,
      dir: armed.dir,
      blinkHz: FREIGHT_BLINK_HZ,
      reversal: true,
      requestedBy: payload && typeof payload.requestedBy === 'string' ? payload.requestedBy : 'swarm:yardmaster',
    };
    emit('freight:warning', warnEmit);
    emit('alert', {
      key: `freight:${warnEmit.stringId}`,
      sev: 'warn',
      text: 'FREIGHT INBOUND — CLEAR THE LANE',
      ttl: FREIGHT_WARN_LEAD_S + 1,
    });
    emit('audio:cue', { id: FREIGHT_HORN, position: { x: lane.x1, z: lane.z1 }, gain: 0.9 });
  }

  /**
   * Round 16 — Rush Hour's lever. While armed, the lane runs at the requested cadence
   * (half the ordinary period) and alternates direction per string, so the round's
   * "both lanes" reads as two-way traffic in the one lane the room has. The first
   * rush string is pulled forward only when the request arrives before it would
   * have departed, always keeping the authored amber lead. Requests while unarmed
   * are dropped — the lane still owns its own schedule.
   */
  function _onRushRequested(payload) {
    if (!armed) return;
    if (payload && Number.isInteger(payload.wave) && payload.wave !== armed.wave) return;
    const wantPeriod = Number.isFinite(payload && payload.periodS) ? payload.periodS : FREIGHT_RUSH_PERIOD_S;
    armed.periodS = Math.max(8, Math.min(FREIGHT_PERIOD_S, wantPeriod));
    armed.alternateDir = payload?.alternateDir === true;
    const wantFirst = Number.isFinite(payload && payload.firstDepartS)
      ? payload.firstDepartS : FREIGHT_RUSH_FIRST_S;
    const st = ctx && ctx.state;
    const t = simTimeOf(st);
    const next = t + Math.max(FREIGHT_WARN_LEAD_S + 1, wantFirst);
    if (armed.nextDepartAt > next) {
      armed.nextDepartAt = next;
      armed.warnAt = next - FREIGHT_WARN_LEAD_S;
    }
  }

  return {
    init() {
      if (bus && typeof bus.on === 'function') {
        unsubs.push(bus.on('freight:reverseRequested', (p) => _onReverseRequested(p)));
        unsubs.push(bus.on('freight:rushRequested', (p) => _onRushRequested(p)));
        unsubs.push(bus.on('freight:trainStand', (p) => _onTrainStand(p)));
        unsubs.push(bus.on('freight:trainSend', (p) => _onTrainSend(p)));
        unsubs.push(bus.on('run:started', () => { runStrings = 0; }));
      }
    },
    /** survivalArena lends the staged level's keeper: `raise()` takes the shutter up within the call. */
    onShutterInWay(raise) { raiseShutter = raise; },
    railDue,
    arm,
    update,
    teardown,
    destroy() {
      teardown('destroy');
      for (const off of unsubs) { try { off(); } catch (_) { /* unsub best-effort */ } }
      unsubs.length = 0;
    },
    diagnostics() {
      return {
        armed: !!armed,
        nextDepartAt: armed ? armed.nextDepartAt : null,
        warnAt: armed ? armed.warnAt : null,
        periodS: armed ? armed.periodS : null,
        alternateDir: armed ? armed.alternateDir : false,
        dir: armed ? armed.dir : null,
        strings: strings.map((r) => ({ id: r.id, members: r.members.length, departAt: r.departAt })),
        lastWarning: warnEmit,
        train: train && { id: train.id, phase: train.told, leadId: train.members[0]?.id ?? null, count: train.members.length },
      };
    },
    // Test seam.
    get _armed() { return armed; },
    get _strings() { return strings; },
  };
}
