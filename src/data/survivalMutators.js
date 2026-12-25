// Crucible challenge mutators and trials (PQ-133.10a / CRU-057).
//
// Constraints and labels, never stat patches. A mutator either changes a rule the run
// already understands (Foundry shutter cadence via the planner's existing hook) or
// narrows what the player may choose (no drafts, one hull, one weapon, physics verbs).
//
// Pure frozen data. The run seed is not replaced; mutators are extra deterministic input.

function freezeDeep(value) {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    for (const item of value) freezeDeep(item);
  } else {
    for (const key of Object.keys(value)) freezeDeep(value[key]);
  }
  return Object.freeze(value);
}

/** Mutator ids the wave planner already interprets. Unknown ids are recorded and ignored there. */
export const SURVIVAL_PLANNER_MUTATORS = Object.freeze([
  'shutter_alternating',
  'gravity_slalom',
  'heavies_only',
  'reef',
]);

/** PQ-169.02: weekly rotation is a permutation of these five, in this order. Not a hash lottery. */
export const CRUCIBLE_WEEKLY_ROTATION = Object.freeze([
  'gravity_slalom',
  'heavies_only',
  'weapons_cold',
  'reef',
  'hull_accretion',
]);

export const CRUCIBLE_REEF_LAYOUT_ID = 'crucible_reef';
export const CRUCIBLE_SLALOM_WELL_COUNT = 3;

// M20: an authored Foundry trial on the existing Crucible wave/field path.
export const POWERED_CONVEYOR_RULESET = 'trial_powered_conveyor';
export const POWERED_CONVEYOR_DEMO_TICKS = 4 * 60;

export const SURVIVAL_PHYSICS_VERBS = Object.freeze(['Throw', 'Tag', 'Bind', 'Mine', 'Unsteer']);

export const SURVIVAL_MUTATOR_CATALOG = freezeDeep([
  {
    id: 'shutter_alternating',
    label: 'Alternating Shutters',
    blurb: 'The room runs the alternating shutter law for every wave the planner will honour.',
    skipDraft: false,
    skipReroll: false,
    hullLocked: false,
    weaponLock: null,
    physicsOnly: false,
    planner: true,
  },
  {
    id: 'draftless',
    label: 'Draftless',
    blurb: 'Mid-run weapon offers auto-resolve empty. The starting kit is the kit.',
    skipDraft: true,
    skipReroll: true,
    hullLocked: false,
    weaponLock: null,
    physicsOnly: false,
    planner: false,
  },
  {
    id: 'no_reroll',
    label: 'No Re-roll',
    blurb: 'The paid re-roll is refused. The first three cards stand.',
    skipDraft: false,
    skipReroll: true,
    hullLocked: false,
    weaponLock: null,
    physicsOnly: false,
    planner: false,
  },
  {
    id: 'physics_only',
    label: 'Physics Only',
    blurb: 'Drafts may only offer throw / tag / bind / mine / unsteer.',
    skipDraft: false,
    skipReroll: false,
    hullLocked: false,
    weaponLock: null,
    physicsOnly: true,
    planner: false,
  },
  {
    id: 'one_hull',
    label: 'One Hull',
    blurb: 'The launch hull is locked for the run.',
    skipDraft: false,
    skipReroll: false,
    hullLocked: true,
    weaponLock: null,
    physicsOnly: false,
    planner: false,
  },
  {
    id: 'one_weapon',
    label: 'One Weapon',
    blurb: 'No additional weapons are drafted. The launch gun is the gun.',
    skipDraft: true,
    skipReroll: true,
    hullLocked: false,
    weaponLock: 'starting',
    physicsOnly: false,
    planner: false,
  },
  {
    id: 'gravity_slalom',
    label: 'Gravity slalom',
    blurb: 'Three wells. Tag a hull and thread it through. Sitting still is a trap.',
    skipDraft: false,
    skipReroll: false,
    hullLocked: false,
    weaponLock: null,
    physicsOnly: false,
    planner: true,
    wellCount: 3,
  },
  {
    id: 'heavies_only',
    label: 'Heavies only',
    blurb: 'No wasps. Throw the heavies into the wall — Hitch cannot carry the concussion slug.',
    skipDraft: false,
    skipReroll: false,
    hullLocked: false,
    weaponLock: null,
    physicsOnly: false,
    planner: true,
  },
  {
    id: 'weapons_cold',
    label: 'Weapons cold',
    blurb: 'Guns stay in the rack. The whip is the kit.',
    skipDraft: true,
    skipReroll: true,
    hullLocked: false,
    weaponLock: 'starting',
    physicsOnly: true,
    planner: false,
  },
  {
    id: 'reef',
    label: 'Reef',
    blurb: 'The room is rock. Bank every shot off the reef.',
    skipDraft: false,
    skipReroll: false,
    hullLocked: false,
    weaponLock: null,
    physicsOnly: false,
    planner: true,
    reefLayoutId: 'crucible_reef',
  },
  {
    // RC-CRUCIBLE-DOOR (row 481) — Wreck Ballast: the debris field comes in as dead hulls
    // instead of virgin rock. Same seeds, same counts, same physics verbs; what the room
    // hands you to throw is wreckage. swarmArena owns the material swap.
    id: 'wreck_ballast',
    label: 'Wreck Ballast',
    blurb: 'The room carries ballast — dead hulls where the rocks should be. Throw what is already broken.',
    skipDraft: false,
    skipReroll: false,
    hullLocked: false,
    weaponLock: null,
    physicsOnly: false,
    planner: false,
  },
  {
    // Hull Accretion: the Gyre Snare's snag sticks instead of bowling. Latched rubble
    // rides the hull as rigid mass (capped by bodies and tonnes in the row below) until
    // the run ends — mass decides who moves in the collision, so the run starts a
    // hummingbird and finishes a wrecking ball that can ram the boss. gyreSnare owns
    // the stick; this row only carries the caps.
    id: 'hull_accretion',
    label: 'Hull Accretion',
    blurb: 'Rubble you gather sticks to the hull and stays. Grow heavy enough to ram the room.',
    skipDraft: false,
    skipReroll: false,
    hullLocked: false,
    weaponLock: null,
    physicsOnly: false,
    planner: false,
    hullAccretion: true,
    accretionMaxBodies: 12,
    accretionMaxMass: 240,
  },
]);

