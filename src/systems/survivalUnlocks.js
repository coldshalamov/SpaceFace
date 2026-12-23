// Unlock evaluation for Crucible (PQ-133.10a / CRU-055).
//
// An unlock is earned only by a stated condition against a finished-run result.
// Loading a profile never grants anything. Default-unlocked rows are available
// without being stored as earned, so a wiped account is still the public kit.
//
// Power: every catalog row carries a zero vector. sumProfilePower is the fresh-
// account clause in numbers — fully earned and empty profiles return the same
// zeros. Option-set size is what changes.

import { isAuthoredCourseVictory } from '../data/survivalCourse.js';
import { SURVIVAL_ARC_LENGTH } from '../data/survivalActs.js';
import {
  SURVIVAL_FIRST_EIGHT_UNLOCKS, SURVIVAL_POWER_AXES, SURVIVAL_STARTER_BY_ID,
  SURVIVAL_UNLOCK_CATALOG, SWARM_HULL_UNLOCKS, ZERO_POWER,
} from '../data/survivalUnlocks.js';
import { SURVIVAL_PHYSICS_VERBS } from '../data/survivalMutators.js';

const PHYSICS_SET = new Set(SURVIVAL_PHYSICS_VERBS);
const FORBIDDEN_KEY = /^(dmg|dps|hp|mult|bonus|multiplier|damageMult|hullMult|speedMult)$/i;

function pickVerbs(result) {
  const out = new Set();
  const picks = result && Array.isArray(result.picks) ? result.picks : [];
  for (const pick of picks) {
    if (pick && typeof pick.verb === 'string' && pick.verb) out.add(pick.verb);
  }
  return out;
}

function earnMin(earn) {
  if (!earn) return Infinity;
  if (Number.isInteger(earn.min)) return earn.min;
  if (Number.isInteger(earn.minWaves)) return earn.minWaves;
  return Infinity;
}

export function meetsUnlockCondition(earn, result, run = {}, sharedVerbs = null) {
  if (!earn || !result) return false;
  const waves = Number.isInteger(result.wavesCleared) ? result.wavesCleared : 0;
  const deepest = Number.isInteger(result.deepestWave) ? result.deepestWave : 0;
  // evaluateUnlocks passes the one verb set it built for the whole catalog pass; a direct
  // caller still gets its own. Same set, same answers — one enumeration per transaction.
  const verbs = sharedVerbs ?? pickVerbs(result);
  switch (earn.kind) {
    case 'finished_run':
      // The between-runs queue row: any honestly finished run counts (practice is refused
      // by evaluateUnlocks before this is ever asked). One grant per run is the cap that
      // makes the queue a queue — see evaluateUnlocks.
      return true;
    case 'waves_cleared':
      return waves >= earnMin(earn);
    case 'deepest_wave':
      return deepest >= earnMin(earn);
    case 'authored_victory':
      return isAuthoredCourseVictory(result, run);
    case 'pick_and_waves':
      return verbs.has(earn.verb) && waves >= earnMin(earn);
    case 'victory_and_physics_pick':
      return isAuthoredCourseVictory(result, run) && [...verbs].some((verb) => PHYSICS_SET.has(verb));
    default:
      return false;
  }
}

/**
 * Reject any catalog row that smuggles a combat/economy figure. Called from tests so a
 * future row cannot quietly become a stat.
 */
export function validateUnlockCatalog(catalog = SURVIVAL_UNLOCK_CATALOG) {
  const issues = [];
  const seen = new Set();
  for (const entry of catalog) {
    if (!entry || typeof entry !== 'object') {
      issues.push('entry: not an object');
      continue;
    }
    if (!entry.id || seen.has(entry.id)) issues.push(`${entry.id || '?'}: missing or duplicate id`);
    seen.add(entry.id);
    for (const key of Object.keys(entry)) {
      if (FORBIDDEN_KEY.test(key)) issues.push(`${entry.id}: forbidden key ${key}`);
    }
    const power = entry.power || ZERO_POWER;
    for (const axis of SURVIVAL_POWER_AXES) {
      const value = power[axis];
      if (value !== 0) issues.push(`${entry.id}: power.${axis} is ${value}, must be 0`);
    }
    if (entry.defaultUnlocked && entry.earn) {
      issues.push(`${entry.id}: default-unlocked rows must not also earn`);
    }
    if (!entry.defaultUnlocked && !entry.earn) {
      issues.push(`${entry.id}: nothing self-grants — missing earn condition`);
    }
  }
  return { ok: issues.length === 0, issues };
}

