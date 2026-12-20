// Swarm's ranked primitives: the level-up hand's stacking cards (owner ruling 12-08,
// design/overhaul/00_RULINGS.md "Swarm power is earned in the run").
//
// A ranked card is an ordinary Pilot Tree card that may be taken again, up to SWARM_RANK_MAX times.
// The run's rank for a card is the count of its id in run.pilot.nodes - ONE record per pick, no
// second ledger. Pure data and pure reads: no bus, no DOM, no RNG, no imports.
//
// Where each rank lands (one reader each, nothing duplicated):
//   +1 Shot   -> mod_twin_mount   through the shared attack compiler (adventureAttackReaders)
//   Bounce    -> mod_bank_shot       through the shared attack compiler
//   Pierce    -> mod_piercing_core   through the shared attack compiler
//   Flame     -> mod_incendiary_payload through the shared attack compiler
//   Knockback -> swarmWeaponImpulseScale (playerModifiers)
//   Shield    -> swarmElites upkeep (shieldMax)
//   Plating   -> swarmPassiveHullBonus   (swarmDraft, welded by swarmElites)
//   Strong Mind -> telekinesisLevelFor   (telekinesis), one table row per rank
//   Wide Mind -> telekinesisMaxBoxes     (telekinesis), +1 box per rank to the cast maximum
//   Long Reel -> tetherReachScale        (combat/attachments), +25% reach per rank
//   Rapid Fire -> armedCooldown          (weapons), +12% rate per rank

export const SWARM_RANK_MAX = 5;
/** Hull each Plating rank adds. */
export const SWARM_RANK_PLATING_HULL = 14;
/** Impulse each Knockback rank adds to a gun's hit, as a fraction of the base. */
export const SWARM_RANK_KNOCK_PER_RANK = 0.35;

/** +1 Shot stops at four bolts after spawn and death bursts were spread over several ticks. */
export const SWARM_RANK_SHOT_MAX = 3;
export const SWARM_SHOT_LANE_WU = 16;
export const TWIN_MOUNT_RANK = 2;
export const SWARM_RANK_SHOT_ID = 'gunner_plus_shot';
export const SWARM_RANK_BOUNCE_ID = 'gunner_bounce';
export const SWARM_RANK_PIERCE_ID = 'gunner_pierce';
export const SWARM_RANK_FLAME_ID = 'gunner_flame';
/** Shield each Shield rank adds. */
export const SWARM_RANK_SHIELD_PER_RANK = 12;
export const SWARM_RANK_SHIELD_ID = 'juggernaut_shield';
export const SWARM_RANK_KNOCK_ID = 'bruiser_knockback';
export const SWARM_RANK_PLATING_ID = 'juggernaut_plating';
export const SWARM_RANK_MIND_ID = 'conjurer_strong_mind';
/**
 * Strong Mind stops at rank 4: the telekinesis table has five levels and each rank climbs one,
 * so rank 4 reaches level 5 and a fifth rank would sell a throw that cannot launch harder.
 */
export const SWARM_RANK_MIND_MAX = 4;
/**
 * Wide Mind stops at rank 2: the cast already holds four boxes and the most any cast can hold
 * is six (telekinesis TELEKINESIS_MAX_BOXES), so a third rank would sell a box it cannot lay.
 * The ranked card carries its own id: the Adventure node conjurer_wide_mind keeps its single
 * +2-box promise there, exactly as gunner_ricochet kept Adventure's bounce while gunner_bounce
 * took Swarm's ranked one (fh2-feel-swarm-curve-01b).
 */
export const SWARM_RANK_WIDE_MAX = 2;
export const SWARM_RANK_WIDE_ID = 'conjurer_wide_mind_rank';
/** Long Reel's ranked id; the Adventure node rigger_long_reel keeps its +50% promise there. */
export const SWARM_RANK_LONG_REEL_ID = 'rigger_long_reel_rank';
/** Line reach each Long Reel rank adds, as a fraction of the base reach. */
export const SWARM_RANK_LONG_REEL_PER_RANK = 0.25;
/** Rapid Fire: the card that replaces the retired gun_cycler passive shelf. */
export const SWARM_RANK_RAPID_ID = 'gunner_rapid_fire';
export const SWARM_CHAIN_REACTOR_ID = 'chain_reactor';
export const SWARM_OVERCLOCK_ID = 'overclock';
/** Gun rate each Rapid Fire rank adds, as a fraction of the authored rate. */
export const SWARM_RANK_RAPID_PER_RANK = 0.12;

