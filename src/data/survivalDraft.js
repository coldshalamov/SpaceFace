// Survival draft catalog and pure offer generator (PQ-133 / CRU-016).
//
// A draft pick changes WHAT YOUR WEAPONS ARE, not a number on a stat sheet. Every entry below is a
// live weapon id already in src/data/weapons.js, chosen because it is a different physical verb:
// throw a hull into terrain, latch it to your frame, take its steering away, mine a lane, screen
// incoming fire. There are no damage/health/speed percentages in this file on purpose — §33 fails a
// leaf on sight for "modifier soup (stat-only drafts)".
//
// Pure data + pure function: no bus, no registry, no state, no DOM, no RNG source but the seed it
// is handed. Same (seed, wave, hull, fittings, pick count, re-roll count) always yields the same
// three offers.
//
// THE PAID RE-ROLL (CRU-016b). The run wallet used to buy nothing — a whole produced loop (drop,
// magnetise, chase, settle) fed one row on the results screen. It now buys another draw, and the
// price is arithmetic off the authored purse rather than a taste number: every wave in
// src/data/survivalWaves.js pays exactly `8 + 4*wave` credits, so a re-roll at `6 + 3*wave` costs
// exactly three quarters of what the wave you just cleared paid, at every wave in the block. Each
// further re-roll inside the SAME draft costs that base again (1x, 2x, 3x), which is what stops a
// late-run bank from buying an unlimited search. See rerollPrice below.
//
// A re-roll re-draws from the SAME eligible pool with a different seeded stream, and every id the
// draft has already shown sinks to the back — so paying always changes the cards while any unshown
// card exists, and the owner can peek at the next round to refuse a re-roll that would not.

import { mulberry32 } from '../core/rng.js';
import { MODULES } from './modules.js';
import { SHIPS } from './ships.js';
import { SWARM_DRAFT_OFFERS } from './swarmDraft.js';
import { isSwarmRelevantDef, swarmCatalogOffers, swarmCategoryFor, swarmFightReason } from './swarmCatalog.js';
import { SWARM_RULESET } from './swarmMode.js';
import { WEAPONS } from './weapons.js';
import { buildSlotList, fits, outfitBudgetForFittings } from '../systems/ships.js';

export const SURVIVAL_DRAFT_SCHEMA_VERSION = 1;
export const SURVIVAL_DRAFT_CHOICES = 3;

/** Swarm uses a short round economy; Adventure catalogue prices and unlocks stay separate. */
export function swarmPurchasePrice(defId) {
  const def = FITTING_BY_ID.get(defId);
  if (!def) return null;
  return swarmTierPrice(def.tier);
}

/** The existing short-round tier ladder also prices drift payloads on the service shelf. */
export function swarmTierPrice(authoredTier) {
  const prices = [12, 18, 28, 48, 76, 112];
  const tier = Math.max(0, Math.min(prices.length - 1, Math.trunc(Number(authoredTier) || 0)));
  return prices[tier];
}

/**
 * SWARM-05 §7.3 — sell-back is half the shelf price, rounded down. The armory's label and the
 * refit's refund both read this so the number on the word is always the number the wallet gets.
 * A fitting the shop never prices (no def) sells for null — nothing the owner will pay out.
 */
export function swarmSellPrice(defId) {
  // AL-LG-11: the scarred plate is an earned keepsake, not stock — the armory never buys it.
  if (defId === 'mod_ram_plate_scarred') return null;
  const price = swarmPurchasePrice(defId);
  return price == null ? null : Math.floor(price / 2);
}

const WEAPON_BY_ID = new Map(WEAPONS.map((def) => [def.id, def]));
// Weapons AND modules, because the swarm pool offers attack traits — a Piercing Core is a fitting
// like any other. The arc's pool is weapons only and reads the same map; a module id it never
// names simply never comes out of it.
const FITTING_BY_ID = new Map([
  ...WEAPONS.map((def) => [def.id, def]),
  ...MODULES.map((def) => [def.id, def]),
]);

