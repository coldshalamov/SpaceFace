// Swarm run recording, settlement and unlocks. Existing callers can import the profile API here.
// Title-page reads and merges go directly to crucibleProfile.js.

import { hash32, wrapAngle } from '../core/rng.js';
import STORAGE_KEYS from '../save/storageKeys.json' with { type: 'json' };
import { CAST_DEED_KEYS } from '../data/cast/index.js';
import { SWARM_TOOL_CARDS, SWARM_TOOL_ROUNDS, swarmToolShown } from '../data/pilotRecord.js';
import { evaluateUnlocks } from './survivalUnlocks.js';
import { isAuthoredCourseVictory } from '../data/survivalCourse.js';
import { CRUCIBLE_WEEKLY_ROTATION } from '../data/survivalMutators.js';
import { challengeFromRun, consumeQueuedDailyDateKey, lastQueuedDailyDateKey } from './survivalMutators.js';
import { applyBank, buyHull, settleKey } from '../data/swarmHangar.js';
import { bankableRunCredits } from './survivalExtraction.js';
import { applySwarmLadderResult, isSwarmLadderRun, swarmLadderStarTotal } from '../data/swarmLadder.js';
import { SWARM_HAUL_LESSON_AT } from '../data/swarmTeaching.js';
import {
  CIRCUIT_BOSS_SEQUENCE, CIRCUIT_STAGE_COUNT, CIRCUIT_TOTAL_ROUNDS, circuitBossFor,
  normalizeCircuitState,
} from './survivalCircuit.js';
import {
  applyCrossoverResult, recordSwarmDiscovery, crossoverFactsFor, migrateCrossover,
  recoverSaucerProgress, saucerFlightAvailable,
} from '../data/swarmCrossover.js';
import { SWARM_RANK_TRAITS, swarmRunRank } from '../data/swarmRanks.js';
import { KNOWN_TRICK_IDS, STUNT_VARIANT_NAMES, TRICK_DEFINITIONS } from '../combat/stuntRecognition.js';
import { lineMetaUnlocksForRun } from '../data/lineProgression.js';
import { swarmThreatBountyMult, swarmThreatMutatorIds } from '../data/swarmThreats.js';
import {
  CRUCIBLE_META_FMT, CRUCIBLE_META_SCHEMA_VERSION, CRUCIBLE_HISTORY_LIMIT, CABINET_ENTRY_LIMIT,
  CRUCIBLE_GHOST_VERSION, BEST_LINE_RETAIN_CAP, resetProfileStorage, nowIso, isUtcDateKey, isUtcWeekKey,
  stableStringify, asHullId, asSeed, canonicalFrame, canonicalGhostTape, ghostHash, liveStorage,
  emptyLifetime, emptyDaily, migrateChallenges, emptyGhosts, CHAMPION_BOUNTY_CHAMPIONS,
  normalizeChampionsBroken, migrateLineMeta, normalizeSwarmResume, cloneJson, asObject, migrateProfile,
  pruneDailyByDate, pruneGhostsByHash, loadCrucibleMeta, saveCrucibleMeta, recordRulesFor, recordKey,
  roundProgress, compareRunRecords, normalizeCabinetInitials, cabinetEligible, migrateCabinet,
  normalizeBestLine, emptyRecord, shortField, normalizeAdventureDeath,
} from './crucibleProfile.js';

export {
  CRUCIBLE_META_FMT, CRUCIBLE_META_SCHEMA_VERSION, CRUCIBLE_META_STORAGE_KEY,
  CRUCIBLE_HISTORY_LIMIT, CABINET_ENTRY_LIMIT, CRUCIBLE_DAILY_BOARD_CAP, CRUCIBLE_GHOST_LABEL,
  CRUCIBLE_GHOST_RETAIN_CAP, CRUCIBLE_GHOST_VERSION, BEST_LINE_RETAIN_CAP, RECORD_RULE_FIELDS,
  useCrucibleMetaStorage, useCrucibleMetaClock, isUtcDateKey, isUtcWeekKey, canonicalGhostTape,
  canonicalGhostString, ghostHash, emptyCrucibleProfile, CHAMPION_BOUNTY_CHAMPIONS,
  normalizeChampionsBroken, SWARM_RESUME_SCHEMA_VERSION, normalizeSwarmResume, parseCrucibleMeta,
  loadCrucibleMeta, saveCrucibleMeta, mergeCrucibleProfiles, recordRulesFor, recordKey, roundProgress,
  compareRunRecords, normalizeCabinetInitials, normalizeBestLine, normalizeAdventureDeath,
} from './crucibleProfile.js';

export const CRUCIBLE_RESUME_STORAGE_KEY = STORAGE_KEYS.crucibleResumeKey;
export const CRUCIBLE_DAILY_LABEL = 'spaceface-crucible-daily-v1';
export const CRUCIBLE_DAILY_SEED_MIN = 1;
export const CRUCIBLE_DAILY_SEED_MAX = 0xffffffff;
export const CRUCIBLE_GHOST_SAMPLE_STRIDE = 6;
export const CRUCIBLE_GHOST_FRAME_CAP = 3600;
// The purse outlives Again, but the checkpoint belongs to just one run.
// A retry keeps its original owner even if the new run has the same seed.
const owedSettlements = new Map();
let checkpointOwner = 0;

export function beginCrucibleSettlementRun() {
  return ++checkpointOwner;
}

function noteSettlementOwed(key) {
  if (!owedSettlements.has(key)) owedSettlements.set(key, checkpointOwner);
}

function noteSettlementLanded(key) {
  owedSettlements.delete(key);
}

export function pendingCrucibleSettlement(entry) {
  return entry ? owedSettlements.has(settlementKeyFor(entry)) : owedSettlements.size > 0;
}

/** Forget pending settlements on session teardown. */
export function clearPendingCrucibleSettlement() {
  owedSettlements.clear();
}

/**
 * T12 round 3: note a settlement owed when settleCrucibleRun THREW before its
 * own note-at-save-failure could run (the ordinary storage-down path never
 * throws — saveCrucibleMeta swallows the setItem failure and settle notes the
 * owed key itself before returning null). The key is derived exactly as
 * settleCrucibleRun derives it: settleKey of the hangar bank input (its
 * practice fallback is the same hangarBankInput), with the retire branch's
 * aborted/no-cashOut override when the result retired — so the retry's
 * noteSettlementLanded deletes this very key and queue==flag holds on the
 * throw path too, keeping clearSwarmResume gated through the same fan-out.
 */
function settlementKeyFor({ result, run }) {
  const bankInput = hangarBankInput(result || {}, run || {});
  return result && result.stopReason === 'player_retired'
    ? settleKey({ ...bankInput, outcome: 'aborted', cashOut: false })
    : settleKey(bankInput);
}

export function noteCrucibleSettlementOwed(entry = {}) {
  const key = settlementKeyFor(entry);
  noteSettlementOwed(key);
  return key;
}

export function resetCrucibleMetaForTests() {
  resetProfileStorage();
  owedSettlements.clear();
  resetGhostRuntime();
}

/** UTC calendar day `YYYY-MM-DD` from an ISO timestamp. Never local timezone. */
export function utcDateKeyFromIso(iso) {
  if (typeof iso !== 'string' || iso.length < 10) return '';
  const key = iso.slice(0, 10);
  return isUtcDateKey(key) ? key : '';
}

export function utcDateKeyNow() {
  return utcDateKeyFromIso(nowIso());
}

/** uint32 in the Crucible launch range (1..0xffffffff). Hash 0 becomes 1. */
export function dailySeedForDateKey(dateKey) {
  const key = typeof dateKey === 'string' ? dateKey : '';
  const seed = hash32(CRUCIBLE_DAILY_LABEL, key);
  if (seed === 0) return CRUCIBLE_DAILY_SEED_MIN;
  if (seed < CRUCIBLE_DAILY_SEED_MIN) return CRUCIBLE_DAILY_SEED_MIN;
  if (seed > CRUCIBLE_DAILY_SEED_MAX) return CRUCIBLE_DAILY_SEED_MAX;
  return seed;
}

export function dailySeedForNow() {
  return dailySeedForDateKey(utcDateKeyNow());
}

export const CRUCIBLE_WEEKLY_EPOCH_MONDAY_MS = Date.UTC(1970, 0, 5);
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function padWeek(week) {
  return `W${String(week).padStart(2, '0')}`;
}