/** One card's rank cap: Shot, Wide Mind and Strong Mind stop early (each for its own stated reason), the rest run to SWARM_RANK_MAX. */
export function swarmRankCapFor(id) {
  if (id === SWARM_CHAIN_REACTOR_ID || id === SWARM_OVERCLOCK_ID) return 1;
  if (id === SWARM_RANK_SHOT_ID) return SWARM_RANK_SHOT_MAX;
  if (id === SWARM_RANK_WIDE_ID) return SWARM_RANK_WIDE_MAX;
  if (id === SWARM_RANK_MIND_ID) return SWARM_RANK_MIND_MAX;
  return SWARM_RANK_MAX;
}

/** Card id -> the attack trait whose rank it feeds (one run pick = one trait rank). */
export const SWARM_RANK_TRAITS = Object.freeze({
  [SWARM_RANK_SHOT_ID]: 'mod_twin_mount',
  [SWARM_RANK_BOUNCE_ID]: 'mod_bank_shot',
  [SWARM_RANK_PIERCE_ID]: 'mod_piercing_core',
  [SWARM_RANK_FLAME_ID]: 'mod_incendiary_payload',
});

/**
 * What each rank says on the card: the line for the NEXT rank the player would take.
 * Index 0 is rank 1. Kept short on purpose; it is the whole body of the card.
 */
export const SWARM_RANK_STEPS = Object.freeze({
  [SWARM_CHAIN_REACTOR_ID]: Object.freeze(['Your kills chain into the nearest hull.']),
  [SWARM_OVERCLOCK_ID]: Object.freeze(['Each kill: 3 s of faster fire and faster shots.']),
  [SWARM_RANK_SHOT_ID]: Object.freeze([
    'Fire two bolts at once, side by side.',
    'Fire three bolts at once, side by side.',
    'Fire four bolts at once, side by side.',
  ]),
  [SWARM_RANK_BOUNCE_ID]: Object.freeze([
    'Your shots bounce once off rock and walls.',
    'Your shots bounce twice.',
    'Your shots bounce three times.',
    'Your shots bounce four times.',
    'Your shots bounce five times.',
  ]),
  [SWARM_RANK_PIERCE_ID]: Object.freeze([
    'Your shots pass through one ship.',
    'Your shots pass through two ships.',
    'Your shots pass through three ships.',
    'Your shots pass through four ships.',
    'Your shots pass through five ships.',
  ]),
  [SWARM_RANK_FLAME_ID]: Object.freeze([
    'Your shots set ships alight.',
    'Burning ships burn twice as hard and light what they touch.',
    'Burning ships burn three times as hard, light what they touch, and leave a trail of fire.',
    'Burning ships burn four times as hard, light what they touch, and leave a trail of fire.',
    'Burning ships burn five times as hard, light what they touch, and leave a trail of fire.',
  ]),
  [SWARM_RANK_KNOCK_ID]: Object.freeze([
    'Your shots knock a third harder.',
    'Your shots knock two thirds harder.',
    'Your shots knock twice as hard.',
    'Your shots knock well over twice as hard.',
    'Your shots knock nearly three times as hard.',
  ]),
  [SWARM_RANK_PLATING_ID]: Object.freeze([
    `+${SWARM_RANK_PLATING_HULL} hull.`,
    `+${SWARM_RANK_PLATING_HULL} more hull.`,
    `+${SWARM_RANK_PLATING_HULL} more hull.`,
    `+${SWARM_RANK_PLATING_HULL} more hull.`,
    `+${SWARM_RANK_PLATING_HULL} more hull, the last plate.`,
  ]),
  [SWARM_RANK_SHIELD_ID]: Object.freeze([
    `+${SWARM_RANK_SHIELD_PER_RANK} shield.`,
    `+${SWARM_RANK_SHIELD_PER_RANK} more shield.`,
    `+${SWARM_RANK_SHIELD_PER_RANK} more shield.`,
    `+${SWARM_RANK_SHIELD_PER_RANK} more shield.`,
    `+${SWARM_RANK_SHIELD_PER_RANK} more shield, the last cell.`,
  ]),
  [SWARM_RANK_MIND_ID]: Object.freeze([
    'Throws launch 340 instead of 260. Recharge 7 s, down from 8.',
    'Throws launch 430 instead of 340. Recharge 6 s, down from 7.',
    'Throws launch 540 instead of 430. Recharge 5 s, down from 6.',
    'Throws launch 680 instead of 540. Recharge 4 s, down from 5.',
  ]),
  [SWARM_RANK_WIDE_ID]: Object.freeze([
    'One more box in a cast: five.',
    'One more box in a cast: six, the most a cast can hold.',
  ]),
  [SWARM_RANK_LONG_REEL_ID]: Object.freeze([
    'Your Line reaches a quarter farther.',
    'Your Line reaches a quarter farther again.',
    'Your Line reaches a quarter farther again.',
    'Your Line reaches a quarter farther again.',
    'Your Line reaches a quarter farther again, the last stretch.',
  ]),
  [SWARM_RANK_RAPID_ID]: Object.freeze([
    'Your guns fire an eighth faster.',
    'Your guns fire an eighth faster again.',
    'Your guns fire an eighth faster again.',
    'Your guns fire an eighth faster again.',
    'Your guns fire an eighth faster again, flat out.',
  ]),
});

