/** Screen-space size floor so a bolt still reads at the chase camera. */

export const CHASE_CAMERA_DISTANCE = 144;
export const CHASE_CAMERA_FOV_DEG = 50;
export const CHASE_CAMERA_VIEWPORT_HEIGHT = 1000;
export const DEFAULT_BOLT_MIN_PIXELS = 12;
export const DEFAULT_BOLT_MIN_LENGTH_PIXELS = 56;

// A bolt is smaller than the smallest hull that fires it (fh2-x-read-the-enemy): a short hot streak
// no longer than 60% of a fighter. The smallest firing fighter is the Wasp Swarmer, which DRAWS about
// 20 WU nose to tail and 4 WU across (its collision disc is wider, radius 12). The caps are world units
// applied AFTER the pixel floors, so a bolt shrinks with the hulls when the camera stands back instead
// of holding a fixed screen size over them; at the 184 WU Swarm distance the 56 px length floor is
// 13 WU, so the cap is what sets an ordinary bolt's length.
export const SMALLEST_FIGHTER_LENGTH_WU = 20;
export const BOLT_MAX_LENGTH_WU = SMALLEST_FIGHTER_LENGTH_WU * 0.6;
export const BOLT_MAX_WIDTH_WU = 3;

export function worldSizeForPixels(
  distance,
  pixelCount,
  fovDeg = CHASE_CAMERA_FOV_DEG,
  viewportHeight = CHASE_CAMERA_VIEWPORT_HEIGHT,
) {
  const dist = Math.max(0.01, Number(distance) || 0);
  const pixels = Math.max(0, Number(pixelCount) || 0);
  const height = Math.max(1, Number(viewportHeight) || CHASE_CAMERA_VIEWPORT_HEIGHT);
  const fov = Number.isFinite(fovDeg) ? fovDeg : CHASE_CAMERA_FOV_DEG;
  const viewHeight = 2 * dist * Math.tan((fov * Math.PI / 180) * 0.5);
  return pixels / height * viewHeight;
}

export function resolveFloorWidth(authoredWidth, distance, minPixels, fovDeg, viewportHeight) {
  const authored = Math.max(0.01, Number(authoredWidth) || 0.01);
  return Math.max(authored, worldSizeForPixels(distance, minPixels, fovDeg, viewportHeight));
}

export function tanHalfFov(fovDeg = CHASE_CAMERA_FOV_DEG) {
  const fov = Number.isFinite(fovDeg) ? fovDeg : CHASE_CAMERA_FOV_DEG;
  return Math.tan((fov * Math.PI / 180) * 0.5);
}

// The player must be able to follow their own fire. A player bolt keeps a core at least this wide
// at the current camera height; the quad also carries the soft sheath, and the shader's core term
// (1 - |across|)^6 stays above ~0.2 only inside CORE_FRACTION of the quad's width.
export const PLAYER_BOLT_CORE_PIXELS = 3;
export const BOLT_CORE_FRACTION = 0.24;
export const PLAYER_BOLT_WIDTH_SCALE = 1.5;

/** Quad width floor (px) that gives a 3 px visible core plus its soft edge. */
export const PLAYER_BOLT_MIN_QUAD_PIXELS = Math.ceil(PLAYER_BOLT_CORE_PIXELS / BOLT_CORE_FRACTION);

/**
 * Pixel floor for one bolt instance. Enemy bolts keep their authored floor; the player's own bolts
 * are 1.5x that and never narrower than the 3 px core rule. A floor of 0 is not a bolt (no draw).
 */
export function boltPixelFloor(authoredFloor, playerOwned) {
  const authored = Number(authoredFloor);
  if (!(authored > 0)) return 0;
  if (!playerOwned) return authored;
  return Math.max(authored * PLAYER_BOLT_WIDTH_SCALE, PLAYER_BOLT_MIN_QUAD_PIXELS);
}

/** World-space authored width of one bolt instance: the player's are 1.5x the enemy's. */
export function boltWorldWidth(authoredWidth, playerOwned) {
  const authored = Number(authoredWidth) || 0;
  return playerOwned ? authored * PLAYER_BOLT_WIDTH_SCALE : authored;
}
