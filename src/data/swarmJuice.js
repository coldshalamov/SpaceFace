// SWARM-02 — the arcade juice vocabulary (SWARM_ARCADE §5).
//
// Everything the Swarm-only feedback layer SAYS is decided here, DOM-free, so the sim
// system (src/systems/swarmJuice.js) emits honest events and the presenter
// (src/ui/swarmJuiceHud.js) only has to draw them. Adventure never sees this layer:
// it gates on a live swarm ruleset run and on the one Arcade effects setting.
//
// The vocabulary is deliberately louder than Adventure's restraint — that is the point
// of the mode. Words, thresholds and counters live here so tests pin language, not CSS.

import { swarmBossKilnLineFor } from './swarmBossTricks.js';
import { SWARM_CHAMPION_LEAD_WAVES, swarmNextBossFor } from './swarmMode.js';

/** Named chain tiers (§5.1). Order matters: ascending. */
export const SWARM_CHAIN_TIERS = Object.freeze([
  { at: 10, id: 'ignition', name: 'STREAK ×10' },
  { at: 25, id: 'flare', name: 'STREAK ×25' },
  { at: 50, id: 'nova', name: 'STREAK ×50' },
  { at: 100, id: 'supernova', name: 'SUPERNOVA' },
  { at: 200, id: 'singularity', name: 'SINGULARITY' },
]);

/** The highest tier at or below `chain`, or null under the first mark. Pure. */
export function swarmChainTier(chain) {
  const n = Number.isFinite(chain) ? chain : 0;
  let hit = null;
  for (const tier of SWARM_CHAIN_TIERS) if (n >= tier.at) hit = tier;
  return hit;
}

/** The next tier above `chain` (the "next mark" the hero shows), or null at the top. */
export function swarmChainNextTier(chain) {
  const n = Number.isFinite(chain) ? chain : 0;
  for (const tier of SWARM_CHAIN_TIERS) if (n < tier.at) return tier;
  return null;
}

/** The tier crossed between `previous` and `chain` (highest newly reached), or null. */
export function swarmChainTierCrossed(chain, previous) {
  const n = Number.isFinite(chain) ? chain : 0;
  const p = Number.isFinite(previous) ? previous : 0;
  let hit = null;
  for (const tier of SWARM_CHAIN_TIERS) {
    if (n >= tier.at && p < tier.at) hit = tier;
  }
  return hit;
}

/** Index of a tier row in SWARM_CHAIN_TIERS, or -1. Used to scale punch by tier. */
export function swarmChainTierIndex(tier) {
  if (!tier || typeof tier !== 'object') return -1;
  return SWARM_CHAIN_TIERS.indexOf(tier);
}

// --- Kill cause words (§5.2) -----------------------------------------------------

/**
 * The word a kill popup carries. `cause` is the style family from styleCauseFromKill
 * (direct | explosive | terrain | collision); `surface` is the presentation receipt's
 * contact surface (terrain | craft | structure) when the emitter said one.
 *
 *   SLAMMED — a body put through arena terrain (a rock, the wall, the berm)
 *   BANKED  — a body put through the arena structure: ricocheted off the built shell
 *   SLUNG   — a body thrown into another hull
 *   MINED   — an explosive end (mine, charge, cookoff)
 *   SHREDDED — shot down, plain and loud
 *   WASTED  — a burn or corrosive DoT ticked it down (attrition, never a gun kill)
 *   FRIENDLY FIRE — the room killed one of its own
 */
export const SWARM_KILL_WORDS = Object.freeze({
  slammed: 'SLAMMED',
  banked: 'BANKED',
  slung: 'SLUNG',
  mined: 'MINED',
  shredded: 'SHREDDED',
  wasted: 'WASTED',
  friendlyFire: 'FRIENDLY FIRE',
  down: 'DOWN',
});

// THE ROOM PAYS (04_SWARM.md §5): a player-owned Swarm kill by the room pays 2.5x the Scrap and
// experience of a gun kill. survivalRewards decides it and runSession carries it to the HUD.
export const SWARM_ROOM_KILL_PAY = 2.5;