/** A fitting as the player reads it: its authored name, never its id. */
export function fittingName(defId) {
  return FITTING_BY_ID.get(defId)?.name || null;
}
const SHIP_BY_ID = new Map(SHIPS.map((def) => [def.id, def]));

function freezeDeep(value) {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    for (const item of value) freezeDeep(item);
  } else {
    for (const key of Object.keys(value)) freezeDeep(value[key]);
  }
  return Object.freeze(value);
}

export const DRAFT_CARD_KIND_VERB = 'verb';
export const DRAFT_CARD_KIND_NUMBER = 'number';
export const DRAFT_VERB_SHAPES = Object.freeze(['line_load', 'well', 'reel', 'ram', 'whip']);
export const DRAFT_VERB_CARD_MIN_RATIO = 2 / 3;
/** Verb-card copy that is still a number: faster, farther, longer, +15%. */
export const DRAFT_MAGNITUDE_SMELL = /\b(faster|farther|longer|heavier|bigger|more|wider)\b|\d+\s*%|\+\d/;

/**
 * The draft pool. `kind` is verb (changes how a verb plays) or number (a bigger gun / thicker
 * number). `shape` names the verb that changed — line load, well, reel, ram, whip — when it is
 * one of those. `blurb` is one line, never a +stat.
 */
export const SURVIVAL_DRAFT_OFFERS = freezeDeep([
  {
    id: 'throw', defId: 'wpn_concussion_cannon_m', verb: 'Throw',
    kind: DRAFT_CARD_KIND_VERB, shape: null,
    blurb: 'Throws a light hull into the wall — the wall gets the kill.',
  },
  {
    id: 'tag', defId: 'wpn_gravity_marker_s', verb: 'Tag',
    kind: DRAFT_CARD_KIND_VERB, shape: 'well',
    blurb: 'Marks a hull so the well pulls that one, not whoever is nearest.',
  },
  {
    id: 'bind', defId: 'wpn_momentum_sink_s', verb: 'Bind',
    kind: DRAFT_CARD_KIND_VERB, shape: null,
    blurb: 'Latches a hull to your frame. Where you go, it follows.',
  },
  {
    id: 'mine', defId: 'wpn_vector_mine_m', verb: 'Mine',
    kind: DRAFT_CARD_KIND_VERB, shape: null,
    blurb: 'A mine that shoves everything out of a lane, including you.',
  },
  {
    id: 'unsteer', defId: 'wpn_rcs_disruptor_m', verb: 'Unsteer',
    kind: DRAFT_CARD_KIND_VERB, shape: null,
    blurb: 'Takes a pilot\'s steering. It drifts and cannot hold a line.',
  },
  {
    id: 'scramble', defId: 'wpn_emp_disruptor_m', verb: 'Scramble',
    kind: DRAFT_CARD_KIND_VERB, shape: null,
    blurb: 'Couples through shields. Sensors and guns go dark first.',
  },
  {
    id: 'screen', defId: 'wpn_flak_turret_s', verb: 'Screen',
    kind: DRAFT_CARD_KIND_VERB, shape: null,
    blurb: 'A turret that answers incoming fire, not the hull that fired it.',
  },
  {
    id: 'seek', defId: 'wpn_missile_rack_m', verb: 'Seek',
    kind: DRAFT_CARD_KIND_VERB, shape: null,
    blurb: 'Guided shots that turn after a target you stopped pointing at.',
  },
  {
    id: 'pierce', defId: 'wpn_railgun_m', verb: 'Pierce',
    kind: DRAFT_CARD_KIND_NUMBER, shape: null,
    blurb: 'A flat slug that goes through armour rather than around it.',
  },
  {
    id: 'sustain', defId: 'wpn_beam_laser_m', verb: 'Sustain',
    kind: DRAFT_CARD_KIND_NUMBER, shape: null,
    blurb: 'A held beam. Damage while you keep the line.',
  },
  {
    id: 'burn', defId: 'wpn_plasma_cannon_m', verb: 'Burn',
    kind: DRAFT_CARD_KIND_NUMBER, shape: null,
    blurb: 'Slow plasma that leaves a hull cooking after the shot.',
  },
  {
    id: 'volume', defId: 'wpn_autocannon_m', verb: 'Volume',
    kind: DRAFT_CARD_KIND_NUMBER, shape: null,
    blurb: 'Heavy kinetic fire, arriving continuously.',
  },
  {
    id: 'cadence', defId: 'wpn_pulse_laser_m', verb: 'Cadence',
    kind: DRAFT_CARD_KIND_NUMBER, shape: null,
    blurb: 'A bigger energy repeater. Fast and cheap on heat.',
  },
  {
    id: 'sidearm', defId: 'wpn_autocannon_s', verb: 'Sidearm',
    kind: DRAFT_CARD_KIND_NUMBER, shape: null,
    blurb: 'A light kinetic repeater for a small hardpoint.',
  },
]);

