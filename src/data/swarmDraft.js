// Swarm draft additions (PQ-135 / PQ-175.02) — what "upgrade every five waves" actually gives you.
//
// THE PROBLEM THIS SOLVES
// -----------------------
// The arc's draft pool is weapons, and the starter hull holds three. On a thirty-wave arc with a
// draft after every wave that is fine: you are constantly re-answering the question of what your
// three guns should be. In an endless swarm run it is not. After three picks the hull is full and
// every later draft is a sideways swap forever, while enemy levels keep climbing.
//
// The fix is not a percentage. It is fittings that change a verb's shape: a heavier line, a wider
// well, a faster reel, a ram plate, a whip snap. Attack traits (src/data/attackTraits.js) change
// what every shot DOES, but they are CARDS now — the level-up hand grants them as ranked picks,
// never a shelf row (fh2-feel-swarm-curve-09b: a bought trait stacks on the same trait the hand
// already gave). This pool offers guns and the physical gear only. Massline heads and the
// Hitch-legal winch change the line. A ram plate makes the hull the weapon. Number cards stay in
// the minority — at most one in three.
//
// Those live in UTILITY, SHIELD and ENGINE slots, which the weapon-only pool could never reach.
// `fits` decides where a card can land. Hitch cannot take M concussion or M utility heads; those
// cards stay in the pool for hulls that can, and Hitch simply never sees them.
//
// RULES
// -----
//   * Every id here is a live module in src/data/modules.js. Nothing is invented.
//   * `kind` is verb or number. Verb cards name a shape when they change one.
//   * Blurbs are one line. No percentages, no +stat.
//   * The arc is untouched. This pool is appended only for the swarm ruleset.
//   * Kind strings stay literal here so this file never imports survivalDraft (that file imports us).

import { SWARM_RULESET } from './swarmMode.js';
import { BOMB_DEFS } from './bombs.js';
import { SWARM_RANK_MAX, SWARM_RANK_PLATING_HULL, SWARM_RANK_PLATING_ID, swarmRunRank } from './swarmRanks.js';

export const SWARM_TUMBLER_OFFER = Object.freeze({
  id: 'tumbler', defId: 'wpn_tumbler_m', verb: 'Tumble',
  kind: 'verb', shape: null, fromWave: 4,
  blurb: 'Gravity bolts send ships tumbling backward.',
});

/**
 * The trait pool. Verb-shape cards lead. Number cards stay at the tail so the audit can name them.
 */