// A kill's physical end, by provenance tag. Being a key here is what makes a kill a room
// kill; the value is only the phrase the earn line shows and may be reworded freely.
export const SWARM_PHYSICAL_CAUSE_WORDS = Object.freeze({
  direct_contact: 'Ram',
  environment: 'The environment',
  massline_throw: 'Thrown mass',
  rope_throw: 'Thrown mass',
  massline_whip: 'Rope whip',
  ram_plate: 'Ram Plate',
  tow_flail: 'Tow Flail',
  terrain_collision: 'The arena',
  ship_collision: 'Collision',
  body_collision: 'Thrown mass',
  chain_detonation: 'Chain blast',
  hull_accretion: 'Hull Accretion',
});

// Kit whose kill arrives as a weapon id but is a physical end, mapped to its cause tag.
export const SWARM_PHYSICAL_WEAPON_CAUSES = Object.freeze({
  wpn_hull_accretion: 'hull_accretion',
  mod_ram_plate: 'ram_plate',
  mod_mass_flail_rig: 'tow_flail',
});

const ROOM_KILL_PHRASES = new Set([...Object.values(SWARM_PHYSICAL_CAUSE_WORDS), 'Massline whip']);

/**
 * The room multiplier for a kill award that carries no `roomPay` of its own (an award built
 * before the payer published it). Reads the same cause table the payer uses.
 */
export function swarmRoomPayForPhrase(causePhrase) {
  return typeof causePhrase === 'string' && ROOM_KILL_PHRASES.has(causePhrase) ? SWARM_ROOM_KILL_PAY : 1;
}

// Row 481 — the room decides what a kill is CALLED.
//
// SWARM_KILL_WORDS above is the room-agnostic fallback; each live Swarm arena names the same
// six ends in its own language, so the popup and the stunt line teach the room the player is
// standing in (the Foundry presses, the Crucible wells, the Sluice washes, Cryo shatters, the
// Lattice grounds, the Mill grinds, the Hive eats). Arena identity comes from the run
// (`run.arenaId`, switched at kill time on the Circuit); these values are presentation only —
// scoring never reads them.
//
// family keys mirror SWARM_KILL_WORDS minus `friendlyFire`: "the room killed one of its own"
// is the same law in every room, and the friendly-fire check runs before the table lookup.
export const SWARM_ARENA_KILL_WORDS = Object.freeze({
  helios_core: Object.freeze({
    slammed: 'PRESSED', banked: 'CAROMED', slung: 'SHUNTED',
    mined: 'COOKED', shredded: 'PUNCHED', wasted: 'TEMPERED', down: 'SCRAPPED',
  }),
  lagrange_crucible: Object.freeze({
    slammed: 'SPIKED', banked: 'PYLONED', slung: 'SLINGSHOT',
    mined: 'DROWNED', shredded: 'PINNED', wasted: 'SOLDERED', down: 'WELLED',
  }),
  cinder_sluice: Object.freeze({
    slammed: 'ASHED', banked: 'SLUICED', slung: 'WASHED',
    mined: 'BURNED', shredded: 'SCORED', wasted: 'SINGED', down: 'DRIFTED',
  }),
  cryo_drift: Object.freeze({
    slammed: 'SHATTERED', banked: 'SKIDDED', slung: 'PLATED',
    mined: 'ICED', shredded: 'CHIPPED', wasted: 'THAWED', down: 'FROSTED',
  }),
  storm_lattice: Object.freeze({
    slammed: 'GROUNDED', banked: 'ARCED', slung: 'CIRCUITED',
    mined: 'SHORTED', shredded: 'ZAPPED', wasted: 'SURGED', down: 'FRIED',
  }),
  asteroid_mill: Object.freeze({
    slammed: 'MILLED', banked: 'BELTED', slung: 'CRUSHED',
    mined: 'BLASTED', shredded: 'GOUGED', wasted: 'SLAGGED', down: 'GROUND',
  }),
  the_hive: Object.freeze({
    slammed: 'SWALLOWED', banked: 'WEBBED', slung: 'LASHED',
    mined: 'DIGESTED', shredded: 'BITTEN', wasted: 'SCALDED', down: 'EATEN',
  }),
});

/** The word table for `arenaId`, or the room-agnostic fallback for a missing/unknown room. */
function arenaKillWords(arenaId) {
  if (typeof arenaId !== 'string' || arenaId.length === 0) return SWARM_KILL_WORDS;
  if (!Object.prototype.hasOwnProperty.call(SWARM_ARENA_KILL_WORDS, arenaId)) return SWARM_KILL_WORDS;
  return SWARM_ARENA_KILL_WORDS[arenaId] || SWARM_KILL_WORDS;
}

