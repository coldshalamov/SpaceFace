// SWARM-06 — the crossover ledger (SWARM_ARCADE §8). What a Swarm run earns, an Adventure
// shipyard may sell.
//
//   * THE LEDGER is a slice of the Crucible profile: `profile.crossover.earned` maps a catalog
//     id to the run that proved it. Adventure READS it; it never writes Swarm progress, and
//     Swarm never writes an Adventure save. survivalRecords owns the bag's persistence and
//     registers the read port below, so systems that cannot import it (ships.js sits upstream
//     of survivalMutators → survivalRecords) still answer "earned?" off the one bag.
//
//   * THE FIRST ENTRY is the Saucer: earnable ONLY in Swarm — the Adventure research route is
//     retired (§11 decision 3) — and the earn is the Zone 3 boss: the wave-30 champion falls
//     inside the run's cleared span. Once the ledger carries it, Adventure shipyards sell the
//     hull like any other earned line. Credits never cross.
//
//   * THE SECOND ENTRY is the Yard Chit: the Zone 2 boss (wave 20) proves a pilot every
//     Adventure berth can read off the same ledger. The chit is a credential, not a credit
//     transfer — a docked yard's service rate (economy.serviceUnitCr, repair and refuel, the
//     one number quote and charge share) comes down the row's tenth on top of whatever
//     standing already earns. Off-station work never sees it.
//
// Pure frozen data + pure functions. No bus, no RNG, no DOM.

import { WEAPONS } from './weapons.js';
import { SHIPS } from './ships.js';

export const SWARM_SAUCER_EARN_WAVE = 30;
export const SWARM_YARD_CHIT_EARN_WAVE = 20;
export const SWARM_YARD_CHIT_SERVICE_DISCOUNT = 0.10;

export const SWARM_CROSSOVER_CATALOG = Object.freeze([
  Object.freeze({
    id: 'hull:ship_saucer',
    kind: 'hull',
    defId: 'ship_saucer',
    name: 'Saucer',
    earnWave: SWARM_SAUCER_EARN_WAVE,
    blurb: 'Fell the Zone 3 boss — the disc answers at any Adventure shipyard.',
  }),
  Object.freeze({
    id: 'permit:yard_chit',
    kind: 'permit',
    name: 'Yard Chit',
    earnWave: SWARM_YARD_CHIT_EARN_WAVE,
    serviceDiscount: SWARM_YARD_CHIT_SERVICE_DISCOUNT,
    blurb: 'Fell the Zone 2 boss — docked yards take a tenth off the service rate for the pilot who proved it.',
  }),
]);

const CROSSOVER_BY_ID = new Map(SWARM_CROSSOVER_CATALOG.map((row) => [row.id, row]));

export function emptyCrossover() {
  return { earned: {}, seenWeapons: {}, seenHulls: {} };
}

const WEAPON_IDS = new Set(WEAPONS.map((w) => w.id));
const WEAPON_BY_ID = new Map(WEAPONS.map((w) => [w.id, w]));
const HULL_IDS = new Set(SHIPS.map((h) => h.id || h.defId));
const HULL_BY_ID = new Map(SHIPS.map((h) => [h.id || h.defId, h]));

function migrateSeenBag(raw, validIds) {
  const out = {};
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  for (const [id, row] of Object.entries(src)) {
    if (!validIds.has(id)) continue;
    const rec = row && typeof row === 'object' ? row : {};
    out[id] = {
      firstWave: Number.isInteger(rec.firstWave) && rec.firstWave > 0 ? rec.firstWave : null,
      bestWave: Number.isInteger(rec.bestWave) && rec.bestWave > 0 ? rec.bestWave : null,
      seenAt: typeof rec.seenAt === 'string' && rec.seenAt ? rec.seenAt : null,
    };
  }
  return out;
}

/** The migrated ledger slice: only catalog ids, only honest stamps. */
export function migrateCrossover(raw) {
  const out = emptyCrossover();
  const earned = raw && typeof raw === 'object' && raw.earned && typeof raw.earned === 'object'
    && !Array.isArray(raw.earned)
    ? raw.earned : {};
  for (const [id, row] of Object.entries(earned)) {
    const entry = CROSSOVER_BY_ID.get(id);
    if (!entry) continue;
    const rec = row && typeof row === 'object' ? row : {};
    out.earned[id] = {
      wave: Number.isInteger(rec.wave) && rec.wave > 0 ? rec.wave : null,
      at: typeof rec.at === 'string' && rec.at ? rec.at : null,
    };
  }
  out.seenWeapons = migrateSeenBag(raw && raw.seenWeapons, WEAPON_IDS);
  out.seenHulls = migrateSeenBag(raw && raw.seenHulls, HULL_IDS);
  return out;
}