export const SWARM_DRAFT_OFFERS = Object.freeze([
  {
    id: 'flamethrower', defId: 'wpn_flamethrower_s', verb: 'Scorch', kind: 'number', shape: null,
    blurb: 'Coat the close fight in fire, then turn away while the hulls keep burning.',
  },
  {
    id: 'shred', defId: 'wpn_bank_stream_m', verb: 'Shred', kind: 'verb', shape: null,
    blurb: 'A minigun. The barrels take a second to wind up, then patched walls come apart in front of it.',
  },
  {
    id: 'snarl', defId: 'wpn_snarl_s', verb: 'Web', kind: 'verb', shape: null,
    blurb: 'Hits stitch nearby enemies together. Their thrust fights their partners; a shove swings the knot.',
  },
  {
    id: 'ram', defId: 'mod_ram_plate', verb: 'Ram',
    kind: 'verb', shape: 'ram',
    blurb: 'A ram plate: the hull itself hits harder when you fly through something.',
  },
  {
    id: 'reel', defId: 'mod_winch_hd', verb: 'Reel',
    kind: 'verb', shape: 'reel',
    blurb: 'A hard reel and a long cast: the line reaches across the gap and hauls hard.',
  },
  {
    id: 'charges', defId: 'mod_charge_rack', verb: 'Charges',
    kind: 'verb', shape: null,
    blurb: 'Impulse charges on the rack — a shove for whatever is on top of you.',
  },
  {
    id: 'burner', defId: 'mod_afterburner_m', verb: 'Burst',
    kind: 'verb', shape: null,
    blurb: 'A long, hard boost that carries you out of a closing ring, then a long wait before it lights again.',
  },
  {
    id: 'tractor', defId: 'mod_tractor_beam_m', verb: 'Pull',
    kind: 'verb', shape: null,
    blurb: 'A line you put on a body and haul, and loose ore drifts to you on its own.',
  },
  {
    id: 'whip', defId: 'mod_elastic_whip_m', verb: 'Whip',
    kind: 'verb', shape: 'whip',
    blurb: 'A springy line. Latch, stretch, snap them into something solid.',
  },
  {
    id: 'sweep', defId: 'mod_monofilament_sweep_m', verb: 'Sweep',
    kind: 'verb', shape: null,
    blurb: 'A taut swing: it cuts a hostile line and hits the hull it crosses.',
  },
  {
    id: 'snare', defId: 'mod_transverse_snare_m', verb: 'Snare',
    kind: 'verb', shape: 'line_load',
    blurb: 'One line laid across their lane: whatever crosses it at speed is snatched and tumbled.',
  },
  // FB-021 — the four live emergent weapons (src/data/emergentPrimitives.js) join the shelf as
  // verb cards. Each sentence names its primitive. `fromWave` is the debut gate the wave planner
  // already speaks: the detonator is the first emergent toy on the shelf and the primer does not
  // arrive until after it — a primer with nothing to blow up is a card that lies.
  {
    id: 'sticky', defId: 'wpn_sticky_detonator', verb: 'Trap',
    kind: 'verb', shape: null, fromWave: 3,
    blurb: 'Sticks a charge to a hull — you call the moment it goes.',
  },
  {
    id: 'driver', defId: 'wpn_mass_driver', verb: 'Throw',
    kind: 'verb', shape: null, fromWave: 5,
    blurb: 'Drives a mass slug through whatever it meets — the shove is the shot.',
  },
  {
    id: 'primer', defId: 'wpn_conductive_primer', verb: 'Arc',
    kind: 'verb', shape: null, fromWave: 7,
    blurb: 'Primes a hull so the next hit jumps the gap to its neighbours.',
  },
  {
    id: 'incinerator', defId: 'wpn_incinerator_m', verb: 'Incinerate',
    kind: 'verb', shape: null, fromWave: 10,
    blurb: 'Two unbroken nose lasers melt armor and leave the target burning.',
  },
  {
    id: 'cooker', defId: 'wpn_thermal_cooker', verb: 'Burn',
    kind: 'verb', shape: null, fromWave: 9,
    blurb: 'Cooks a target from the inside until its own fuel joins the fire.',
  },
  {
    id: 'spool', defId: 'mod_massline_spool_m', verb: 'Spool',
    kind: 'number', shape: null,
    blurb: 'A longer sling line. Speed lives in the rope.',
  },
  {
    id: 'chaff', defId: 'mod_chaff_dispenser_m', verb: 'Chaff',
    kind: 'verb', shape: null,
    blurb: 'A cloud that breaks the missile lock on you and pulls the shot wide.',
  },
  {
    id: 'booster', defId: 'mod_shield_booster_s', verb: 'Screen',
    kind: 'number', shape: null,
    blurb: 'A thicker screen between the swarm and your hull, and it rebuilds while you fly.',
  },
  {
    id: 'sink', defId: 'mod_thermal_sink_s', verb: 'Accelerate',
    kind: 'number', shape: null,
    blurb: 'Shots fly faster. Beams reach farther.',
  },
  {
    id: 'hardener', defId: 'mod_shield_hardener_m', verb: 'Harden',
    kind: 'number', shape: null,
    blurb: 'The hull itself shrugs part of every hit that lands on it.',
  },
  {
    id: 'fusion', defId: 'mod_engine_fusion_m', verb: 'Drive',
    kind: 'number', shape: null,
    blurb: 'More thrust under you, a quicker boost and a quicker trip between fights.',
  },

  // SEED-SW-17 … 23 — the armory's authored weapon verbs. Each card is a live gun in
  // src/data/weapons.js whose verb the room can feel, gated behind wave debuts like the
  // emergent set above them. (SW-17 arc caster shipped separately as `wpn_arc_caster`
  // via the emergent-primitive route — no duplicate offer here.)
  {
    id: 'disc_launcher', defId: 'wpn_disc_launcher_m', verb: 'Carom',
    kind: 'verb', shape: null, fromWave: 4,
    blurb: 'A sawblade that caroms hull to hull until its edge is spent.',
  },
  {
    id: 'micro_barrage', defId: 'wpn_micro_barrage_m', verb: 'Flight',
    kind: 'verb', shape: null, fromWave: 5,
    blurb: 'One pull releases a fan of small missiles; each picks its own hull.',
  },
  {
    id: 'plasma_cone', defId: 'wpn_plasma_cone_s', verb: 'Cone',
    kind: 'verb', shape: null, fromWave: 3,
    blurb: 'A fan of plasma bolts for the fights that get close.',
  },
  {
    id: 'singularity_mortar', defId: 'wpn_singularity_mortar_m', verb: 'Knot',
    kind: 'verb', shape: null, fromWave: 6,
    blurb: 'A lobbed shell drags the pack into a knot, then pops.',
  },
  {
    id: 'debris_orbit', defId: 'wpn_debris_orbit_s', verb: 'Ring',
    kind: 'verb', shape: null, fromWave: 5,
    blurb: 'Loose rocks lash to your hull and circle it as a shield.',
  },
  {
    id: 'glaive', defId: 'wpn_glaive_s', verb: 'Return',
    kind: 'verb', shape: null, fromWave: 4,
    blurb: 'The shot flies out and carves back through you — a hit each way.',
  },
  SWARM_TUMBLER_OFFER,
]);