/**
 * `arenaId` names the live room (`run.arenaId`) so the same cause speaks that arena's word;
 * omit it (or pass a room with no table) for the generic vocabulary. `killLabel` is the
 * emitter's own end label (combat.killEndLabelFor — 'wasted' for a DoT end) and outranks the
 * style family for the WORD only: the style read stays on `cause`. Friendly fire always wins,
 * in every room. `thrown` (playerThrowKind) is a body the pilot's Rope or
 * telekinesis put into the hull: SLUNG and the room's slung word, whatever surface it was.
 */
export function swarmKillCauseWord({
  cause = null, surface = null, friendlyFire = false, arenaId = null, killLabel = null, thrown = false,
} = {}) {
  const words = arenaKillWords(arenaId);
  if (friendlyFire === true) return SWARM_KILL_WORDS.friendlyFire;
  if (killLabel === 'wasted') return words.wasted;
  if (thrown === true) return words.slung;
  if (cause === 'terrain') {
    return surface === 'structure' ? words.banked : words.slammed;
  }
  if (cause === 'collision') return words.slung;
  if (cause === 'explosive') return words.mined;
  if (cause === 'direct') return words.shredded;
  return words.down;
}

// --- Machine kill words (fh2-feel-environment-machine-kill-word) ---------------------
//
// When a room machine takes a hull the pilot put under it (R11 player provenance), the
// kill word names the MACHINE, not the cause family: the throw was the skill, the machine
// was the weapon. Rows are keyed by machine kind; known machine ids resolve to their kind
// first (the Foundry start press is a `crusher` toy that must say PRESSED, not CRUSHED).
// The word rides the `swarm:word` surface when a machine kill completes a multi; the pay suffix is the room
// multiplier the rewards already paid (SWARM_ROOM_KILL_PAY in survivalRewards.js).

/** The stencilled word each room machine speaks when it takes a pilot-moved hull. */
export const SWARM_MACHINE_KILL_WORDS = Object.freeze({
  furnace: 'FURNACE',
  press: 'PRESSED',
  crusher: 'CRUSHED',
  billet: 'FLATTENED',
});

/** Live machine ids whose kind row differs from their toy kind (evidence: foundryArenaPlan). */
const SWARM_MACHINE_ID_KIND = Object.freeze({
  foundry_start_press_ram: 'press',
  foundry_crusher_press: 'press',
  foundry_furnace: 'furnace',
  foundry_crusher: 'crusher',
});

/**
 * The machine word for a machine kill, or null when neither the machine id, the machine
 * kind, nor the kill cause names a machine. Pure presentation: scoring never reads this.
 */
export function swarmMachineKillWord({ cause = null, machineId = null, machineKind = null } = {}) {
  const kindRow = (kind) => (kind && Object.prototype.hasOwnProperty.call(SWARM_MACHINE_KILL_WORDS, kind)
    ? SWARM_MACHINE_KILL_WORDS[kind] : null);
  if (typeof machineId === 'string' && machineId.length > 0) {
    const byId = kindRow(SWARM_MACHINE_ID_KIND[machineId]);
    if (byId) return byId;
  }
  const byKind = kindRow(machineKind);
  if (byKind) return byKind;
  if (cause === 'crusher') return SWARM_MACHINE_KILL_WORDS.crusher;
  if (typeof machineId === 'string' && machineId.length > 0) {
    const id = machineId.toLowerCase();
    if (id.includes('furnace')) return SWARM_MACHINE_KILL_WORDS.furnace;
    if (id.includes('billet')) return SWARM_MACHINE_KILL_WORDS.billet;
    if (id.includes('press')) return SWARM_MACHINE_KILL_WORDS.press;
    if (id.includes('crush')) return SWARM_MACHINE_KILL_WORDS.crusher;
  }
  return null;
}

// --- The multi-kill announcer (§5.3) ----------------------------------------------

/** Kills inside this sim-time window count toward one announcement. */
export const SWARM_MULTI_WINDOW_S = 1.5;
/** Physics causes — the ones a PILE-UP is made of. */
export const SWARM_PILEUP_CAUSES = Object.freeze(['collision', 'terrain']);

