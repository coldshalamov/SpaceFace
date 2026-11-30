// Swarm arena mass — what each arena's loose bodies are made of (FOUNDRY-HALL-1 step 4).
//
// Every Swarm room used to roll the same purple/brown rock families wherever it was. A place
// should throw what belongs there: the Foundry's floor is littered with slag and ore, the Cryo
// Drift with ice, the Cinder Sluice with slag and cooked rock, the Mill with ore, the Storm
// Lattice with reef metal and conductive wreckage, the Hive with cooked (organic-burnt) rock and
// wreckage. Data only: material families (the rotation the debris planner cycles through) and,
// per material, the authored rock substance that material is cast in for this arena. Every
// substance named here has an authored place body and a representative recipe, so its program
// and geometry are warmed with the run's stock before the veil (ruling R27).
//
// A family list is a deterministic rotation (the planner fills missing families first, then
// cycles), and the substance choice per material is a fixed table, so the roll stays seeded.

export const SWARM_ARENA_MASS = Object.freeze({
  helios_core: Object.freeze({ families: Object.freeze(['rock', 'metal', 'rock']), substances: Object.freeze({ rock: 'slag', metal: 'metallic_ore' }) }),
  cinder_sluice: Object.freeze({ families: Object.freeze(['rock', 'volatile']), substances: Object.freeze({ rock: 'slag', volatile: 'cooked_rock' }) }),
  cryo_drift: Object.freeze({ families: Object.freeze(['cryo', 'cryo', 'rock']), substances: Object.freeze({ cryo: 'ice', rock: 'silicate' }) }),
  asteroid_mill: Object.freeze({ families: Object.freeze(['metal', 'rock', 'metal']), substances: Object.freeze({ metal: 'metallic_ore', rock: 'silicate' }) }),
  storm_lattice: Object.freeze({ families: Object.freeze(['metal', 'debris', 'metal']), substances: Object.freeze({ metal: 'reef_metal' }) }),
  the_hive: Object.freeze({ families: Object.freeze(['volatile', 'debris', 'rock']), substances: Object.freeze({ volatile: 'cooked_rock', rock: 'silicate' }) }),
  ceres_belt: Object.freeze({ families: Object.freeze(['rock', 'metal']), substances: Object.freeze({ rock: 'silicate', metal: 'metallic_ore' }) }),
  tethys_hub: Object.freeze({ families: Object.freeze(['rock', 'metal']), substances: Object.freeze({ rock: 'silicate', metal: 'metallic_ore' }) }),
  lagrange_crucible: Object.freeze({ families: Object.freeze(['rock', 'metal', 'volatile']), substances: Object.freeze({ rock: 'silicate', metal: 'metallic_ore', volatile: 'cooked_rock' }) }),
});

/**
 * Foundry mass bodies, one table for the debris owner and FLOOR-GRAVITY-1: the largest loose
 * body the Foundry floor carries (a body centred on the play plane sinks at most 2 WU into the
 * floor 24 WU below it; the mass-gap chord's 26-WU monoliths keep their size) and the size
 * classes it is cast in.
 */
export const FOUNDRY_MASS_MAX_RADIUS = 26;
export const FOUNDRY_MASS_BODIES = Object.freeze([
  Object.freeze({ substance: 'slag', sizeClasses: Object.freeze(['pebble', 'boulder']), maxRadius: FOUNDRY_MASS_MAX_RADIUS }),
  Object.freeze({ substance: 'metallic_ore', sizeClasses: Object.freeze(['pebble', 'boulder']), maxRadius: FOUNDRY_MASS_MAX_RADIUS }),
]);

export function swarmArenaMassFor(arenaId) {
  return SWARM_ARENA_MASS[arenaId] || null;
}