export function draftCatalogFor(ruleset = SWARM_RULESET) {
  return ruleset === SWARM_RULESET
    ? SURVIVAL_DRAFT_OFFERS.concat(SWARM_DRAFT_OFFERS)
    : SURVIVAL_DRAFT_OFFERS.slice();
}

function isOneLineBlurb(blurb) {
  return typeof blurb === 'string'
    && blurb.length > 20
    && !blurb.includes('\n')
    && !/\d+\s*%/.test(blurb)
    && !/\+\d/.test(blurb);
}

/**
 * Combined catalog audit for PQ-175.02. Swarm pool is the live draft; arc-only is the weapon
 * slice. Verb cards must be at least two in three, and the five named shapes must be present.
 */
export function auditDraftCatalog(ruleset = SWARM_RULESET) {
  const cards = draftCatalogFor(ruleset);
  const verbCards = [];
  const numberCards = [];
  const issues = [];
  const shapes = new Set();
  for (const card of cards) {
    if (card.kind !== DRAFT_CARD_KIND_VERB && card.kind !== DRAFT_CARD_KIND_NUMBER) {
      issues.push(`${card.id} is missing kind`);
    }
    if (!isOneLineBlurb(card.blurb)) issues.push(`${card.id} blurb is not one clean line`);
    if (card.kind === DRAFT_CARD_KIND_VERB) {
      verbCards.push(card);
      if (typeof card.shape === 'string' && card.shape) shapes.add(card.shape);
      if (DRAFT_MAGNITUDE_SMELL.test(card.blurb || '')) {
        issues.push(`${card.id} verb card reads as a number`);
      }
    } else if (card.kind === DRAFT_CARD_KIND_NUMBER) {
      numberCards.push(card);
    }
  }
  for (const shape of DRAFT_VERB_SHAPES) {
    if (ruleset === SWARM_RULESET && !shapes.has(shape)) {
      issues.push(`missing verb shape ${shape}`);
    }
  }
  const verbRatio = cards.length ? verbCards.length / cards.length : 0;
  if (verbRatio + 1e-9 < DRAFT_VERB_CARD_MIN_RATIO) {
    issues.push(`verb ratio ${(verbRatio * 100).toFixed(1)}% is under 66%`);
  }
  return {
    ok: issues.length === 0,
    issues,
    total: cards.length,
    verbCount: verbCards.length,
    numberCount: numberCards.length,
    verbPercent: Math.round(verbRatio * 1000) / 10,
    verbRatio,
    shapes: [...shapes],
    verbCards,
    numberCards,
  };
}