export function swarmMultiKillWord(count) {
  const n = Number.isFinite(count) ? Math.trunc(count) : 0;
  if (n >= 5) return 'SWARM WIPE';
  if (n === 4) return 'QUAD';
  if (n === 3) return 'TRIPLE';
  if (n === 2) return 'DOUBLE';
  return null;
}

/**
 * True when the kills in the window are ALL physics kills — one thrown body, one charge
 * or one wall taking several. A mixed burst gets the ordinary DOUBLE/TRIPLE words; a
 * pure physics burst gets PILE-UP ×N.
 */
export function swarmPileUp(causes) {
  if (!Array.isArray(causes) || causes.length < 2) return false;
  return causes.every((c) => SWARM_PILEUP_CAUSES.includes(c));
}

// --- Beats that need a threshold ---------------------------------------------------

/** The player hull fraction under which a kill reads as CLOSE CALL (§5.3). */
export const SWARM_CLOSE_CALL_HULL = 0.10;
/** How fresh the last hit on the player must be for a kill on the hitter to read REVENGE. */
export const SWARM_REVENGE_WINDOW_S = 8;
/** A kill this close to the wave clear is the round's LAST ONE. */
export const SWARM_LAST_ONE_WINDOW_S = 1.0;

// --- Round clear tally (§5.5) ---------------------------------------------------------

/** A wave resolved faster than this (sim seconds) earns the SPEED CLEAR line. */
export const SWARM_SPEED_CLEAR_S = 30;

/**
 * The count-up rows the clear moment lists, in the order they land (§5.5): the honors
 * first, then the figures. Rows with nothing earned are absent — a flat round is short,
 * not shamed.
 *   flawless   — player hull never dropped this wave
 *   durationS  — sim seconds the wave was active
 *   kills      — run-owned bodies resolved on the player's account
 *   bestChain  — the chain's peak (carries across rounds; the wave's own high-water)
 */
export function swarmRoundTally({ flawless = false, durationS = null, kills = 0, bestChain = 0 } = {}) {
  const rows = [];
  if (flawless === true) rows.push({ id: 'flawless', label: 'Flawless', value: 'no hull lost' });
  if (Number.isFinite(durationS) && durationS <= SWARM_SPEED_CLEAR_S) {
    rows.push({ id: 'speed', label: 'Cleared in', value: `${Math.max(0, Math.round(durationS))} s` });
  }
  const n = Number.isFinite(kills) ? Math.trunc(kills) : 0;
  // A count reads as a count (DEMO-SWARM-UX-2): '×' belongs to multipliers only.
  if (n > 0) rows.push({ id: 'kills', label: 'Room kills', value: `${n}` });
  const chain = Number.isFinite(bestChain) ? Math.trunc(bestChain) : 0;
  if (chain > 0) rows.push({ id: 'chain', label: 'Best chain', value: `${chain}` });
  return rows;
}

// --- Recovery and weather names (§5.8) ---------------------------------------------------
//
// A recovery is named when it happens — the sim reports the receipt (`shieldRestored`,
// `swarm:supplyCollected`, `service:completed`, `swarm:broodCounter`), the juice layer speaks
// these words through the announcer. Every name is four words or fewer by contract.

/** The announcer's words for the player's own recoveries and the room's shed hazards. */
export const SWARM_RECOVERY_WORDS = Object.freeze({
  shield: 'SHIELD BACK',
  hull: 'HULL PATCHED',
  shell: 'SHELL BROKEN',
});

/**
 * A grip scraped off on a wall names its family — the leecher's shed is the authored
 * lesson; anything else that dies the same way sheds as a grip.
 */
export const SWARM_SCRAPE_WORDS = Object.freeze({
  leecher: 'LEECHER SHED',
  default: 'GRIP SHED',
});

/**
 * Cryo Drift's portable weather, named. The room (`swarm:cryoWeather`) reports the cue id
 * and role; the juice layer speaks these words — COLD FRONT when a tank's pocket leaves its
 * berth, FRONT PASSED when the vented pocket is spent.
 */
export const SWARM_CRYO_CUES = Object.freeze({
  coolant: Object.freeze({
    moved: 'COLD FRONT',
    spent: 'FRONT PASSED',
    lost: 'TANK LOST',
    refilled: 'RECHARGED',
    low: 'CHARGE LOW',
  }),
  heat: Object.freeze({
    moved: 'HEAT FRONT',
    spent: 'FRONT PASSED',
    lost: 'MANIFOLD LOST',
    refilled: 'RECHARGED',
    low: 'CHARGE LOW',
  }),
});

