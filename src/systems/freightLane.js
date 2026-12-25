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

import { finite } from '../core/math.js';
import { Masks } from '../core/entity.js';
import {
  writePhysicsControl,
  queuePhysicsImpulse,
} from '../core/physicsAuthority.js';
import { getCombatKernel } from '../combat/kernel.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { hasStepSpatialQuery, queryStepCandidates, STEP_MASK } from '../core/spatialQuery.js';
import { readPlayerAssistChain, readRecentImpulseProvenance } from '../combat/impulseKernel.js';
import { SWARM_FEEL_PROFILE } from '../data/swarmFeelProfile.js';
import { SWARM_RULESET } from '../data/swarmMode.js';
import { FOUNDRY_ARENA_ID, SWARM_DEBRIS_FIGHT_RADIUS } from '../data/swarmArenaLayout.js';
import { CRYO_ARENA_ID, cryoDeliveryLane } from './cryoDriftArena.js';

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
/**
 * "Sustained tension above the hold threshold": the near-break warning fires at
 * 0.75 of an attachment's break envelope, so 0.75 is the authored boundary
 * between riding the string and hauling on it.
 */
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
      const e = helpers.spawnEntity({
        type: 'container',
        team: 0,
        pos: { x: dir === 1 ? lane.x0 - i * FREIGHT_SPACING_WU : lane.x1 + i * FREIGHT_SPACING_WU, z: lane.z0 },
        vel: { x: lane.dirX * FREIGHT_SPEED_WU_S * dir, z: lane.dirZ * FREIGHT_SPEED_WU_S * dir },
        rot: 0,
        angVel: 0,
        radius: FREIGHT_CONTAINER_RADIUS,
        mass: FREIGHT_CONTAINER_MASS_T,
        hull: FREIGHT_CONTAINER_HULL,
        hullMax: FREIGHT_CONTAINER_HULL,
        collides: true,
        collisionMask: Masks.SHIP | Masks.STATION | Masks.ASTEROID
          | Masks.PROJECTILE | Masks.DRONE | Masks.PAYLOAD,
        physicsBody: {
          schemaVersion: 1,
          radius: FREIGHT_CONTAINER_RADIUS,
          mass: FREIGHT_CONTAINER_MASS_T,
          inertiaY: Math.max(8, Math.round(FREIGHT_CONTAINER_MASS_T * FREIGHT_CONTAINER_RADIUS ** 2 * 0.4)),
          dynamic: true,
          ccd: true,
          material: 'station',
          revision: 0,
        },
        data: {
          roomOwner: FREIGHT_OWNER,
          freightString: id,
          freightIndex: i,
          // The middle car carries the run's string count (1-based): pl65LooseContainer finds
          // its latch half-sprung on every tenth string.
          ...(i === 2 && { stringIndex: runStrings }),
          masslineTetherable: true,
          // The line runs to its timetable whoever is looking. Without this pin a box born in a tunnel
          // far from the pilot is put to sleep by distance and stands at the portal, riders and all.
          transitCritical: true,
          packagedPropFile: 'places/place_cargo_pod_standard.glb',
          packagedPropSlot: 'place',
          packagedPropRadius: FREIGHT_CONTAINER_RADIUS,
          name: armed.arenaId === CRYO_ARENA_ID ? 'CRYO FREIGHT' : 'FOUNDRY FREIGHT',
        },
      });
      if (e) members.push(e);
    }
    if (!members.length) return null;
    const rec = { id, departAt, members, dir };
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

  function _memberRailX(member, t) {
    const rec = member.__freightRec;
    if (!rec) return armed.lane.x0;
    const d = rec.dir === -1 ? -1 : 1;
    return d === 1
      ? armed.lane.x0 + FREIGHT_SPEED_WU_S * (t - rec.departAt) - member.data.freightIndex * FREIGHT_SPACING_WU
      : armed.lane.x1 - FREIGHT_SPEED_WU_S * (t - rec.departAt) + member.data.freightIndex * FREIGHT_SPACING_WU;
  }

  function _driveMember(state, member, t) {
    const lane = armed.lane;
    const targetX = _memberRailX(member, t);
    const mass = positiveMass(member);
    const vx = finite(member.vel && member.vel.x);
    const vz = finite(member.vel && member.vel.z);
    // Commanded velocity: cruise + bounded position correction, capped by maxSpeed.
    const dir = member.__freightRec && member.__freightRec.dir === -1 ? -1 : 1;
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

  function _releaseMember(state, member, rec, reason) {
    member.data.freightString = null;
    member.data.freightReleased = true;
    member.data.transitCritical = false;
    writePhysicsControl(member, {
      mode: 'uncontrolled',
      force: { x: 0, z: 0 },
      source: FREIGHT_OWNER,
    });
    const i = rec.members.indexOf(member);
    if (i >= 0) rec.members.splice(i, 1);
    emit('freight:released', {
      stringId: rec.id, entityId: member.id, reason, t: simTimeOf(state),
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
    const lane = armed.lane;
    const tick = Number.isInteger(state.tick) ? state.tick : 0;
    // Once per body per string — the string grinds through, it does not stutter-hit.
    const data = target.data || (target.data = {});
    data.freightCrushedBy = rec.id;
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
        : (armed && armed.arenaId) || FOUNDRY_ARENA_ID);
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
        killed: isShip && !isPlayer && !unplacedSwarmEnemy && positiveMass(target) <= FREIGHT_LIGHT_KILL_MASS_T,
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
    if (data && (data.freightString === rec.id || data.freightCrushedBy === rec.id
        || (armed.arenaId === CRYO_ARENA_ID && data.swarmFreightRider))) return 0;
    const radius = Number.isFinite(e.radius) ? e.radius : finite(e.physicsBody?.radius, 4);
    return contactReach + Math.max(2, radius);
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
      ? queryStepCandidates(state, member.pos, contactReach + 4, contactScratch, contactMask)
      : typeof state.entities?.values === 'function' ? state.entities.values() : state.entityList || [];
    for (const e of entities) {
      if (e === member) continue;
      const radius = _impactRadius(e, rec, published);
      if (radius && _touches(mx, mz, e.pos, radius)) _crushEntity(state, member, e, rec);
    }
  }

  /** Riding is passive; only the other end's own reel, swing, or haul-back counts as hauling. */
  function _hauling(state, a, member) {
    const tick = Number.isInteger(state.tick) ? state.tick : 0;
    if (Number.isFinite(a.lastReelTick) && tick - a.lastReelTick <= FREIGHT_REEL_ACTIVE_TICKS) return true;
    const otherId = a.ownerId === member.id ? a.targetId : a.ownerId;
    const other = state.entities && typeof state.entities.get === 'function' ? state.entities.get(otherId) : null;
    if (!other || !other.vel) return false;
    const lane = armed.lane;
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
    // An active Line held over the break-warning ratio for FREIGHT_HOLD_TICKS cuts
    // the container loose from the string.
    const k = kernel();
    const atts = k && k.attachments && typeof k.attachments.listForEntity === 'function'
      ? k.attachments.listForEntity(member.id, true)
      : null;
    let over = false;
    if (atts) {
      for (const a of atts) {
        if (!a || a.state !== 'active') continue;
        const policy = typeof k.attachments.breakPolicy === 'function'
          ? k.attachments.breakPolicy(a.id)
          : null;
        const maxT = policy && Number.isFinite(policy.maxTension) ? policy.maxTension : Infinity;
        if (finite(a.lastTension) > FREIGHT_HOLD_TENSION_RATIO * maxT && _hauling(state, a, member)) { over = true; break; }
      }
    }
    if (over) {
      member.__freightHoldTicks = (member.__freightHoldTicks || 0) + 1;
      if (member.__freightHoldTicks >= FREIGHT_HOLD_TICKS) {
        _releaseMember(state, member, rec, 'line_tension');
        return true;
      }
    } else {
      member.__freightHoldTicks = 0;
    }
    return false;
  }

  function update(_dt, state) {
    const st = state || (ctx && ctx.state);
    if (!st || !armed) return;
    const t = simTimeOf(st);
    const lane = armed.lane;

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
      emit('audio:cue', { id: FREIGHT_HORN, position: { x: lane.x0, z: lane.z0 }, gain: 0.9 });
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
        member.__freightRec = rec;
        if (_lineTensionCut(st, rec, member)) { firstContact = i; continue; }
        _driveMember(st, member, t);
        if (i <= firstContact) _contactSweep(st, rec, member);
        // Lane-end exit — east for a forward string, west for a reversed one.
        const exits = rec.dir === -1
          ? finite(member.pos && member.pos.x) <= lane.x0
          : finite(member.pos && member.pos.x) >= lane.x1;
        if (exits) {
          firstContact = i;
          const reason = rec.dir === -1 ? 'freight_west_exit' : 'freight_east_exit';
          _cutLines(member, reason);
          member.alive = false;
          emit('entity:retired', {
            id: member.id, occupantGeneration: member.occupantGeneration,
            type: member.type, pos: { x: member.pos.x, z: member.pos.z },
            reason: rec.dir === -1 ? 'freight-west-exit' : 'freight-east-exit', owner: FREIGHT_OWNER,
            freightString: rec.id, simTime: t,
          });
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
          _cutLines(member, 'freight_teardown');
          member.alive = false;
          emit('entity:retired', {
            id: member.id, occupantGeneration: member.occupantGeneration,
            type: member.type, pos: member.pos ? { x: member.pos.x, z: member.pos.z } : null,
            reason: `freight-${reason}`, owner: FREIGHT_OWNER,
            freightString: rec.id, simTime: simTimeOf(st),
          });
        }
      }
      emit('freight:clear', { stringId: rec.id, t: simTimeOf(st), reason });
    }
    // Save/load mid-string: the director's records do not persist but the container bodies may.
    // Any freight body the live records do not own is an orphan; retire it with the room.
    const list = st && Array.isArray(st.entityList) ? st.entityList : null;
    if (list) {
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (e && e.alive !== false && e.data && e.data.roomOwner === FREIGHT_OWNER && e.data.freightString != null) {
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
        unsubs.push(bus.on('run:started', () => { runStrings = 0; }));
      }
    },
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
      };
    },
    // Test seam.
    get _armed() { return armed; },
    get _strings() { return strings; },
  };
}
