// How hard a hull can be knocked before its thrusters lose it. The number is the jolt, in WU/s, the
// manoeuvring jets can catch. Under it the ship staggers and flies on. Over it the jets cut out and
// it goes end over end, loose, until they find their feet again.
//
// Bigger hulls carry more jet and more inertia, so the rating climbs with the square root of mass:
// Wasp 20, Lancer 24, Corsair 30, Reaver 39, Bruiser 61, a 420 t Anchor 102. A shove that bowls the
// first three over only rocks a Bruiser. A sheet may state its own `stabilityDv`.
const JOLT_PER_ROOT_TONNE = 5;

export function hullStabilityDv(entity) {
  const stated = Number(entity?.data?.stabilityDv);
  if (stated > 0) return stated;
  const mass = Number(entity?.physicsBody?.mass ?? entity?.mass);
  return JOLT_PER_ROOT_TONNE * Math.sqrt(mass > 1 ? mass : 1);
}
