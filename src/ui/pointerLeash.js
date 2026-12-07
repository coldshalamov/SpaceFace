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

/** The one table of leash numbers (the pointer in render/targetReticle.js reads it too). */
export const POINTER_LEASH = Object.freeze({
  breakPx: 170,
  breakShortSideFrac: 0.16,
  springHalfLifeS: 0.35,
  /** How far the core may lean, in sigil radii, at the end of the leash. */
  leanMaxRadii: 0.8,
  /** Presentation smoothing of the reported offset (seconds). */
  followTauS: 0.04,
  /** How long a broken leash waits for the sim to drop the lock before it springs back. */
  breakGraceS: 0.6,
});

/** The distance at which the leash lets go. */
export function leashBreakPx(viewW, viewH) {
  return Math.max(POINTER_LEASH.breakPx, Math.min(viewW, viewH) * POINTER_LEASH.breakShortSideFrac);
}

export function createPointerLeash() {
  return { x: 0, y: 0, broken: false, brokenFor: 0 };
}

export function resetPointerLeash(leash) {
  leash.x = 0;
  leash.y = 0;
  leash.broken = false;
  leash.brokenFor = 0;
}

/** Spring the offset back toward zero over `dt` seconds (exponential, half-life from the table). */
export function stepPointerLeash(leash, dt) {
  if (leash.broken) {
    // Held at full stretch until the sim drops the lock (the caller resets then). If the sim refused
    // the break the leash must not stay pinned: let go after a moment.
    leash.brokenFor += dt > 0 ? dt : 0;
    if (leash.brokenFor > POINTER_LEASH.breakGraceS) resetPointerLeash(leash);
    return;
  }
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
  if (leash.broken || !Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  leash.x += dx;
  leash.y += dy;
  const len = Math.hypot(leash.x, leash.y);
  if (len <= maxPx) return null;
  // The offset is held (not zeroed) until the sim drops the lock, so the pointer leaves from where it
  // was dragged; `broken` makes sure the break is sent once.
  leash.broken = true;
  return { x: leash.x / len, y: leash.y / len };
}

