// The pointer leash (owner, sel.targeting S1: "i accidentally moved the pointer a tiny bit trying to
// just press the trackpad ... it has to drag a bit in the direction of the movement but not break loose
// ... unless it's moved off its base a lot").
//
// While a lock is shown, pointer motion accumulates into an offset from the lock point. The offset
// springs back to zero while the pointer is still, so a click, a tap or trackpad jitter settles back and
// never lets go. Only an offset past the break distance (the table in render/targetReticle.js:
// max(170 px, 16% of the short side)) breaks the lock, and it breaks in the direction of the drag.
//
// Pure maths, no DOM and no state: the UI input router feeds it pointer motion and a frame clock, and
// publishes the offset on `state.render.pointerLeash` for the pointer to lean along (S4).

import { POINTER_LEASH, leashBreakPx } from '../render/targetReticle.js';

export function createPointerLeash() {
  return { x: 0, y: 0 };
}

export function resetPointerLeash(leash) {
  leash.x = 0;
  leash.y = 0;
}

/** Spring the offset back toward zero over `dt` seconds (exponential, half-life from the table). */
export function stepPointerLeash(leash, dt) {
  if (!(dt > 0) || (leash.x === 0 && leash.y === 0)) return;
  const k = Math.pow(0.5, dt / POINTER_LEASH.springHalfLifeS);
  leash.x *= k;
  leash.y *= k;
  if (Math.abs(leash.x) < 0.01) leash.x = 0;
  if (Math.abs(leash.y) < 0.01) leash.y = 0;
}

/**
 * Add pointer motion (screen px, y down). Returns the break direction `{ x, y }` (a unit vector) when
 * the offset passes `maxPx`, and resets the offset; otherwise null.
 */
export function movePointerLeash(leash, dx, dy, maxPx) {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  leash.x += dx;
  leash.y += dy;
  const len = Math.hypot(leash.x, leash.y);
  if (len <= maxPx) return null;
  const dir = { x: leash.x / len, y: leash.y / len };
  resetPointerLeash(leash);
  return dir;
}

export { leashBreakPx };
