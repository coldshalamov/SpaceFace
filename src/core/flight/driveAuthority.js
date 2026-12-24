// NXB-004 — remaining drive authority for the propulsion stack.
//
// Thruster health already becomes a forward/reverse/strafe/yaw fraction
// (measureThrusterAuthority). A destroyed subsystem_drive also publishes
// multipliers.movement = 0, which is a stun if the helm multiplies by it.
// This composer keeps a steer floor and never reads hull hit points, the
// stick, or that movement multiplier.
import { IONIZED_CONTROL_EFFECTS, IONIZED_STATUS_ID, SHIPJACK_SHUTDOWN_STATUS_ID } from '../../data/combatDefs.js';
import { ensurePhysicsBodySpec } from '../physicsAuthority.js';

/** Below this fraction a dead main drive is still a drive: weak, not a stun. */
export const DAMAGED_DRIVE_AUTHORITY_FLOOR = 0.22;

const MAIN_DRIVE_IDS = new Set(['drive-port', 'drive-starboard']);

function clamp01(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  if (n < 0) return 0;
  if (n > 1) return 1;
  return n;
}

/**
 * Fraction of catalog drive accel still available from combat state.
 * No drive subsystem, or a non-finite health read, stays at full authority.
 * `multipliers.movement` is intentionally unread.
 */
export function combatDriveScale(runtime) {
  const drive = runtime && runtime.subsystems && runtime.subsystems.subsystem_drive;
  if (!drive) return 1;
  // A dead reactor disables the drive through its dependency while drive health
  // is still full. That flag is the drive being out, not a stun multiplier.
  if (drive.effectiveDisabled === true) return DAMAGED_DRIVE_AUTHORITY_FLOOR;
  const max = Number(drive.maxHealth);
  const health = Number(drive.health);
  if (health === max || !(max > 0) || !Number.isFinite(health)) return 1;
  return Math.max(DAMAGED_DRIVE_AUTHORITY_FLOOR, clamp01(health / max, 1));
}

function thrustersAreUndamaged(thrusters) {
  for (let i = 0; i < thrusters.length; i += 1) {
    const health = thrusters[i]?.health;
    if (health !== 1 && clamp01(health, 1) < 1) return false;
  }
  return true;
}