/** Honest shape audit: verb cards must not read as +stat, and at most one in three is a number. */
export function auditDraftShapes(ruleset = SWARM_RULESET) {
  const audit = auditDraftCatalog(ruleset);
  const smelled = audit.verbCards
    .filter((card) => DRAFT_MAGNITUDE_SMELL.test(card.blurb || ''))
    .map((card) => card.id);
  return {
    ...audit,
    smelled,
    numberShare: audit.total ? audit.numberCount / audit.total : 0,
  };
}

/** Credits a re-roll costs before the same-draft multiplier — the fixed part of the price. */
export const SURVIVAL_REROLL_BASE_CREDITS = 6;
/** Credits the price rises per wave. Base + step*wave is 3/4 of that wave's authored purse. */
export const SURVIVAL_REROLL_WAVE_CREDITS = 3;

/**
 * What one more draw costs, right now.
 *
 * Priced against what a run actually earns, not against a feeling: wave W pays `8 + 4*W` and a
 * re-roll costs `6 + 3*W`, so the first re-roll of any draft is three quarters of the wave you
 * just cleared. The multiplier is the number of re-rolls already taken in THIS draft, so a second
 * look costs two waves' worth and a third costs three — a bank can buy depth, but never for free.
 */
export function rerollPrice(wave, rerollsTaken = 0) {
  const w = Number.isInteger(wave) && wave > 1 ? wave : 1;
  const n = Number.isInteger(rerollsTaken) && rerollsTaken > 0 ? rerollsTaken : 0;
  return (SURVIVAL_REROLL_BASE_CREDITS + SURVIVAL_REROLL_WAVE_CREDITS * w) * (n + 1);
}

/**
 * Deterministic stream for one draft ROUND. Pick history is mixed in, per review question 4, and
 * so is the re-roll count — a paid re-roll must be reproducible, not random.
 *
 * The round-0 label is left byte-identical to the pre-re-roll one on purpose: a run seed that
 * produced three particular cards before still produces them.
 */
export function draftStreamSeed(seed, wave, pickCount, rerollCount = 0) {
  const r = Number.isInteger(rerollCount) && rerollCount > 0 ? rerollCount : 0;
  const label = r > 0
    ? `survival-draft-v1|w${wave}|n${pickCount}|r${r}`
    : `survival-draft-v1|w${wave}|n${pickCount}`;
  let h = (seed >>> 0) ^ 0x85ebca6b;
  for (let i = 0; i < label.length; i++) {
    h = Math.imul(h ^ label.charCodeAt(i), 0x01000193);
  }
  return (h >>> 0) || 1;
}

function currentDefIds(fittings) {
  const out = new Set();
  if (!Array.isArray(fittings)) return out;
  for (const defId of fittings) if (typeof defId === 'string' && defId) out.add(defId);
  return out;
}

/**
 * Choose the slot this offer would land in: the first empty compatible slot, otherwise the
 * compatible slot holding the cheapest-tier weapon (the one the player loses least by replacing).
 */
function targetSlotFor(def, slots, fittings) {
  let replaceIndex = -1;
  let replaceTier = Infinity;
  for (let i = 0; i < slots.length; i++) {
    if (!fits(slots[i], def)) continue;
    const current = fittings[i];
    if (!current) return { slotIndex: i, replaces: null };
    if (current === def.id) continue; // never charge for replacing a gun with itself
    const currentDef = WEAPON_BY_ID.get(current);
    const tier = currentDef && Number.isFinite(currentDef.tier) ? currentDef.tier : 0;
    if (tier < replaceTier) {
      replaceTier = tier;
      replaceIndex = i;
    }
  }
  if (replaceIndex < 0) return null;
  return { slotIndex: replaceIndex, replaces: fittings[replaceIndex] };
}

function withinCapacity(hullId, fittings, slotIndex, defId) {
  const prospective = fittings.slice();
  prospective[slotIndex] = defId;
  const budget = outfitBudgetForFittings(hullId, prospective);
  return !budget || budget.fits;
}