// --- New threat counters (§5.7) ---------------------------------------------------------

/**
 * The counter card's five words — what the debut archetype does and the one move that
 * answers it. Roster rows that never debut past wave 1 need no line. The spec's own
 * example ("It explodes. Throw it.") sets the register: body part, then verb.
 */
export const SWARM_NEWCOMER_COUNTERS = Object.freeze({
  wasp_swarmer: 'It packs the room first. Thin it early.',
  reaver_pirate: 'It rushes. Shred it mid-pass.',
  choir_zealot: 'It packs. Keep the room moving.',
  detonator_dart: 'It explodes. Throw it.',
  mine_layer_jackal: 'It salts lanes. Shove it back.',
  lancer_sniper: 'It lines long shots. Break them.',
  warden_escort: 'It shields a friend. Pop it.',
  corsair_raider: 'It duels. Throw mass, not shots.',
  customs_cutter: 'It disables. Ram it first.',
  quiet_ghost: 'It snipes unseen. Close fast.',
  pd_screen_escort: 'It blocks shots. Well it.',
  patrol_lawman: 'It shrugs throws. Grind it.',
  tether_control_raider: 'It ropes you. Rope it first.',
  bruiser_brawler: 'It rams. Sidestep, then sling.',
  field_anchor_controller: 'It anchors wells. Rope it away.',
});

// --- Madame Kiln, the Pit's host (doc 12) -------------------------------------------------
//
// Dry, amused, eight words or fewer. She never explains a mechanic; she reacts to what you
// did. Kiln keeps the moments — round start, round clear, the boss, Run Over — in every
// Swarm room (she is the sport's voice everywhere in the Pit), but the room is hers only
// where she hosts it: the Foundry. Everywhere else her lines claim no ownership — "my room"
// and "The room's yours" belong in the Foundry alone (kilnHostsArena).

/** The one room Madame Kiln hosts. */
export const KILN_HOST_ARENA_ID = 'helios_core';

export function kilnHostsArena(arenaId) {
  return arenaId === KILN_HOST_ARENA_ID;
}

/** Towing KILN 7 to the Forge silences the host through the promised round. */
export function kilnSilentFor(state, wave) {
  const until = state?.run?.telemetry?.kilnSilentUntilWave;
  if (!Number.isFinite(until) || until <= 0) return false;
  if (!Number.isFinite(wave)) return false;
  return wave <= until;
}

/** Round-start lines for rounds 2–10 (boss rounds speak on the boss card instead). */
export const KILN_START_LINES = Object.freeze({
  2: 'Second helping. Mind both doors.',
  3: 'Pointy little dart. Lovely.',
  4: 'Both sides. How romantic.',
  6: 'Sideways, darling. Sideways.',
  7: 'Nice rocks. Shame about them.',
  8: 'Lovely noise, darling.',
  9: 'Pulled in. Wonderful.',
});

/** Past round 10 the round-start line rotates dryly (never explaining, never claiming). */
export const KILN_START_POOL = Object.freeze([
  'Lovely. Do it again.',
  'Nobody\u2019s ever done that.',
  'You\u2019ve been shopping.',
  'Off the wall. Lovely.',
  'That was his friend.',
  'Lights up. Look at you.',
]);

/** The boss intro beat, rotating by which boss it is. */
export const KILN_BOSS_LINES = Object.freeze([
  'Somebody feed it.',
  'That\u2019s coming out of your deposit.',
  'Nobody\u2019s done that. Do it again.',
]);

/**
 * CX-113 — Kiln's three fight lines for the Iron Maw, one per moment, never repeated. The round
 * start and the boss intro beat are the shipped two and do not count against these three.
 */
export const KILN_FIGHT_LINES = Object.freeze({
  firstSwallow: 'Seconds?',
  liveDartSwallow: 'Spicy.',
  death: 'Indigestion.',
});

/** What she says when the round clears, rotating by round. */
export const KILN_CLEAR_LINES = Object.freeze([
  'Clean. Almost boring.',
  'Noted, darling. Noted.',
  'The crowd liked that.',
  'Lovely. Tell no one.',
  'Again. Do it again.',
]);

/**
 * Kiln's one line for the moment, pure from the wave: 'start' (the round-slam beat; null on
 * a boss round, where the boss card carries her line), 'boss', 'clear'. Deterministic — no
 * clock, no dice — so the same round always gets the same line.
 */
