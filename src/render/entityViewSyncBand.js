// Presentation sync banding.
//
// The live cull box is the glass plus a short approach runway so trails, shadows,
// and fast crossers do not pop. Closures cannot change a readable pixel on a ship
// that is still off the table. Sync the glass and imminent arrivals at full rate.

export const ENTITY_VIEW_BAND = Object.freeze({
  INNER: 'inner',
  MIDDLE: 'middle',
});

// 1.0 is the live on-screen box. Larger values widen the expensive inner band
// into the off-screen runway and re-submit ships the player cannot see.
export const INNER_VIEW_BAND_SCALE = 1;
export const MIDDLE_SYNC_PERIOD_TICKS = 4;

// Clip a camera-relative segment against the two slabs. The time intervals
// must overlap: a diagonal pass outside a corner can cross both axes and miss.
export function segmentTouchesView(x0, z0, x1, z1, halfX, halfZ) {
  let enter = 0;
  let exit = 1;
  const dx = x1 - x0;
  if (dx === 0) {
    if (Math.abs(x0) > halfX) return false;
  } else {
    const a = (-halfX - x0) / dx;
    const b = (halfX - x0) / dx;
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (enter > exit) return false;
  }
  const dz = z1 - z0;
  if (dz === 0) return Math.abs(z0) <= halfZ;
  const a = (-halfZ - z0) / dz;
  const b = (halfZ - z0) / dz;
  return Math.max(enter, Math.min(a, b)) <= Math.min(exit, Math.max(a, b));
}

export function viewHalfExtents(zoom, fovDeg, aspect, scale = 1) {
  const zoomValue = Number.isFinite(zoom) ? zoom : 88;
  const fov = Number.isFinite(fovDeg) ? fovDeg : 50;
  const aspectValue = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
  const halfV = Math.tan((fov * Math.PI / 180) * 0.5) * zoomValue * 0.72 * scale;
  return { halfX: halfV * aspectValue, halfZ: halfV };
}

export function classifyEntityViewBand(options = {}) {
  if (options.isPlayer === true || options.forceInner === true) return ENTITY_VIEW_BAND.INNER;
  const dx = Number(options.dx) || 0;
  const dz = Number(options.dz) || 0;
  // The frame caller supplies the extents it already computed once per frame; the tan-based
  // fallback only serves callers that omit them. Keep it out of the per-entity path.
  let halfX = Number(options.innerHalfX);
  let halfZ = Number(options.innerHalfZ);
  if (!Number.isFinite(halfX) || !Number.isFinite(halfZ)) {
    const view = viewHalfExtents(options.zoom, options.fov, options.aspect, INNER_VIEW_BAND_SCALE);
    if (!Number.isFinite(halfX)) halfX = view.halfX;
    if (!Number.isFinite(halfZ)) halfZ = view.halfZ;
  }
  // The box test reads centre distance; a body whose drawn envelope reaches the glass counts
  // as inner even when its root centre sits outside the band (station/hulk rims).
  const reach = Math.max(0, Number(options.radius) || 0);
  halfX += reach;
  halfZ += reach;
  if (Math.abs(dx) <= halfX && Math.abs(dz) <= halfZ) return ENTITY_VIEW_BAND.INNER;
  // The renderer supplies velocity relative to the moving glass, in world
  // units per simulation second. A jump or freeze has no prediction window.
  const lookahead = options.frameDt * MIDDLE_SYNC_PERIOD_TICKS;
  const vx = options.vx ?? 0;
  const vz = options.vz ?? 0;
  if (lookahead > 0 && Number.isFinite(lookahead)
    && Number.isFinite(vx) && Number.isFinite(vz) && dx * vx + dz * vz < 0
    && segmentTouchesView(dx, dz, dx + vx * lookahead, dz + vz * lookahead, halfX, halfZ)) {
    return ENTITY_VIEW_BAND.INNER;
  }
  return ENTITY_VIEW_BAND.MIDDLE;
}

export function shouldFullSyncMiddleBand(tick, slot) {
  const period = MIDDLE_SYNC_PERIOD_TICKS;
  const t = Number.isInteger(tick) ? tick : Math.floor(Number(tick) || 0);
  const s = Number.isInteger(slot) ? slot : Math.floor(Number(slot) || 0);
  return ((t + s) % period + period) % period === 0;
}

export function shouldRunEntityClosures(band, tick, slot, options = {}) {
  if (options.forceInner === true || band === ENTITY_VIEW_BAND.INNER) return true;
  return shouldFullSyncMiddleBand(tick, slot);
}
