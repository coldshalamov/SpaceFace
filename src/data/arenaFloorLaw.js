// FLOOR-GRAVITY-1 — the per-arena floor law (ruling R26: bounded places have gravity).
//
// One law per arena. A bounded place (a factory hall, later a planet surface) has a real floor
// and downward gravity for loose, non-flying bodies; ships hover. Open space has no law and its
// physics is exactly what it was (Y locked, world gravity 0). Data only: the physics owner reads
// these numbers, the presentation reads `floorTopY` for contact shadows and landings.
//
// Units are WU and seconds. Real rigid-body physics — what you see is what collides:
// - `gravity`: downward acceleration for loose bodies (rocks, slag, ore, wrecks, debris, pods,
//   payloads, props). Ships, drones and projectiles stay locked to the play plane.
// - `floorTopY`: world y of the floor's walking surface (a static collider; FOUNDRY-HALL-1's deck).
// - `hoverY`: the plane ships fly in (the play plane, y = 0).
// - `floorFriction` / `bodyFriction`: Coulomb friction coefficients, combined by product: a body
//   on the floor slides at floorFriction x bodyFriction (0.30), body on body at bodyFriction^2
//   (0.36), and a craft's hull or keel (friction 0) never drags. A skid reads as heavy steel on a
//   steel floor, never ice.
// - `restitution`: how much a body bounces off the floor.
// - `angularDamping` / `linearDamping`: a loose body's rolling/tumble loss; nothing spins forever.
// - `maxSpeed`: the absolute speed ceiling for a loose body (a solver-spike backstop, far above
//   any blast or throw).
// - `landingMinSpeed`: the vertical speed at which a body hitting the floor is a landing (dust,
//   sparks, clang) rather than settling.

import { FOUNDRY_ARENA_ID, FOUNDRY_FLOOR_TOP_Y } from './swarmArenaLayout.js';

// Rate (s^-1) of the critically damped lift from the deck to the Line.
export const FLOOR_CARRY_RATE = 8;
// Lowest clearance (WU) above the resting box while carried.
export const FLOOR_CARRY_DECK_GAP = 2;

export const FOUNDRY_FLOOR_LAW = Object.freeze({
  id: 'foundry_floor',
  gravity: 150,
  floorTopY: FOUNDRY_FLOOR_TOP_Y,
  hoverY: 0,
  floorFriction: 0.5,
  bodyFriction: 0.6,
  restitution: 0.12,
  angularDamping: 0.6,
  linearDamping: 0.02,
  maxSpeed: 2400,
  landingMinSpeed: 45,
});

const LAWS = Object.freeze({ [FOUNDRY_ARENA_ID]: FOUNDRY_FLOOR_LAW });

/** The floor law for an arena id, or null (open space: no law). */
export function arenaFloorLawFor(arenaId) {
  return (typeof arenaId === 'string' && LAWS[arenaId]) || null;
}

/** Loose body types a floor law drops to the floor. Ships, drones, projectiles, stations, pickups never. */
export const FLOOR_LAW_LOOSE_TYPES = Object.freeze(new Set(['asteroid', 'wreck', 'debris', 'pod', 'payload', 'prop']));

/**
 * True for a loose body the physics owner is running under an arena floor law: gravity and the
 * floor's friction govern it. The owner publishes such a body's full attitude as `entity.quat`
 * and removes it when the body leaves the law; no other body carries one.
 */
export function isFloorLawBody(entity) {
  return !!(entity && entity.quat);
}
