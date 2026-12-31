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
//   Wide Mind -> telekinesisMaxBoxes, telekinesisBoxBudget (one more box and its share of the cast)
//   Long Reel -> tetherReachScale, swarmReelRateScale (+25% reach and winch speed per rank)
//   Rapid Fire -> armedCooldown          (weapons), +12% rate per rank; a beam burns that much hotter
//
// The top rank of a card is a thing you see happen, never only a bigger number. Those effects and
// the pairs below are run by systems/swarmCardTricks.js unless the line says where else.

export const SWARM_RANK_MAX = 3;
/** Hull each Plating rank adds. */
export const SWARM_RANK_PLATING_HULL = 40;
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
export const SWARM_RANK_SHIELD_PER_RANK = 25;
export const SWARM_RANK_SHIELD_ID = 'juggernaut_shield';
export const SWARM_RANK_KNOCK_ID = 'bruiser_knockback';
export const SWARM_RANK_PLATING_ID = 'juggernaut_plating';
export const SWARM_RANK_MIND_ID = 'conjurer_strong_mind';
/** Strong Mind stops at rank 3 with every other ranked card (dir.card-set.md Part A). */
export const SWARM_RANK_MIND_MAX = 3;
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
/** Scale reach and motor together so catching farther out need not cost another beat. */
export const SWARM_RANK_LONG_REEL_PER_RANK = 0.25;
/** Rapid Fire: the card that replaces the retired gun_cycler passive shelf. */
export const SWARM_RANK_RAPID_ID = 'gunner_rapid_fire';
export const SWARM_CHAIN_REACTOR_ID = 'chain_reactor';
/** One-pick cards of the line and the powers. */
export const SWARM_CHEESE_WIRE_ID = 'rigger_cheese_wire';
export const SWARM_PULL_CARD_ID = 'conjurer_pull_rank';
export const SWARM_SHOVE_CARD_ID = 'conjurer_shove_rank';
export const SWARM_RANK_PIN_ID = 'conjurer_pin_rank';
export const SWARM_RANK_BOMB_ID = 'conjurer_bomb_rank';
/** Knockback rank at which a ship you shoved knocks the next one flying (collisionConsequences). */
export const SWARM_KNOCK_ON_RANK = 3;
/** Plating rank that makes the ship heavier (playerModifiers), and the one that hangs a ram blade on it. */
export const SWARM_PLATING_HEAVY_RANK = 2;
export const SWARM_PLATING_BLADE_RANK = 3;
/** Plating 3's blade (combat/ramBlade.js): the Mule's rule on any hull, armed for as long as boost is held. */
export const SWARM_PLATING_BLADE = Object.freeze({
  armS: 0.25, minClosing: 90, centreShare: 0.3, cheekDeg: 14, peelDeg: 35, maxMassRatio: 2,
  throwMult: 1.25, speedCost: 0.08, recoil: 0.1, halfWidth: 0.45, showTicks: 6,
});
/** Rapid Fire rank whose kills open the guns up (swarmElites), and the one that winds up (weapons). */
export const SWARM_RAPID_KILL_RANK = 2;
export const SWARM_RAPID_SPIN_RANK = 3;
/** Gun rate each Rapid Fire rank adds, as a fraction of the authored rate. */
export const SWARM_RANK_RAPID_PER_RANK = 0.12;

const ONE_PICK = new Set([SWARM_CHAIN_REACTOR_ID, SWARM_CHEESE_WIRE_ID, SWARM_PULL_CARD_ID,
  SWARM_SHOVE_CARD_ID, SWARM_RANK_PIN_ID, SWARM_RANK_BOMB_ID]);