/** Drift payloads use the existing bomb rack; their shelf tier is independent of Adventure. */
export const SWARM_BOMB_OFFERS = Object.freeze([
  Object.freeze({
    id: 'bomb_thermite', offerId: 'payload_bomb_thermite', tier: BOMB_DEFS.bomb_frag.unlockTier,
    verb: 'Thermite', name: BOMB_DEFS.bomb_thermite.name,
    blurb: 'Load a thermite magazine. Its hot splash leaves the caught hulls burning.',
  }),
]);

// ── the room-control legendaries (build-map row 270) ───────────────────────────────────────────
//
// A LEGENDARY IS NOT A FITTING. It takes no hardpoint, it is not a module, and it never joins the
// scored draft pool above. A legendary is a run-long change to the ROOM: from round 6 the
// level-up hand can deal one into the wild slot as a rare card (fh2-feel-swarm-curve-12), the
// run remembers a picked one as a `swarm_legendary` record, and the runtime reads that record
// to know the room has changed. The Bench no longer sells them. The Circuit's Treasure node
// still buys one for its purse, so the rows keep their price and wave gate for that sale.

export const SWARM_LEGENDARY_RECORD_KIND = 'swarm_legendary';

const SWARM_ROOM_LEGENDARIES_BASE = Object.freeze([
  Object.freeze({
    id: 'domino',
    offerId: 'legendary_domino',
    name: 'Domino',
    verb: 'Domino',
    price: 76,
    fromWave: 3,
    category: 'Service',
    slotLabel: 'Legendary · lasts this run · uses no hardpoint',
    blurb: 'Your kills shove nearby ships apart.',
  }),
  Object.freeze({
    id: 'graviton_heart',
    offerId: 'legendary_graviton_heart',
    name: 'Graviton Heart',
    verb: 'Graviton Heart',
    price: 112,
    fromWave: 5,
    category: 'Service',
    slotLabel: 'Legendary · lasts this run · uses no hardpoint',
    blurb: 'Your ship pulls nearby rocks and ships toward it.',
  }),
]);

