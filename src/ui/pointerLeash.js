// The pointer leash (owner, sel.targeting S1: "i accidentally moved the pointer a tiny bit trying to
// just press the trackpad ... it has to drag a bit in the direction of the movement but not break loose
// ... unless it's moved off its base a lot").
//
// The pilot can take the guns back in a flick or in one slow sweep. Measure signed hand travel
// in screen pixels. Following the mark costs no travel, and a camera move cannot supply any.
// Only the drawn lean springs home while the hand rests.
//
// Pure maths, no DOM and no state: the UI input router feeds it pointer motion and a frame clock, and
// publishes the offset on `state.render.pointerLeash` for the pointer to lean along (S4).

/** The one table of leash numbers (the pointer in render/targetReticle.js reads it too). */
export const POINTER_LEASH = Object.freeze({
  breakPx: 80,
  breakShortSideFrac: 1 / 8,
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
  return { x: 0, y: 0, pullX: 0, pullY: 0, broken: false, brokenFor: 0 };
}

export function resetPointerLeash(leash) {
  leash.x = 0;
  leash.y = 0;
  leash.pullX = 0;
  leash.pullY = 0;
  leash.broken = false;
  leash.brokenFor = 0;
}

/** Relax the visible lean. Frame time never spends the hand's travel. */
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
 * Add pointer motion (screen px, y down). When the lock is visible, offset is the vector from
 * the mark to the hand after the move. Return a unit direction once for a deliberate pull.
 */
export function movePointerLeash(leash, dx, dy, maxPx, offsetX, offsetY) {
  if (leash.broken || !Number.isFinite(dx) || !Number.isFinite(dy) || (!dx && !dy)) return null;
  let x = leash.pullX + dx, y = leash.pullY + dy;
  const lengthSq = x * x + y * y;
  if (lengthSq > 0 && Number.isFinite(offsetX) && Number.isFinite(offsetY)) {
    // A sweep aimed well wide is a new bearing, even if it gets a little closer.
    // On a line through the mark's neighborhood count only travel past the closest
    // point, including a pass straight across it in a single mouse event.
    const cross = x * offsetY - y * offsetX;
    if (cross * cross <= maxPx * maxPx * lengthSq) {
      const away = Math.max(0, Math.min(1, (x * offsetX + y * offsetY) / lengthSq));
      x *= away;
      y *= away;
    }
  }
  leash.x = leash.pullX = x;
  leash.y = leash.pullY = y;
  const len = Math.hypot(x, y);
  if (len <= maxPx) return null;
  // The offset is held (not zeroed) until the sim drops the lock, so the pointer leaves from where it
  // was dragged; `broken` makes sure the break is sent once.
  leash.broken = true;
  return { x: leash.x / len, y: leash.y / len };
}

