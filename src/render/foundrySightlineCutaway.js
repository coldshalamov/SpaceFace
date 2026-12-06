// Presentation-only sightline test for the Foundry's procedural box rows.
// Rows are hall-local [x, y, z, width, height, depth, hex, yaw].

// The corridor must clear the visible hull, not just the centre point: a wall touching the
// camera-to-centre ray leaves half the ship and its attached Line hidden behind steel.
const ENTER_PAD_WU = 16;
const ENTER_CLEARANCE_WU = 3;
const EXIT_PAD_WU = 18;
const EXIT_CLEARANCE_WU = 6;
const START_T = 0.035;
const END_T = 0.965;

export const FOUNDRY_SIGHTLINE_ROW_TEST = Object.freeze({
  enter: { padWu: ENTER_PAD_WU, clearanceWu: ENTER_CLEARANCE_WU },
  exit: { padWu: EXIT_PAD_WU, clearanceWu: EXIT_CLEARANCE_WU },
});

/**
 * True when the box row intersects the camera→player sightline. The XZ intersection
 * is exact for the row's yaw; height is then tested over that same segment interval.
 * Hot path: no allocation; the caller runs this for every procedural row each frame.
 */
export function foundryRowBlocksSightline(row, camera, focus, opts = {}) {
  if (!row || !camera || !focus) return false;
  const pad = Number.isFinite(opts.padWu) ? Math.max(0, opts.padWu) : ENTER_PAD_WU;
  const clearance = Number.isFinite(opts.clearanceWu) ? Math.max(0, opts.clearanceWu) : ENTER_CLEARANCE_WU;
  const [x, y, z, width, height, depth, , yaw = 0] = row;
  if (![x, y, z, width, height, depth].every(Number.isFinite) || width <= 0 || height <= 0 || depth <= 0) return false;

  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const cdx = camera.x - x;
  const cdz = camera.z - z;
  const fdx = focus.x - x;
  const fdz = focus.z - z;
  const cx = cos * cdx - sin * cdz;
  const cz = sin * cdx + cos * cdz;
  const fx = cos * fdx - sin * fdz;
  const fz = sin * fdx + cos * fdz;
  const dx = fx - cx;
  const dz = fz - cz;

  let t0 = START_T;
  let t1 = END_T;
  for (let axis = 0; axis < 2; axis++) {
    const p = axis === 0 ? cx : cz;
    const d = axis === 0 ? dx : dz;
    const half = (axis === 0 ? width : depth) * 0.5 + pad;
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(p) > half) return false;
      continue;
    }
    let a = (-half - p) / d;
    let b = (half - p) / d;
    if (a > b) {
      const swap = a;
      a = b;
      b = swap;
    }
    if (a > t0) t0 = a;
    if (b < t1) t1 = b;
    if (t0 > t1) return false;
  }

  const cy = Number.isFinite(camera.y) ? camera.y : 0;
  const fy = Number.isFinite(focus.y) ? focus.y : 0;
  const ya = cy + (fy - cy) * t0;
  const yb = cy + (fy - cy) * t1;
  const rayLow = Math.min(ya, yb) - clearance;
  const rayHigh = Math.max(ya, yb) + clearance;
  const bottom = y - height * 0.5;
  const top = y + height * 0.5;
  return rayLow <= top && rayHigh >= bottom;
}