// SEED-SW-08/11/12 — the throw-and-room legendaries join the same service counter: the throw
// economy (volatile hulls), the cover (bumper walls) and the kill (second sun) are room-long
// changes bought like every other legendary and read from the run's own ledger.
export const SWARM_ROOM_LEGENDARIES = Object.freeze(SWARM_ROOM_LEGENDARIES_BASE.concat([
  Object.freeze({
    id: 'volatile_hulls',
    offerId: 'legendary_volatile_hulls',
    name: 'Volatile Hulls',
    verb: 'Volatile Hulls',
    price: 120,
    fromWave: 4,
    category: 'Service',
    slotLabel: 'Legendary · lasts this run · uses no hardpoint',
    blurb: 'Rope throws explode on first impact.',
  }),
  Object.freeze({
    id: 'bumper_walls',
    offerId: 'legendary_bumper_walls',
    name: 'Bumper Walls',
    verb: 'Bumper Walls',
    price: 100,
    fromWave: 3,
    category: 'Service',
    slotLabel: 'Legendary · lasts this run · uses no hardpoint',
    blurb: 'Enemies bounce hard off asteroids.',
  }),
  Object.freeze({
    id: 'second_sun',
    offerId: 'legendary_second_sun',
    name: 'Second Sun',
    verb: 'Second Sun',
    price: 140,
    fromWave: 5,
    category: 'Service',
    slotLabel: 'Legendary · lasts this run · uses no hardpoint',
    blurb: 'Your kills set nearby ships on fire.',
  }),
  Object.freeze({
    id: 'chain_feeder',
    offerId: 'legendary_chain_feeder',
    name: 'Hot Streak',
    verb: 'Hot Streak',
    price: 95,
    fromWave: 4,
    category: 'Service',
    slotLabel: 'Legendary · lasts this run · uses no hardpoint',
    blurb: 'At a chain of ten, your bolts pierce every enemy.',
  }),
  Object.freeze({
    id: 'echo',
    offerId: 'legendary_echo',
    name: 'Drumfire',
    verb: 'Drumfire',
    price: 105,
    fromWave: 4,
    category: 'Service',
    slotLabel: 'Legendary · lasts this run · uses no hardpoint',
    blurb: 'Every fifth volley fires all the way round your ship.',
  }),
]));

const LEGENDARY_BY_ID = new Map(SWARM_ROOM_LEGENDARIES.map((entry) => [entry.id, entry]));

/** The catalog row for one legendary id, or null for an id the catalog does not name. */
export function swarmLegendaryById(id) {
  return typeof id === 'string' ? (LEGENDARY_BY_ID.get(id) || null) : null;
}

/** The catalog row by bare id (`domino`) or hand offer id (`legendary_domino`), else null. */
export function swarmLegendaryByOfferId(idOrOfferId) {
  if (typeof idOrOfferId !== 'string') return null;
  return swarmLegendaryById(idOrOfferId)
    || swarmLegendaryById(idOrOfferId.replace(/^legendary_/, ''));
}

/**
 * The legendaries THIS run owns.
 *
 * Reads only recognized `swarm_legendary` records out of the run's own modifier ledger, and
 * returns their ids, deduplicated, in first-seen order. Everything else is ignored: a missing run,
 * a malformed run, a non-Swarm run, a record of another kind, an unknown legendary id. Ownership
 * is a receipt the run keeps, never a guess.
 */
export function ownedSwarmLegendaryIds(run) {
  if (!run || typeof run !== 'object' || Array.isArray(run)) return [];
  if (run.ruleset !== SWARM_RULESET) return [];
  const modifiers = Array.isArray(run.modifiers) ? run.modifiers : [];
  const ids = [];
  const seen = new Set();
  for (const record of modifiers) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) continue;
    if (record.kind !== SWARM_LEGENDARY_RECORD_KIND) continue;
    const id = record.legendaryId;
    if (typeof id !== 'string' || !LEGENDARY_BY_ID.has(id)) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

// ── the legendary hand card (fh2-feel-swarm-curve-12) ──────────────────────────────────────────
//
// From the break after round 6 (`run.wave` at the deal is the round just cleared), each hand
// dealt by the run owner rolls once on state.rng: a 1-in-3 replaces the wild slot with a random
// legendary this run does not hold. Rounds 1–5 never roll — except the round-5 boss hand
// (fh2-feel-swarm-curve-34), where the run owner's boss-clear flag forces the deal and this
// function spends no chance roll. An ineligible roll consumes no rng, and at most one
// legendary rides a hand.

