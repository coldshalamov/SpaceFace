// A one-off push spread over a few steps instead of landing in one.
//
// The first step always answers and is the biggest, each one after it is smaller, and they add up to exactly
// the speed asked for. The caller turns each step into an impulse. A push in flight is never saved.
import { smoothstep } from '../math.js';

const pushes = new WeakMap();

/** Share of the push delivered by the end of step `done` of `steps`. */
export function pushShare(done, steps) {
  return smoothstep(Math.sqrt(done / steps));
}

/** Start, or restart, the push called `name`: `dv` WU/s along the unit vector (x, z). */
export function startPush(ship, name, { dv, x, z, steps }) {
  let live = pushes.get(ship);
  if (!live) pushes.set(ship, live = new Map());
  live.set(name, { dv, x, z, steps, done: 0 });
}

/** This step's part of the push as { dv, x, z }, or null when there is none. */
export function stepPush(ship, name) {
  const live = pushes.get(ship);
  const push = live?.get(name);
  if (!push) return null;
  const before = pushShare(push.done, push.steps);
  push.done += 1;
  if (push.done >= push.steps) live.delete(name);
  return { dv: push.dv * (pushShare(push.done, push.steps) - before), x: push.x, z: push.z };
}

/** Drop one push, or every push this ship has in flight. */
export function clearPush(ship, name = null) {
  if (name == null) pushes.delete(ship);
  else pushes.get(ship)?.delete(name);
}