export function kilnMomentLine(kind, { wave = 0 } = {}) {
  const w = Number.isInteger(wave) && wave > 0 ? wave : 0;
  // Round one has one host line. It introduces the pick after the clear.
  if (w === 1) return kind === 'clear' ? 'Pick a card, darling.' : null;
  if (kind === 'start') {
    if (w > 0 && w % 5 === 0) return null;
    if (KILN_START_LINES[w]) return KILN_START_LINES[w];
    return KILN_START_POOL[Math.max(0, w - 1) % KILN_START_POOL.length];
  }
  if (kind === 'boss') {
    // SWARM-BOSSES-1 — the five late champions each carry their own boss-card line
    // (src/data/swarmBossTricks.js, all marked DRAFT copy for the lead). Rounds without one
    // keep the old dry rotation.
    const authored = swarmBossKilnLineFor(w);
    if (authored) return authored;
    const bossIndex = w > 0 ? Math.floor(w / 5) - 1 : -1;
    return KILN_BOSS_LINES[(bossIndex >= 0 ? bossIndex : 0) % KILN_BOSS_LINES.length];
  }
  if (kind === 'clear') {
    return KILN_CLEAR_LINES[Math.max(0, w - 1) % KILN_CLEAR_LINES.length];
  }
  return null;
}

// --- Champion preview at the break (fh2-feel-swarm-curve-35) --------------------------------
//
// One short line under the held-ranks strip while the pilot cards are up: the next champion
// and its trick, in the same words the combat net already speaks (swarmNextBossFor —
// test/swarm-champion-preview.test.mjs pins label, wave and line, arena-local dreadnought
// names included). The voice preview lands once, SWARM_CHAMPION_LEAD_WAVES rounds before the
// boss wave; the break window is one round wider, because the break after round 5 is the
// first pick planned for the stretch the round-10 champion closes, and it stands four rounds
// out from there. Pure read of the run: no clock, no dice, no new copy of the rotation.

/** Rounds out the upcoming round may be from its champion for the break line to speak. */
export const SWARM_CHAMPION_PREVIEW_WINDOW = SWARM_CHAMPION_LEAD_WAVES + 1;

/**
 * The break's champion-preview line for `run` ("Next champion: Corsair Wing waits at round
 * 10. Five raider aces…"), or null when no champion is coming inside the window. Only a
 * Swarm run at a between-round break (wave = the round just cleared) previews: the champion
 * asked for is the next boss at-or-after the upcoming round, never the one just beaten.
 */
export function swarmChampionPreviewLine(run) {
  if (!run || run.ruleset !== 'swarm') return null;
  if (!Number.isInteger(run.wave) || run.wave < 1) return null;
  const boss = swarmNextBossFor(run.wave + 1, run.arenaId || null);
  if (!boss || typeof boss.label !== 'string' || !boss.label) return null;
  if (!Number.isInteger(boss.wave) || boss.wave - (run.wave + 1) > SWARM_CHAMPION_PREVIEW_WINDOW) return null;
  const trick = typeof boss.line === 'string' && boss.line ? ` ${boss.line}` : '';
  return `Next champion: ${boss.label} waits at round ${boss.wave}.${trick}`;
}

// --- The one setting (§5 preamble) -------------------------------------------------------

export const SWARM_EFFECTS_LEVELS = Object.freeze(['off', 'reduced', 'full']);
export const SWARM_EFFECTS_DEFAULT = 'full';

/**
 * The effective Arcade effects level. `settings.video.arcadeEffects` is the player's
 * choice (full | reduced | off; default full); motionReduce or flashReduce can only
 * ever pull it DOWN to reduced — accessibility outranks volume, always (§5 preamble).
 */
export function arcadeEffectsLevel(settings) {
  const video = settings && settings.video;
  const access = settings && settings.accessibility;
  const motionDown = !!(video && video.motionReduce) || !!(access && access.flashReduce);
  const raw = video && typeof video.arcadeEffects === 'string' ? video.arcadeEffects : SWARM_EFFECTS_DEFAULT;
  const chosen = SWARM_EFFECTS_LEVELS.includes(raw) ? raw : SWARM_EFFECTS_DEFAULT;
  if (chosen === 'off') return 'off';
  if (motionDown) return 'reduced';
  return chosen;
}