/**
 * One round's three cards out of the eligible pool.
 *
 * Everything the draft has already shown sinks to the BACK of the shuffled pool, so a paid re-roll
 * spends its money on cards the player has not seen. When fewer than `count` unshown cards remain
 * the seen ones fill the tail — the surface always carries three choices rather than shrinking to
 * nothing, and the owner refuses to charge for a round that would change none of them.
 */
function drawRound(eligible, seen, seed, wave, pickCount, round, count, additionsFirst = false) {
  const pool = eligible.slice();
  const rng = mulberry32(draftStreamSeed(seed, wave, pickCount, round));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  // AN UPGRADE ADDS BEFORE IT SWAPS.
  //
  // A card that fills an EMPTY slot is a straight gain; a card that replaces something is a
  // sideways trade. The arc mixes them freely, which is right when a draft comes after every wave
  // and the run is thirty waves long. In a swarm run there are only a handful of drafts and the
  // hull starts with empty utility, shield and engine slots, so an unbiased shuffle would spend
  // the early ones offering three ways to trade away a gun the player just chose. While anything
  // is still empty, the empties lead — the swap cards are still there behind them when there is
  // nothing left to fill.
  const ordered = additionsFirst
    ? pool.filter((e) => e.replaces == null).concat(pool.filter((e) => e.replaces != null))
    : pool;
  if (seen.size === 0) return ordered.slice(0, count);
  const fresh = [];
  const repeats = [];
  for (const entry of ordered) (seen.has(entry.id) ? repeats : fresh).push(entry);
  return fresh.concat(repeats).slice(0, count);
}

/**
 * Three seeded offers for one draft.
 *
 * Returns { ok:false, reason } rather than throwing, and { ok:true, offers:[] } is a legal result
 * when nothing in the pool can legally land on this hull — the caller must still resolve the draft
 * so the run never stalls waiting for a pick that cannot exist.
 *
 * `rerollCount` selects which paid round to return. It is a pure function of the inputs: round N
 * is derived by replaying rounds 0..N, so the same seed, pick history and re-roll count always
 * land on the same three cards.
 */
function swarmOfferBlurb(def, authored) {
  const card = typeof authored === 'string' ? authored.trim() : '';
  if (card.length >= 12) return card;
  return swarmFightReason(def) || card;
}

export function offerDraft(input) {
  try {
    return offerDraftInner(input);
  } catch {
    return { ok: false, reason: 'invalid_input', offers: [], rerollCount: 0, eligibleCount: 0 };
  }
}