function thrusterWeight(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Channel scales the propulsion kernel applies to force and torque.
 * Undamaged thrusters publish the drive fraction on forward and reverse
 * and leave yaw and strafe full, so a drive hit is not diluted by the
 * synthetic RCS pair. A thruster that is actually hurt then weights in.
 * `multipliers.movement` is not an input. With no thruster list, forward
 * and reverse take the drive fraction and yaw/strafe stay full.
 */
export function composePlayerDriveAuthority(thrusters, runtime, tick = null, out = {}) {
  // Safe shutdown isolates the live bus; unlike a damaged drive there is no emergency thrust.
  // Status expiry reboots the controller through the canonical combat prePhysics tick.
  if (runtime?.statuses?.[SHIPJACK_SHUTDOWN_STATUS_ID]) {
    if (out.thrustInputScale !== undefined) delete out.thrustInputScale;
    out.forward = out.reverse = out.strafe = out.yaw = 0;
    return out;
  }
  const driveScale = combatDriveScale(runtime);
  const ionized = runtime?.statuses?.[IONIZED_STATUS_ID];
  const shocked = ionized && !ionized.pending
    && !(Number.isInteger(tick) && Number.isInteger(ionized.expiresTick) && ionized.expiresTick <= tick);
  const thrustScale = shocked ? IONIZED_CONTROL_EFFECTS.thrustInputScale : 1;
  if (shocked) out.thrustInputScale = thrustScale;
  else if (out.thrustInputScale !== undefined) delete out.thrustInputScale;
  // Default craft thrusters are a synthetic port/starboard/RCS set installed
  // for every hull. Mixing those full-health RCS weights into a drive hit
  // hides the drive fraction. Use the drive fraction itself until a thruster
  // is actually hurt.
  if (!Array.isArray(thrusters) || thrusters.length === 0 || thrustersAreUndamaged(thrusters)) {
    out.forward = out.reverse = driveScale * thrustScale;
    out.strafe = thrustScale;
    out.yaw = 1;
    return out;
  }
  let forward = 0;
  let reverse = 0;
  let strafe = 0;
  let yaw = 0;
  let forwardMax = 0;
  let reverseMax = 0;
  let strafeMax = 0;
  let yawMax = 0;
  for (let i = 0; i < thrusters.length; i += 1) {
    const thruster = thrusters[i];
    if (!thruster) continue;
    const health = clamp01(thruster.health, 1);
    const scale = MAIN_DRIVE_IDS.has(String(thruster.id)) ? health * driveScale : health;
    const fw = thrusterWeight(thruster.forward);
    const rv = thrusterWeight(thruster.reverse);
    const st = thrusterWeight(thruster.strafe);
    const yw = thrusterWeight(thruster.yaw);
    forward += scale * fw;
    reverse += scale * rv;
    strafe += scale * st;
    yaw += scale * yw;
    forwardMax += fw;
    reverseMax += rv;
    strafeMax += st;
    yawMax += yw;
  }
  out.forward = (forwardMax > 0 ? forward / forwardMax : driveScale) * thrustScale;
  out.reverse = (reverseMax > 0 ? reverse / reverseMax : driveScale) * thrustScale;
  out.strafe = (strafeMax > 0 ? strafe / strafeMax : 1) * thrustScale;
  out.yaw = yawMax > 0 ? yaw / yawMax : 1;
  return out;
}

/** True when every channel is at full authority. Undefined authority is full. */
export function channelAuthorityIsFull(authority) {
  if (!authority || (authority.forward === 1 && authority.reverse === 1
    && authority.strafe === 1 && authority.yaw === 1)) return true;
  return clamp01(authority.forward, 1) >= 1
    && clamp01(authority.reverse, 1) >= 1
    && clamp01(authority.strafe, 1) >= 1
    && clamp01(authority.yaw, 1) >= 1;
}

/**
 * Resolve the live drive authority of one entity, including the phases flight owns:
 * combat drive damage, ionization and safe shutdown (composePlayerDriveAuthority), a
 * physically removed drive, and the swarm ride/cover translation restrictions. Flight and
 * the AI helm submission share this one resolver so a hull accepts one authorized drive.
 */
export function composeEntityDriveAuthority(entity, state, tick = null, out = {}) {
  const runtime = state && state.combat && state.combat.entities
    ? state.combat.entities[entity && entity.id]
    : null;
  const body = entity ? ensurePhysicsBodySpec(entity) : null;
  const resolvedTick = tick === null || tick === undefined
    ? (state && state.tick)
    : tick;
  composePlayerDriveAuthority(body && body.thrusters, runtime, resolvedTick, out);
  if (!entity) return out;
  if (entity.data && entity.data.shipjackDriveRemoved) {
    out.forward = out.reverse = out.strafe = out.yaw = 0;
    return out;
  }
  if (entity.id === (state && state.playerId)) return out;
  const data = entity.data;
  const ride = data?.swarmRide, cover = data?.swarmCover;
  if (!ride && !cover) return out;
  const entities = state && state.entities;
  const live = !entities || typeof entities.get !== 'function' || entities.get(entity.id) === entity;
  if (!live) return out;
  const life = entity.occupantGeneration === undefined ? null : entity.occupantGeneration;
  const now = Number.isFinite(state && state.tick) ? state.tick : 0;
  const run = state && state.run;
  if (ride && ride.life === life && now < ride.until
    && (data.swarmAffix === 'rider' || data.swarmAffix2 === 'rider')
    && run && run.kind === 'survival' && run.ruleset === 'swarm'
    && (run.phase === 'active' || run.phase === 'cleanup')) {
    out.forward = out.reverse = out.strafe = 0;
  }
  if (cover && cover.life === life && now < Number(cover.until)) {
    out.forward = out.reverse = 0;
  }
  return out;
}

function hasDriveChannel(authority) {
  return !!(authority && ((authority.forward > 0) || (authority.reverse > 0)
    || (authority.strafe > 0) || (authority.yaw > 0)));
}

const UNAVAILABLE_AUTHORITY = {};

/** True when no drive channel can answer a maneuver (safe shutdown or a removed drive). */
export function driveAuthorityUnavailable(entity, state) {
  // A healthy yaw channel alone is sufficient to accept the helm. Ionization,
  // cover and riding only reduce translation. On damaged rigs, use the full
  // weighted mix, including zero-weight axes and partial drive removal.
  const thrusters = entity?.physicsBody?.thrusters;
  if (Array.isArray(thrusters) && thrustersAreUndamaged(thrusters)) {
    return !!(entity.data?.shipjackDriveRemoved
      || state?.combat?.entities?.[entity.id]?.statuses?.[SHIPJACK_SHUTDOWN_STATUS_ID]);
  }
  return !hasDriveChannel(composeEntityDriveAuthority(
    entity, state, state && state.tick, UNAVAILABLE_AUTHORITY,
  ));
}