export const SURVIVAL_MUTATOR_BY_ID = Object.freeze(Object.fromEntries(
  SURVIVAL_MUTATOR_CATALOG.map((row) => [row.id, row]),
));

export const SURVIVAL_TRIAL_CATALOG = freezeDeep([
  {
    id: POWERED_CONVEYOR_RULESET,
    ruleset: POWERED_CONVEYOR_RULESET,
    label: 'A room with a different law',
    blurb: 'The Foundry conveyor pulses downstream. Carry threats into the bank plates, or fight from the quiet sides. No rig required.',
    impliedMutators: [],
    hullId: null,
    hullLocked: false,
    skipDraft: false,
    weaponLock: null,
  },
  {
    id: 'trial_one_hull',
    ruleset: 'trial_one_hull',
    label: 'One-Hull Trial',
    blurb: 'Hitch in, Hitch out. The hull cannot be swapped.',
    impliedMutators: ['one_hull'],
    hullId: 'ship_kestrel',
    hullLocked: true,
    skipDraft: false,
    weaponLock: null,
  },
  {
    id: 'trial_one_weapon',
    ruleset: 'trial_one_weapon',
    label: 'One-Weapon Trial',
    blurb: 'The launch gun is the only gun. Drafts auto-resolve empty.',
    impliedMutators: ['one_weapon'],
    hullId: 'ship_kestrel',
    hullLocked: false,
    skipDraft: true,
    weaponLock: 'starting',
  },
]);

export const SURVIVAL_TRIAL_BY_ID = Object.freeze(Object.fromEntries(
  SURVIVAL_TRIAL_CATALOG.map((row) => [row.id, row]),
));

export const SURVIVAL_TRIAL_BY_RULESET = Object.freeze(Object.fromEntries(
  SURVIVAL_TRIAL_CATALOG.map((row) => [row.ruleset, row]),
));

// Record keys and the wave planner must sort and deduplicate the same ids.
// Unknown ids stay on the record even when the planner ignores them.
export function normalizeMutators(mutators) {
  if (!Array.isArray(mutators)) return [];
  const ids = new Set();
  for (const item of mutators) {
    const id = typeof item === 'string' ? item : item?.id;
    if (typeof id === 'string' && id) ids.add(id);
  }
  return [...ids].sort();
}