/** The first cleared round whose break can deal a legendary into the wild slot. */
export const SWARM_LEGENDARY_DEAL_FROM_ROUND = 6;
/** Per-hand chance the wild slot becomes a legendary, once the deal is open. */
export const SWARM_LEGENDARY_DEAL_CHANCE = 1 / 3;

/**
 * The wild slot's legendary offer id for one hand, or null. Pure on (run, rng): the caller
 * passes state.rng, so the same seed deals the same hands. `options.forced` (the round-5 boss
 * hand, fh2-feel-swarm-curve-34) skips the round gate and the chance roll — the caller owns
 * that trigger, and this still refuses a non-Swarm run, an empty pool (everything held), and
 * never deals a legendary the run already holds.
 */
export function drawSwarmLegendaryForHand(run, rng, options) {
  if (typeof rng !== 'function') return null;
  if (!run || typeof run !== 'object' || Array.isArray(run)) return null;
  if (run.ruleset !== SWARM_RULESET) return null;
  const forced = !!(options && options.forced === true);
  const round = Number.isInteger(run.wave) ? run.wave : 0;
  if (!forced && round < SWARM_LEGENDARY_DEAL_FROM_ROUND) return null;
  const owned = new Set(ownedSwarmLegendaryIds(run));
  const pool = SWARM_ROOM_LEGENDARIES.filter((entry) => !owned.has(entry.id));
  if (pool.length === 0) return null;
  if (!forced && rng() >= SWARM_LEGENDARY_DEAL_CHANCE) return null;
  const index = Math.min(pool.length - 1, Math.floor(rng() * pool.length));
  return pool[index].offerId;
}

// ── the call-in charges (SEED-SW-01..07) ────────────────────────────────────────────────────────
//
// A call-in charge is SPENT STOCK, not a fitting and not a room upgrade: the armory sells the
// charge, the run remembers how many it holds as `swarm_callin` records (count summed across
// rows of the same callinId), and one fire spends exactly one. Like the legendaries they ride
// the run's own modifier ledger — nothing here reads a save, and a charge lives exactly as long
// as the run that bought it. `fromWave` counts CLEARED waves (the opening armory sits at 0).

export const SWARM_CALLIN_RECORD_KIND = 'swarm_callin';

// ── the Plating rank weld ─────────────────────────────────────────────────────────────────────
//
// Plating is a ranked hand card (swarmRanks): +14 hull per rank off the pilot node count, the
// one record every rank reads. The old stacking-passive shelf (plated_hull, gun_cycler) is
// retired (fh2-feel-swarm-curve-06): no catalog, no ledger copies, no second truth — swarmElites
// welds this bonus and weapons reads Rapid Fire ranks for cadence instead.

/**
 * The hull bonus the run's Plating ranks grant: +SWARM_RANK_PLATING_HULL per rank held, capped
 * at the rank cap. The effect host (swarmElites) reads it through here; the name stays because
 * it is the one hull-bonus read every Plating caller already shares.
 */
export function swarmPassiveHullBonus(run) {
  const ranks = run && run.ruleset === SWARM_RULESET
    ? Math.min(SWARM_RANK_MAX, swarmRunRank(run, SWARM_RANK_PLATING_ID)) : 0;
  return ranks * SWARM_RANK_PLATING_HULL;
}


/** Restock cap per charge type: stock is a rack, not a vault. */
export const SWARM_CALLIN_MAX_PER_TYPE = 3;

