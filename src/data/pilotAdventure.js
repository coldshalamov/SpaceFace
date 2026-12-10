// Adventure's Pilot Tree record and level curve (progression lead 2026-11-20). Pure: no bus, no
// state writes, no RNG. The writer is runSession (handlers for pilot:xpEarned, pilot:nodeRequested
// and pilot:respecRequested); every effect site reads the record through pilotTree.js's
// activePilotRecord, which resolves state.player.pilot whenever no Swarm run is live.
//
// The curve (06 §2.3): about 10 points by hour 3, 25 by hour 15, 40 by hour 40. XP arrives from the
// world lead's sources (src/world/adventureXp.js — kills, jobs, hauls, mining, sales, discoveries),
// which pay roughly 1,000 XP an hour early on and a little more later. Point n costs
// BASE + STEP × (n − 1) XP, so the cumulative cost of n points is
//   BASE·n + STEP·n(n−1)/2  →  10 points ≈ 3,700 XP · 25 ≈ 20,500 · 40 ≈ 50,800.
// A level is one point: level 1 holds none, level 11 holds ten.

import {
  SWARM_RANK_BOUNCE_ID, SWARM_RANK_FLAME_ID, SWARM_RANK_KNOCK_ID, SWARM_RANK_PIERCE_ID,
  SWARM_RANK_SHOT_ID, SWARM_RANK_TRAITS, SWARM_RANK_WIDE_ID, SWARM_RANK_LONG_REEL_ID,
  swarmRankCapFor, swarmRankCardIds,
} from './swarmRanks.js';

export const ADVENTURE_XP_POINT_BASE = 100;
export const ADVENTURE_XP_POINT_STEP = 60;
/** A single award never moves more than this (a bad caller shows up as a small award, not a jump). */
export const ADVENTURE_XP_AWARD_CAP = 1000;
/** Respec at a station: a flat fee plus a price per point refunded (credits). */
export const ADVENTURE_RESPEC_BASE_CR = 2000;
export const ADVENTURE_RESPEC_PER_POINT_CR = 400;

export const ADVENTURE_PILOT_SCHEMA = 1;

/**
 * The fitted record (fh2-feel-swarm-curve-27): the ranked primitives this pilot has persistently
 * bought and fitted in Adventure, as `{primitiveId: rank}` beside the tree nodes. Swarm drafts the
 * same primitives per run (src/data/swarmRanks.js); Adventure buys and fits them for good, so the
 * attack compiler and the knockback / reel / mind readers below count node picks and fitted ranks
 * through the one cap table. A Swarm run record never carries this key, so nothing leaks between
 * the doors.
 */

/** Old Adventure single-use nodes, moved onto fitted ranks (rank = the node's old promise). */
export const ADVENTURE_FITTED_LEGACY_NODES = Object.freeze({
  gunner_ricochet: Object.freeze([SWARM_RANK_BOUNCE_ID, 1]),
  bruiser_heavy_slugs: Object.freeze([SWARM_RANK_KNOCK_ID, 1]),
  // The node promised +50% reach and +2 boxes: two ranked steps each, the same numbers.
  rigger_long_reel: Object.freeze([SWARM_RANK_LONG_REEL_ID, 2]),
  conjurer_wide_mind: Object.freeze([SWARM_RANK_WIDE_ID, 2]),
});

/** Old ship trait fittings, converted to fitted ranks (Twin/Triad carry the rank-2 rig). */
export const ADVENTURE_FITTED_LEGACY_TRAITS = Object.freeze({
  mod_twin_mount: Object.freeze([SWARM_RANK_SHOT_ID, 2]),
  mod_triad_mount: Object.freeze([SWARM_RANK_SHOT_ID, 2]),
  mod_bank_shot: Object.freeze([SWARM_RANK_BOUNCE_ID, 1]),
  mod_piercing_core: Object.freeze([SWARM_RANK_PIERCE_ID, 1]),
  mod_incendiary_payload: Object.freeze([SWARM_RANK_FLAME_ID, 1]),
});

/** A fitted record made safe: only known primitives, positive integer ranks at their caps. */
export function normalizeAdventureFitted(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const id of swarmRankCardIds()) {
    const rank = raw[id];
    if (Number.isInteger(rank) && rank > 0) out[id] = Math.min(swarmRankCapFor(id), rank);
  }
  return out;
}

/** Fitted rank of one primitive in a pilot record (0 for a Swarm run record or a missing key). */
export function adventureFittedRank(pilot, primitiveId) {
  const rank = pilot && pilot.fitted && typeof pilot.fitted === 'object' ? pilot.fitted[primitiveId] : 0;
  if (!Number.isInteger(rank) || rank <= 0) return 0;
  return Math.min(swarmRankCapFor(primitiveId), rank);
}

/**
 * The attack-trait stacks an Adventure pilot's fitted primitives feed the shared compiler, in the
 * same `[traitId, rank]` shape `swarmRankAttackStacks` returns for a Swarm run.
 */
