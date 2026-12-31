// A red barrel: loose on the floor, and there to be shot. Damage never kills it, enough sets it off
// (systems/plants/pl66RedBarrels.js).
export const RED_BARREL = Object.freeze({ mass: 8, radius: 9, hull: 4000 });

// Foundry fire pots are also shootable explosives. An intact pot can take
// a beating on the line. Once the shell cracks a hard blow can finish it.
export const CRUCIBLE_RUPTURE = Object.freeze({
  primeDamage: 14, burstDamage: 60, closing: 48,
  radius: 228, fullRadius: 72, impulse: 5100, damage: 156, safeTow: 132,
});

export function isFirePot(entity) {
  return entity?.type === 'prop' && entity.data?.hazardTotem === 'fire';
}

export function firePotDamage(entity) {
  return isFirePot(entity) ? Math.max(0, (entity.hullMax || 0) - entity.hull) : 0;
}

// A slack loop is no protection. Use the same centre-to-centre separation
// as the blast, in world units, for the cord and the pilot's damage cap.
export function firePotClearance(pilot, pot) {
  return Math.hypot(pilot.pos.x - pot.pos.x, pilot.pos.z - pot.pos.z) - CRUCIBLE_RUPTURE.safeTow;
}

export function isRedBarrel(entity) {
  return entity?.data?.volatileBarrel === true || isFirePot(entity);
}