export const SWARM_CALLIN_CATALOG = Object.freeze([
  Object.freeze({
    id: 'smart_bomb',
    offerId: 'callin_smart_bomb',
    name: 'Smart Bomb',
    verb: 'Bomb',
    price: 64,
    fromWave: 1,
    category: 'Service',
    slotLabel: 'Call-in charge · goes off around you · spends one',
    blurb: 'Call it in and a room-clearing blast throws and breaks the pack, never you.',
  }),
  Object.freeze({
    id: 'orbital_lance',
    offerId: 'callin_orbital_lance',
    name: 'Orbital Lance',
    verb: 'Lance',
    price: 90,
    fromWave: 2,
    category: 'Service',
    slotLabel: 'Call-in charge · telegraphed strike · spends one',
    blurb: 'Paints the aim point, then a beam column lands a real hit and a shove on everything in it.',
  }),
  Object.freeze({
    id: 'turret_drop',
    offerId: 'callin_turret_drop',
    name: 'Turret Drop',
    verb: 'Turret',
    price: 96,
    fromWave: 2,
    category: 'Service',
    slotLabel: 'Call-in charge · fights this wave · spends one',
    blurb: 'Drops an allied turret that fights beside you until the wave clears, then strikes its colors.',
  }),
  Object.freeze({
    id: 'drone_wing',
    offerId: 'callin_drone_wing',
    name: 'Drone Wing',
    verb: 'Wing',
    price: 104,
    fromWave: 3,
    category: 'Service',
    slotLabel: 'Call-in charge · four escorts · spends one',
    blurb: 'Launches four escort drones that shoot the pack for the wave and leave with it.',
  }),
  Object.freeze({
    id: 'shield_dome',
    offerId: 'callin_shield_dome',
    name: 'Shield Dome',
    verb: 'Dome',
    price: 84,
    fromWave: 2,
    category: 'Service',
    slotLabel: 'Call-in charge · plants where you stand · spends one',
    blurb: 'Plants a fixed dome that stops the pack and its shots at the rim while yours leave. Runs on a clock.',
  }),
  Object.freeze({
    id: 'decoy',
    offerId: 'callin_decoy',
    name: 'Decoy',
    verb: 'Decoy',
    price: 56,
    fromWave: 1,
    category: 'Service',
    slotLabel: 'Call-in charge · throwable lure · spends one',
    blurb: 'A thrown lure the pack cannot resist. It dies like debris when the battery does.',
  }),
]);

const CALLIN_BY_ID = new Map(SWARM_CALLIN_CATALOG.map((entry) => [entry.id, entry]));

/** The catalog row for one call-in id, or null for an id the catalog does not name. */
export function swarmCallinById(id) {
  return typeof id === 'string' ? (CALLIN_BY_ID.get(id) || null) : null;
}

/**
 * How many of one charge THIS run holds: the sum of counts across recognized `swarm_callin`
 * records of that id. Restocks append rows; the count is the truth, not any single row.
 */
export function swarmCallinCount(run, callinId) {
  if (!run || typeof run !== 'object' || Array.isArray(run)) return 0;
  if (typeof callinId !== 'string' || !CALLIN_BY_ID.has(callinId)) return 0;
  if (run.ruleset !== SWARM_RULESET) return 0;
  const modifiers = Array.isArray(run.modifiers) ? run.modifiers : [];
  let total = 0;
  for (const record of modifiers) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) continue;
    if (record.kind !== SWARM_CALLIN_RECORD_KIND) continue;
    if (record.callinId !== callinId) continue;
    const n = Number(record.count);
    if (Number.isFinite(n) && n > 0) total += Math.floor(n);
  }
  return total;
}

/** Every charge the run still holds, bought first goes first: how many, and which is next. */
export function swarmCallinPile(run) {
  let pending = 0;
  let next = null;
  if (run?.ruleset === SWARM_RULESET && Array.isArray(run.modifiers)) {
    for (const record of run.modifiers) {
      if (record?.kind !== SWARM_CALLIN_RECORD_KIND || !CALLIN_BY_ID.has(record.callinId) || !(record.count >= 1)) continue;
      pending += Math.floor(record.count);
      next ??= record.callinId;
    }
  }
  return { pending, next };
}

// ── the hull patch ──
//
// The weld sells the whole hull back at one flat price and throws the armor in. The patch
// sells a piece of it: a bounded mend priced by the scar it closes, so a hurt pilot whose
// wallet cannot reach the weld still has a "pay to live" row on the counter between waves.
// The price reads off the hull's own MAXIMUM — a Hornet's patch and a Bastion's patch cost
// the same share of a wallet, where a flat per-point rate would be free healing on a
// capital hull and robbery on a fighter.
//
// The mend bound sits one step above the repair cell's free 22% (src/systems/swarmSupply.js):
// the counter's answer is a little better because it is paid for and takes no risks, and a
// lot thinner than the weld's all-the-way because the weld is the yard's wholesale rate.