/**
 * The Shop Window ledger (W4-2): everything a Swarm run has put in the pilot's hands is
 * recorded — not earned, SEEN — so the window can answer "where does Adventure sell this?"
 * Pure: unknown ids drop, first wave keeps the earliest sighting, best wave the deepest.
 */
export function recordSwarmDiscovery(crossover, { weaponIds = [], hullId = null, wave = 1, at = null } = {}) {
  const next = migrateCrossover(crossover);
  const freshWeapons = [];
  const freshHulls = [];
  const w = Number.isInteger(wave) && wave > 0 ? wave : 1;
  const stamp = typeof at === 'string' && at ? at : null;
  const record = (bag, id, fresh) => {
    const prev = next[bag][id];
    if (!prev) {
      next[bag][id] = { firstWave: w, bestWave: w, seenAt: stamp };
      fresh.push(id);
      return;
    }
    next[bag][id] = {
      firstWave: prev.firstWave != null ? Math.min(prev.firstWave, w) : w,
      bestWave: prev.bestWave != null ? Math.max(prev.bestWave, w) : w,
      seenAt: prev.seenAt || stamp,
    };
  };
  for (const id of Array.isArray(weaponIds) ? weaponIds : []) {
    if (typeof id === 'string' && WEAPON_IDS.has(id)) record('seenWeapons', id, freshWeapons);
  }
  if (typeof hullId === 'string' && HULL_IDS.has(hullId)) record('seenHulls', hullId, freshHulls);
  return { crossover: next, freshWeapons, freshHulls };
}

/** One crisp Adventure line for a weapon the Swarm run put in the pilot's hands. */
export function adventureSourceClueForWeapon(weaponId) {
  if (weaponId === 'wpn_tumbler_m') return 'Prototype vault heist in Sedna Dark';
  const def = WEAPON_BY_ID.get(weaponId);
  if (!def) return null;
  if (def.salvageOnly) return 'Salvage find in Adventure wrecks';
  const price = Number(def.price);
  if (price > 0) return `Sold at Adventure shipyards (${price.toLocaleString('en-US')} cr)`;
  return 'Earned on Adventure contracts';
}

/** One crisp Adventure line for a hull the Swarm run put the pilot inside. */
export function adventureSourceClueForHull(hullId) {
  if (hullId === 'ship_saucer') return 'Clear Swarm Round 30, then buy at any Adventure shipyard';
  const def = HULL_BY_ID.get(hullId);
  if (!def) return null;
  const price = Number(def.price);
  if (price > 0) return `Sold at Adventure shipyards (${price.toLocaleString('en-US')} cr)`;
  return 'Earned in Adventure';
}

/** The sorted window rows: everything seen, with its Adventure clue. */
export function swarmShopWindowEntries(crossover) {
  const bag = migrateCrossover(crossover);
  const out = [];
  for (const [defId, rec] of Object.entries(bag.seenWeapons)) {
    const def = WEAPON_BY_ID.get(defId);
    out.push({
      kind: 'weapon', defId,
      name: (def && def.name) || defId,
      clue: adventureSourceClueForWeapon(defId),
      firstWave: rec.firstWave, bestWave: rec.bestWave,
    });
  }
  for (const [defId, rec] of Object.entries(bag.seenHulls)) {
    const def = HULL_BY_ID.get(defId);
    out.push({
      kind: 'hull', defId,
      name: (def && def.name) || defId,
      clue: adventureSourceClueForHull(defId),
      firstWave: rec.firstWave, bestWave: rec.bestWave,
    });
  }
  out.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind.localeCompare(b.kind)));
  return out;
}

/**
 * The earn facts a settled run supplies. The boss of Zone 3 sits on wave 30 (the ten-round
 * zones the ladder names are the same rounds the run counts), so the clause is the SPAN:
 * the run must have started at or before wave 30 and finished wave 30 clear. A checkpoint
 * start at Round 21 that kills the Zone 3 boss honestly earns — it fought the fight. A run
 * that opened at Round 31 never met that boss. Practice runs earn nothing.
 */
