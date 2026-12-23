// SWARM-06 — the crossover ledger (SWARM_ARCADE §8). What a Swarm run earns, an Adventure
// shipyard may sell.
//
//   * THE LEDGER is a slice of the Crucible profile: `profile.crossover.earned` maps a catalog
//     id to the run that proved it. Adventure READS it; it never writes Swarm progress, and
//     Swarm never writes an Adventure save. survivalRecords owns the bag's persistence and
//     registers the read port below, so systems that cannot import it (ships.js sits upstream
//     of survivalMutators → survivalRecords) still answer "earned?" off the one bag.
//
//   * THE FIRST ENTRY is the Saucer. Clearing Round 10 in Swarm earns the hull. The Adventure
//     research route is retired (§11 decision 3). Once the ledger carries it, Adventure
//     shipyards issue one free hull per profile. Credits never cross.
//
//   * THE SECOND ENTRY is the Yard Chit. Clearing Round 20 in Swarm earns a credential
//     that every Adventure berth can read from the same ledger. Docked yards take a tenth
//     off the service rate (economy.serviceUnitCr, shared by repair and refuel quotes and
//     charges) on top of any standing discount. Off-station work never sees it.
//
//   * THE MILESTONE BLUEPRINTS (fh2-feel-swarm-curve-29): reaching a round in Swarm stocks
//     one named Adventure fitting at Helios Shipworks earlier than its Adventure route
//     opens it — Round 10 stocks Bounce rank 1 (Bank Shot), Round 20 Flame rank 1
//     (Incendiary Payload), Round 30 Strong Mind rank 1. Every fitting keeps its
//     Adventure-only path (the first-ticket shelf, research, the Pilot Tree); the
//     milestone only moves the shelf earlier. Earning writes the ledger only — no stat
//     is granted outside the run, and the fitting still costs its shelf price to buy.
//
// Pure frozen data + pure functions. No bus, no RNG, no DOM.

import { WEAPONS } from './weapons.js';
import { SHIPS } from './ships.js';
import { SWARM_RANK_TRAITS, SWARM_RANK_BOUNCE_ID, SWARM_RANK_FLAME_ID, SWARM_RANK_MIND_ID } from './swarmRanks.js';

export const SWARM_SAUCER_EARN_WAVE = 10;
export const SWARM_YARD_CHIT_EARN_WAVE = 20;
export const SWARM_YARD_CHIT_SERVICE_DISCOUNT = 0.10;

/**
 * The milestone blueprints (fh2-feel-swarm-curve-29): one fitting per milestone round,
 * stocked at Helios Shipworks once a Swarm run's cleared span covers the round. The
 * input is the round reached — never GOD_RANK_TOTAL. `fittingId` is the Adventure def
 * the shelf sells (a module rig, or Strong Mind's Pilot Tree node id, whose Adventure
 * purchase is the pilot point spent on that node).
 */
export const SWARM_MILESTONE_BLUEPRINTS = Object.freeze([
  Object.freeze({
    id: 'blueprint:bank_shot',
    kind: 'fitting',
    round: 10,
    earnWave: 10,
    primitiveId: SWARM_RANK_BOUNCE_ID,
    primitive: 'Bounce',
    rank: 1,
    fittingId: 'mod_bank_shot',
    name: 'Bank Shot',
    stationId: 'station_helios',
    blurb: 'Reached Round 10 in Swarm — Bank Shot, Bounce rank 1, is stocked at Helios Shipworks.',
  }),
  Object.freeze({
    id: 'blueprint:incendiary_payload',
    kind: 'fitting',
    round: 20,
    earnWave: 20,
    primitiveId: SWARM_RANK_FLAME_ID,
    primitive: 'Flame',
    rank: 1,
    fittingId: 'mod_incendiary_payload',
    name: 'Incendiary Payload',
    stationId: 'station_helios',
    blurb: 'Reached Round 20 in Swarm — Incendiary Payload, Flame rank 1, is stocked at Helios Shipworks.',
  }),
  Object.freeze({
    id: 'blueprint:strong_mind',
    kind: 'fitting',
    round: 30,
    earnWave: 30,
    primitiveId: SWARM_RANK_MIND_ID,
    primitive: 'Strong Mind',
    rank: 1,
    fittingId: 'conjurer_strong_mind',
    name: 'Strong Mind',
    stationId: 'station_helios',
    blurb: 'Reached Round 30 in Swarm — Strong Mind rank 1 is proven.',
  }),
]);

