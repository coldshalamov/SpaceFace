// Every number that decides how big, how deadly and how rich an Adventure light pack is. All are choices for the
// owner to judge in play; they start on the careful side. A pack only exists with Settings > Gameplay > Big swarm on.
export const LIGHT_PACK = Object.freeze({
  /** Factions whose fighters come with a swarm. Lawful and trading factions never do: a row is no lawful target. */
  kinds: Object.freeze({
    // One detonator in twenty: at one in eight a single death cooked off three quarters of a tight pack.
    faction_reach: Object.freeze([['wasp_swarmer', 16], ['reaver_pirate', 3], ['detonator_dart', 1]]),
    faction_quiet: Object.freeze([['wasp_swarmer', 6], ['quiet_ghost', 1]]),
    faction_choir: Object.freeze([['choir_zealot', 6], ['wasp_swarmer', 2]]),
    faction_vael: Object.freeze([['wasp_swarmer', 5], ['corsair_raider', 2], ['lancer_sniper', 1]]),
  }),
  /** Teaching and story fights, which end on their own few hulls. Shapes ending `_intro` are left out too. */
  excluded: Object.freeze(['first_haul_ambush', 'opening_hauler_raid']),
  minRaiders: 2,        // fewer full fighters than this is a duel, not a fight
  perShip: 40,          // rows per full fighter in the encounter ...
  tier: Object.freeze({ ambient: 0.6, minor: 1, major: 1.7 }), // ... times the size of the event ...
  calmest: 0.7,         // ... times this in a place with security 1
  wildest: 1.7,         // ... up to this with security 0
  min: 60,
  max: 400,             // one encounter
  maxAlive: 600,        // all packs together
  waveSize: 24,
  waveGapS: 1.2,
  spawnWu: 1150,        // from the pilot: past the screen's edge
  depthWu: 120,
  joinWu: 2500,         // no wave unless one of the encounter's fighters is this near the pilot
  spreadRad: Math.PI / 3,
  payGrowth: 0.5,       // a whole pack killed pays this share of the encounter's fighters (money, standing, XP)
  damageToPilot: 0.35,  // a row's hit on the pilot, against the same kind's in Swarm
  leaveSpeed: 260,      // wu/s of a pack that is giving up
  goneWu: 1400,         // a leaving row this far from the pilot is off screen and freed
  preyEvery: 4,         // one gunner row in this many shoots at another side's fighter instead of the pilot
  preyWu: 700,
  defendWu: 420,        // an allied ship with nothing to shoot at fires on a row this near
});
