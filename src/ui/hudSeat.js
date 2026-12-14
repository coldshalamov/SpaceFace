// The flight HUD's region seats (DSK-B8). The flight HUD has one owner for each screen region: a
// panel that appears in a band an anchored row already owns stacks clear of it instead of drawing
// over it. The math is pure and here; the owners (alerts.js for the top-centre lane, killFeed.js
// for the top-right feed) decide when to measure — on their own content change, a window resize,
// or the prompt deck opening/closing — never inside the HUD frame.

/** A plain rectangle from a DOMRect-like box, or null when it has no area. */
export function boxOf(rect) {
  if (!rect) return null;
  const left = Number(rect.left ?? rect.x);
  const top = Number(rect.top ?? rect.y);
  const width = Number(rect.width);
  const height = Number(rect.height);
  if (![left, top, width, height].every(Number.isFinite) || !(width > 1) || !(height > 1)) return null;
  return { left, top, right: left + width, bottom: top + height, width, height };
}

/** True when two boxes share any point, with `pad` px of clear glass between them. */
export function overlaps(a, b, pad = 0) {
  if (!a || !b) return false;
  return a.left < b.right + pad && a.right > b.left - pad
    && a.top < b.bottom + pad && a.bottom > b.top - pad;
}

/**
 * How far down a centred lane must move so it clears a blocker band above it. `currentDrop` is the
 * translate already applied (transforms leave layout alone, so the lane's natural top is its
 * measured top minus that drop). 0 means "no drop, clear any transform".
 */
export function laneDrop(laneBox, blocker, currentDrop = 0, gap = 8) {
  if (!laneBox || !blocker) return 0;
  const drop = Number.isFinite(currentDrop) && currentDrop > 0 ? currentDrop : 0;
  const natural = { ...laneBox, top: laneBox.top - drop, bottom: laneBox.bottom - drop };
  if (!overlaps(natural, blocker, 2)) return 0;
  return Math.max(0, Math.round(blocker.bottom + gap - natural.top));
}

/**
 * The `right` offset (px from the viewport's right edge) that seats a box left of a blocker that
 * shares its band, or null when the box is already clear and any inline offset must be cleared.
 */
export function rightOf(box, blocker, viewportWidth, gap = 10) {
  if (!box || !blocker || !(Number(viewportWidth) > 0)) return null;
  if (!overlaps(box, blocker, 2)) return null;
  return Math.round(Math.max(0, viewportWidth - blocker.left + gap));
}
