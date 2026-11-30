// Backdrop suppression — a closed place has no sky (FOUNDRY-HALL-1).
//
// The Foundry is an enclosed machine level: no stars, no nebula, no parallax planets, no far
// battle flashes. A stage that owns the whole view registers itself here while it is mounted;
// the space backdrop, the parallax layers and the far-plane life read the flag every frame,
// hide their drawables and skip their own update work (the frame time they cost comes back).
// Lights are never hidden — the scene's light census is part of every program key — so a
// backdrop zeroes its light's intensity instead. Presentation only; no sim state.

const holders = new Set();

/** Register (`on`) or release a stage that owns the whole view. */
export function setBackdropSuppressed(owner, on) {
  if (owner == null) return;
  if (on) holders.add(owner);
  else holders.delete(owner);
}

/** True while any stage owns the whole view. */
export function backdropSuppressed() {
  return holders.size > 0;
}

/**
 * Hide (or restore) every non-light drawable under `root`, remembering what was visible so a
 * restore brings back exactly the authored state. Returns the new suppressed state.
 */
export function applyBackdropSuppression(root, suppressed, memo) {
  if (!root || !memo) return suppressed;
  if (suppressed) {
    if (memo.hidden) return true;
    memo.hidden = [];
    for (const child of root.children) {
      if (!child || child.isLight || child.visible === false) continue;
      child.visible = false;
      memo.hidden.push(child);
    }
    return true;
  }
  if (!memo.hidden) return false;
  for (const child of memo.hidden) child.visible = true;
  memo.hidden = null;
  return false;
}