/** One card's rank cap: Shot, Wide Mind and Strong Mind stop early (each for its own stated reason), the rest run to SWARM_RANK_MAX. */
export function swarmRankCapFor(id) {
  if (ONE_PICK.has(id)) return 1;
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
  [SWARM_CHAIN_REACTOR_ID]: Object.freeze([
    'Your kills blast the nearest enemy in reach.',
  ]),
  [SWARM_RANK_SHOT_ID]: Object.freeze([
    'Fire two bolts side by side.',
    'Fire three bolts side by side.',
    'Fire four bolts side by side.',
  ]),
  [SWARM_RANK_BOUNCE_ID]: Object.freeze([
    'Shots bounce once off rocks and walls.',
    'Shots bounce twice off rocks and walls.',
    'Three bounces, and each one turns toward a ship.',
  ]),
  [SWARM_RANK_PIERCE_ID]: Object.freeze([
    'Shots punch through one ship.',
    'Shots punch through two ships.',
    'Shots punch through three ships and burst in the fourth.',
  ]),
  [SWARM_RANK_FLAME_ID]: Object.freeze([
    'Your shots set ships on fire.',
    'Burning ships spread fire on contact.',
    'Burning ships leave trails of fire.',
  ]),
  [SWARM_RANK_KNOCK_ID]: Object.freeze([
    'Your shots shove ships back.',
    'Your shots shove ships farther.',
    'Ships you shove knock the next one flying.',
  ]),
  [SWARM_RANK_PLATING_ID]: Object.freeze([
    'Bolt extra plate onto your hull.',
    'More plate, more weight: you win every shove.',
    'Boost: ships fly off your bow and walls cannot hurt you.',
  ]),
  [SWARM_RANK_SHIELD_ID]: Object.freeze([
    'A shield takes the first hits.',
    'Every kill puts some shield back.',
    'When your shield breaks, it blows the room back.',
  ]),
  [SWARM_RANK_MIND_ID]: Object.freeze([
    'Throw ships harder and grab again sooner.',
    'Ships freeze in your grip and fly harder.',
    'Whatever your mind throws flies frozen.',
  ]),
  [SWARM_RANK_WIDE_ID]: Object.freeze([
    'Draw a fifth box and throw wide packs harder.',
    'Draw a sixth box and launch wide packs even faster.',
  ]),
  [SWARM_RANK_LONG_REEL_ID]: Object.freeze([
    'Catch ships farther out and reel them in faster.',
    'Reach farther and reel faster again.',
    'Yank light ships into swinging distance on catch.',
  ]),
  [SWARM_RANK_RAPID_ID]: Object.freeze([
    'Your guns fire faster and beams burn hotter.',
    "Every kill opens your guns' throttle for a moment.",
    'Hold the trigger and your guns keep winding faster.',
  ]),
  [SWARM_CHEESE_WIRE_ID]: Object.freeze(['Your Rope cuts whatever you sweep it across.']),
  [SWARM_PULL_CARD_ID]: Object.freeze(['Your Pull swallows enemy shots.']),
  [SWARM_SHOVE_CARD_ID]: Object.freeze(['Your Shove bats enemy shots back at them.']),
  [SWARM_RANK_PIN_ID]: Object.freeze(['Shoot a pinned hull to arc shots into three nearby ships.']),
  [SWARM_RANK_BOMB_ID]: Object.freeze(['Bomb kills plant new Bombs, up to three blasts deep.']),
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
  // Bounce 3: a bounced bolt turns toward a ship.
  if (pilotRankIn(run.pilot, SWARM_RANK_BOUNCE_ID) >= SWARM_RANK_MAX) out.push(['mod_smart_bank', 1]);
  STACK_CACHE.set(nodes, out);
  return out;
}

/** The sum of held ranks that counts as god mode. Nobody else hard-codes it. */
export const GOD_RANK_TOTAL = 12;

/** Per ranked card: which family it is and which Pilot branch it scores for. */
export const SWARM_RANK_META = Object.freeze({
  [SWARM_CHAIN_REACTOR_ID]: Object.freeze({ family: 'gun', branch: 'gunner' }),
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
  [SWARM_CHEESE_WIRE_ID]: Object.freeze({ family: 'line', branch: 'rigger' }),
  [SWARM_PULL_CARD_ID]: Object.freeze({ family: 'mind', branch: 'conjurer' }),
  [SWARM_SHOVE_CARD_ID]: Object.freeze({ family: 'mind', branch: 'conjurer' }),
  [SWARM_RANK_PIN_ID]: Object.freeze({ family: 'mind', branch: 'conjurer' }),
  [SWARM_RANK_BOMB_ID]: Object.freeze({ family: 'mind', branch: 'conjurer' }),
});

/**
 * The pairs. Holding one of each card is enough, and every row is something neither card does
 * alone: { id, name, needs: [a, b], line }. The card face prints the name and the line; the system
 * that does it announces `swarm:pair { id, x, z }` and swarmCardTricks stencils the name.
 */
const pair = (id, name, a, b, line, ranks = null) =>
  Object.freeze({ id, name, needs: Object.freeze([a, b]), line, ranks: ranks && Object.freeze(ranks) });