export function crossoverFactsFor(result = {}) {
  const src = result && typeof result === 'object' ? result : {};
  const ruleset = src.ruleset || (src.recordRules && src.recordRules.mode) || null;
  const startWave = Number.isInteger(src.startWave) && src.startWave > 0 ? src.startWave : 1;
  const lastCleared = startWave + (Number.isInteger(src.wavesCleared) ? src.wavesCleared : 0) - 1;
  // Practice reads two ways: a bare flag on a raw result, or the record-mode a settled compact
  // already folded the flag into. Either way the ledger stays shut.
  const practice = src.practice === true
    || (src.recordRules && src.recordRules.mode === 'practice');
  return { ruleset, practice, startWave, lastClearedWave: lastCleared };
}

export function crossoverEarnedByRun(facts = {}) {
  if (facts.ruleset !== 'swarm' || facts.practice === true) return [];
  return SWARM_CROSSOVER_CATALOG.filter((entry) => (
    Number.isInteger(entry.earnWave)
    && facts.startWave <= entry.earnWave
    && facts.lastClearedWave >= entry.earnWave
  ));
}

/**
 * Apply a finished run to the ledger. Pure: returns the next slice plus the catalog rows the
 * run earned for the first time (already-earned ids never re-fire).
 */
export function applyCrossoverResult(crossover, facts = {}) {
  const next = migrateCrossover(crossover);
  const fresh = [];
  for (const entry of crossoverEarnedByRun(facts)) {
    if (next.earned[entry.id]) continue;
    next.earned[entry.id] = {
      wave: Number.isInteger(facts.lastClearedWave) ? facts.lastClearedWave : null,
      at: typeof facts.at === 'string' ? facts.at : null,
    };
    fresh.push(entry);
  }
  return { crossover: next, earned: fresh };
}

/** The hull defIds the ledger has proven, for the run's manifest and the shipyard gate. */
export function crossoverHullIds(crossover) {
  const bag = migrateCrossover(crossover);
  const out = [];
  for (const id of Object.keys(bag.earned)) {
    const entry = CROSSOVER_BY_ID.get(id);
    if (entry && entry.kind === 'hull' && typeof entry.defId === 'string') out.push(entry.defId);
  }
  return out;
}

/* ---------------------------------------------------------------------------------------------- */
/* The read port. survivalRecords — the bag's owner — registers the live profile read at module  */
/* load. Any other caller (the shipyard's buy gate) answers off the same ledger without an        */
/* import cycle. A missing reader is the empty ledger, never a guessed earn.                      */
/* ---------------------------------------------------------------------------------------------- */

let _crossoverReader = null;

export function registerCrossoverReader(fn) {
  _crossoverReader = typeof fn === 'function' ? fn : null;
}

/** Live earned catalog ids (hull:ship_saucer, …) from the profile owner's own read. */
export function swarmEarnedCrossoverIds() {
  let profile = null;
  try { profile = _crossoverReader ? _crossoverReader() : null; } catch { profile = null; }
  const bag = migrateCrossover(profile && profile.crossover);
  return Object.keys(bag.earned);
}

/** Is this catalog row earned right now? */
export function swarmCrossoverEarned(crossoverId) {
  return swarmEarnedCrossoverIds().includes(crossoverId);
}

/**
 * The ship-defIds the ledger has proven — the gate ships.js reads when a hull asks
 * `swarmEarned`, and the flyable list the Hangar applies at run start.
 */
export function swarmEarnedHullDefIds() {
  const ids = swarmEarnedCrossoverIds();
  const out = [];
  for (const id of ids) {
    const entry = CROSSOVER_BY_ID.get(id);
    if (entry && entry.kind === 'hull' && typeof entry.defId === 'string') out.push(entry.defId);
  }
  return out;
}

/**
 * The docked-service discount the proven permits pay — the largest `serviceDiscount` among
 * earned permit rows, or 0 when the ledger carries none. economy.serviceUnitCr multiplies
 * the docked unit rate by (1 - this); no reader and no earn both answer 0, never a guess.
 */
export function swarmCrossoverServiceDiscount() {
  let best = 0;
  for (const id of swarmEarnedCrossoverIds()) {
    const entry = CROSSOVER_BY_ID.get(id);
    if (entry && entry.kind === 'permit' && Number.isFinite(entry.serviceDiscount)) {
      best = Math.max(best, entry.serviceDiscount);
    }
  }
  return best;
}