export function adventureFittedAttackStacks(pilot) {
  const out = [];
  for (const [cardId, traitId] of Object.entries(SWARM_RANK_TRAITS)) {
    const rank = adventureFittedRank(pilot, cardId);
    if (rank > 0) out.push([traitId, rank]);
  }
  return out;
}

/**
 * The fitted record a pre-v30 pilot record converts to: its own fitted ranks, max-folded with the
 * ranks its legacy single-use nodes and its active ship's trait fittings already granted. Pure;
 * the v29→v30 migration calls this, then drops the legacy nodes (their points stay spent).
 */
export function fittedFromLegacyAdventure(pilot, fittings) {
  const out = normalizeAdventureFitted(pilot && pilot.fitted);
  const fold = (row) => {
    if (!row) return;
    const [primitiveId, rank] = row;
    out[primitiveId] = Math.min(swarmRankCapFor(primitiveId), Math.max(out[primitiveId] || 0, rank));
  };
  const nodes = pilot && Array.isArray(pilot.nodes) ? pilot.nodes : [];
  for (const id of nodes) fold(ADVENTURE_FITTED_LEGACY_NODES[id]);
  if (Array.isArray(fittings)) {
    for (const id of fittings) fold(ADVENTURE_FITTED_LEGACY_TRAITS[id]);
  }
  return normalizeAdventureFitted(out);
}

// Helios stocks one rank-one rig from first dock. The first ticket opens Bank Shot.
export const ADVENTURE_HOUR_ONE_OFFERS = Object.freeze({
  twinMount: Object.freeze({ station_helios: Object.freeze({ price: 1_200 }) }),
  bankShot: Object.freeze({ station_helios: Object.freeze({ price: 1_500, afterStarterTicket: true }) }),
});

/** A fresh Adventure pilot record (state.player.pilot). */
export function createAdventurePilot() {
  return { schema: ADVENTURE_PILOT_SCHEMA, xp: 0, level: 1, points: {}, nodes: [], granted: [], banked: 0, respecs: 0, fitted: {} };
}

/** Total XP needed to have reached `level` (level 1 costs nothing). */
export function adventureXpForLevel(level) {
  const n = Number.isInteger(level) && level > 1 ? level - 1 : 0;
  return ADVENTURE_XP_POINT_BASE * n + ADVENTURE_XP_POINT_STEP * (n * (n - 1)) / 2;
}

/** The level a total XP figure has reached. Monotone, starts at 1. */
export function adventureLevelForXp(xp) {
  const total = Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0;
  let level = 1;
  while (level < 500 && adventureXpForLevel(level + 1) <= total) level += 1;
  return level;
}

/** Points held across every branch (evolutions hold none). */
export function adventurePointsSpent(pilot) {
  let total = 0;
  for (const value of Object.values((pilot && pilot.points) || {})) {
    if (Number.isInteger(value) && value > 0) total += value;
  }
  return total;
}

/** What a respec costs this pilot right now (credits). */
export function adventureRespecFee(pilot) {
  return ADVENTURE_RESPEC_BASE_CR + ADVENTURE_RESPEC_PER_POINT_CR * adventurePointsSpent(pilot);
}

/**
 * A saved record made safe to read: unknown or malformed fields fall back to the fresh record,
 * nodes are de-duplicated strings, points are non-negative integers, the level follows the XP, and
 * fitted ranks are known primitives at their caps.
 * Used by the save migration and on every write.
 */
export function normalizeAdventurePilot(raw) {
  const fresh = createAdventurePilot();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fresh;
  const xp = Number.isFinite(raw.xp) && raw.xp > 0 ? Math.floor(raw.xp) : 0;
  const points = {};
  if (raw.points && typeof raw.points === 'object' && !Array.isArray(raw.points)) {
    for (const [branch, value] of Object.entries(raw.points)) {
      if (branch && Number.isInteger(value) && value > 0) points[branch] = value;
    }
  }
  const nodes = Array.isArray(raw.nodes)
    ? [...new Set(raw.nodes.filter((id) => typeof id === 'string' && id))] : [];
  // Skills granted free (the v25->26 migration's Building skills for machines an older save had
  // already built) hold their branch points but cost none of the pilot's.
  const granted = Array.isArray(raw.granted)
    ? [...new Set(raw.granted.filter((id) => typeof id === 'string' && nodes.includes(id)))] : [];
  const level = adventureLevelForXp(xp);
  const spent = Object.values(points).reduce((s, v) => s + v, 0)
    + nodes.filter((id) => id.startsWith('evolution_')).length
    - granted.length;
  const banked = Math.max(0, level - 1 - spent);
  return {
    schema: ADVENTURE_PILOT_SCHEMA,
    xp,
    level,
    points,
    nodes,
    granted,
    banked,
    respecs: Number.isInteger(raw.respecs) && raw.respecs > 0 ? raw.respecs : 0,
    fitted: normalizeAdventureFitted(raw.fitted),
  };
}