/** The most one patch mends, as a share of max hull. A top-up, never a reset. */
export const SWARM_HULL_PATCH_FRACTION = 0.30;
/** The wallet price if a patch could restore the whole hull — a full-size mend lands at 30. */
export const SWARM_HULL_PATCH_PRICE_FULL = 100;
/** A scratch still pays the house call. */
export const SWARM_HULL_PATCH_MIN_PRICE = 2;

export const SWARM_HULL_PATCH = Object.freeze({
  offerId: 'svc_hull_patch',
  service: 'hull_patch',
  verb: 'Patch',
  name: 'Hull patch',
  category: 'Service',
  slotLabel: 'Hull only — armor stays the weld\'s job',
  blurb: 'A plate over the worst of it, priced by the scar. The weld still does the whole hull.',
});

/**
 * The patch's live quote: how much hull it restores and what that mend costs, computed against
 * the hull as it stands right now. `restored` caps at the patch's reach (a share of max hull);
 * `price` is the same share of PRICE_FULL — charging for the mend delivered is the same
 * arithmetic as charging on missing hull, bounded so deep damage can never price the row out
 * of a dying pilot's reach. A sound hull quotes nothing. Pure.
 */
export function swarmHullPatchQuote(hull, hullMax) {
  const max = Number.isFinite(hullMax) && hullMax > 0 ? hullMax : 0;
  if (max <= 0) return { restored: 0, price: 0 };
  const current = Number.isFinite(hull) ? hull : max;
  const missing = Math.max(0, max - Math.min(max, current));
  const restored = Math.min(missing, Math.max(1, Math.round(max * SWARM_HULL_PATCH_FRACTION)));
  if (restored <= 0) return { restored: 0, price: 0 };
  const price = Math.max(SWARM_HULL_PATCH_MIN_PRICE,
    Math.round((restored / max) * SWARM_HULL_PATCH_PRICE_FULL));
  return { restored, price };
}

/**
 * Spend one charge of `callinId` from the run's own ledger: rows are consumed FIFO (a restock
 * never short-changes an older row), and the row that reaches zero is removed. Returns the count
 * held after the spend — the caller compares before/after to know the fire was real.
 */
export function spendSwarmCallin(run, callinId) {
  if (!run || !Array.isArray(run.modifiers)) return 0;
  const rows = run.modifiers.filter((record) => record && typeof record === 'object'
    && !Array.isArray(record) && record.kind === SWARM_CALLIN_RECORD_KIND && record.callinId === callinId);
  for (const row of rows) {
    const n = Number(row.count);
    if (!(Number.isFinite(n) && n > 0)) continue;
    const left = Math.floor(n) - 1;
    if (left > 0) row.count = left;
    else run.modifiers.splice(run.modifiers.indexOf(row), 1);
    return swarmCallinCount(run, callinId);
  }
  return swarmCallinCount(run, callinId);
}

// ── the mid-run pact ──
//
// A wager, not stock: the counter pays the purse NOW and the pilot signs a mutator onto the
// run for the rest of it. The handicap rides `run.arenaMutators` — the same live contract a
// launch challenge or a Threat wager writes — so every consumer that already reads the
// compiled challenge (the cradle shelf, the re-roll bench, the draft gate) binds the signing
// mid-run without a second code path. The price is a rule, not a number: `price` stays zero
// on the shelf row because the wallet is never asked — the signature is what it costs.
//
// `mutatorId` names the catalog row the signature folds in (src/data/survivalMutators.js);
// `purse` is flat by design — a Threat's bounty is a flat number too, and a wage that
// floated with the wave would pay the most to the pilot who had the least left to sign away.

export const SWARM_PACT_ONE_HULL = Object.freeze({
  offerId: 'svc_pact_one_hull',
  service: 'pact',
  mutatorId: 'one_hull',
  purse: 90,
  verb: 'Sign',
  name: 'Pact of the One Hull',
  category: 'Service',
  slotLabel: 'Wager — pays on signing, binds the rest of the run',
  blurb: 'Ninety credits on the counter. The hull you flew is the hull you finish.',
});