function offerDraftInner(input) {
  const src = input && typeof input === 'object' ? input : {};
  const seed = Number.isInteger(src.seed) ? src.seed : 0;
  const wave = Number.isInteger(src.wave) ? src.wave : 0;
  const pickCount = Number.isInteger(src.pickCount) && src.pickCount > 0 ? src.pickCount : 0;
  const rerollCount = Number.isInteger(src.rerollCount) && src.rerollCount > 0 ? src.rerollCount : 0;
  const count = Number.isInteger(src.count) && src.count > 0 ? src.count : SURVIVAL_DRAFT_CHOICES;
  const hullId = typeof src.hullId === 'string' ? src.hullId : null;
  const shipDef = hullId ? SHIP_BY_ID.get(hullId) : null;
  if (!shipDef) {
    return { ok: false, reason: 'unknown_hull', offers: [], rerollCount, eligibleCount: 0 };
  }
  const slots = buildSlotList(shipDef);

  const fittings = Array.isArray(src.fittings) ? src.fittings.slice() : [];
  while (fittings.length < slots.length) fittings.push(null);
  const owned = currentDefIds(fittings);

  // THE SWARM POOL IS THE WHOLE SHELF. The arc's fourteen weapons fill a three-slot hull in three
  // picks; an endless run needs somewhere to keep growing, so it also draws from the attack-trait
  // and support modules that land in the utility, shield and engine slots the weapon pool can
  // never reach — and past the authored set, every purchasable fitting in the game rides the
  // generated catalog, because a sandbox where half the shelf is invisible is not a sandbox.
  // `fits` still decides where a card can land, so a hull without those slots simply
  // never sees those cards.
  const authoredPool = src.ruleset === SWARM_RULESET
    ? SURVIVAL_DRAFT_OFFERS.concat(SWARM_DRAFT_OFFERS)
    : SURVIVAL_DRAFT_OFFERS;
  // S11 — `pool: 'authored'` deals only the written verb/number cards; the generated catalog
  // stays stocked for the same input without the option, so its draw is byte-identical.
  const pool = src.ruleset === SWARM_RULESET && src.pool !== 'authored'
    ? authoredPool.concat(swarmCatalogOffers(new Set(authoredPool.map((offer) => offer.defId))))
    : authoredPool;

  const excluded = new Set(Array.isArray(src.excludeDefIds) ? src.excludeDefIds : []);
  const eligible = [];
  for (const offer of pool) {
    if (excluded.has(offer.defId)) continue;
    const def = FITTING_BY_ID.get(offer.defId);
    if (!def) continue;
    // Authored cards can carry a debut wave (FB-021): a card is not on the shelf before its
    // `fromWave`, the same gate the swarm enemy roster uses. Generated catalog rows are
    // wave-agnostic and carry no gate.
    if (Number.isInteger(offer.fromWave) && wave < offer.fromWave) continue;
    if (src.ruleset === SWARM_RULESET && !isSwarmRelevantDef(def)) continue;
    // Row 489 (W-2 2026-12-06): a Line head earned between runs (`lineGate`) is a meta reward,
    // never a free draft card. Line heads fit an S bay now, so without this the gated heads
    // would leak onto every Swarm shelf. The draft stays a pure function of its input: it
    // does not read the meta ledger, so an earned head is bought at the counter, not drafted.
    if (def.lineGate) continue;
    // Swarm can build a battery of a favourite gun. Gauntlet keeps its variety-focused draft;
    // support modules remain distinct choices instead of stacking the same passive repeatedly.
    const duplicateGun = src.ruleset === SWARM_RULESET && def.slotType === 'weapon';
    if (owned.has(offer.defId) && !duplicateGun) continue;
    const target = targetSlotFor(def, slots, fittings);
    if (!target) continue;
    if (!withinCapacity(hullId, fittings, target.slotIndex, offer.defId)) continue;
    eligible.push({
      id: offer.id,
      defId: offer.defId,
      name: def.name,
      verb: offer.verb,
      blurb: src.ruleset === SWARM_RULESET ? swarmOfferBlurb(def, offer.blurb) : offer.blurb,
      kind: offer.kind,
      shape: offer.shape || null,
      // The shelf the card browses under; the screen filters on this instead of re-deriving
      // categories from defId prefixes, so a generated row files itself correctly.
      category: offer.category || swarmCategoryFor(def),
      catalog: offer.catalog === true,
      fromWave: Number.isInteger(offer.fromWave) ? offer.fromWave : null,
      slotIndex: target.slotIndex,
      replaces: target.replaces,
    });
  }

  // Seeded Fisher-Yates over the eligible set, then take the head. Deterministic in the eligible
  // ORDER (catalog order), not in iteration accidents. Round 0 is the free draw; each paid round
  // re-shuffles the same pool and pushes everything already shown to the back.
  const seen = new Set();
  const additionsFirst = src.ruleset === SWARM_RULESET;
  let offers = [];
  for (let round = 0; round <= rerollCount; round++) {
    offers = drawRound(eligible, seen, seed, wave, pickCount, round, count, additionsFirst);
    for (const entry of offers) seen.add(entry.id);
  }
  return { ok: true, reason: null, offers, rerollCount, eligibleCount: eligible.length };
}
