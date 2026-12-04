// Foundry hall sightline math (presentation only). The level's visible walls are merged into
// shared instanced meshes, so the mesh-BVH camera-clearance owner cannot name the individual wall
// that crosses the player ray. The pure hall plan can: it is the same rectangle truth the sim and
// the instanced picture are built from.

import {
  FOUNDRY_WALL_TOP_Y,
  planFoundryHall,
} from '../data/foundryHall.js';

const PLAN = planFoundryHall({ at: { x: 0, z: 0 } });

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function pieceTop(piece) {
  if (Number.isFinite(piece.top)) return piece.top;
  if (piece.hallPiece === 'tunnel' || piece.hallPiece === 'cap') return 24;
  return FOUNDRY_WALL_TOP_Y[piece.side] ?? FOUNDRY_WALL_TOP_Y.partition ?? 44;
}

function pieceHalfExtents(piece) {
  if (Number.isFinite(piece.halfX) && Number.isFinite(piece.halfZ)) {
    return { hx: Math.abs(piece.halfX), hz: Math.abs(piece.halfZ) };
  }
  const alongX = Math.abs(piece.normal?.z) > 0.5;
  const halfWidth = Math.abs(finiteOr(piece.halfWidth, 0));
  const halfDepth = Math.abs(finiteOr(piece.halfDepth, 0));
  return alongX ? { hx: halfWidth, hz: halfDepth } : { hx: halfDepth, hz: halfWidth };
}

// Small static box rows avoid allocating a per-query slice of the 297-piece plan.
const SOLID_BOXES = PLAN.solids.filter((piece) => piece && piece.solid !== false && piece.hall === true)
  .map((piece) => {
    const { hx, hz } = pieceHalfExtents(piece);
    return {
      x: finiteOr(piece.local?.x, 0),
      z: finiteOr(piece.local?.z, 0),
      hx,
      hz,
      top: pieceTop(piece),
    };
  })
  .filter((box) => box.hx > 0 && box.hz > 0 && box.top > 0);

/**
 * Total camera height needed to clear every Foundry wall/machine rectangle intersecting the
 * player sightline, in hall-local XZ coordinates. `camY` is the height after the ordinary zoom
 * and obstacle-glide composition; the target/play plane is y=0. Samples skip both endpoints.
 */
export function requiredFoundrySightlineCameraHeight(
  camX, camY, camZ, targetX, targetZ, pad = 2, clearanceWu = 5,
) {
  if (!(camY > 1)) return camY;
  const tx = finiteOr(targetX, 0);
  const tz = finiteOr(targetZ, 0);
  const rx = camX - tx;
  const rz = camZ - tz;
  let required = camY;
  for (const u of [0.18, 0.34, 0.50, 0.66, 0.82, 0.94]) {
    const x = tx + u * rx;
    const z = tz + u * rz;
    const lineY = u * camY;
    for (let i = 0; i < SOLID_BOXES.length; i++) {
      const box = SOLID_BOXES[i];
      if (Math.abs(x - box.x) > box.hx + pad || Math.abs(z - box.z) > box.hz + pad) continue;
      const neededY = box.top + clearanceWu;
      if (neededY > lineY) required = Math.max(required, neededY / u);
    }
  }
  // A wall hard against the hull cannot be cleared completely without losing legibility. Bound
  // the correction; partial relief still moves the picture in the right direction smoothly.
  return Math.min(required, camY * 2.4 + 90);
}

/** Test/diagnostic access to the static rectangle rows. */
export function foundrySightlineBoxCount() {
  return SOLID_BOXES.length;
}