const RANKED_IDS = new Set(Object.keys(SWARM_RANK_STEPS));

/** Is this card id one of the ranked primitives? */
export function isSwarmRankCardId(id) {
  return RANKED_IDS.has(id);
}

/** The ids of every ranked primitive, in hand order. */
export function swarmRankCardIds() {
  return [...RANKED_IDS];
}

/** Rank of one card in a pilot record: how many times its id sits in nodes. */
export function pilotRankIn(pilot, id) {
  const nodes = pilot && Array.isArray(pilot.nodes) ? pilot.nodes : null;
  if (!nodes) return 0;
  let n = 0;
  for (let i = 0; i < nodes.length; i += 1) if (nodes[i] === id) n += 1;
  return n;
}

/** Rank of one card in a run's pilot record (0 when the run has none). */
export function swarmRunRank(run, id) {
  return pilotRankIn(run && run.pilot, id);
}

/** Ranks already paid for on the active ship. The hand cap and its preview must agree. */
export function swarmShotRank(state, run = state?.run) {
  const player = state?.player;
  const hulls = player?.ownedShips;
  const fittings = (hulls?.[player?.activeShipIndex] || hulls?.[0])?.fittings;
  let rank = swarmRunRank(run, SWARM_RANK_SHOT_ID);
  for (const item of fittings || []) {
    const id = item?.defId ?? item;
    if (id === 'mod_twin_mount') rank += TWIN_MOUNT_RANK;
    if (id === 'mod_twin_mount_mk1') rank++;
  }
  return Math.min(rank, SWARM_RANK_SHOT_MAX);
}

/** The line for rank `rank` (1-based) of a card, or ''. */
export function swarmRankStep(id, rank) {
  const rows = SWARM_RANK_STEPS[id];
  if (!rows) return '';
  return rows[Math.max(0, Math.min(rows.length, rank) - 1)] || '';
}

// Attack stacks per run: derived once per nodes array (it is replaced on every pick).
const STACK_CACHE = new WeakMap();
const NO_STACKS = Object.freeze([]);

/**
 * The attack-trait stacks the run's ranked picks feed, as `[traitId, rank]` pairs in the shape
 * `normalizeModifierStacks` takes. Player-only: callers gate on the entity.
 */
export function swarmRankAttackStacks(run) {
  const nodes = run && run.pilot && Array.isArray(run.pilot.nodes) ? run.pilot.nodes : null;
  if (!nodes || nodes.length === 0) return NO_STACKS;
  const hit = STACK_CACHE.get(nodes);
  if (hit) return hit;
  const out = [];
  for (const [cardId, traitId] of Object.entries(SWARM_RANK_TRAITS)) {
    const rank = Math.min(swarmRankCapFor(cardId), pilotRankIn(run.pilot, cardId));
    if (rank > 0) out.push([traitId, rank]);
  }
  STACK_CACHE.set(nodes, out);
  return out;
}

/** The sum of held ranks that counts as god mode. Nobody else hard-codes it. */
export const GOD_RANK_TOTAL = 12;

const SPIN_UP_ID = 'gunner_spin_up';

