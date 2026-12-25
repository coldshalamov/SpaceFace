// The pose feed the lane hands the renderer each frame. Its rows are the render table's (renderTable.js);
// the names here are the ones the renderer reads them by.
import { RENDER_PLAYER_FIELDS } from './renderTable.js';
export { RENDER_POSE_ROW as POSE_ROW } from './renderTable.js';

/** Row width of a snapshot that does not name its own `stride`. */
export const POSE_ROW_STRIDE = 16;
export const POSE_OMITTED_STRIDE = 2; // id and exact occupant generation

/** Apply the slot's player vitals only to the represented player life. */
export function applyPosePlayerScalars(snapshot, player) {
  const generation = snapshot.playerOccupantGeneration;
  if (!player || player.alive === false || player.id !== snapshot.playerId
    || !Number.isSafeInteger(generation) || generation <= 0 || player.occupantGeneration !== generation) return false;
  for (const key of RENDER_PLAYER_FIELDS) {
    const value = snapshot.player[key];
    if (!Number.isFinite(value)) continue;
    if (key === 'boostEnergy') { if (player.boost) player.boost.energy = value; }
    else if (key === 'boostMax') { if (player.boost) player.boost.max = value; }
    else player[key] = value;
  }
  return true;
}

// ---- per-frame feed shared between the lane (reads once per frame) and the renderer ----------
// The lane reads the table at the start of each presented frame and publishes the coherent copy
// here; the renderer applies it to the presentation world in the same frame. One realm, one feed.
let activeFeed = null;

/** Lane: publish this frame's coherent snapshot (null clears). */
export function setActivePoseFeed(feed) { activeFeed = feed || null; }
/** Renderer: { snapshot, advanced, frame } for this frame, or null without a table lane. */
export function getActivePoseFeed() { return activeFeed; }