export const SWARM_CROSSOVER_CATALOG = Object.freeze([
  Object.freeze({
    id: 'hull:ship_saucer',
    kind: 'hull',
    defId: 'ship_saucer',
    name: 'Saucer',
    earnWave: SWARM_SAUCER_EARN_WAVE,
    blurb: 'Clear Round 10 in Swarm. First hull free in Adventure.',
  }),
  Object.freeze({
    id: 'permit:yard_chit',
    kind: 'permit',
    name: 'Yard Chit',
    earnWave: SWARM_YARD_CHIT_EARN_WAVE,
    serviceDiscount: SWARM_YARD_CHIT_SERVICE_DISCOUNT,
    blurb: 'Clear Round 20 in Swarm — docked yards take a tenth off the service rate for the pilot who proved it.',
  }),
  ...SWARM_MILESTONE_BLUEPRINTS,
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
  for (const key of ['saucerOffered', 'saucerFlown', 'saucerClaimed']) {
    if (raw?.[key] === true) out[key] = true;
  }
  out.seenWeapons = migrateSeenBag(raw && raw.seenWeapons, WEAPON_IDS);
  out.seenHulls = migrateSeenBag(raw && raw.seenHulls, HULL_IDS);
  // Optional on older profiles. A discovery is a shopping lead, never an earned blueprint.
  const seen = Array.isArray(raw?.seenRanks) ? raw.seenRanks.filter(id => Object.hasOwn(SWARM_RANK_TRAITS, id)) : [];
  if (seen.length) {
    out.seenRanks = [...new Set(seen)];
    out.wantedRank = seen.includes(raw.wantedRank) ? raw.wantedRank : null;
  }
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
  if (hullId === 'ship_saucer') return 'Clear Round 10 in Swarm. First hull free in Adventure.';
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
  const hidden = !saucerRevealed(bag);
  for (const [defId, rec] of Object.entries(bag.seenWeapons)) {
    if (hidden && defId.startsWith('wpn_saucer_')) continue;
    const def = WEAPON_BY_ID.get(defId);
    out.push({
      kind: 'weapon', defId,
      name: (def && def.name) || defId,
      clue: adventureSourceClueForWeapon(defId),
      firstWave: rec.firstWave, bestWave: rec.bestWave,
    });
  }
  for (const [defId, rec] of Object.entries(bag.seenHulls)) {
    if (hidden && defId === 'ship_saucer') continue;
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
 * A settled Swarm run earns each reward whose round it cleared. A checkpoint start at
 * Round 21 skips both the Saucer and the Yard Chit.
 * A run starting at Round 31 skips both. Practice runs earn nothing.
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

export function saucerRevealed(bag) {
  return !!bag?.earned?.['hull:ship_saucer'] || bag?.saucerFlown === true;
}

export function saucerFlightAvailable(profile) {
  const bag = profile?.crossover;
  return bag?.saucerOffered === true && !saucerRevealed(bag);
}

// Old histories carry the cleared span. Entering a round alone never qualifies.
export function recoverSaucerProgress(bag, row) {
  const facts = crossoverFactsFor(row);
  if (facts.ruleset !== 'swarm' || facts.practice || row.circuit || row.recordRules?.circuit
    || row.recordRules?.mode === 'swarm_circuit') return;
  const last = Number.isInteger(row.lastRoundCleared) ? row.lastRoundCleared : facts.lastClearedWave;
  if (facts.startWave <= 5 && last >= 5) bag.saucerOffered = true;
  if (facts.startWave <= SWARM_SAUCER_EARN_WAVE && last >= SWARM_SAUCER_EARN_WAVE) {
    bag.earned['hull:ship_saucer'] ??= { wave: last, at: row.recordedAt || null };
  }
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
let _claimSaucer = null;

export function claimFirstSaucer() {
  return _claimSaucer?.() === true;
}

export function registerCrossoverReader(fn, claimSaucer) {
  if (claimSaucer) _claimSaucer = claimSaucer;
  _crossoverReader = typeof fn === 'function' ? fn : null;
}

/** Live earned catalog ids (hull:ship_saucer, …) from the profile owner's own read. */
export function swarmRigLedger() {
  let profile = null;
  try { profile = _crossoverReader ? _crossoverReader() : null; } catch { profile = null; }
  return migrateCrossover(profile?.crossover);
}

export function swarmEarnedCrossoverIds() {
  return Object.keys(swarmRigLedger().earned);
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

const MILESTONE_BY_FITTING = new Map(SWARM_MILESTONE_BLUEPRINTS.map((row) => [row.fittingId, row]));

/**
 * Where Adventure sells the fitting behind a witnessed rank, off a resolveAdventureRankRoute
 * row. Both doors word their lead from this. The catalogs are passed in: pilotAdventure
 * imports this module, so it cannot import them back. `rig` is the part that shelf sells, so
 * name and price match the counter. Null for a rank no fitting carries. Reads only.
 */
export function adventureRigLead(route, { modules, stations, techName }) {
  if (!route || route.swarmOnly) return null;
  const { hourOne, milestone, traitId } = route;
  const stationId = hourOne?.stationId ?? milestone?.stationId ?? null;
  const carries = (def) => def.id === traitId || !!def.attackTraits?.includes(traitId);
  const rig = (hourOne && modules.find((def) => carries(def) && def.shopOffers?.[stationId]))
    || modules.find((def) => def.id === route.rigId);
  if (!rig) return null;
  const station = stationId ? stations.get(stationId) : null;
  const research = route.routes.find((row) => row.kind === 'research');
  const gate = milestone?.earned ? `stocked now for clearing Round ${milestone.round}`
    : hourOne ? (hourOne.open ? 'on the shelf now' : 'after your first ticket')
      : research ? `Research ${techName(research.techId)}` : null;
  return {
    rig,
    stationId: station ? stationId : null,
    seller: station ? `${station.name.replace(/ Station$/, '')} Shipworks` : null,
    price: hourOne ? hourOne.price : rig.price,
    gate,
  };
}

/** The blueprints whose round a best round reached has covered, in milestone order. */
export function swarmMilestoneBlueprintsForBestRound(bestRound) {
  const round = Number.isInteger(bestRound) && bestRound > 0 ? bestRound : 0;
  return SWARM_MILESTONE_BLUEPRINTS.filter((row) => row.round <= round);
}

/**
 * Is this fitting stocked at `stationId` (Helios by default in the table) by a proven
 * milestone? The one read the Shipworks counter's stationShopOffer makes, so the
 * milestone moves the shelf earlier without touching the Adventure purchase routes.
 * No reader, no earn, no stock — never a guess.
 */
export function swarmMilestoneFittingStocked(fittingId, stationId = null) {
  const row = MILESTONE_BY_FITTING.get(fittingId);
  if (!row) return false;
  if (stationId && row.stationId !== stationId) return false;
  return swarmCrossoverEarned(row.id);
}