/** Per ranked card: which family it is and which Pilot branch it scores for. */
export const SWARM_RANK_META = Object.freeze({
  [SWARM_CHAIN_REACTOR_ID]: Object.freeze({ family: 'gun', branch: 'gunner' }),
  [SWARM_OVERCLOCK_ID]: Object.freeze({ family: 'gun', branch: 'gunner' }),
  [SWARM_RANK_SHOT_ID]: Object.freeze({ family: 'gun', branch: 'gunner' }),
  [SWARM_RANK_BOUNCE_ID]: Object.freeze({ family: 'gun', branch: 'gunner' }),
  [SWARM_RANK_PIERCE_ID]: Object.freeze({ family: 'gun', branch: 'gunner' }),
  [SWARM_RANK_FLAME_ID]: Object.freeze({ family: 'gun', branch: 'gunner' }),
  [SWARM_RANK_KNOCK_ID]: Object.freeze({ family: 'gun', branch: 'bruiser' }),
  [SWARM_RANK_PLATING_ID]: Object.freeze({ family: 'body', branch: 'juggernaut' }),
  [SWARM_RANK_SHIELD_ID]: Object.freeze({ family: 'body', branch: 'juggernaut' }),
  [SWARM_RANK_MIND_ID]: Object.freeze({ family: 'mind', branch: 'conjurer' }),
  [SWARM_RANK_WIDE_ID]: Object.freeze({ family: 'mind', branch: 'conjurer' }),
  [SWARM_RANK_LONG_REEL_ID]: Object.freeze({ family: 'line', branch: 'rigger' }),
  [SWARM_RANK_RAPID_ID]: Object.freeze({ family: 'gun', branch: 'gunner' }),
});

/** Combinations, each said once and read both ways: [a, b, the plain line for the pair]. */
export const SWARM_RANK_PAIRS = Object.freeze([
  [SWARM_RANK_SHOT_ID, SWARM_RANK_BOUNCE_ID, 'Every bolt in the spread bounces.'],
  [SWARM_RANK_SHOT_ID, SWARM_RANK_PIERCE_ID, 'Every bolt in the spread pierces.'],
  [SWARM_RANK_FLAME_ID, SWARM_RANK_KNOCK_ID, 'Knocked ships fly on fire.'],
  [SWARM_RANK_FLAME_ID, SWARM_RANK_PIERCE_ID, 'One bolt sets a whole line alight.'],
  [SWARM_RANK_KNOCK_ID, SWARM_RANK_MIND_ID, 'Thrown bodies hit harder and fly further.'],
  [SWARM_RANK_MIND_ID, SWARM_RANK_WIDE_ID, 'More boxes, each thrown harder.'],
  [SWARM_RANK_MIND_ID, SWARM_RANK_LONG_REEL_ID, 'Reel far, throw hard.'],
  [SWARM_RANK_PLATING_ID, SWARM_RANK_SHIELD_ID, 'Shield soaks the first hits; plating keeps you flying.'],
  [SPIN_UP_ID, SWARM_RANK_SHOT_ID, 'A wound-up gun fires every bolt faster.'],
]);

const PARTNERS = new Map();
for (const [a, b, line] of SWARM_RANK_PAIRS) {
  for (const [x, y] of [[a, b], [b, a]]) {
    if (!PARTNERS.has(x)) PARTNERS.set(x, []);
    PARTNERS.get(x).push(Object.freeze({ id: y, composes: line }));
  }
}

/** The cards that combine with `id`, as `{ id, composes }` rows (both ways round). */
export function partnersOf(id) {
  return PARTNERS.get(id) || NO_STACKS;
}

/**
 * Named combos (fh2-feel-swarm-curve-32): the first live occurrence of a pair of ranked
 * primitives in a run gets a stencil name, once per combo per run. Table data only — the
 * run owner (runSession) watches the named sim receipt, gates on `needs`, and emits
 * `run:comboSeen { id, name }`; the kill-word surface draws the name. `needs` rows are
 * `[ranked card id, minimum capped rank]`, each attainable under that card's landed cap.
 */
export const SWARM_COMBOS = Object.freeze([
  Object.freeze({
    id: 'firestorm',
    name: 'FIRESTORM',
    needs: Object.freeze([
      Object.freeze([SWARM_RANK_FLAME_ID, 2]),
      Object.freeze([SWARM_RANK_KNOCK_ID, 1]),
    ]),
    event: 'combat:statusApplied',
  }),
  Object.freeze({
    id: 'ricochet_wall',
    name: 'RICOCHET WALL',
    needs: Object.freeze([
      Object.freeze([SWARM_RANK_SHOT_ID, 2]),
      Object.freeze([SWARM_RANK_BOUNCE_ID, 1]),
    ]),
    event: 'projectile:bounced',
  }),
  Object.freeze({
    id: 'lance_wall',
    name: 'LANCE WALL',
    needs: Object.freeze([
      Object.freeze([SWARM_RANK_SHOT_ID, 2]),
      Object.freeze([SWARM_RANK_PIERCE_ID, 1]),
    ]),
    event: 'projectile:pierced',
  }),
  Object.freeze({
    id: 'burn_through',
    name: 'BURN THROUGH',
    needs: Object.freeze([
      Object.freeze([SWARM_RANK_FLAME_ID, 1]),
      Object.freeze([SWARM_RANK_PIERCE_ID, 2]),
    ]),
    event: 'projectile:pierced',
  }),
]);

