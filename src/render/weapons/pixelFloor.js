/** Screen-space size floor so a bolt still reads at the chase camera. */

import { BOLT_VARIANT } from './recipes.js';

export const CHASE_CAMERA_DISTANCE = 144;
export const CHASE_CAMERA_FOV_DEG = 50;
export const CHASE_CAMERA_VIEWPORT_HEIGHT = 1000;
export const DEFAULT_BOLT_MIN_PIXELS = 12;
export const DEFAULT_BOLT_MIN_LENGTH_PIXELS = 56;

// Bolts by weapon (fh2-x-read-the-enemy-2). A bolt's head glow is smaller than the hull that fires
// it: at most 60% of the firer's drawn length and 15% of it across. The smallest firing fighter is the
// Wasp Swarmer, which DRAWS about 20 WU nose to tail (its collision disc is wider, radius 12), so an
// ordinary fighter bolt caps at 12 x 3 WU and a 36-radius gunship's at 36 x 9. Heavy guns keep their
// authored weight whatever fires them: the rail's 24 WU spear and the siege lance's 18 x 4.1 lance.
// The caps are world units applied AFTER the pixel floors, so a bolt shrinks with the hulls when the
// camera stands back instead of holding a fixed screen size over them. They cap the head glow only:
// the streak a fast round sweeps between two drawn frames is never cut (energyBoltPool's swept dash).
export const SMALLEST_FIGHTER_LENGTH_WU = 20;
export const FIGHTER_BOLT_LENGTH_SHARE = 0.6;
export const FIGHTER_BOLT_WIDTH_SHARE = 0.15;
// Drawn hull length per collision radius, read off the Wasp (radius 12, 20 WU drawn).
const DRAWN_LENGTH_PER_RADIUS = SMALLEST_FIGHTER_LENGTH_WU / 12;

/** Drawn nose-to-tail length of a firing hull from its collision radius, never under a Wasp's. */
export function firerDrawnLength(firerRadius) {
  const r = Number(firerRadius);
  return Math.max(SMALLEST_FIGHTER_LENGTH_WU, r > 0 ? r * DRAWN_LENGTH_PER_RADIUS : 0);
}

/**
 * World-space head-glow cap for one bolt: a share of the firer's drawn hull, or the weapon's own
 * authored length and breadth for the heavy rail and siege rounds. `flight` is the recipe's flight
 * block; `firerRadius` the firing hull's collision radius (unknown = a Wasp).
 */
export function boltHeadCap(flight, firerRadius, out = { length: 0, width: 0 }) {
  const drawn = firerDrawnLength(firerRadius);
  let length = drawn * FIGHTER_BOLT_LENGTH_SHARE;
  let width = drawn * FIGHTER_BOLT_WIDTH_SHARE;
  const variant = flight && flight.boltVariant;
  if (variant === BOLT_VARIANT.RAIL || variant === BOLT_VARIANT.SIEGE) {
    length = Math.max(length, Number(flight.dashLength) || 0);
    width = Math.max(width, Number(flight.width) || 0);
  }
  out.length = length;
  out.width = width;
  return out;
}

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