export const SWARM_PAIRS = Object.freeze([
  pair('ricochet', 'RICOCHET', SWARM_RANK_SHOT_ID, SWARM_RANK_BOUNCE_ID, 'Banks split and Shot II adds bounces off ships.'),
  pair('pinball', 'PINBALL', SWARM_RANK_BOUNCE_ID, SWARM_RANK_PIERCE_ID, 'Your shot goes through, then comes back through.'),
  pair('lance_wall', 'LANCE WALL', SWARM_RANK_SHOT_ID, SWARM_RANK_PIERCE_ID, 'Two bolts through one ship break its back.'),
  pair('firestorm', 'FIRESTORM', SWARM_RANK_FLAME_ID, SWARM_RANK_KNOCK_ID, 'Burning ships you send flying blow up where they land.'),
  pair('burn_through', 'BURN THROUGH', SWARM_RANK_FLAME_ID, SWARM_RANK_PIERCE_ID, 'Shots blow fire out the back of what they hit.'),
  pair('fuse', 'FUSE', SWARM_RANK_LONG_REEL_ID, SWARM_RANK_FLAME_ID, 'Your Rope burns whatever it touches.'),
  pair('strike', 'STRIKE', SWARM_RANK_KNOCK_ID, SWARM_RANK_MIND_ID, 'Ships you throw send the next one flying.'),
  pair('flail', 'FLAIL', SWARM_RANK_MIND_ID, SWARM_RANK_LONG_REEL_ID, 'Throw what is on your Rope and it swings back.'),
  pair('battering_ram', 'BATTERING RAM', SWARM_RANK_PLATING_ID, SWARM_RANK_SHIELD_ID, 'Ram with your shield up and it goes off.'),
  pair('spit_back', 'SPIT BACK', SWARM_PULL_CARD_ID, SWARM_SHOVE_CARD_ID, 'Pull catches their shots and Shove fires them back.'),
  pair('hailstorm', 'HAILSTORM', SWARM_RANK_SHOT_ID, SWARM_RANK_RAPID_ID, 'At Rapid Fire III, wind up to sweep your extra bolts.', [1, SWARM_RAPID_SPIN_RANK]),
  pair('return_fire', 'RETURN FIRE', SWARM_RANK_SHOT_ID, SWARM_RANK_SHIELD_ID, 'Your shield fires a bolt back at the shooter.'),
]);

const PAIR_BY_ID = new Map(SWARM_PAIRS.map((row) => [row.id, row]));
// A further rank adds a trick to the same two cards. The hand should
// suggest the partner only once and show both effects in its single line.
PAIR_BY_ID.set('ricochet_wall', pair('ricochet_wall', 'RICOCHET WALL', SWARM_RANK_SHOT_ID,
  SWARM_RANK_BOUNCE_ID, 'At Shot II, bolts bounce off ships.', [2, 1]));
const PARTNERS = new Map();
for (const row of SWARM_PAIRS) {
  const [a, b] = row.needs;
  for (const [x, y] of [[a, b], [b, a]]) {
    if (!PARTNERS.has(x)) PARTNERS.set(x, []);
    PARTNERS.get(x).push(Object.freeze({ id: y, pair: row.name, composes: row.line }));
  }
}

/** The cards that combine with `id`, as `{ id, pair, composes }` rows (both ways round). */
export function partnersOf(id) {
  return PARTNERS.get(id) || NO_STACKS;
}

const ready = (pilot, row, pick) => row.needs.every((need, i) =>
  pilotRankIn(pilot, need) + (need === pick ? 1 : 0) >= (row.ranks?.[i] ?? 1));

/** What this pick would actually play with the pilot's existing cards. */
export function partnersAfterPick(pilot, id) {
  const matches = new Map();
  for (const row of PAIR_BY_ID.values()) {
    const index = row.needs.indexOf(id);
    if (index < 0 || !ready(pilot, row, id)) continue;
    const other = row.needs[1 - index];
    // A rank upgrade replaces the earlier line for this same partner.
    matches.set(other, row);
  }
  const unlocked = [], held = [];
  for (const [other, row] of matches) {
    const group = ready(pilot, row) ? held : unlocked;
    group.push({ id: other, pair: row.name, composes: row.line });
  }
  return unlocked.concat(held);
}

/** The pair row for `id`, or null. */
export function swarmPairById(id) {
  return PAIR_BY_ID.get(id) || null;
}

// Which pairs a run holds: derived once per nodes array, like the attack stacks above.
const PAIR_CACHE = new WeakMap();

/** Does this run hold both cards of pair `id`? */
export function swarmPairLive(run, id) {
  const nodes = run && run.pilot && Array.isArray(run.pilot.nodes) ? run.pilot.nodes : null;
  if (!nodes || nodes.length < 2) return false;
  let live = PAIR_CACHE.get(nodes);
  if (!live || live.length !== nodes.length) {
    live = { length: nodes.length, ids: new Set() };
    for (const row of PAIR_BY_ID.values()) if (ready(run.pilot, row)) live.ids.add(row.id);
    PAIR_CACHE.set(nodes, live);
  }
  return live.ids.has(id);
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
 * reads the live rank record — capped per card (Shot 3, Wide Mind 2, the rest 3) — sums each family, and names the top two families held. Ties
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