const COMBO_BY_ID = new Map(SWARM_COMBOS.map((combo) => [combo.id, combo]));

/** The named-combo row for `id`, or null. */
export function swarmComboById(id) {
  return COMBO_BY_ID.get(id) || null;
}

/** True when the run holds every ranked primitive this combo needs, at its capped rank. */
export function swarmComboNeedsMet(run, combo) {
  if (!run || !combo || !Array.isArray(combo.needs)) return false;
  for (const [id, minRank] of combo.needs) {
    if (Math.min(swarmRankCapFor(id), swarmRunRank(run, id)) < minRank) return false;
  }
  return true;
}

/** Sum of held ranks across every ranked card in the run (each card capped at its own max). */
export function swarmRankTotal(run) {
  let total = 0;
  for (const id of RANKED_IDS) {
    total += Math.min(swarmRankCapFor(id), swarmRunRank(run, id));
  }
  return total;
}

/** May this ranked card take one more rank in this run? */
export function canRank(run, id) {
  if (!RANKED_IDS.has(id)) return false;
  return swarmRunRank(run, id) < swarmRankCapFor(id);
}

/* ------------------------------------------------------------------------- *
 * The build's sayable name (fh2-content-first-hour-build-name): skill made
 * identity. Families are the landed ranked families (gun, line, mind, body);
 * the line family joined when Long Reel landed ranked (curve-06). The picker
 * reads the live rank record — capped per card (Shot 3, Wide Mind 2, Strong
 * Mind 4, the rest 5) — sums each family, and names the top two families held. Ties
 * settle gun > line > mind > body, stated here so every caller agrees.
 * ------------------------------------------------------------------------- */

/** Family order for build-name ties: gun beats line beats mind beats body. */
export const SWARM_BUILD_FAMILY_ORDER = Object.freeze(['gun', 'line', 'mind', 'body']);

/** The sayable names: pair rows keyed `family+family` in tie order, singles, and the bare case. */
export const SWARM_BUILD_NAMES = Object.freeze({
  pair: Object.freeze({
    'gun+line': 'Reel and Rattle',
    'gun+mind': 'Hail of Knives',
    'gun+body': 'Iron Rain',
    'line+mind': 'Long Thought',
    'line+body': 'Anchor Man',
    'mind+body': 'Calm Hull',
  }),
  single: Object.freeze({ gun: 'Gunline', line: 'Reeler', mind: 'Mindful', body: 'Bulwark' }),
  bare: 'Bare Hull',
});

/** Capped rank of one ranked card in a run record, or in a bare pilot record. */
function buildNameRankOf(runOrPilot, id) {
  if (!runOrPilot || typeof runOrPilot !== 'object') return 0;
  if (runOrPilot.pilot && typeof runOrPilot.pilot === 'object') return swarmRunRank(runOrPilot, id);
  return pilotRankIn(runOrPilot, id);
}

/**
 * The name of the build in a run (or pilot) record: the top two ranked
 * families by capped rank total, ties gun > line > mind > body. No ranked card
 * held is 'Bare Hull'. Distinct from survivalResults' buildNameFor, which
 * names a run from its draft verbs — this one names the ranked commitment.
 */
export function pickBuildName(runOrPilot) {
  const totals = { gun: 0, line: 0, mind: 0, body: 0 };
  for (const [id, meta] of Object.entries(SWARM_RANK_META)) {
    totals[meta.family] += Math.min(swarmRankCapFor(id), buildNameRankOf(runOrPilot, id));
  }
  const tie = (a, b) => SWARM_BUILD_FAMILY_ORDER.indexOf(a) - SWARM_BUILD_FAMILY_ORDER.indexOf(b);
  const held = SWARM_BUILD_FAMILY_ORDER
    .filter((family) => totals[family] > 0)
    .sort((a, b) => (totals[b] - totals[a]) || tie(a, b));
  if (!held.length) return SWARM_BUILD_NAMES.bare;
  if (held.length === 1) return SWARM_BUILD_NAMES.single[held[0]];
  const [first, second] = [held[0], held[1]].sort(tie);
  return SWARM_BUILD_NAMES.pair[`${first}+${second}`];
}