export function emptyPower() {
  return { ...ZERO_POWER };
}

/** Sum of every earned and default row's power vector. Catalog is all zeros; this is the proof. */
export function sumProfilePower(profile, catalog = SURVIVAL_UNLOCK_CATALOG) {
  const earned = profile && profile.unlocks && typeof profile.unlocks === 'object'
    ? profile.unlocks
    : {};
  const sum = emptyPower();
  for (const entry of catalog) {
    const available = entry.defaultUnlocked === true || Object.prototype.hasOwnProperty.call(earned, entry.id);
    if (!available) continue;
    const power = entry.power || ZERO_POWER;
    for (const axis of SURVIVAL_POWER_AXES) {
      const value = Number(power[axis]) || 0;
      sum[axis] += value;
    }
  }
  return sum;
}

// Outcomes that count as a finished run for between-runs grants. An aborted run (F9
// quick-load, exit to menu) or an extraction settles at the aborted fraction and opens
// nothing — 'finished_run' means finished, so walking the queue takes finished runs.
const FINISHED_OUTCOMES = new Set(['victory', 'defeat', 'death']);

function isFinishedRunRow(row) {
  if (!row || typeof row !== 'object') return false;
  if (row.practice === true) return false;
  if (row.recordRules && row.recordRules.mode === 'practice') return false;
  if (row.stopReason === 'player_retired') return false;
  const outcome = typeof row.outcome === 'string' && row.outcome ? row.outcome : null;
  // A row with no outcome stamp (hand-shaped fixtures) is judged by its conditions;
  // every stamped non-finished outcome refuses.
  return outcome === null || FINISHED_OUTCOMES.has(outcome);
}

export function evaluateUnlocks(profile, result, catalog = SURVIVAL_UNLOCK_CATALOG, run = {}) {
  const previous = profile && profile.unlocks && typeof profile.unlocks === 'object'
    ? profile.unlocks
    : {};
  const unlocks = { ...previous };
  const newly = [];
  // A drill earns nothing: the Crucible door promises practice carries nothing back, and the
  // law lives in the evaluator so no caller can pay a practice-flagged or practice-stamped
  // result. (The run-side flag is the settlement's own gate — a result only carries the
  // practice truth it was stamped with.)
  if (result && (result.practice === true
    || (result.recordRules && result.recordRules.mode === 'practice'))) {
    return { unlocks, newly };
  }
  // An aborted or extracted result is not a finished run: it grants nothing and does
  // not advance the between-runs queue, whichever caller settled it.
  if (!isFinishedRunRow(result)) {
    return { unlocks, newly };
  }
  const sharedVerbs = pickVerbs(result);
  // ONE THING PER RUN (FND-PLAY-BETWEEN-RUNS): a settled run opens at most one new thing,
  // shown on Run Over as an object waiting in the next run. The between-runs queue
  // (SURVIVAL_FIRST_EIGHT_UNLOCKS) goes first, earliest unowned row first. A condition met
  // by an earlier finished run but not yet dealt is banked in the profile's own history —
  // the compact rows carry waves, picks and outcome, so the debt is re-derived at every
  // settle and nothing a run earned is ever discarded, only dealt one at a time.
  const banked = (profile && Array.isArray(profile.history) ? profile.history : [])
    .filter((row) => isFinishedRunRow(row));
  const finished = Math.max(banked.length, profile?.records?.lifetime?.runs || 0) + 1;
  const queueRank = new Map(SURVIVAL_FIRST_EIGHT_UNLOCKS.map((id, index) => [id, index]));
  let chosen = null;
  let chosenRank = Infinity;
  for (let index = 0; index < catalog.length; index += 1) {
    const entry = catalog[index];
    if (entry.defaultUnlocked) continue;
    if (Object.prototype.hasOwnProperty.call(unlocks, entry.id)) continue;
    if (entry.kind === 'hull' && (result.ruleset !== 'swarm' || finished < entry.earn.position)) continue;
    const metNow = meetsUnlockCondition(entry.earn, result, run, sharedVerbs);
    const metBefore = !metNow && banked.some((row) => meetsUnlockCondition(entry.earn, row, {}));
    if (!metNow && !metBefore) continue;
    // Due hulls take their slot before the ordinary queue, oldest first.
    const rank = entry.kind === 'hull' ? entry.earn.position - finished - 1
      : (queueRank.get(entry.id) ?? SURVIVAL_FIRST_EIGHT_UNLOCKS.length + index);
    if (rank < chosenRank) { chosen = entry; chosenRank = rank; }
  }
  if (chosen) {
    unlocks[chosen.id] = {
      condition: chosen.earn && chosen.earn.kind ? chosen.earn.kind : 'unknown',
      seed: Number.isInteger(result.seed) ? result.seed : 0,
      wavesCleared: Number.isInteger(result.wavesCleared) ? result.wavesCleared : 0,
      outcome: result.outcome || null,
    };
    newly.push(chosen.id);
  }
  return { unlocks, newly };
}