/** ISO-week `YYYY-Www` in UTC from an ISO timestamp. Never local timezone. */
export function utcWeekKeyFromIso(iso) {
  if (typeof iso !== 'string' || iso.length < 10) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const date = new Date(ms);
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const isoYear = utc.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const week = Math.ceil((((utc.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  if (!Number.isInteger(week) || week < 1) return '';
  return `${isoYear}-${padWeek(week)}`;
}

export function utcWeekKeyNow() {
  return utcWeekKeyFromIso(nowIso());
}

function mondayMsForWeekKey(weekKey) {
  if (!isUtcWeekKey(weekKey)) return null;
  const year = Number(weekKey.slice(0, 4));
  const week = Number(weekKey.slice(6));
  if (!Number.isInteger(year) || !Number.isInteger(week) || week < 1) return null;
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const week1Monday = Date.UTC(year, 0, 4 - (jan4Day - 1));
  return week1Monday + (week - 1) * WEEK_MS;
}

function weekIndexFromWeekKey(weekKey) {
  const mondayMs = mondayMsForWeekKey(weekKey);
  if (mondayMs == null) return null;
  return Math.floor((mondayMs - CRUCIBLE_WEEKLY_EPOCH_MONDAY_MS) / WEEK_MS);
}

/** PQ-169.02: weekly rotation is local. No live-ops feed. Permutation, not hash % 4. */
export function weeklyMutatorForWeekKey(weekKey) {
  const index = weekIndexFromWeekKey(weekKey);
  if (index == null) return '';
  const n = CRUCIBLE_WEEKLY_ROTATION.length;
  const slot = ((index % n) + n) % n;
  return CRUCIBLE_WEEKLY_ROTATION[slot];
}

export function weeklyMutatorForNow() {
  return weeklyMutatorForWeekKey(utcWeekKeyNow());
}

let ghostRecording = null;
let ghostPlaybackTape = null;

function resetGhostRuntime() {
  ghostRecording = null;
  ghostPlaybackTape = null;
}

function lerpAngle(a, b, t) {
  return wrapAngle(a + wrapAngle(b - a) * t);
}

export function ghostPoseAt(tape, tick) {
  const frames = tape && Array.isArray(tape.frames) ? tape.frames : canonicalGhostTape(tape).frames;
  if (!frames.length) return null;
  const t = Number.isInteger(tick) ? tick : Math.trunc(Number(tick));
  if (!Number.isFinite(t)) return null;
  let lo = 0;
  let hi = frames.length - 1;
  if (t <= frames[0].t) return { x: frames[0].x, z: frames[0].z, r: frames[0].r };
  if (t >= frames[hi].t) return { x: frames[hi].x, z: frames[hi].z, r: frames[hi].r };
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const mt = frames[mid].t;
    if (mt === t) return { x: frames[mid].x, z: frames[mid].z, r: frames[mid].r };
    if (mt < t) lo = mid + 1;
    else hi = mid - 1;
  }
  const a = frames[hi];
  const b = frames[lo];
  const span = b.t - a.t;
  const u = span === 0 ? 0 : (t - a.t) / span;
  return {
    x: a.x + (b.x - a.x) * u,
    z: a.z + (b.z - a.z) * u,
    r: lerpAngle(a.r, b.r, u),
  };
}

/** Pose playback is never a combatant: no Rapier body, no weapons, no campaign credits. */
export function ghostPlaybackContract(tape, tick) {
  return {
    kind: 'ghost',
    pose: ghostPoseAt(tape, tick),
    hasRapierBody: false,
    weapons: Object.freeze([]),
    writesCampaignCredits: false,
    isCombatant: false,
  };
}

export function beginGhostRecording({ seed, hullId } = {}) {
  ghostRecording = {
    seed: asSeed(seed),
    hullId: asHullId(hullId),
    frames: [],
    lastT: null,
  };
  return ghostRecording;
}

export function sampleGhostPose({ tick, x, z, r, seed, hullId } = {}) {
  if (!ghostRecording) beginGhostRecording({ seed, hullId });
  const t = Number.isInteger(tick) ? tick : Math.trunc(Number(tick));
  if (!Number.isFinite(t)) return false;
  if (ghostRecording.lastT != null) {
    if (t === ghostRecording.lastT) return false;
    if (t - ghostRecording.lastT < CRUCIBLE_GHOST_SAMPLE_STRIDE) return false;
  }
  const frame = canonicalFrame({ t, x, z, r });
  if (!frame) return false;
  if (seed != null) ghostRecording.seed = asSeed(seed);
  if (hullId) ghostRecording.hullId = asHullId(hullId);
  const frames = ghostRecording.frames;
  if (frames.length >= CRUCIBLE_GHOST_FRAME_CAP) frames.shift();
  frames.push(frame);
  ghostRecording.lastT = frame.t;
  return true;
}

export function sampleGhostPoseFromState(state) {
  if (!state) return false;
  const run = state.run;
  if (!run || run.kind !== 'survival') return false;
  const playerId = state.playerId;
  const player = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(playerId)
    : null;
  if (!player || !player.pos) return false;
  const hullId = (player.data && player.data.defId) || player.hullId || ghostRecording && ghostRecording.hullId;
  const tick = Number.isInteger(state.tick) ? state.tick : 0;
  return sampleGhostPose({
    tick,
    x: player.pos.x,
    z: player.pos.z,
    r: player.rot,
    seed: run.seed,
    hullId,
  });
}

export function peekGhostTape() {
  if (!ghostRecording || !ghostRecording.frames.length) return null;
  return canonicalGhostTape({
    v: CRUCIBLE_GHOST_VERSION,
    seed: ghostRecording.seed,
    hullId: ghostRecording.hullId,
    frames: ghostRecording.frames,
  });
}

export function takeGhostTape() {
  const tape = peekGhostTape();
  ghostRecording = null;
  return tape;
}

export function armGhostPlayback(hash) {
  if (hash == null || hash === '') {
    ghostPlaybackTape = null;
    return null;
  }
  const n = Number.isInteger(hash) ? (hash >>> 0) : (typeof hash === 'string' && /^\d+$/.test(hash) ? Number(hash) >>> 0 : null);
  if (n == null) {
    ghostPlaybackTape = null;
    return null;
  }
  const profile = loadCrucibleMeta();
  const row = lastGhostRowByHash(profile, n);
  if (!row || !Array.isArray(row.frames) || !row.frames.length) {
    ghostPlaybackTape = null;
    return null;
  }
  ghostPlaybackTape = canonicalGhostTape({
    v: CRUCIBLE_GHOST_VERSION,
    seed: row.seed,
    hullId: row.hullId,
    frames: row.frames,
  });
  return ghostPlaybackTape;
}

export function getGhostPlaybackTape() {
  return ghostPlaybackTape;
}

export function lastGhostRowByHash(profile, hash) {
  const byHash = profile && profile.ghosts && profile.ghosts.byHash && typeof profile.ghosts.byHash === 'object'
    ? profile.ghosts.byHash
    : null;
  if (!byHash) return null;
  const row = byHash[String(hash >>> 0)];
  return row && typeof row === 'object' ? row : null;
}

export function lastGhostForSeed(profile, seed) {
  const byHash = profile && profile.ghosts && profile.ghosts.byHash && typeof profile.ghosts.byHash === 'object'
    ? profile.ghosts.byHash
    : null;
  if (!byHash) return null;
  const s = asSeed(seed);
  let best = null;
  const keys = Object.keys(byHash);
  for (let i = 0; i < keys.length; i += 1) {
    const row = byHash[keys[i]];
    if (!row || typeof row !== 'object') continue;
    if (asSeed(row.seed) !== s) continue;
    if (!best) {
      best = row;
      continue;
    }
    const a = typeof row.recordedAt === 'string' ? row.recordedAt : '';
    const b = typeof best.recordedAt === 'string' ? best.recordedAt : '';
    if (a > b) best = row;
  }
  return best;
}

/**
 * The launch-config fields that decide whether a ghost is a comparable run (INF-037).
 * `difficulty` is deliberately NOT among them: it varies wave by wave and the door never
 * selects it, so comparing it would reject identical configurations. Revisions, ruleset,
 * arena, build, and assists are fixed at launch — those are what "same seed, same run"
 * has to mean.
 */
export const GHOST_RULE_FIELDS = Object.freeze([
  'mode', 'arenaId', 'balanceRevision', 'physicsRevision', 'scoringRevision',
  'loadoutRules', 'simulationAssistProfile', 'simulationSpeedAssist',
]);

const GHOST_FIELD_WORDS = Object.freeze({
  mode: 'ruleset',
  arenaId: 'arena',
  balanceRevision: 'balance rules',
  physicsRevision: 'physics rules',
  scoringRevision: 'scoring rules',
  loadoutRules: 'build',
  simulationAssistProfile: 'assists',
  simulationSpeedAssist: 'speed assist',
});

/** Loadout rules compared as rules, not strings: mutator order is not a different build. */
function loadoutRulesEqual(a, b) {
  if (a === b) return true;
  let parsedA = null;
  let parsedB = null;
  try {
    parsedA = typeof a === 'string' ? JSON.parse(a) : a;
    parsedB = typeof b === 'string' ? JSON.parse(b) : b;
  } catch {
    return false;
  }
  if (!parsedA || !parsedB || typeof parsedA !== 'object' || typeof parsedB !== 'object') return false;
  if ((parsedA.ruleset ?? null) !== (parsedB.ruleset ?? null)) return false;
  if ((parsedA.starter ?? null) !== (parsedB.starter ?? null)) return false;
  // A stamp predating stakes raced under what is now the contender contract: absent ≡ contender.
  if ((parsedA.stake ?? 'contender') !== (parsedB.stake ?? 'contender')) return false;
  const mutatorsA = [...(Array.isArray(parsedA.mutators) ? parsedA.mutators : [])].sort();
  const mutatorsB = [...(Array.isArray(parsedB.mutators) ? parsedB.mutators : [])].sort();
  return mutatorsA.length === mutatorsB.length && mutatorsA.every((entry, index) => entry === mutatorsB[index]);
}

/**
 * Whether a ghost row may be raced under pending rules (INF-037). `compatible` only when
 * every launch-config field is known on both sides and equal; `incompatible` with the
 * differing fields named; `unknown` when either side carries no stamp — an old row is
 * never rewritten and never rejected on a guess.
 */
export function ghostComparability(rowRules, currentRules) {
  const row = rowRules && typeof rowRules === 'object' && !Array.isArray(rowRules) ? rowRules : null;
  const current = currentRules && typeof currentRules === 'object' && !Array.isArray(currentRules) ? currentRules : null;
  if (!row || !current) return { status: 'unknown', mismatches: [] };
  if (!GHOST_RULE_FIELDS.some((field) => row[field] != null)
    || !GHOST_RULE_FIELDS.some((field) => current[field] != null)) {
    return { status: 'unknown', mismatches: [] };
  }
  const mismatches = [];
  let unknown = false;
  for (const field of GHOST_RULE_FIELDS) {
    // AL-PR-16: speed assist predates the stamp on old rows — an absent field is a full-speed
    // run, equal on both sides; only an assisted stamp differs.
    const left = field === 'simulationSpeedAssist' && row[field] == null ? 1 : row[field];
    const right = field === 'simulationSpeedAssist' && current[field] == null ? 1 : current[field];
    if (left == null || right == null) {
      unknown = true;
      continue;
    }
    const equal = field === 'loadoutRules' ? loadoutRulesEqual(left, right) : left === right;
    if (!equal) mismatches.push(field);
  }
  if (mismatches.length) return { status: 'incompatible', mismatches };
  if (unknown) return { status: 'unknown', mismatches: [] };
  return { status: 'compatible', mismatches: [] };
}

export function ghostRaceOffer(profile, seed, currentRules = null) {
  const row = lastGhostForSeed(profile, seed);
  if (!row) {
    return {
      available: false,
      hash: null,
      label: 'Ghost',
      blurb: 'No ghost for this seed yet.',
      comparability: 'none',
      mismatches: [],
    };
  }
  const hash = row.hash >>> 0;
  const { status, mismatches } = ghostComparability(row.recordRules, currentRules);
  if (status === 'incompatible') {
    const words = mismatches.map((field) => GHOST_FIELD_WORDS[field] || field);
    return {
      available: false,
      hash,
      label: 'Ghost',
      blurb: `Same seed, different run — the ghost differs in ${words.join(', ')}.`,
      comparability: 'incompatible',
      mismatches: mismatches.slice(),
    };
  }
  if (status === 'unknown') {
    return {
      available: true,
      hash,
      label: 'Ghost',
      blurb: 'Race the last recorded hull for this seed. Its rules stamp is missing — comparability unknown.',
      comparability: 'unknown',
      mismatches: [],
    };
  }
  return {
    available: true,
    hash,
    label: 'Ghost',
    blurb: 'Race the last recorded hull for this seed. Same rules, same arena, same assists.',
    comparability: 'compatible',
    mismatches: [],
  };
}

/* ---------------------------------------------------------------------------------------------- */
/* SWARM-06 §8 — the challenge ledger. One paid row per daily date and per weekly mutator: a run  */
/* that reaches its bar banks the Bounty once, in the Swarm wallet.                               */
/* ---------------------------------------------------------------------------------------------- */

export const SWARM_CHALLENGE_DAILY_WAVES = 5;
export const SWARM_CHALLENGE_DAILY_BOUNTY = 150;
export const SWARM_CHALLENGE_WEEKLY_WAVES = 10;
export const SWARM_CHALLENGE_WEEKLY_BOUNTY = 300;

export function crucibleChallengesDone(profile) {
  const bag = migrateChallenges(profile && profile.challenges);
  return Object.keys(bag.daily).length + Object.keys(bag.weekly).length;
}

/**
 * What this settled run pays into the Hangar bounty, and the ledger rows it claims. Pure on
 * the inputs — the caller applies the bounty to bank.hangar and the rows to profile.challenges.
 * Bars: a daily-seeded run banks on its date once it clears five waves; a run under the weekly
 * mutator banks once for the week at ten. Anything else pays nothing and writes nothing.
 */
function challengePayoutFor(compact, challenges, recordedAt) {
  const bag = migrateChallenges(challenges);
  const paid = [];
  const waves = Number.isInteger(compact && compact.wavesCleared) ? compact.wavesCleared : 0;
  const ruleset = compact && compact.ruleset;
  const isSwarm = ruleset === 'swarm';
  const dailyKey = compact && typeof compact.dailyDateKey === 'string' && isUtcDateKey(compact.dailyDateKey)
    ? compact.dailyDateKey : null;
  if (isSwarm && dailyKey && !bag.daily[dailyKey] && waves >= SWARM_CHALLENGE_DAILY_WAVES) {
    bag.daily[dailyKey] = { dateKey: dailyKey, wavesCleared: waves, bounty: SWARM_CHALLENGE_DAILY_BOUNTY, at: recordedAt };
    paid.push({ kind: 'daily', key: dailyKey, bounty: SWARM_CHALLENGE_DAILY_BOUNTY });
  }
  const mutators = compact && Array.isArray(compact.mutators) ? compact.mutators : [];
  const weekKey = utcWeekKeyFromIso(recordedAt);
  const weeklyId = weeklyMutatorForWeekKey(weekKey);
  if (isSwarm && weekKey && weeklyId && mutators.includes(weeklyId) && !bag.weekly[weekKey]
    && waves >= SWARM_CHALLENGE_WEEKLY_WAVES) {
    bag.weekly[weekKey] = { weekKey, mutatorId: weeklyId, wavesCleared: waves, bounty: SWARM_CHALLENGE_WEEKLY_BOUNTY, at: recordedAt };
    paid.push({ kind: 'weekly', key: weekKey, bounty: SWARM_CHALLENGE_WEEKLY_BOUNTY });
  }
  return { challenges: bag, paid };
}

/** Apply one settled run's facts; returns the next slice plus newly broken champion ids. */
export function applyChampionsBrokenResult(current, facts = {}, at = null) {
  const next = normalizeChampionsBroken(current);
  const newly = [];
  if (!facts || facts.ruleset !== 'swarm' || facts.practice === true) {
    return { championsBroken: next, newly };
  }
  const stamp = typeof at === 'string' && at ? at : null;
  for (const champion of CHAMPION_BOUNTY_CHAMPIONS) {
    if (next[champion.id]) continue;
    if (facts.arenaId !== champion.arenaId) continue;
    if (!(facts.startWave <= champion.wave && facts.lastClearedWave >= champion.wave)) continue;
    next[champion.id] = { wave: champion.wave, arenaId: champion.arenaId, at: stamp };
    newly.push(champion.id);
  }
  return { championsBroken: next, newly };
}

/** The live Pit record Adventure reads: broken champions off the one profile bag. */
export function crucibleChampionsBroken(storage = liveStorage()) {
  try {
    return normalizeChampionsBroken(loadCrucibleMeta(storage).championsBroken);
  } catch {
    return {};
  }
}

/**
 * The interrupted-run slot has its own small key (`sf.save.crucible_resume`): a round break writes
 * only that, never the whole profile bag (history rows, ghost tapes). The envelope is stamped on
 * the storage side (the module clock), so the sim passes no wall time. `data: null` is a cleared
 * slot. The file owner deletes both copies on clear.
 */
function resumeEnvelope(record) {
  const savedAt = nowIso();
  return JSON.stringify({
    fmt: CRUCIBLE_META_FMT,
    schemaVersion: CRUCIBLE_META_SCHEMA_VERSION,
    savedAt,
    updatedAt: savedAt,
    data: record ? { ...record, savedAt } : null,
  });
}

function putResumeKey(json, storage) {
  if (!storage || typeof storage.setItem !== 'function') return false;
  try {
    storage.setItem(CRUCIBLE_RESUME_STORAGE_KEY, json);
  } catch {
    return false;
  }
  return true;
}

/** undefined: no small key yet (an old save). null: a cleared slot. Else the normalized record. */
function readResumeKey(storage) {
  if (!storage || typeof storage.getItem !== 'function') return undefined;
  let raw = null;
  try {
    raw = storage.getItem(CRUCIBLE_RESUME_STORAGE_KEY);
  } catch {
    return undefined;
  }
  if (typeof raw !== 'string' || !raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return normalizeSwarmResume(asObject(parsed) && parsed.fmt === CRUCIBLE_META_FMT ? parsed.data : parsed);
  } catch {
    return undefined;
  }
}

/**
 * The door's read: the small key first, else the slot an old profile still carries inside its bag
 * (`profile.resume`), which migrates once: copied to the small key, then cleared from the bag.
 */
export function swarmResumeFor(profile, storage = liveStorage()) {
  const own = readResumeKey(storage);
  if (own !== undefined) return own;
  const legacy = normalizeSwarmResume(asObject(profile) ? profile.resume : null);
  if (!legacy) return null;
  if (putResumeKey(resumeEnvelope(legacy), storage)) {
    const bag = loadCrucibleMeta(storage);
    if (bag.resume != null) {
      bag.resume = null;
      saveCrucibleMeta(bag, storage);
    }
  }
  return legacy;
}

/** Write (or replace) the interrupted-run slot: one small key, nothing else. False when unusable. */
export function writeSwarmResume(record, storage = liveStorage()) {
  const normalized = normalizeSwarmResume(record);
  if (!normalized) return false;
  return putResumeKey(resumeEnvelope(normalized), storage);
}

/**
 * Clear the slot. Returns true when there was nothing to clear or the clear landed.
 */
export function clearSwarmResume(storage = liveStorage(), options = {}) {
  // T12: a checkpoint is removed only after durable settlement. While a settlement
  // write is pending (its retry still owed), the slot stays — survivalRun clears it
  // on the same run:ended fan-out, after survivalResults' settle attempt
  // (schedule init ranks 50 < 190), so this gate is what keeps a failed write from
  // taking the checkpoint with it. `onlySeed` additionally refuses to clear a slot
  // that now belongs to a different (newer) run.
  if (options?.force !== true) {
    for (const owner of owedSettlements.values()) if (owner === checkpointOwner) return false;
  }
  if (options && options.onlySeed != null) {
    const current = swarmResumeFor(loadCrucibleMeta(storage), storage);
    const wanted = Number(options.onlySeed) >>> 0;
    if (current && (Number(current.seed) >>> 0) !== wanted) return false;
  }
  const own = readResumeKey(storage);
  const bag = loadCrucibleMeta(storage);
  let ok = true;
  if (bag.resume != null) {
    bag.resume = null;
    ok = saveCrucibleMeta(bag, storage);
  }
  if (own !== null) ok = putResumeKey(resumeEnvelope(null), storage) && ok;
  return ok;
}

/** Row 489: settle the run onto the Line ledger — the same posture as the
 *  crossover earn: already-earned ids never re-fire, practice proves nothing. */
function applyLineMetaResult(meta, facts, at) {
  const base = migrateLineMeta(meta);
  const newly = lineMetaUnlocksForRun(facts).filter((row) => !base.earned[row.id]);
  if (!newly.length) return { lineMeta: base, newly: [] };
  const earned = { ...base.earned };
  for (const row of newly) earned[row.id] = { at: typeof at === 'string' ? at : null };
  return { lineMeta: { earned }, newly };
}

function upsertGhost(ghosts, tape, recordedAt, recordRules = null) {
  const canonical = canonicalGhostTape(tape);
  if (!canonical.frames.length) return ghosts && ghosts.byHash ? ghosts : emptyGhosts();
  const hash = ghostHash(canonical);
  const prevBag = ghosts && asObject(ghosts) ? ghosts : emptyGhosts();
  const byHash = { ...(asObject(prevBag.byHash) ? prevBag.byHash : {}) };
  // INF-037: the launch-config stamp travels with the tape, so a later door can say
  // whether the same seed is the same run. Old rows keep no stamp and read as unknown.
  let stamp = null;
  try {
    stamp = recordRules && typeof recordRules === 'object' ? cloneJson(recordRules) : null;
  } catch {
    stamp = null;
  }
  byHash[String(hash)] = {
    hash,
    seed: canonical.seed,
    hullId: canonical.hullId,
    frameCount: canonical.frames.length,
    frames: canonical.frames,
    recordedAt: typeof recordedAt === 'string' ? recordedAt : nowIso(),
    recordRules: stamp,
  };
  return { ...prevBag, byHash: pruneGhostsByHash(byHash), lastHash: hash };
}

/** One optional shopping reminder across both doors. No chart, mission or wallet write. */
export function pinSwarmRank(id, storage = liveStorage()) {
  const profile = loadCrucibleMeta(storage);
  const ledger = profile.crossover;
  if (id !== null && !ledger.seenRanks?.includes(id)) return false;
  if (id === (ledger.wantedRank ?? null)) return true;
  ledger.wantedRank = id;
  return saveCrucibleMeta(profile, storage);
}

/** Every verb the profile files: the four first-hour verbs and the five number-row powers. */
const FIRST_HOUR_VERBS = Object.freeze(['rope', 'throw', 'tab', 'tk', 'pull', 'shove', 'pin', 'bomb', 'plow']);

/** File one demonstrated verb in the shared profile immediately, in either game mode. */
export function recordFirstHourVerb(verb) {
  if (!FIRST_HOUR_VERBS.includes(verb)) return false;
  const profile = loadCrucibleMeta();
  profile.verbsDone[verb] += 1;
  return saveCrucibleMeta(profile);
}

/** The six things the cast remembers a pilot for. One count, read by both doors. */
export function recordPilotDeed(deed, storage = liveStorage()) {
  if (!CAST_DEED_KEYS.includes(deed)) return false;
  const profile = loadCrucibleMeta(storage);
  profile.pilotDeeds[deed] += 1;
  return saveCrucibleMeta(profile, storage);
}

export function readPilotDeeds(storage = liveStorage()) {
  return loadCrucibleMeta(storage).pilotDeeds;
}

/** What Madame Kiln has already mentioned. Hers is one record on the profile, in both doors. */
export function readKilnSeen(storage = liveStorage()) {
  return loadCrucibleMeta(storage).kilnSeen;
}

export function writeKilnSeen(seen, storage = liveStorage()) {
  const profile = loadCrucibleMeta(storage);
  profile.kilnSeen = seen;
  return saveCrucibleMeta(profile, storage);
}

/** Same receipts on both buses: the page reveals immediately, only the sim persists. */
export function bindToolDiscoveries(bus, state, meet) {
  const offs = [
    bus.on('presentation:powerOutcome', p => {
      if (p?.accepted !== true || p.ownerId !== state.playerId) return;
      const tool = p.power === 'rig' ? 'plow' : p.power;
      if (Object.hasOwn(SWARM_TOOL_ROUNDS, tool)) meet(tool);
    }),
    bus.on('telekinesis:enter', () => meet('tk')),
    bus.on('run:pilotCardChosen', p => {
      if (Object.hasOwn(SWARM_TOOL_CARDS, p?.nodeId)) meet(SWARM_TOOL_CARDS[p.nodeId]);
    }),
  ];
  return () => { for (const off of offs) off(); };
}

/** What sets off a bomb the pilot threw. A card, a cook-off or a Dart going off is not him using the Bomb. */
const PILOT_BOMB_TRIGGERS = new Set(['manual', 'proximity', 'slam', 'haul_burst']);

/**
 * Same receipts on both buses, as above: the page takes a tool's lesson off the glass, the simulation files the
 * verb. Pull, Shove and Pin count when the press did something (a Shove that reached nobody, or a Pin whose
 * mark died, did not), and only the pilot's own press reports: a drop's or a card's blast has no such receipt.
 */
export function bindToolUses(bus, state, done) {
  const his = p => p?.ownerId != null && p.ownerId === state?.playerId;
  const offs = [
    bus.on('presentation:powerOutcome', p => {
      if (p?.accepted === true && his(p) && (p.power === 'pull' || p.power === 'shove' || p.power === 'pin')) done(p.power);
    }),
    bus.on('charge:detonated', p => { if (his(p) && PILOT_BOMB_TRIGGERS.has(p.trigger)) done('bomb'); }),
    bus.on('bombs:detonated', p => { if (his(p)) done('bomb'); }),
    bus.on('fields:plowLaunched', p => { if (p?.count > 0) done('plow'); }),
  ];
  return () => { for (const off of offs) off(); };
}

/** Bind the successful use events at the simulation's combat owner. */
export function bindFirstHourVerbs(bus, state) {
  const offs = [];
  const landed = new Set();
  const recorded = new Set();
  function recordToolSeen(tool) {
    if (recorded.has(tool)) return;
    const profile = loadCrucibleMeta();
    if (!(profile.toolsSeen[tool] > 0)) {
      profile.toolsSeen[tool] = 1;
      if (!saveCrucibleMeta(profile)) return;
    }
    recorded.add(tool);
  }
  let bounced = false; // a haul on the Rope has met a ship too big for it, this run
  offs.push(bus.on('run:started', () => { recorded.clear(); bounced = false; }));
  offs.push(bindToolDiscoveries(bus, state, recordToolSeen));
  offs.push(bus.on('run:waveStarted', p => {
    for (const tool of Object.keys(SWARM_TOOL_ROUNDS)) {
      if (swarmToolShown(p, tool)) recordToolSeen(tool);
    }
  }));
  offs.push(bus.on('massline:throw', p => { if (p?.cut?.accepted !== false) recordToolSeen('letGo'); }));
  offs.push(bus.on('haul:launched', p => {
    recordToolSeen('letGo');
    if (bounced && p?.count >= SWARM_HAUL_LESSON_AT) recordToolSeen('throwBack');
  }));
  offs.push(bus.on('haul:grew', () => recordToolSeen('haul')));
  offs.push(bus.on('haul:shed', p => { if (p?.cause === 'ship') bounced = true; }));
  offs.push(bus.on('game:started', () => landed.clear()));
  offs.push(bus.on('tether:latched', p => {
    if (p?.targetId == null || (p.sourceId != null && p.sourceId !== state.playerId)) return;
    recordFirstHourVerb('rope');
    if (state.entities?.get?.(p.targetId)?.type === 'wreck') recordToolSeen('wreckRope');
  }));
  offs.push(bus.on('telekinesis:cast', p => {
    if (p?.thrown > 0) recordFirstHourVerb('tk');
  }));
  // A lock the pilot made (survivalAnnounce filters auto-fire and kill hand-offs before emitting).
  offs.push(bus.on('swarm:targetLocked', p => { if (p?.targetId != null) recordFirstHourVerb('tab'); }));
  offs.push(bindToolUses(bus, state, recordFirstHourVerb));
  offs.push(bus.on('combat:collisionConsequence', p => {
    const prov = p?.provenance;
    if (prov?.actorId === state.playerId && ['telekinesis', 'massline_throw', 'massline', 'rope_throw', 'massline_whip', 'tether_throw', 'tow_flail'].includes(prov.tag)) {
      const key = Number.isFinite(prov.appliedTick) ? `${prov.tag}:${prov.appliedTick}` : null;
      if (key && landed.has(key)) return;
      if (key) { if (landed.size >= 256) landed.delete(landed.values().next().value); landed.add(key); }
      recordFirstHourVerb('throw');
    }
  }));
  return () => { for (const off of offs) off(); };
}

/* ---------------------------------------------------------------------------------------------- */
/* SWARM-05 §7.2 — the door is the hangar. Buys pass through the swarmHangar owner's own verbs    */
/* against the profile bag this module alone persists: load, buy, save. A refused buy returns the  */
/* owner's reason verbatim — the surface shows it, never a guessed one.                            */
/* ---------------------------------------------------------------------------------------------- */

export function buyCrucibleHangarHull(hullId, price, storage = liveStorage()) {
  const profile = loadCrucibleMeta(storage);
  const result = buyHull(profile && profile.hangar, hullId, price);
  if (!result || !result.ok || result.duplicate === true) {
    return { ok: false, reason: result && result.duplicate ? 'owned' : (result && result.reason) || 'refused', hangar: profile.hangar };
  }
  profile.hangar = result.hangar;
  if (!saveCrucibleMeta(profile, storage)) return { ok: false, reason: 'save_failed', hangar: result.hangar };
  return { ok: true, hangar: result.hangar, profile };
}

/** The door reads crossover hulls and the active daily and weekly challenge ledgers. */
export function crucibleSwarmDepthView(profile = null, storage = liveStorage()) {
  const bag = profile ? migrateProfile(profile) : loadCrucibleMeta(storage);
  const challenges = migrateChallenges(bag.challenges);
  const dateKey = utcDateKeyNow();
  const weekKey = utcWeekKeyNow();
  const weeklyId = weeklyMutatorForNow();
  return {
    crossover: migrateCrossover(bag.crossover),
    challenges: {
      done: crucibleChallengesDone(bag),
      daily: {
        dateKey,
        claimed: !!(dateKey && challenges.daily[dateKey]),
        waves: SWARM_CHALLENGE_DAILY_WAVES,
        bounty: SWARM_CHALLENGE_DAILY_BOUNTY,
      },
      weekly: {
        weekKey,
        mutatorId: weeklyId || null,
        claimed: !!(weekKey && challenges.weekly[weekKey]),
        waves: SWARM_CHALLENGE_WEEKLY_WAVES,
        bounty: SWARM_CHALLENGE_WEEKLY_BOUNTY,
      },
    },
    stars: swarmLadderStarTotal(bag.ladder),
  };
}

/** Metadata only: naming a run never settles it again or touches any rewards. */
export function submitCabinetInitials(entryId, value, storage = liveStorage()) {
  const initials = normalizeCabinetInitials(value);
  if (!initials) return { ok: false, reason: 'Use exactly three letters or digits (A–Z, 0–9).' };
  const profile = loadCrucibleMeta(storage);
  const entry = profile.cabinet.entries.find(row => row.id === entryId);
  if (!entry) return { ok: false, reason: 'This run is no longer on the local board.' };
  entry.initials = initials;
  if (!saveCrucibleMeta(profile, storage)) return { ok: false, reason: 'Initials could not be saved. Please retry.' };
  return { ok: true, initials, entry, profile };
}

/** Each configuration/date is its own board. Unknown progress has no ordinal rank. */
export function cabinetBoardRows(profile, { recordRules, dailyDateKey } = {}) {
  const groups = new Map();
  for (const entry of migrateCabinet(profile?.cabinet).entries) {
    const result = entry.result;
    if (recordRules && recordKey(result) !== recordKey({ recordRules })) continue;
    if (dailyDateKey !== undefined && (result.dailyDateKey || null) !== (dailyDateKey || null)) continue;
    const group = `${recordKey(result)}:${result.dailyDateKey || ''}`;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push({ ...entry, group, rank: null });
  }
  const rows = [];
  for (const entries of groups.values()) {
    const known = entries.filter(row => compareRunRecords(row.result, row.result) !== null);
    known.sort((a, b) => -compareRunRecords(a.result, b.result));
    known.forEach((row, index) => {
      row.rank = index && compareRunRecords(row.result, known[index - 1].result) === 0
        ? known[index - 1].rank : index + 1;
    });
    rows.push(...known, ...entries.filter(row => row.rank === null));
  }
  return rows;
}

export function bestLineRows(profile) {
  return (profile?.bestLines || []).map(line => ({ ...line, rulesComplete: line.recordRules?.complete === true,
    namedLine: line.acts.map(a => a.name).join(' → '),
    videoStatus: line.videoAvailable ? 'Video available' : 'Video unavailable · causal account retained' }));
}

function retainBestLine(lines, incoming) {
  const line = normalizeBestLine(incoming);
  const prior = (lines || []).filter(Boolean);
  if (!line || prior.some(x => x.id === line.id)) return prior;
  // Stable sort preserves exact point ties; this is a secondary record, never the Swarm ranking.
  return [...prior, line].sort((a, b) => b.points - a.points).slice(0, BEST_LINE_RETAIN_CAP);
}

function applyRecord(row, compact) {
  const next = { ...emptyRecord(), ...row };
  next.attempts += 1;
  const score = Number.isInteger(compact.score) ? compact.score : 0;
  const deepest = Number.isInteger(compact.deepestWave) ? compact.deepestWave : 0;
  const kills = Number.isInteger(compact.kills) ? compact.kills : 0;
  const order = next.bestResult ? compareRunRecords(compact, next.bestResult) : 1;
  if (order > 0) {
    next.bestResult = cloneJson(compact);
    next.bestSeed = compact.seed;
    next.tiedResults = [cloneJson(compact)];
    next.tieCount = 1;
  } else if (order === 0) {
    next.tieCount += 1;
    next.tiedResults = [...next.tiedResults, cloneJson(compact)].slice(-CRUCIBLE_HISTORY_LIMIT);
  }
  // Independent historical maxima are labelled as such; neither chooses the primary seed.
  if (score > next.bestScore) next.bestScore = score;
  if (deepest > next.deepestWave) next.deepestWave = deepest;
  if (kills > next.bestKills) next.bestKills = kills;
  if (compact.outcome === 'victory') {
    next.victories += 1;
    if (Number.isFinite(compact.durationS)
      && (!Number.isFinite(next.bestWinTimeS) || compact.durationS < next.bestWinTimeS)) {
      next.bestWinTimeS = compact.durationS;
    }
  }
  return next;
}

function applyLifetime(lifetime, compact) {
  const next = { ...emptyLifetime(), ...lifetime };
  next.runs += 1;
  if (compact.outcome === 'victory') {
    next.victories += 1;
    if (Number.isFinite(compact.durationS)
      && (!Number.isFinite(next.bestWinTimeS) || compact.durationS < next.bestWinTimeS)) {
      next.bestWinTimeS = compact.durationS;
    }
  } else if (compact.outcome === 'aborted') next.aborted += 1;
  else next.defeats += 1;
  const deepest = Number.isInteger(compact.deepestWave) ? compact.deepestWave : 0;
  const score = Number.isInteger(compact.score) ? compact.score : 0;
  const kills = Number.isInteger(compact.kills) ? compact.kills : 0;
  if (Number.isInteger(compact.bestChain) && compact.bestChain > next.bestCombo) next.bestCombo = compact.bestChain;
  if (compact.buildName && (score > next.bestScore || (score === next.bestScore && !next.bestBuild))) next.bestBuild = compact.buildName;
  if (deepest > next.deepestWave) next.deepestWave = deepest;
  if (score > next.bestScore) next.bestScore = score;
  if (kills > next.bestKills) next.bestKills = kills;
  return next;
}

/**
 * Per-run confidence (INF-040). An estimate, never a stake: it moves with one fixed rule —
 * half a point of prior plus a tenth per cleared wave, capped — and it touches no wallet,
 * no score, no award. Nothing in the sim spends, stakes, or multiplies it, because there
 * is no wager anywhere in this module: confidence is observed, then read back as advice.
 * A pure function of cleared waves, so identical play histories always produce identical
 * confidence sequences under fixed-seed replay.
 */
export const CONFIDENCE_START = 0.5;
export const CONFIDENCE_WAVE_STEP = 0.1;
export const CONFIDENCE_CAP = 0.9;
export const OVERCONFIDENT_DEATH_AT = 0.7;
export const OVERCONFIDENCE_STREAK_AT = 2;

export function runConfidenceFor(wavesCleared) {
  const cleared = Number.isInteger(wavesCleared) && wavesCleared > 0 ? wavesCleared : 0;
  return Math.min(CONFIDENCE_CAP, CONFIDENCE_START + CONFIDENCE_WAVE_STEP * cleared);
}

/** A destructive overconfidence: the run died while its estimate said it was fine. */
export function isDestructiveOverconfidence(row) {
  return !!row && row.outcome === 'defeat'
    && typeof row.confidence === 'number' && row.confidence >= OVERCONFIDENT_DEATH_AT;
}

/** Trailing rows of destructive overconfidence — history is oldest-first, so walk back. */
export function overconfidenceStreak(history) {
  const rows = Array.isArray(history) ? history : [];
  let streak = 0;
  for (let index = rows.length - 1; index >= 0; index--) {
    if (!isDestructiveOverconfidence(rows[index])) break;
    streak++;
  }
  return streak;
}

/**
 * Mutator ids a mid-run pact signed onto this run. The provenance rides
 * `run.telemetry.pacts` (the wager seam `_acceptPact` stamps), with the durable
 * `run.modifiers` pact ledger as the fallback so a run whose telemetry bag was rebuilt
 * still carries its signature.
 */
function pactMutatorIds(result, run) {
  const ids = [];
  const push = (id) => {
    if (typeof id === 'string' && id && !ids.includes(id)) ids.push(id);
  };
  const scan = (rows) => {
    if (!Array.isArray(rows)) return;
    for (const row of rows) push(typeof row === 'string' ? row : row && row.mutatorId);
  };
  scan(result && result.pacts);
  scan(run && run.telemetry && run.telemetry.pacts);
  if (run && Array.isArray(run.modifiers)) {
    for (const row of run.modifiers) if (row && row.kind === 'pact') push(row.mutatorId);
  }
  return ids;
}

/**
 * The pact rows a record files — which handicap bound, and the wave the signature landed.
 * The same sources pactMutatorIds reads, so the row and the exclusion can never disagree.
 */
function pactRecordRows(result, run) {
  const out = [];
  const push = (mutatorId, wave) => {
    if (typeof mutatorId !== 'string' || !mutatorId) return;
    if (out.some((row) => row.mutatorId === mutatorId)) return;
    out.push({ mutatorId, wave: Number.isInteger(wave) && wave > 0 ? wave : null });
  };
  const scan = (rows) => {
    if (!Array.isArray(rows)) return;
    for (const row of rows) {
      if (typeof row === 'string') push(row, null);
      else if (row && typeof row === 'object') push(row.mutatorId, row.wave);
    }
  };
  scan(result && result.pacts);
  scan(run && run.telemetry && run.telemetry.pacts);
  if (run && Array.isArray(run.modifiers)) {
    for (const row of run.modifiers) {
      if (row && row.kind === 'pact') push(row.mutatorId, row.wave);
    }
  }
  return out;
}

// The scorecard and Play again both need the opening challenge. The live
// arena also carries the mechanics of separate wagers and mid-run signatures.
export function openingChallengeMutators(run, result = null, ids = run?.arenaMutators) {
  if (!Array.isArray(ids) || !ids.length) return [];
  // SWARM-06: a Threat's mutator-shaped wager (No Re-rolls, Draftless) rides run.arenaMutators
  // for its mechanics, but it is the run's OWN difficulty contract — recorded on
  // compact.threats — never a side-door mutator. Kept out of compact.mutators so an honest
  // wager cannot kick a ladder run off the climb it paid difficulty to fly.
  const wagerMutators = new Set(swarmThreatMutatorIds(
    (result && Array.isArray(result.threats) && result.threats)
    || (run && run.telemetry && Array.isArray(run.telemetry.threats) && run.telemetry.threats)
    || []));
  // A signed mid-run pact (the armory's One Hull wager) folds its mutator into
  // run.arenaMutators the same way — kept out of compact.mutators so a mid-flight signature
  // cannot relabel the climb it joined. The signature itself files on compact.pacts below,
  // the same double truth compact.threats keeps for a wager.
  const pactMutators = new Set(pactMutatorIds(result, run));
  return ids.filter(id => !wagerMutators.has(id) && !pactMutators.has(id));
}

export function compactRunResult(result, run, newly) {
  const challenge = challengeFromRun(run);
  const dailyDateKey = resolveDailyDateKey(result, run);
  const compact = {
    schemaVersion: 1,
    outcome: result && result.outcome ? result.outcome : null,
    seed: result && Number.isInteger(result.seed) ? result.seed : (run && Number.isInteger(run.seed) ? run.seed : 0),
    arenaId: (result && result.arenaId) || (run && run.arenaId) || null,
    ruleset: challenge.ruleset,
    trialId: challenge.trialId,
    mutators: openingChallengeMutators(run, result, challenge.mutators),
    wave: result && Number.isInteger(result.wave) ? result.wave : 0,
    // SWARM-04: the round the run began at — 1 for a fresh ladder attempt, the checkpoint's
    // first wave for a head start. Without it a 10-round clear from Round 11 would read as
    // rounds 1–10 cleared and pay the wrong zone's stars.
    startWave: Number.isInteger(result && result.startWave) && result.startWave > 0
      ? result.startWave
      : (run && run.telemetry && Number.isInteger(run.telemetry.startWave)
        ? run.telemetry.startWave
        : 1),
    deepestWave: result && Number.isInteger(result.deepestWave) ? result.deepestWave : 0,
    // C01-01 — the run's sim duration rides the row so a win can hold the line's fastest time.
    durationS: Number.isFinite(result && result.durationS) ? result.durationS : null,
    wavesCleared: result && Number.isInteger(result.wavesCleared) ? result.wavesCleared : 0,
    kills: result && Number.isInteger(result.kills) ? result.kills : 0,
    score: result && Number.isInteger(result.score) ? result.score : 0,
    bestChain: Number.isInteger(result?.bestChain) && result.bestChain >= 0 ? result.bestChain : 0,
    buildName: typeof result?.buildName === 'string' ? result.buildName.trim().slice(0, 80) || null : null,
    credits: result && Number.isInteger(result.credits) ? result.credits : 0,
    xp: result && Number.isInteger(result.xp) ? result.xp : 0,
    // INF-040: the estimate files with the row it describes. Score, credits, and every
    // award are set above from the result alone — confidence never feeds them.
    confidence: runConfidenceFor(result && result.wavesCleared),
    picks: Array.isArray(result && result.picks) ? result.picks.map((pick) => ({
      verb: pick && pick.verb ? pick.verb : null,
      defId: pick && pick.defId ? pick.defId : null,
      wave: Number.isInteger(pick && pick.wave) ? pick.wave : null,
    })) : [],
    unlocksEarned: Array.isArray(newly) ? newly.slice() : [],
  };
  if (dailyDateKey) compact.dailyDateKey = dailyDateKey;
  // The signature itself is part of the run's truth: the row still says the ship flew bound
  // (and from which wave), it just never lets the signature pose as the launch contract.
  const pacts = pactRecordRows(result, run);
  if (pacts.length) compact.pacts = pacts;
  if (typeof (result && result.kitId) === 'string' && result.kitId) compact.kitId = result.kitId;
  if (Number.isInteger(result && result.stuntScore) && result.stuntScore >= 0) compact.stuntScore = result.stuntScore;
  if (Number.isInteger(result && result.physicsKills) && result.physicsKills >= 0) compact.physicsKills = result.physicsKills;
  // SWARM-08 B5 — the journey rides the row that records it. The result snapshot wins; the live
  // run's telemetry is the fallback for any caller that settles straight from the run.
  const circuitSrc = result?.circuit ?? run?.telemetry?.circuit;
  const circuit = normalizeCircuitState(circuitSrc);
  if (circuit) compact.circuit = circuit;
  // RC-CRUCIBLE-DOOR (row 481) — the Grudge Ledger's raw material: what ended the run, filed
  // on the defeat row itself so later reads never re-derive it from a replay.
  const deathBy = normalizeDeathBy(result && result.deathBy);
  if (deathBy && (compact.outcome === 'defeat' || compact.outcome === 'death')) compact.deathBy = deathBy;
  compact.recordRules = recordRulesFor(result || {}, run || {});
  Object.assign(compact, roundProgress({ ...run, ...result }));
  compact.bestLine = normalizeBestLine({ ...result?.bestLine, seed: compact.seed, recordRules: compact.recordRules });
  return compact;
}

function resolveDailyDateKey(result, run) {
  const candidates = [
    run?.telemetry?.dailyDateKey,
    result && result.dailyDateKey,
    run && run.dailyDateKey,
    lastQueuedDailyDateKey(),
  ];
  for (const value of candidates) {
    if (isUtcDateKey(value)) return value;
  }
  return null;
}

function applyDailyBoard(daily, compact, recordedAt) {
  const dateKey = compact && compact.dailyDateKey;
  if (!isUtcDateKey(dateKey)) return daily && daily.byDate ? daily : emptyDaily();
  const prevBag = daily && asObject(daily) ? daily : emptyDaily();
  const byDate = { ...(asObject(prevBag.byDate) ? prevBag.byDate : {}) };
  const prev = asObject(byDate[dateKey]) ? byDate[dateKey] : null;
  const score = Number.isInteger(compact.score) ? compact.score : 0;
  const deepest = Number.isInteger(compact.deepestWave) ? compact.deepestWave : 0;
  const seed = Number.isInteger(compact.seed) ? compact.seed : (prev && Number.isInteger(prev.seed) ? prev.seed : 0);
  const row = {
    dateKey,
    seed,
    bestScore: prev && Number.isInteger(prev.bestScore) ? prev.bestScore : 0,
    deepestWave: prev && Number.isInteger(prev.deepestWave) ? prev.deepestWave : 0,
    attempts: (prev && Number.isInteger(prev.attempts) ? prev.attempts : 0) + 1,
    lastOutcome: compact.outcome || (prev && prev.lastOutcome) || null,
    recordedAt,
  };
  if (score >= row.bestScore) row.bestScore = score;
  if (deepest > row.deepestWave) row.deepestWave = deepest;
  byDate[dateKey] = row;
  return { ...prevBag, byDate: pruneDailyByDate(byDate) };
}

function hangarEndedAt(value) {
  if (value == null) return undefined;
  if (typeof value === 'string' || typeof value === 'number') return value;
  if (typeof value === 'object') {
    const tick = value.tick != null ? value.tick : '';
    const simTime = value.simTime != null ? value.simTime : '';
    if (tick === '' && simTime === '') return undefined;
    // settleKey joins this into one string. A stamp object would collapse every death together.
    return `${tick}:${simTime}`;
  }
  return String(value);
}

/**
 * Same-seed attempts may share their end stamp. Allocate from this profile's settled runs and
 * from purses still owed by a failed write (T12): runSession mints at begin, before the queued
 * settlement flushes, so an owed ordinal must not be handed to the new run.
 */
export function nextSwarmBankOrdinal(hangar) {
  let latest = 0;
  const settled = hangar && Array.isArray(hangar.settledKeys) ? hangar.settledKeys : [];
  for (const key of [...settled, ...owedSettlements.keys()]) {
    const ordinal = Number(/^run:swarm-purse:(\d+):[01]$/.exec(key)?.[1]);
    if (Number.isSafeInteger(ordinal)) latest = Math.max(latest, ordinal);
  }
  return latest + 1;
}

function hangarBankInput(result, run) {
  const src = result && typeof result === 'object' ? result : {};
  const runSrc = run && typeof run === 'object' ? run : {};
  const outcome = typeof src.outcome === 'string' ? src.outcome : '';
  // SWARM-08 B5 — a completed Circuit banks its earned purse in full on a win. The completion is
  // read from the Circuit stamp itself, never assumed from a victory label. A death is still the
  // ordinary half, because bankFraction checks death before it checks cashOut.
  const circuitSrc = src.circuit ?? runSrc.telemetry?.circuit;
  const circuit = normalizeCircuitState(circuitSrc);
  const isCircuit = circuitSrc != null || src.recordRules?.circuit != null || runSrc.recordRules?.circuit != null;
  const circuitComplete = !!(circuit && circuit.status === 'completed'
    && circuit.clearedStages === CIRCUIT_STAGE_COUNT && circuit.wonAtWave === CIRCUIT_TOTAL_ROUNDS
    && outcome === 'victory');
  const ordinal = runSrc.telemetry?.swarmBankOrdinal;
  const swarmRunId = Number.isSafeInteger(ordinal) && ordinal > 0
    ? `swarm-purse:${ordinal}:${runSrc.telemetry.deepContinued === true ? 1 : 0}` : null;
  // T12: runs with no purse ordinal (every non-Swarm ruleset) fell back to the
  // content key seed:endedAt:wave:outcome, so a same-seed Again dying at the same
  // tick collided with the settled key and its bank was refused as a duplicate.
  // The runSession retire token is minted fresh per run (serial++ at begin), so
  // token+seed+end-stamp is exact in-session. The serial restarts every page load,
  // so the key also carries the old content key's wave and outcome: across
  // sessions it is never weaker than the legacy key. Absent token: null — the
  // legacy fallback key, unchanged.
  const retireToken = Number.isSafeInteger(runSrc.retireToken) ? runSrc.retireToken : null;
  const retireRunId = retireToken != null
    ? `retire:${retireToken}:${src.seed != null ? src.seed : runSrc.seed}:${hangarEndedAt(src.endedAt) || 'na'}`
      + `:${src.wave != null ? src.wave : (runSrc.wave ?? 0)}:${outcome || 'open'}`
    : null;
  return {
    credits: bankableRunCredits(runSrc, src.credits ?? 0),
    // The window's middle seat: salvage the pilot already banked mid-run rides the run's
    // telemetry stamp, spent out of the purse when it was secured — applyBank adds it on top
    // of whatever fraction the ending pays on the remainder, so it is never paid twice.
    // A result may also carry the figure flat when the run object is not in hand.
    securedCredits: src.securedCredits != null
      ? src.securedCredits
      : (runSrc.telemetry && runSrc.telemetry.securedBounty),
    // The results plate says "defeat". The hangar banks a death. A Circuit stamps 'victory'
    // only when its own completion law holds; a broken route's win label banks nothing, the
    // same way its 'extracted' already settles as 'aborted'.
    outcome: outcome === 'defeat' ? 'death'
      : (isCircuit && (outcome === 'extracted' || (outcome === 'victory' && !circuitComplete))
        ? 'aborted' : outcome),
    cashOut: isCircuit ? circuitComplete : src.cashOut === true,
    wavesCleared: src.wavesCleared != null ? src.wavesCleared : src.wave,
    wave: src.wave != null ? src.wave : runSrc.wave,
    runId: src.runId ?? runSrc.runId ?? swarmRunId ?? retireRunId,
    seed: src.seed != null ? src.seed : runSrc.seed,
    endedAt: hangarEndedAt(src.endedAt),
  };
}

export function settleCrucibleRun({ result, run, profile = null, storage = liveStorage() } = {}) {
  if (run?.telemetry?.saucerFlight || result?.saucerFlight) return null;
  const loaded = profile ? migrateProfile(profile) : loadCrucibleMeta(storage);
  // RC-CRUCIBLE-DOOR (row 481): the drill's promise — "no records, no rewards, nothing carried
  // back". recordRulesFor is the one normalization: an explicit practice flag on either input
  // and a 'practice' mode stamped into provided rules both land on the same truth here.
  const isPractice = recordRulesFor(result || {}, run || {}).mode === 'practice';
  const bankInput = isPractice ? null : hangarBankInput(result, run);
  // T12 round 2: the owed-set keys for this attempt — the ordinary settle key,
  // and the retire shape's (its bank input rides outcome 'aborted'). Practice
  // has no bank input, so derive the same input the bank would have used.
  const owedKey = settleKey(bankInput || hangarBankInput(result, run));
  const retireKey = settleKey({
    ...(bankInput || hangarBankInput(result, run)), outcome: 'aborted', cashOut: false,
  });
  if (result?.stopReason === 'player_retired') {
    // Retire closes the run without a record or payout from its unbanked purse.
    // Salvage explicitly secured at a refit still comes home.
    if (!bankInput || !(bankInput.securedCredits > 0)) { noteSettlementLanded(retireKey); return null; }
    const bank = applyBank(loaded.hangar, { ...bankInput, outcome: 'aborted', cashOut: false });
    if (bank.banked <= 0) { noteSettlementLanded(retireKey); return null; }
    const next = { ...loaded, hangar: bank.hangar };
    if (!saveCrucibleMeta(next, storage)) { noteSettlementOwed(retireKey); return null; }
    noteSettlementLanded(retireKey);
    return {
      profile: next,
      result: { bankedBounty: bank.banked, hangarBounty: bank.hangarBounty, cashOut: false },
      unlocksEarned: [],
    };
  }
  // A drill settles the Hangar as an empty run — bounty untouched, no settle key spent — and
  // earns no unlocks. evaluateUnlocks also refuses a practice-shaped result on its own; this
  // gate is the one that can see the run-side flag.
  const bank = applyBank(loaded.hangar, bankInput);
  // T12: applyBank only spends the settle key when the ending pays (banked or a
  // paying fraction). A zero-fraction ending (aborted) left its key unspent, so a
  // duplicate notification re-filed the whole record (history, lifetime, daily,
  // cabinet) and the next Again re-read the same purse ordinal. Spend the exact
  // key here for every non-practice settle — practice keeps bankInput null and
  // spends nothing, as its door promises. Rewards are untouched: the key only
  // ever refuses a replay of the same identity.
  if (bankInput && !bank.duplicate) {
    const key = settleKey(bankInput);
    if (!bank.hangar.settledKeys.includes(key)) bank.hangar.settledKeys.push(key);
  }
  // A delivered purse also spent its progression. Replaying the same terminal
  // receipt must not file a second record, consume the next tape or grant unlocks.
  if (bank.duplicate && bankInput?.runId != null) {
    noteSettlementLanded(owedKey);
    return {
      profile: loaded,
      result: { bankedBounty: 0, hangarBounty: bank.hangarBounty, cashOut: bank.cashOut },
      unlocksEarned: [],
    };
  }
  const evaluated = isPractice
    ? { unlocks: { ...(asObject(loaded.unlocks) || {}) }, newly: [] }
    : evaluateUnlocks(loaded, {
      ...(result || {}),
      ruleset: result?.ruleset ?? run?.ruleset,
      recordRules: recordRulesFor(result || {}, run || {}),
      startWave: result?.startWave ?? run?.telemetry?.startWave ?? 1,
    }, undefined, run || {});
  const compact = compactRunResult(result || {}, run || {}, evaluated.newly);
  // Invalid Circuit data remains a Circuit for isolation even though it cannot publish a
  // valid journey summary. It must never silently regain ordinary ladder/challenge authority.
  const isCircuit = compact.circuit != null || compact.recordRules.circuit != null;
  const line = compact.bestLine;
  delete compact.bestLine;
  if (line) compact.bestLineId = line.id;
  const key = recordKey(compact);
  const records = loaded.records || { byKey: {}, lifetime: emptyLifetime() };
  const byKey = { ...(records.byKey || {}) };
  byKey[key] = applyRecord(byKey[key], compact);
  const recordedAt = nowIso();
  // T12: peek, don't take — the tape is consumed only after the save lands, so a
  // failed write retried later files the same ghost instead of losing it.
  const tape = peekGhostTape();
  let ghosts = loaded.ghosts && loaded.ghosts.byHash ? loaded.ghosts : emptyGhosts();
  // SWARM-08 B5 — a Circuit ghost would replay without its route, so the tape is consumed but
  // never published as a reproduction of this run.
  if (!isCircuit && tape && tape.frames.length) {
    ghosts = upsertGhost(ghosts, tape, recordedAt, compact.recordRules);
    compact.ghostHash = ghosts.lastHash;
  }
  compact.bankedBounty = bank.banked;
  compact.hangarBounty = bank.hangarBounty;
  compact.cashOut = bank.cashOut;
  // SWARM-04: settle the run onto the curated ladder — stars per cleared zone, best wave,
  // and the checkpoint a zone boss unlocks. Only the arena's own seed counts: a Daily or a
  // typed Custom seed is honest play that simply does not pay stars (isSwarmLadderRun).
  const ladderEval = !isCircuit && isSwarmLadderRun(compact)
    ? applySwarmLadderResult(loaded.ladder, {
      arenaId: compact.arenaId,
      startWave: Number.isInteger(compact.startWave) && compact.startWave > 0 ? compact.startWave : 1,
      lastClearedWave: (Number.isInteger(compact.startWave) && compact.startWave > 0 ? compact.startWave : 1)
        + (Number.isInteger(compact.wavesCleared) ? compact.wavesCleared : 0) - 1,
      deepestWave: compact.deepestWave,
      zoneChains: result && result.zoneChains,
      zoneDeaths: result && result.zoneDeaths,
    })
    : null;
  if (ladderEval && (ladderEval.delta.newStars > 0 || ladderEval.delta.newCheckpoint)) {
    compact.ladderDelta = ladderEval.delta;
  }
  // SWARM-06: the crossover ledger — a Swarm run whose cleared span covers an earn wave (the
  // Round 10 boss for the Saucer) writes the proof here. Practice runs and non-swarm rulesets
  // earn nothing; already-earned ids never re-fire (applyCrossoverResult owns both laws).
  // SWARM-08 B5 — a Circuit journey proves nothing on the ordinary Swarm crossover ledger.
  const crossEval = isCircuit
    ? { crossover: loaded.crossover, earned: [] }
    : applyCrossoverResult(loaded.crossover, {
      ...crossoverFactsFor(compact),
      at: recordedAt,
    });
  if (!isCircuit && !isPractice) recoverSaucerProgress(crossEval.crossover, compact);
  if (crossEval.earned.length) {
    compact.crossoverEarned = crossEval.earned.map((entry) => entry.id);
  }
  // fh2-u-champion-bounties: the same settled span proves which Pit champions fell — the
  // record Adventure boards read. A Circuit journey proves nothing here either.
  const championFacts = crossoverFactsFor(compact);
  const championEval = isCircuit
    ? { championsBroken: normalizeChampionsBroken(loaded.championsBroken), newly: [] }
    : applyChampionsBrokenResult(loaded.championsBroken, {
      ...championFacts,
      arenaId: compact.arenaId || (compact.recordRules && compact.recordRules.arenaId) || null,
    }, recordedAt);
  if (championEval.newly.length) {
    compact.championsBroken = championEval.newly.slice();
  }
  // W4-2 Shop Window: every settled run also records what the pilot FLEW — the fitted guns
  // and the hull — into the discovery ledger, so the window can point at the Adventure
  // source for each. Practice discovers honestly: seeing is not earning.
  if (!isCircuit) {
    const loadoutRows = run && run.telemetry && Array.isArray(run.telemetry.loadout) ? run.telemetry.loadout : [];
    const pickIds = compact.picks.map((pick) => pick && pick.defId).filter(Boolean);
    const weaponIds = [...new Set([
      ...loadoutRows.map((row) => row && row.defId).filter((id) => typeof id === 'string' && id.startsWith('wpn_')),
      ...pickIds.filter((id) => typeof id === 'string' && id.startsWith('wpn_')),
    ])];
    const hullId = (run && run.telemetry && run.telemetry.hullId)
      || result?.swarmBuild?.hullId || result?.hullId || null;
    const discoveryWave = Number.isInteger(compact.deepestWave) && compact.deepestWave > 0 ? compact.deepestWave : 1;
    crossEval.crossover = recordSwarmDiscovery(crossEval.crossover, {
      weaponIds, hullId, wave: discoveryWave, at: recordedAt,
    }).crossover;
    const id = result?.witnessedRank;
    if (!isPractice && run?.ruleset === 'swarm' && Object.hasOwn(SWARM_RANK_TRAITS, id)
      && swarmRunRank(run, id) > 0) {
      const ledger = crossEval.crossover;
      ledger.seenRanks = [id, ...(ledger.seenRanks || []).filter(previous => previous !== id)];
    }
  }
  // SWARM-06: challenge purses and the Threat wager's Bounty multiplier ride the Hangar bounty —
  // Swarm's own wallet. bank.hangar is this module's bag, so the additions are honest writes.
  const threatIds = Array.isArray(result && result.threats) ? result.threats
    : (run && run.telemetry && Array.isArray(run.telemetry.threats) ? run.telemetry.threats : []);
  const threatMult = swarmThreatBountyMult(threatIds);
  if (threatMult !== 1 && bank.banked > 0) {
    const bonus = Math.round(bank.banked * (threatMult - 1));
    bank.hangar = { ...bank.hangar, bounty: (bank.hangar.bounty || 0) + bonus };
    compact.threatBountyBonus = bonus;
    compact.hangarBounty = bank.hangar.bounty;
  }
  if (threatIds.length) compact.threats = threatIds.slice();
  // A drill claims no purse either: a practice run that happens to carry the weekly mutator or a
  // daily stamp still pays nothing into the chest.
  const challengeEval = isCircuit || isPractice
    ? { paid: [], challenges: loaded.challenges }
    : challengePayoutFor(compact, loaded.challenges, recordedAt);
  if (challengeEval.paid.length) {
    compact.challengeRewards = challengeEval.paid.map((row) => ({ ...row }));
    const total = challengeEval.paid.reduce((sum, row) => sum + row.bounty, 0);
    bank.hangar = { ...bank.hangar, bounty: (bank.hangar.bounty || 0) + total };
    compact.hangarBounty = bank.hangar.bounty;
  }
  // Row 489: the run's fixed-seed thresholds and authored victories settle onto
  // the Line ledger — practice earns nothing, and a Circuit journey's honest
  // waves/purse count the same as any run's.
  const lineMetaEval = isPractice
    ? { lineMeta: migrateLineMeta(loaded.lineMeta), newly: [] }
    : applyLineMetaResult(loaded.lineMeta, {
      wavesCleared: compact.wavesCleared,
      deepestWave: compact.deepestWave,
      cullPurse: bank.banked,
      authoredVictory: isAuthoredCourseVictory(result || {}, run || {}),
    }, recordedAt);
  if (lineMetaEval.newly.length) {
    compact.lineMetaEarned = lineMetaEval.newly.map((row) => row.id);
  }
  const cabinet = migrateCabinet(loaded.cabinet);
  if (cabinetEligible(compact) && !isPractice) {
    const identity = stableStringify({ seed: compact.seed, rules: compact.recordRules,
      outcome: compact.outcome, endedAt: result?.endedAt ?? null, progress: roundProgress(compact), score: compact.score });
    compact.cabinetEntryId = `${recordedAt}:${String(cabinet.nextId).padStart(16, '0')}:${hash32('swarm-cabinet', identity).toString(16)}`;
    cabinet.nextId += 1;
    cabinet.entries.push({ id: compact.cabinetEntryId, recordedAt, initials: null, result: cloneJson(compact) });
    cabinet.entries = cabinet.entries.slice(-CABINET_ENTRY_LIMIT);
  }
  const next = {
    ...loaded,
    schemaVersion: CRUCIBLE_META_SCHEMA_VERSION,
    unlocks: evaluated.unlocks,
    ladder: ladderEval ? ladderEval.ladder : loaded.ladder,
    crossover: crossEval.crossover,
    championsBroken: championEval.championsBroken,
    challenges: challengeEval.challenges,
    records: {
      byKey,
      lifetime: isPractice ? records.lifetime : applyLifetime(records.lifetime, compact),
    },
    history: [...(Array.isArray(loaded.history) ? loaded.history : []), compact].slice(-CRUCIBLE_HISTORY_LIMIT),
    cabinet,
    // SWARM-08 B5 — a Circuit route is not an ordinary Swarm daily row: the board stays as it
    // was. A drill files no standings either — even if a daily stamp leaked onto its envelope.
    daily: isCircuit || isPractice ? loaded.daily : applyDailyBoard(loaded.daily, compact, recordedAt),
    ghosts,
    bestLines: retainBestLine(loaded.bestLines, line),
    hangar: bank.hangar,
    lineMeta: lineMetaEval.lineMeta,
  };
  if (!saveCrucibleMeta(next, storage)) { noteSettlementOwed(owedKey); return null; }
  noteSettlementLanded(owedKey);
  takeGhostTape();
  consumeQueuedDailyDateKey();
  // INF-040: the streak rides home on the result so the review surface can answer repeated
  // destructive overconfidence with advice — assisted flight, never a wager. There is no
  // daily-easy-mode and no cadet tier to name; the honest response points at the real
  // assists the settings already carry.
  compact.overconfidenceStreak = overconfidenceStreak(next.history);
  return {
    profile: next,
    result: compact,
    unlocksEarned: evaluated.newly.slice(),
  };
}

export function takeSaucerFlight() {
  const profile = loadCrucibleMeta();
  if (!saucerFlightAvailable(profile)) return false;
  profile.crossover.saucerFlown = true;
  return saveCrucibleMeta(profile);
}

/**
 * The {attacker, weapon} tag a defeat row files under. `normalizeDeathBy` accepts the live
 * receipt or a stored row; the stored row keeps only what the ledger prints.
 */
export function normalizeDeathBy(raw) {
  const src = asObject(raw);
  if (!src) return null;
  const attacker = shortField(src.attacker || (src.source && src.source.label));
  const weapon = shortField(src.weapon);
  if (!attacker && !weapon) return null;
  return { attacker, weapon };
}

/**
 * Row 481 — file the death the door will drill. survivalResults calls this when a
 * `player:death` lands outside any live survival run; the newest note replaces the older.
 * Returns the stored note, or null when the receipt carried nothing nameable.
 */
export function noteAdventureDeath(receipt, { sectorId = null, storage = liveStorage() } = {}) {
  const src = asObject(receipt);
  const note = normalizeAdventureDeath({
    attacker: src && (src.attacker || (src.source && src.source.label)),
    weaponId: src && src.weaponId,
    weapon: src && src.weapon,
    factionId: src && src.factionId,
    context: src && src.context,
    sectorId: sectorId || (src && src.sectorId),
    recordedAt: nowIso(),
  });
  if (!note) return null;
  const profile = loadCrucibleMeta(storage);
  profile.lastAdventureDeath = note;
  saveCrucibleMeta(profile, storage);
  return note;
}

/**
 * Row 481 — Run What Killed You: the drill offer derived from the filed Adventure death.
 * The seed is folded deterministically from the receipt — same death, same drill — so the
 * room the player practices in is the receipt made playable, never a fresh roll. Practice
 * law (queued by the door) keeps every reward off it.
 */
export function runWhatKilledYouOffer(profile) {
  const death = normalizeAdventureDeath(profile && profile.lastAdventureDeath);
  if (!death) return null;
  const identity = [death.attacker, death.weaponId, death.context, death.sectorId]
    .filter(Boolean).join('|') || 'unidentified';
  return {
    seed: hash32('rc481-run-what-killed-you', identity) || 1,
    attacker: death.attacker,
    weapon: death.weapon,
    sectorId: death.sectorId,
  };
}

export const GRUDGE_LEDGER_ROWS = 4;

/**
 * Row 481 — the Grudge Ledger: the top causes of filed Crucible defeats, most frequent
 * first. Rows without a filed cause count under "unidentified", which is honest — the row
 * names the gap rather than hiding it.
 */
export function grudgeLedgerFor(profile, limit = GRUDGE_LEDGER_ROWS) {
  const tally = new Map();
  for (const row of (profile && Array.isArray(profile.history) ? profile.history : [])) {
    if (!row || (row.outcome !== 'defeat' && row.outcome !== 'death')) continue;
    const deathBy = normalizeDeathBy(row.deathBy);
    const attacker = (deathBy && deathBy.attacker) || 'unidentified';
    const weapon = (deathBy && deathBy.weapon) || null;
    const key = `${attacker}|${weapon || ''}`;
    const prev = tally.get(key);
    if (prev) prev.count += 1;
    else tally.set(key, { attacker, weapon, count: 1 });
  }
  return [...tally.values()]
    .sort((a, b) => b.count - a.count || a.attacker.localeCompare(b.attacker))
    .slice(0, Math.max(1, Number.isInteger(limit) ? limit : GRUDGE_LEDGER_ROWS));
}

/**
 * Row 475 — the Trick Book: the seventeen named tricks, each marked proven when a filed Best
 * Line's acts name it. A trick nobody has ever banked stays listed — the book is the menu of
 * what the room recognises, not a trophy case. Variant flourishes (Around the World & co.)
 * attach to their primary's row.
 */
export function trickBookFor(profile) {
  const proven = new Set();
  const variants = new Map();
  for (const line of (profile && Array.isArray(profile.bestLines) ? profile.bestLines : [])) {
    for (const act of (line && Array.isArray(line.acts) ? line.acts : [])) {
      const id = act && typeof act.trickId === 'string' ? act.trickId : null;
      if (!id || !TRICK_DEFINITIONS[id]) continue;
      proven.add(id);
      if (Array.isArray(act.modifiers) === false && act && typeof act.variantId === 'string' && act.variantId) {
        const list = variants.get(id) || [];
        if (!list.includes(act.variantId)) list.push(act.variantId);
        variants.set(id, list);
      }
    }
  }
  return KNOWN_TRICK_IDS.map((id) => {
    const def = TRICK_DEFINITIONS[id];
    return Object.freeze({
      trickId: id,
      name: def.name,
      family: def.family,
      rarity: def.rarity,
      proven: proven.has(id),
      variants: Object.freeze((variants.get(id) || []).map((v) => STUNT_VARIANT_NAMES[v] || v)),
    });
  });
}

/**
 * Row 481 — the Case Files: the champions filed Circuit journeys actually beat. A stage
 * counts only when it was cleared AND its route entry was a real room — a service stop
 * never fought a champion. Ordered by the journey's boss sequence, then by name.
 */
export function caseFilesFor(profile) {
  const tally = new Map();
  for (const row of (profile && Array.isArray(profile.history) ? profile.history : [])) {
    const circuit = row && asObject(row.circuit);
    if (!circuit || !Array.isArray(circuit.route)) continue;
    const cleared = Number.isInteger(circuit.clearedStages) ? circuit.clearedStages : 0;
    if (cleared <= 0) continue;
    for (const entry of circuit.route) {
      if (!entry || !Number.isInteger(entry.stage) || entry.stage > cleared) continue;
      if (entry.nodeKind === 'service') continue;
      const bossId = CIRCUIT_BOSS_SEQUENCE[entry.stage - 1] || null;
      const boss = circuitBossFor(bossId);
      if (!boss) continue;
      const prev = tally.get(boss.id);
      if (prev) {
        prev.count += 1;
        prev.lastSeed = Number.isInteger(row.seed) ? row.seed : prev.lastSeed;
      } else {
        tally.set(boss.id, {
          championId: boss.id,
          label: boss.label || boss.id,
          stage: entry.stage,
          count: 1,
          lastSeed: Number.isInteger(row.seed) ? row.seed : null,
        });
      }
    }
  }
  return [...tally.values()].sort((a, b) => a.stage - b.stage || a.label.localeCompare(b.label));
}
