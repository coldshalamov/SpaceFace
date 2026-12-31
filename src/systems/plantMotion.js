// How a roadside scene moves a body. On screen, physics owns where a body is and how fast it
// goes, and discards a velocity written on the entity. So a scene asks for a velocity here once
// per turn, and physics carries the body smoothly in between. Physics does not step a body far
// off screen. There the scene carries it, so a convoy keeps going while nobody watches.
import { queuePhysicsImpulse, resolvePhysicsBodySpec } from '../core/physicsAuthority.js';
import { carryUnsteppedBody, isCoasting, physicsSkips } from '../world/activityAdmission.js';

/** Seconds between two turns of an Adventure scene: plantRuntime runs each one tick in ten. */
export const TURN_S = 1 / 6;
/** And for a scene that waits a second in between: its clock only moves on its turns. */
export const SLOW_TURN_S = 1 + TURN_S;

const SOURCE = Object.freeze({ source: 'plants:motion' });

/** Fly at this velocity until the next turn. Ask once per turn: a second request adds to the first. */
export function cruise(body, vx, vz, turnS = TURN_S) {
  if (isCoasting(body)) { // moved every step by coasting.js, at whatever speed is asked for here
    body.vel.x = vx;
    body.vel.z = vz;
    return;
  }
  if (physicsSkips(body)) {
    carryUnsteppedBody(body, vx, vz, turnS);
    return;
  }
  const dx = vx - (body.vel?.x || 0);
  const dz = vz - (body.vel?.z || 0);
  if (!(dx * dx + dz * dz > 1e-4)) return; // on speed already, so a resting body may sleep
  const { mass } = resolvePhysicsBodySpec(body);
  queuePhysicsImpulse(body, { x: dx * mass, y: 0, z: dz * mass }, SOURCE);
}

/** Leave a loose body to its own momentum. */
export function coast(body, turnS = TURN_S) {
  if (body.vel) cruise(body, body.vel.x, body.vel.z, turnS);
}

/** Lose this share of the speed per second. */
export function slow(body, perSecond, dt) {
  const keep = Math.max(0, 1 - perSecond * dt);
  cruise(body, (body.vel?.x || 0) * keep, (body.vel?.z || 0) * keep);
}

/** Head for a point no faster than `speed`, arriving within the turn if it is that close. */
export function steerTo(body, x, z, speed = Infinity, turnS = TURN_S) {
  const dx = x - body.pos.x;
  const dz = z - body.pos.z;
  const d = Math.hypot(dx, dz);
  const k = d > 0 ? Math.min(speed / d, 1 / turnS) : 0;
  cruise(body, dx * k, dz * k, turnS);
}

const JUMP_WU = 60;

/** Keep to a path drawn against the clock. Where the path starts over, so does the body. */
export function follow(body, x, z, turnS = TURN_S) {
  if (Math.hypot(x - body.pos.x, z - body.pos.z) > JUMP_WU) {
    body.pos.x = x;
    body.pos.z = z;
  } else {
    steerTo(body, x, z, Infinity, turnS);
  }
}

/** Where a walker stops for something on the street that runs out from `origin`: clear of it, to one side. */
export function beside(origin, prop, wu) {
  const dx = prop.x - origin.x;
  const dz = prop.z - origin.z;
  const k = wu / (Math.hypot(dx, dz) || 1);
  return { x: prop.x - dz * k, z: prop.z + dx * k };
}

/** Hold a place beside a moving body, catching up no faster than `speed`. */
export function keepBeside(body, lead, offsetX, offsetZ, speed = Infinity, turnS = TURN_S) {
  steerTo(body, lead.pos.x + offsetX + (lead.vel?.x || 0) * turnS,
    lead.pos.z + offsetZ + (lead.vel?.z || 0) * turnS, speed, turnS);
}
