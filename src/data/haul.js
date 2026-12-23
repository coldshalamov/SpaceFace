// The haul: what the body on the pilot's Rope does to the ships it meets (Swarm only).
// This is the only home of haul numbers. `src/combat/haulState.js` reads the live haul and
// `src/systems/collisionConsequences.js` applies the rule at a contact.
//
// Speeds are WU/s, masses are the entity's own `mass`, times are 60 Hz ticks.

export const HAUL = Object.freeze({
  // One number for both speed tests: how fast the pair closes, and how fast the haul itself moves.
  breakSpeed: 45,
  // The core's mass counts for no less and no more than this toward strength.
  coreStrengthMin: 24,
  coreStrengthMax: 40,
  // The share of the living mass aboard that counts, on the Rope and let go.
  heldShare: 0.5,
  freeShare: 1,
  // The share of its speed the haul keeps when it breaks a ship.
  carrySpeed: 0.85,
  // How long the note of which body broke which ship is readable.
  hitNoteTicks: 3,
  // For this long the haul loses no speed to what a ship it broke has left behind.
  scrapTicks: 30,
});

/** The heaviest ship a haul can break. Pure. */
export function haulStrength({ coreMass, livingMass = 0, released = false }) {
  const core = Math.min(HAUL.coreStrengthMax, Math.max(HAUL.coreStrengthMin, coreMass));
  return core + livingMass * (released ? HAUL.freeShare : HAUL.heldShare);
}

/** True when a haul moving at `coreSpeed` breaks the ship it closes on. Pure. */
export function haulBreaks({ closing, coreSpeed, targetMass, strength }) {
  return closing >= HAUL.breakSpeed && coreSpeed >= HAUL.breakSpeed && targetMass <= strength;
}