export function swarmTermsFor(profile) {
  const hulls = new Set(profile?.hangar?.ownedHulls || []);
  for (const entry of SWARM_HULL_UNLOCKS) {
    if (Object.hasOwn(profile?.unlocks || {}, entry.id)) hulls.add(entry.grants.hulls[0]);
  }
  if (profile?.crossover?.earned?.['hull:ship_saucer']) hulls.add('ship_saucer');
  return { hulls: [...hulls] };
}

function collectGrants(profile, catalog = SURVIVAL_UNLOCK_CATALOG) {
  const earned = profile && profile.unlocks && typeof profile.unlocks === 'object'
    ? profile.unlocks
    : {};
  const starters = new Set();
  const mutators = new Set();
  const trials = new Set();
  const cosmetics = new Set();
  const lore = new Set();
  const modes = new Set();
  for (const entry of catalog) {
    const available = entry.defaultUnlocked === true || Object.prototype.hasOwnProperty.call(earned, entry.id);
    if (!available) continue;
    const grants = entry.grants || {};
    for (const id of grants.starters || []) starters.add(id);
    for (const id of grants.mutators || []) mutators.add(id);
    for (const id of grants.trials || []) trials.add(id);
    for (const id of grants.cosmetics || []) cosmetics.add(id);
    for (const id of grants.lore || []) lore.add(id);
    for (const id of grants.modes || []) modes.add(id);
  }
  return { starters, mutators, trials, cosmetics, lore, modes };
}

export function availableOptions(profile, catalog = SURVIVAL_UNLOCK_CATALOG) {
  const grants = collectGrants(profile, catalog);
  return {
    starters: [...grants.starters].sort(),
    mutators: [...grants.mutators].sort(),
    trials: [...grants.trials].sort(),
    cosmetics: [...grants.cosmetics].sort(),
    lore: [...grants.lore].sort(),
    modes: [...grants.modes].sort(),
    size: grants.starters.size + grants.mutators.size + grants.trials.size
      + grants.cosmetics.size + grants.lore.size + grants.modes.size,
  };
}

export function isStarterAvailable(profile, starterId) {
  return collectGrants(profile).starters.has(starterId);
}

export function isModeAvailable(profile, modeId) {
  return collectGrants(profile).modes.has(modeId);
}

/** Catalog row that grants a door kit, if any. */
export function starterUnlockEntry(starterId, catalog = SURVIVAL_UNLOCK_CATALOG) {
  for (const entry of catalog) {
    const starters = entry.grants && entry.grants.starters;
    if (Array.isArray(starters) && starters.includes(starterId)) return entry;
  }
  return null;
}

export function starterDef(starterId) {
  return SURVIVAL_STARTER_BY_ID[starterId] || null;
}

/**
 * Same-build comparison surface. Unlocks never rewrite the hull or fittings; they
 * only change which kits a later launch screen is allowed to list.
 */
export function buildPowerView(build, profile) {
  const hullId = build && typeof build.hullId === 'string' ? build.hullId : null;
  const fittings = build && Array.isArray(build.fittings) ? build.fittings.slice() : [];
  return {
    hullId,
    fittings,
    profilePower: sumProfilePower(profile),
  };
}

export function fullyUnlockedProfile() {
  const unlocks = {};
  for (const entry of SURVIVAL_UNLOCK_CATALOG) {
    if (entry.defaultUnlocked) continue;
    unlocks[entry.id] = {
      condition: entry.earn && entry.earn.kind ? entry.earn.kind : 'debug',
      seed: 0,
      wavesCleared: SURVIVAL_ARC_LENGTH,
      outcome: 'victory',
    };
  }
  return { schemaVersion: 1, unlocks, records: { byKey: {}, lifetime: null }, history: [] };
}
