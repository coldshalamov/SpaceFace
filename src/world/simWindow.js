// How wide the player's window is, as the rules see it. One of four steps, rounded up, kept with the
// run (state.meta.simWindow) so a replay and a load read the same value. It only ever grows.
export const SIM_WINDOW_ASPECTS = Object.freeze([16 / 9, 21 / 9, 32 / 9, 48 / 9]);
export const SIM_WINDOW_WIDEST = SIM_WINDOW_ASPECTS.length - 1;

export function simWindowStep(width, height) {
  if (!(width > 0) || !(height > 0) || !Number.isFinite(width / height)) return null;
  // A window a few pixels over a named shape (taskbars, rounding) is still that shape.
  const step = SIM_WINDOW_ASPECTS.findIndex(aspect => width / height <= aspect * 1.03);
  return step < 0 ? SIM_WINDOW_WIDEST : step;
}

export const isSimWindow = step => Number.isInteger(step) && step >= 0 && step < SIM_WINDOW_ASPECTS.length;

/** The step this run was given, or null when nobody has named a window. */
export function simWindowOf(state) {
  const step = state?.meta?.simWindow;
  return isSimWindow(step) ? step : null;
}

/** Record the window at the start of a run; later calls can only widen it. */
export function noteSimWindow(state, width, height) {
  const meta = state?.meta, step = simWindowStep(width, height);
  if (!meta || step === null) return;
  if (!isSimWindow(meta.simWindow) || step > meta.simWindow) meta.simWindow = step;
}

// How much ground the window shows. The rules and the picture both ask, so the sum lives here and
// src/render/tabletopPolicy.js passes it on to the page.

/** Typical live maxSpeed (engine.topSpeed * SPEED_SCALE) used when state has no ship. */
export const TABLE_REFERENCE_SPEED_WU = 160;

const _glassCache = {
  zoom: NaN,
  fov: NaN,
  aspect: NaN,
  tilt: NaN,
  result: { halfX: 0, halfZ: 0 },
};

export function viewHalfExtents(zoom, fovDeg, aspect, scale = 1) {
  const zoomValue = Number.isFinite(zoom) ? zoom : 88;
  const fov = Number.isFinite(fovDeg) ? fovDeg : 50;
  const aspectValue = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
  const halfV = Math.tan((fov * Math.PI / 180) * 0.5) * zoomValue * 0.72 * scale;
  return { halfX: halfV * aspectValue, halfZ: halfV };
}

/**
 * Ground-plane half extents of the tilted chase camera. The old 0.72 sync-band
 * helper under-counted the far corners of a 60° look-down frustum.
 */
export function glassHalfExtents(zoom, fovDeg, aspect, tiltDeg = 60) {
  const distance = Number.isFinite(zoom) ? zoom : 88;
  const fov = Number.isFinite(fovDeg) ? fovDeg : 50;
  const aspectValue = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
  const tiltDegValue = Number.isFinite(tiltDeg) ? tiltDeg : 60;
  if (
    _glassCache.zoom === distance
    && _glassCache.fov === fov
    && _glassCache.aspect === aspectValue
    && _glassCache.tilt === tiltDegValue
  ) {
    return _glassCache.result;
  }
  const tilt = tiltDegValue * Math.PI / 180;
  const camY = distance * Math.sin(tilt);
  const camZ = -distance * Math.cos(tilt);
  const flen = Math.hypot(camY, -camZ) || 1;
  const fwx = 0;
  const fwy = -camY / flen;
  const fwz = -camZ / flen;
  let rx = fwz;
  let ry = 0;
  let rz = -fwx;
  const rlen = Math.hypot(rx, ry, rz) || 1;
  rx /= rlen;
  ry /= rlen;
  rz /= rlen;
  const ux = ry * fwz - rz * fwy;
  const uy = rz * fwx - rx * fwz;
  const uz = rx * fwy - ry * fwx;
  const tanHalf = Math.tan((fov * Math.PI / 180) * 0.5);
  let maxX = 0;
  let maxZ = 0;
  const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  for (const [ndcX, ndcY] of corners) {
    const dx = fwx + rx * ndcX * tanHalf * aspectValue + ux * ndcY * tanHalf;
    const dy = fwy + ry * ndcX * tanHalf * aspectValue + uy * ndcY * tanHalf;
    const dz = fwz + rz * ndcX * tanHalf * aspectValue + uz * ndcY * tanHalf;
    if (!(dy < -1e-6)) continue;
    const hit = -camY / dy;
    if (!(hit > 0)) continue;
    maxX = Math.max(maxX, Math.abs(dx * hit));
    maxZ = Math.max(maxZ, Math.abs(camZ + dz * hit));
  }
  const fallback = (!(maxX > 0 && maxZ > 0))
    ? viewHalfExtents(distance, fov, aspectValue, 1)
    : null;
  _glassCache.zoom = distance;
  _glassCache.fov = fov;
  _glassCache.aspect = aspectValue;
  _glassCache.tilt = tiltDegValue;
  _glassCache.result = fallback
    ? { halfX: fallback.halfX, halfZ: fallback.halfZ }
    : { halfX: maxX, halfZ: maxZ };
  return _glassCache.result;
}
